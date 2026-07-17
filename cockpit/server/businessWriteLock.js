export const BUSINESS_WRITE_LOCK_NAME = 'ceo_dashboard:business_write';

export class BusinessWriteLockError extends Error {
  constructor(message = '业务数据正在被其他任务写入，请稍后重试') {
    super(message);
    this.name = 'BusinessWriteLockError';
    this.code = 'BUSINESS_WRITE_LOCKED';
    this.statusCode = 409;
  }
}

export async function acquireBusinessWriteLock(connection, timeoutSeconds = 0) {
  const [rows] = await connection.execute('SELECT GET_LOCK(?, ?) AS acquired', [BUSINESS_WRITE_LOCK_NAME, timeoutSeconds]);
  return Number(rows?.[0]?.acquired) === 1;
}

export async function releaseBusinessWriteLock(connection) {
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
