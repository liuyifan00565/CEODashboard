import mysql from 'mysql2/promise';

import { createPgConnection } from './pgAdapter.js';

const DB_DEFAULTS = { host: '127.0.0.1', port: 3306, database: 'ceo_dashboard' };

/** 是否使用 Postgres 驱动（DB_CLIENT=postgres|pg），默认 MySQL。 */
export function isPostgres() {
  return ['postgres', 'postgresql', 'pg'].includes(String(process.env.DB_CLIENT || '').toLowerCase());
}

/** 从环境变量读 DB 配置，与 dashboardData.js 的 dbConfigFromEnv 同逻辑。 */
export function dbConfigFromEnv() {
  return {
    host: process.env.DB_HOST || process.env.MYSQL_HOST || DB_DEFAULTS.host,
    port: Number(process.env.DB_PORT || process.env.MYSQL_PORT || DB_DEFAULTS.port),
    user: process.env.DB_USERNAME || process.env.DB_USER || process.env.MYSQL_USER || 'root',
    password: process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || '',
    database: process.env.DB_NAME || process.env.DATABASE_NAME || DB_DEFAULTS.database,
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  };
}

/** 每请求一个连接（与现有 dashboardData.js 一致）。 */
export function createDbConnection() {
  if (isPostgres()) return createPgConnection();
  return mysql.createConnection(dbConfigFromEnv());
}

/** 执行参数化查询，返回行数组。 */
export async function queryRows(connection, sql, params = []) {
  const [rows] = await connection.execute(sql, params);
  return rows;
}

/*
 * 驱动错误码判定：Postgres 用 SQLSTATE，MySQL 用 ER_* 名称。
 * 两者都保留，迁移期与回滚期的判断都不会静默失效。
 */

/** 唯一键冲突：PG 23505 / MySQL ER_DUP_ENTRY。 */
export function isUniqueViolation(error) {
  return error?.code === '23505' || error?.code === 'ER_DUP_ENTRY';
}

/** 死锁：PG 40P01 / MySQL ER_LOCK_DEADLOCK。 */
export function isDeadlock(error) {
  return error?.code === '40P01' || error?.code === 'ER_LOCK_DEADLOCK';
}

/** 锁等待超时：PG 55P03 / MySQL ER_LOCK_WAIT_TIMEOUT。 */
export function isLockTimeout(error) {
  return error?.code === '55P03' || error?.code === 'ER_LOCK_WAIT_TIMEOUT';
}

/** 外键约束违反（父行仍被引用）：PG 23503 / MySQL ER_ROW_IS_REFERENCED(_2)。 */
export function isForeignKeyViolation(error) {
  return error?.code === '23503'
    || error?.code === 'ER_ROW_IS_REFERENCED'
    || error?.code === 'ER_ROW_IS_REFERENCED_2';
}
