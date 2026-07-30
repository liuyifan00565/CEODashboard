/*
 * 更新时间: 2026-07-17 18:00:00 CST
 * 更新内容: 账号种子脚本改用固定三级角色，并支持显式控制首次登录强制改密。
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { ACCOUNT_ROLES, hashPassword, validatePassword } from './auth.js';
import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';
import { assertRequiredSchemaVersions } from './schemaVersion.js';

function parseBoolean(value, defaultValue) {
  if (value == null || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'y', '是'].includes(String(value).trim().toLowerCase());
}

export function resolveSeedRole(username, role) {
  const roleKey = role || (String(username).toLowerCase() === 'admin' ? 'super_admin' : 'employee');
  if (!ACCOUNT_ROLES.includes(roleKey)) {
    throw new Error(`角色必须为：${ACCOUNT_ROLES.join('、')}`);
  }
  return roleKey;
}

async function seedRoles(connection) {
  await connection.execute(
    `INSERT INTO dim_role (
       role_key, role_name, can_write_business_data, can_access_maintenance,
       can_manage_accounts, can_bulk_import, can_clear_data
     ) VALUES
       ('super_admin', '超级管理员', 1, 1, 1, 1, 1),
       ('admin', '管理员', 1, 1, 0, 0, 0),
       ('employee', '员工', 0, 0, 0, 0, 0),
       ('custom', '自定义', 0, 0, 0, 0, 0)
     ON CONFLICT (role_key) DO UPDATE SET
       role_name = EXCLUDED.role_name,
       can_write_business_data = EXCLUDED.can_write_business_data,
       can_access_maintenance = EXCLUDED.can_access_maintenance,
       can_manage_accounts = EXCLUDED.can_manage_accounts,
       can_bulk_import = EXCLUDED.can_bulk_import,
       can_clear_data = EXCLUDED.can_clear_data`,
  );
}

export async function seedAuthUser({
  username,
  password,
  displayName,
  role,
  mustChangePassword = true,
}) {
  const roleKey = resolveSeedRole(username, role);
  const passwordHash = await hashPassword(validatePassword(password));
  const forceChange = Boolean(mustChangePassword);
  const connection = await createDbConnection();
  try {
    await assertRequiredSchemaVersions(connection);
    await seedRoles(connection);
    await connection.execute(
      `INSERT INTO dim_user (
         username, password_hash, display_name, role, is_enabled,
         must_change_password, password_changed_at
       ) VALUES (?, ?, ?, ?, 1, ?, ${forceChange ? 'NULL' : 'NOW()'})
       ON CONFLICT (username) DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         display_name = EXCLUDED.display_name,
         role = EXCLUDED.role,
         is_enabled = 1,
         must_change_password = EXCLUDED.must_change_password,
         password_changed_at = ${forceChange ? 'NULL' : 'NOW()'},
         updated_at = NOW()`,
      [username, passwordHash, displayName, roleKey, forceChange ? 1 : 0],
    );
    await connection.execute(
      `DELETE FROM user_session session
       USING dim_user u
       WHERE u.user_id = session.user_id
         AND u.username = ?`,
      [username],
    );
  } finally {
    await connection.end();
  }
}

async function main() {
  const [username, password, displayName, role, mustChangePassword] = process.argv.slice(2);
  if (!username || !password) {
    console.error('用法：node server/seedAuthUser.js <username> <password> [displayName] [role] [mustChangePassword]');
    process.exitCode = 1;
    return;
  }
  const projectRoot = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
  loadLocalEnv(projectRoot);
  await seedAuthUser({
    username,
    password,
    displayName: displayName || username,
    role,
    mustChangePassword: parseBoolean(mustChangePassword, true),
  });
  console.log(`账号已就绪：${username}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().catch((error) => {
    console.error('创建账号失败：', error.message);
    process.exitCode = 1;
  });
}
