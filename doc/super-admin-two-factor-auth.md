<!-- Update time: 2026-07-30 CST | Update content: The CEO role no longer exists; only super_admin can configure TOTP. -->
<!-- Update time: 2026-07-24 CST | Update content: Security hardening — session tokens hashed at rest (sha256), TOTP device secrets encrypted at rest (AES-256-GCM via AUTH_SECRET_KEY, lazy migration), TOTP replay prevention (last_used_step), and password-login rate limiting (auth_login_throttle). -->
<!-- Update time: 2026-07-24 CST | Update content: Per-device model — each bound device has its own secret, managed in a table (add/confirm/delete); master switch pauses login enforcement without deleting devices; login accepts any confirmed device's code. -->
<!-- Update time: 2026-07-24 CST | Update content: Document super-admin TOTP two-factor auth: enrollment-based enforcement, login challenge, lockout, tables, and endpoints. -->

# 超级管理员两步验证（TOTP）

在账号密码之外，为超级管理员账号追加一次基于时间的一次性口令（TOTP，RFC 6238）验证。验证在服务端完成，仅用 `node:crypto` 实现 HMAC-SHA1，无第三方依赖；二维码由服务端 `qrcode` 生成。

## 适用范围与模型

- **仅 `super_admin` 角色**可以配置两步验证。管理员、员工与自定义角色不在本功能范围内。
- **按设备管理**：一个账号可绑定多台设备（如经理、CEO 各自的手机），**每台设备各有独立密钥**。登录时输入任一已确认设备的动态码即可通过；某台设备手机丢失时，其他设备仍可登录。
- **删除即吊销**：删除某台设备会删除其密钥，该设备的动态码立即失效，不影响其他设备。
- **主开关**：`dim_user_totp.is_enabled` 控制登录是否强制两步验证。停用只是暂停登录校验，**保留已绑定设备**，可随时重新启用；这与「删除设备（吊销）」是两回事。
- 首台设备确认后主开关自动开启；删除最后一台设备后主开关自动关闭。启用主开关要求至少已有一台设备。

## 数据表

`dim_user_totp`（账号级，每账号至多一行）：

| 字段 | 说明 |
| --- | --- |
| `user_id` | 主键，外键指向 `dim_user`，`ON DELETE CASCADE` |
| `is_enabled` | 主开关；`1` 表示登录强制两步验证 |
| `failed_attempts` | 连续验证失败次数 |
| `locked_until` | 锁定截止时间；非空且未到期即拒绝验证 |
| `created_at` / `updated_at` | 记录时间 |

`dim_user_totp_device`（每台设备一行）：

| 字段 | 说明 |
| --- | --- |
| `id` | 主键 |
| `user_id` | 外键指向 `dim_user`，`ON DELETE CASCADE` |
| `label` | 设备名称（用户自定义，如「CEO 手机」） |
| `secret` | 该设备的独立密钥，**AES-256-GCM 静态加密**落库（`v1:iv:tag:密文`）；历史明文可平滑迁移 |
| `confirmed_at` | 确认时间；为空表示起草中（未确认、不参与登录、不出现在列表） |
| `created_at` / `last_used_at` | 添加时间 / 最近一次用于登录的时间 |
| `last_used_step` | 最近一次通过的 TOTP 时间步；用于防重放（只接受更新的时间步） |

`auth_login_throttle`（密码登录限流，每用户名一行）：`username` 主键、`failed_attempts`、`locked_until`、`updated_at`。

结构见迁移 `scripts/migrations/20260724_super_admin_totp.sql`，并同步至种子 `docker/db-init-pg/ceo_dashboard_full.sql`。

## TOTP 参数

- 算法 HMAC-SHA1，6 位，步长 30 秒（与主流验证器 App 默认一致）。
- 验证允许前后各一个时间步（±30 秒）的时钟漂移。
- 每台设备密钥为 160 位随机数，base32 展示；`otpauth://` URI 的 issuer 为「福客经营驾驶舱」，标签含账号与设备名。

## 登录流程（两步、无状态）

登录接口 `POST /api/auth/login` 接受可选的 `token` 字段，客户端在两步之间重发账号密码，服务端不额外保存挑战态：

