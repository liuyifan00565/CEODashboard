/*
 更新时间: 2026-07-15 17:45:00 CST
 更新内容: 合并 cleanup-audit 分支——建号前改为校验迁移基线（assertRequiredSchemaVersions），不再运行时建表。
*/
/*
 更新时间: 2026-07-15 12:08:00 CST
 更新内容: 创建账号脚本同步初始化角色权限，lyf 角色默认不能访问数据维护。
*/
/*
 更新时间: 2026-07-14 11:00:00 CST
 更新内容: 新增登录账号创建/更新脚本，命令行执行：
          node server/seedAuthUser.js <username> <password> [displayName] [role] [canAccessMaintenance]
          用户名已存在则更新密码/显示名/角色（幂等），供上线前手动建首个账号使用。
*/
import { createDbConnection } from './db.js';
import { assertRequiredSchemaVersions } from './schemaVersion.js';
import { hashPassword } from './auth.js';
import { loadLocalEnv } from './env.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

function parseMaintenancePermission(value, role) {
  if (value == null || value === '') return role === 'lyf' ? 0 : 1;
  return ['1', 'true', 'yes', 'y', '是', '可访问'].includes(String(value).trim().toLowerCase()) ? 1 : 0;
}

async function seedAuthUser({ username, password, displayName, role, canAccessMaintenance }) {
  const connection = await createDbConnection();
  try {
    await assertRequiredSchemaVersions(connection);
    const roleKey = role || 'admin';
    const maintenancePermission = parseMaintenancePermission(canAccessMaintenance, roleKey);
    await connection.execute(
      `INSERT INTO dim_role (role_key, role_name, can_access_maintenance)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE role_name = VALUES(role_name), can_access_maintenance = VALUES(can_access_maintenance)`,
      [roleKey, roleKey, maintenancePermission],
    );
    const passwordHash = await hashPassword(password);
    await connection.execute(
      `INSERT INTO dim_user (username, password_hash, display_name, role, is_enabled)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), display_name = VALUES(display_name), role = VALUES(role), is_enabled = 1`,
      [username, passwordHash, displayName, roleKey],
    );
  } finally {
    await connection.end();
  }
}

async function main() {
  const [username, password, displayName, role, canAccessMaintenance] = process.argv.slice(2);
  if (!username || !password) {
    console.error('用法：node server/seedAuthUser.js <username> <password> [displayName] [role] [canAccessMaintenance]');
    process.exitCode = 1;
    return;
  }
  const projectRoot = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
  loadLocalEnv(projectRoot);
  await seedAuthUser({
    username,
    password,
    displayName: displayName || username,
    role: role || 'admin',
    canAccessMaintenance,
  });
  console.log(`账号已就绪：${username}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().catch((err) => {
    console.error('创建账号失败：', err.message);
    process.exitCode = 1;
  });
}

export { seedAuthUser };
