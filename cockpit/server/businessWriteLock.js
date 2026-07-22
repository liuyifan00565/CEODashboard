import { createHash } from 'node:crypto';

import { isPostgres } from './db.js';

export const BUSINESS_WRITE_LOCK_NAME = 'ceo_dashboard:business_write';

/*
 * Postgres 顾问锁按 bigint 键加锁（MySQL 是按名字），因此用锁名的 sha256 前 8 字节
 * 派生一个稳定的有符号 64 位键；不依赖 PG 内部的 hashtext()，跨版本稳定。
 */
const PG_LOCK_KEY = BigInt.asIntN(
  64,
  BigInt(`0x${createHash('sha256').update(BUSINESS_WRITE_LOCK_NAME).digest('hex').slice(0, 16)}`),
).toString();

export class BusinessWriteLockError extends Error {
  constructor(message = '业务数据正在被其他任务写入，请稍后重试') {
    super(message);
    this.name = 'BusinessWriteLockError';
    this.code = 'BUSINESS_WRITE_LOCKED';
    this.statusCode = 409;
  }
}

export async function acquireBusinessWriteLock(connection, timeoutSeconds = 0) {
  if (isPostgres()) {
    // pg_try_advisory_lock 立即返回，用轮询复刻 MySQL GET_LOCK 的等待语义。
    const deadline = Date.now() + Math.max(0, Number(timeoutSeconds) || 0) * 1000;
    for (;;) {
      const [rows] = await connection.execute('SELECT pg_try_advisory_lock(CAST(? AS bigint)) AS acquired', [PG_LOCK_KEY]);
      if (Number(rows?.[0]?.acquired) === 1) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
  }
  const [rows] = await connection.execute('SELECT GET_LOCK(?, ?) AS acquired', [BUSINESS_WRITE_LOCK_NAME, timeoutSeconds]);
  return Number(rows?.[0]?.acquired) === 1;
}

export async function releaseBusinessWriteLock(connection) {
  if (isPostgres()) {
    const [rows] = await connection.execute('SELECT pg_advisory_unlock(CAST(? AS bigint)) AS released', [PG_LOCK_KEY]);
    return Number(rows?.[0]?.released) === 1;
  }
  const [rows] = await connection.execute('SELECT RELEASE_LOCK(?) AS released', [BUSINESS_WRITE_LOCK_NAME]);
  return Number(rows?.[0]?.released) === 1;
}

async function releaseWithoutMaskingWorkResult(connection) {
  let released = false;
  try {
    released = await releaseBusinessWriteLock(connection);
  } catch {
    released = false;
  }
  if (!released && typeof connection.destroy === 'function') {
    try {
      connection.destroy();
    } catch {
      // Closing the connection is best-effort; MySQL also drops advisory locks
      // when a broken connection is discarded.
    }
  }
}

export async function withBusinessWriteLock(connection, work, { timeoutSeconds = 0 } = {}) {
  if (!await acquireBusinessWriteLock(connection, timeoutSeconds)) throw new BusinessWriteLockError();
  try {
    return await work();
  } finally {
    // A failed RELEASE_LOCK must not make a committed operation look failed and
    // encourage a destructive retry. Discard the uncertain connection instead.
    await releaseWithoutMaskingWorkResult(connection);
  }
}