0. **密码限流前置**：该用户名处于锁定期 → `429 { code: 'LOGIN_LOCKED', retryAfterSeconds }`。
1. 账号或密码错误 → 记一次失败（连续 10 次锁 15 分钟）→ `401 { error }`（触发锁定则 `429 LOGIN_LOCKED`）。
2. 密码正确 → 清除该用户名的密码限流；主开关关闭或无已确认设备 → 直接下发会话。
3. 密码正确、主开关开启且有设备、未带 `token` → `200 { totpRequired: true }`。
4. `token` 为 6 位数字 → 逐一比对各已确认设备（解密后校验），任一匹配**且其时间步严格新于该设备 `last_used_step`** 即通过；记录 `last_used_at` 与 `last_used_step`（防重放）。
5. 验证通过 → 清零两步验证失败计数并下发会话，用户对象带 `totpEnabled: true`。
6. 验证失败（含重放旧口令）→ `401 { code: 'TOTP_INVALID', totpRequired: true }`，失败计数 +1。
7. 连续失败达到 5 次 → 锁定 15 分钟，其间任何验证返回 `429 { code: 'TOTP_LOCKED', retryAfterSeconds }`；锁定时计数清零，解锁后重新计数。

## 设备与开关接口

均要求当前会话为 `super_admin` 本人（`requireSuperAdminRole`）。写操作成功后回传最新 `{ enabled, devices }`：

- `GET  /api/auth/totp/devices`：返回 `{ enabled, devices: [{ id, label, createdAt, lastUsedAt }] }`（不含密钥）。
- `POST /api/auth/totp/devices` `{ label }`：起草一台待确认设备（独立密钥），返回 `{ deviceId, secret, otpauthUri, qrDataUrl }`。
- `POST /api/auth/totp/confirm-device` `{ deviceId, token }`：校验该设备口令并确认；首台确认即开启主开关。写 `totp_device_added` 审计。
- `POST /api/auth/totp/remove-device` `{ deviceId }`：删除该设备（吊销其密钥）；删空后关闭主开关。写 `totp_device_removed` 审计。
- `POST /api/auth/totp/toggle` `{ enabled, currentPassword }`：主开关启停。开启需已有确认设备；关闭需当前密码，设备保留。写 `totp_enabled` / `totp_disabled` 审计。

前端入口在「账户管理」页底部的「两步验证」卡片（仅超管可见）：设备表（名称 / 添加时间 / 最近使用 / 删除）、「添加设备」（先命名 → 扫码或手动输入密钥 → 回填验证码确认）、以及主开关启用/停用。

## 应急重置（break-glass）

正常情况下多设备互为找回手段。仅当所有设备都不可用时，由具备数据库访问权限的运维执行以下重置，之后该超管可仅凭密码登录并重新绑定：

```sql
-- 将 <username> 换成实际超管账号
DELETE FROM dim_user_totp_device
 WHERE user_id = (SELECT user_id FROM dim_user WHERE username = '<username>');
DELETE FROM dim_user_totp
 WHERE user_id = (SELECT user_id FROM dim_user WHERE username = '<username>');
```

## 登录安全加固

- **会话令牌哈希落库**：Cookie 里是 256 位随机明文令牌，`user_session.session_token` 只存其 `sha256`。库泄露拿不到可复用的活动会话。（升级后历史明文会话失效，需重新登录。）
- **两步验证密钥静态加密**：设备密钥用 AES-256-GCM 加密后落库，密钥来自环境变量 `AUTH_SECRET_KEY`（见下）。解密兼容历史明文，登录成功后就地重新加密，既有设备平滑迁移。
- **口令防重放**：每台设备记录最近通过的时间步 `last_used_step`，只接受严格更新的时间步，杜绝同一 6 位口令在 90 秒窗口内被重复使用。
- **密码登录限流**：按用户名统计连续失败，10 次锁 15 分钟（`auth_login_throttle`）。这带来「可被恶意锁定某账号」的取舍——对内部系统、短锁定时长可接受；如需抗 DoS 可改为按来源 IP 统计。
- 口令与密码比对均为定长恒定时间比较，失败不抛错、统一按拒绝处理。
- 设备密钥不经列表或状态接口返回；仅在添加设备起草时下发一次明文用于绑定与二维码。

## 配置

- `AUTH_SECRET_KEY`：两步验证密钥静态加密的主密钥。**生产环境必须配置**（32 字节，hex 或 base64；也接受任意串经 sha256 归一）。可用 `openssl rand -hex 32` 生成，放入部署环境或 `cockpit/.env.local`。
- 生产未配置即在加解密时报错（`MISSING_AUTH_SECRET_KEY`）；非生产回退到固定派生的开发密钥（非真实机密，仅保证本地/测试可用）。
- 更换 `AUTH_SECRET_KEY` 会使既有加密密钥无法解密（现有设备失效，需重新绑定）；轮换需配套迁移，暂不支持在线轮换。
