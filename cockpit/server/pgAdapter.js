/*
 * Postgres 连接适配层：在 node-postgres(pg) 之上模拟 mysql2/promise 的调用面，
 * 使既有 server 代码（connection.execute / query / beginTransaction / commit /
 * rollback / end，以及结果里的 insertId / affectedRows）无需逐处改写即可跑在 PG 上。
 *
 * 关键约定（与 mysql2 现有配置对齐，保证 API 输出逐字节一致）：
 *  - execute/query 返回 [payload, []]；payload 对 SELECT 是行数组，对 INSERT 是
 *    { insertId, affectedRows }，对 UPDATE/DELETE 是 { affectedRows, insertId: 0 }。
 *  - 占位符 `?` 按出现顺序改写为 `$1..$n`（跳过字符串字面量与注释内的 `?`）。
 *  - INSERT 若目标表有 identity 列且语句未自带 RETURNING，则自动追加 RETURNING，
 *    用其回填 insertId（等价 mysql2 自增主键返回）。
 *  - 类型解析器：BIGINT/NUMERIC→字符串，DATE→'YYYY-MM-DD'，TIMESTAMP→
 *    'YYYY-MM-DD HH:MM:SS'（去除小数秒），与 mysql2 dateStrings + bigNumberStrings 对齐。
 */
import pg from 'pg';

const { Client, types } = pg;

// ---- 类型解析器（进程级，仅本项目使用 pg，安全）----------------------------
// 1082 DATE：pg 默认会解析为 JS Date；强制返回原始 'YYYY-MM-DD' 字符串。
types.setTypeParser(1082, (v) => v);
// 1114 TIMESTAMP without time zone：原样返回文本，不做小数秒裁剪。
// 精度已由列类型承载——timestamp(0) 对应 MySQL TIMESTAMP/DATETIME（无小数秒），
// timestamp(6) 对应 MySQL DATETIME(6)（保留微秒）——与 mysql2 dateStrings 逐字节一致。
// 曾在此裁剪小数秒，导致 datetime(6) 列（business_daily_*）指纹不匹配。
types.setTypeParser(1114, (v) => v);
// 1184 TIMESTAMPTZ：同样原样返回（正常 schema 不用 tz 类型，防御性设置）。
types.setTypeParser(1184, (v) => v);
// 20 BIGINT(int8)、1700 NUMERIC：pg 默认即返回字符串，与 bigNumberStrings 对齐；
// 这里显式声明以固化行为。
types.setTypeParser(20, (v) => v);
types.setTypeParser(1700, (v) => v);

function pgConfigFromEnv() {
  return {
    host: process.env.DB_HOST || process.env.PGHOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || process.env.PGPORT || 5432),
    user: process.env.DB_USERNAME || process.env.DB_USER || process.env.PGUSER || 'postgres',
    password: process.env.DB_PASSWORD || process.env.PGPASSWORD || '',
    database: process.env.DB_NAME || process.env.DATABASE_NAME || process.env.PGDATABASE || 'ceo_dashboard',
  };
}

