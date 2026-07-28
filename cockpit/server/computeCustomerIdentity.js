// 更新时间: 2026-07-23
// 更新内容: 算力客户快照按客户概览的稳定客户身份解析 customer_id；同一客户的多个算力账号共享同一 ID。
import { normalizeCustomerName } from '../src/lib/customerWorkbookSchema.js';
import { queryRows } from './db.js';

const NAME_CHUNK_SIZE = 200;

function addStableCustomerName(index, customerId, name) {
  if (customerId == null || String(customerId) === '') return;
  const key = normalizeCustomerName(name);
  if (!key) return;
  if (!index.has(key)) index.set(key, new Set());
  index.get(key).add(String(customerId));
}

// 与客户概览同源：主档规范名与别名共同构成可匹配的稳定身份，两者的口径必须一致。
async function stableCustomerIdsByName(connection) {
  const rows = await queryRows(connection, `
    SELECT customer_id, canonical_name AS name, normalized_name FROM dim_customer
    UNION ALL
    SELECT customer_id, alias_name AS name, normalized_name FROM dim_customer_alias
  `);
  const index = new Map();
  for (const row of rows) {
    addStableCustomerName(index, row.customer_id, row.name);
    addStableCustomerName(index, row.customer_id, row.normalized_name);
  }
  return index;
}

/**
 * 按客户名把算力快照挂到客户概览的稳定客户身份上。
 * 只接受唯一精确命中；未命中或归一后指向多个客户的名称保持为空，不按最早/最新记录猜测。
 */
// 表名只能来自这份白名单：它要拼进 SQL，不能接受调用方传入的任意字符串。
const RESOLVABLE_TABLES = Object.freeze(['dim_platform_account']);

export async function resolveComputeCustomerIds(connection, table = RESOLVABLE_TABLES[0]) {
  if (!RESOLVABLE_TABLES.includes(table)) {
    throw new Error(`不支持解析客户身份的表：${table}`);
  }
  const index = await stableCustomerIdsByName(connection);
  const nameRows = await queryRows(
    connection,
    `SELECT DISTINCT nick_name FROM ${table}`,
  );

  const namesByCustomerId = new Map();
  let ambiguousNames = 0;
  for (const row of nameRows) {
    const customerIds = index.get(normalizeCustomerName(row.nick_name));
    if (!customerIds) continue;
    if (customerIds.size > 1) {
      ambiguousNames += 1;
      continue;
    }
    const customerId = [...customerIds][0];
    if (!namesByCustomerId.has(customerId)) namesByCustomerId.set(customerId, []);
    namesByCustomerId.get(customerId).push(row.nick_name);
  }

  // 客户概览删除客户或改名后旧关联必须消失，因此每次都从空重算而不是增量补写。
  await connection.execute(
    `UPDATE ${table} SET customer_id = NULL WHERE customer_id IS NOT NULL`,
  );

  let linkedRows = 0;
  for (const [customerId, names] of namesByCustomerId) {
    for (let start = 0; start < names.length; start += NAME_CHUNK_SIZE) {
      const chunk = names.slice(start, start + NAME_CHUNK_SIZE);
      const [result] = await connection.execute(
        `UPDATE ${table} SET customer_id = ?
         WHERE nick_name IN (${chunk.map(() => '?').join(', ')})`,
        [customerId, ...chunk],
      );
      linkedRows += Number(result?.affectedRows ?? 0);
    }
  }

  return {
    linkedRows,
    linkedCustomers: namesByCustomerId.size,
    unmatchedNames: nameRows.length - [...namesByCustomerId.values()].reduce((sum, names) => sum + names.length, 0),
    ambiguousNames,
  };
}
