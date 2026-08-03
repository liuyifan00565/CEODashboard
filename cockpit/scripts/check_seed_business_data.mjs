// 更新时间: 2026-08-03 CST
// 更新内容: 新增种子文件业务数据门禁，阻止真实客户、收入、账号和凭据写入 docker/db-init*/ 的初始化 SQL。
//
// 背景: docker/db-init*/ 下的种子 SQL 是可跟踪文件（空卷安装需要它），
// 因此 .gitignore 里的 *.dump.sql / backups/ 规则拦不住它。2026-07-22 的
// Postgres 迁移就是从这个路径把 472 个真实客户和 7625 条含手机号的快照提交进了历史。
//
// 判定方式: 采用「参考表白名单」而不是「事实表黑名单」——白名单以外的表只要带数据行
// 就判定为违规，这样以后新增的 fact_* / dim_customer* 表默认被拦截，不需要维护黑名单。
//
// 用法:
//   node cockpit/scripts/check_seed_business_data.mjs            # 检查工作区种子文件
//   node cockpit/scripts/check_seed_business_data.mjs --staged   # 检查暂存内容（pre-commit 用）
//   node cockpit/scripts/check_seed_business_data.mjs <file...>  # 检查指定文件

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cockpitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(cockpitRoot, '..');

// 允许随种子分发的参考数据：产品版本、算力等级、部门、渠道、角色和迁移台账。
// 这些表不含客户、金额、人员或凭据，空卷安装必须有它们才能启动。
export const REFERENCE_TABLES = Object.freeze(new Set([
  'schema_migrations',
  'dim_product_version',
  'dim_compute_level',
  'dim_department',
  'dim_channel',
  'dim_channel_source',
  'dim_role',
]));

export const SEED_FILE_PATTERN = /^docker\/db-init[^/]*\/.+\.sql$/;

function normalizeTableName(raw) {
  return String(raw).replace(/["`]/g, '').replace(/^[a-z_]+\./i, '').toLowerCase();
}

// Postgres pg_dump 形态: COPY public.foo (...) FROM stdin; 之后逐行数据，直到单独的 \. 结束。
function scanCopyBlocks(sql) {
  const violations = [];
  const lines = sql.split('\n');
  let table = null;
  let rows = 0;

  for (const line of lines) {
    if (table === null) {
      const match = /^COPY\s+([^\s(]+)/i.exec(line);
      if (match) {
        table = normalizeTableName(match[1]);
        rows = 0;
      }
      continue;
    }

    if (line.trimEnd() === '\\.') {
      if (rows > 0 && !REFERENCE_TABLES.has(table)) {
        violations.push({ table, rows, format: 'COPY' });
      }
      table = null;
      continue;
    }

    if (line.length > 0) rows += 1;
  }

  return violations;
}

// MySQL mysqldump 形态: INSERT INTO `foo` VALUES (...),(...); 引号内的括号不计入元组数。
function countInsertTuples(valuesText) {
  let tuples = 0;
  let depth = 0;
  let quote = null;

  for (let i = 0; i < valuesText.length; i += 1) {
    const char = valuesText[i];

    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }

    if (char === "'" || char === '"') quote = char;
    else if (char === '(') {
      if (depth === 0) tuples += 1;
      depth += 1;
    } else if (char === ')') depth -= 1;
    else if (char === ';' && depth === 0) break;
  }

  return tuples;
}

function scanInsertStatements(sql) {
  const byTable = new Map();
  const pattern = /INSERT\s+INTO\s+([`"]?[\w.]+[`"]?)\s*(?:\([^)]*\))?\s*VALUES/gi;
  let match;

  while ((match = pattern.exec(sql)) !== null) {
    const table = normalizeTableName(match[1]);
    if (REFERENCE_TABLES.has(table)) continue;
    const rows = countInsertTuples(sql.slice(pattern.lastIndex));
    byTable.set(table, (byTable.get(table) || 0) + rows);
  }

  return [...byTable].map(([table, rows]) => ({ table, rows, format: 'INSERT' }));
}

export function findSeedDataViolations(sql) {
  return [...scanCopyBlocks(String(sql || '')), ...scanInsertStatements(String(sql || ''))]
    .filter((violation) => violation.rows > 0)
    .sort((left, right) => right.rows - left.rows);
}

function git(args) {
  return execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256 });
}

function listStagedSeedFiles() {
  return git(['diff', '--cached', '--name-only', '--diff-filter=ACM'])
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => SEED_FILE_PATTERN.test(line));
}

function listTrackedSeedFiles() {
  return git(['ls-files'])
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => SEED_FILE_PATTERN.test(line));
}

async function readSource(file, { staged }) {
  if (staged) return git(['show', `:${file}`]);
  return fs.readFile(path.resolve(repositoryRoot, file), 'utf8');
}

async function main(argv) {
  const staged = argv.includes('--staged');
  const explicit = argv.filter((arg) => !arg.startsWith('--'));
  const files = explicit.length
    ? explicit
    : (staged ? listStagedSeedFiles() : listTrackedSeedFiles());

  if (!files.length) return 0;

  const failures = [];
  for (const file of files) {
    const violations = findSeedDataViolations(await readSource(file, { staged }));
    if (violations.length) failures.push({ file, violations });
  }

  if (!failures.length) {
    console.log(`OK: ${files.length} 个种子文件只含结构和参考数据。`);
    return 0;
  }

  console.error('拒绝提交：种子 SQL 含业务数据行。\n');
  for (const { file, violations } of failures) {
    console.error(`  ${file}`);
    for (const { table, rows, format } of violations) {
      console.error(`    - ${table}: ${rows} 行 (${format})`);
    }
  }
  console.error([
    '',
    '种子文件只允许携带表结构和参考数据（产品版本、算力等级、部门、渠道、角色、迁移台账）。',
    '真实客户、手机号、收入、账号口令和会话一旦提交就会永久留在 Git 历史里，删文件也删不掉。',
    '',
    '处理方式：重新导出时加 --schema-only，再单独追加参考表数据；',
    `确属参考数据的新表，把表名加入 ${path.relative(repositoryRoot, fileURLToPath(import.meta.url))} 的 REFERENCE_TABLES。`,
  ].join('\n'));
  return 1;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`种子检查执行失败：${err.message}`);
      process.exit(1);
    });
}