// identity 列缓存：表名 -> 列名。静态 schema 信息，进程内加载一次。
let identityMapPromise = null;
async function loadIdentityMap(client) {
  const { rows } = await client.query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND is_identity = 'YES'`,
  );
  const map = new Map();
  for (const r of rows) map.set(r.table_name, r.column_name);
  return map;
}

// 把 mysql2 风格的 `?` 占位符改写成 pg 的 `$1..$n`。
// 逐字符扫描，跳过单/双引号字符串、行注释(--)、块注释(/* */) 内的 `?`。
export function rewritePlaceholders(sql) {
  let out = '';
  let i = 0;
  let n = 0;
  const len = sql.length;
  let inSingle = false;
  let inDouble = false;
  let inLine = false;
  let inBlock = false;
  while (i < len) {
    const c = sql[i];
    const next = sql[i + 1];
    if (inLine) {
      out += c;
      if (c === '\n') inLine = false;
      i += 1;
      continue;
    }
    if (inBlock) {
      out += c;
      if (c === '*' && next === '/') { out += next; i += 2; inBlock = false; continue; }
      i += 1;
      continue;
    }
    if (inSingle) {
      out += c;
      if (c === "'") {
        if (next === "'") { out += next; i += 2; continue; } // 转义的 ''
        inSingle = false;
      }
      i += 1;
      continue;
    }
    if (inDouble) {
      out += c;
      if (c === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (c === "'") { inSingle = true; out += c; i += 1; continue; }
    if (c === '"') { inDouble = true; out += c; i += 1; continue; }
    if (c === '-' && next === '-') { inLine = true; out += c; i += 1; continue; }
    if (c === '/' && next === '*') { inBlock = true; out += c; i += 1; continue; }
    if (c === '?') { n += 1; out += `$${n}`; i += 1; continue; }
    out += c;
    i += 1;
  }
  return out;
}

function firstKeyword(sql) {
  const m = /^\s*(?:\/\*.*?\*\/\s*)?([a-zA-Z]+)/s.exec(sql);
  return m ? m[1].toUpperCase() : '';
}

// 从 INSERT 语句解析目标表名（去 schema 前缀与引号）。
function insertTargetTable(sql) {
  const m = /^\s*INSERT\s+INTO\s+("?)([a-zA-Z0-9_]+)\1(?:\s*\.\s*("?)([a-zA-Z0-9_]+)\3)?/i.exec(sql);
  if (!m) return null;
  return (m[4] || m[2]).toLowerCase();
}

function toInsertId(raw) {
  if (raw == null) return 0;
  const num = Number(raw);
  return Number.isSafeInteger(num) ? num : String(raw);
}

class PgConnection {
  constructor(client) {
    this.client = client;
  }

  async _run(sql, params) {
    const text = rewritePlaceholders(sql);
    const verb = firstKeyword(sql);

    if (verb === 'INSERT' && !/\bRETURNING\b/i.test(text)) {
      const table = insertTargetTable(sql);
      const idMap = await identityMapPromise;
      const idCol = table ? idMap.get(table) : null;
      if (idCol) {
        const res = await this.client.query(`${text} RETURNING "${idCol}"`, params);
        const payload = {
          insertId: toInsertId(res.rows[0]?.[idCol]),
          affectedRows: res.rowCount ?? 0,
        };
        return [payload, []];
      }
      const res = await this.client.query(text, params);
      return [{ insertId: 0, affectedRows: res.rowCount ?? 0 }, []];
    }

    const res = await this.client.query(text, params);
    if (verb === 'SELECT' || verb === 'WITH' || verb === 'SHOW' || /\bRETURNING\b/i.test(text)) {
      return [res.rows, []];
    }
    if (verb === 'UPDATE' || verb === 'DELETE') {
      return [{ affectedRows: res.rowCount ?? 0, insertId: 0 }, []];
    }
    // DDL / SET / BEGIN 等：返回行（通常为空）以兼容偶发读取。
    return [res.rows ?? [], []];
  }

  execute(sql, params = []) {
    return this._run(sql, params);
  }

  query(sql, params = []) {
    return this._run(sql, params);
  }

  async beginTransaction() {
    await this.client.query('BEGIN');
  }

  async commit() {
    await this.client.query('COMMIT');
  }

  async rollback() {
    await this.client.query('ROLLBACK');
  }

  async end() {
    await this.client.end();
  }
}

export async function createPgConnection(configOverride) {
  const client = new Client(configOverride || pgConfigFromEnv());
  await client.connect();
  if (!identityMapPromise) {
    identityMapPromise = loadIdentityMap(client).catch((err) => {
      identityMapPromise = null;
      throw err;
    });
  }
  // 确保 identity 缓存就绪（首个连接触发加载，后续连接复用同一 Promise）。
  await identityMapPromise;
  return new PgConnection(client);
}

export { pgConfigFromEnv };
