<!-- 更新时间: 2026-07-22 CST；更新内容: 主库迁移到 PostgreSQL 17 后本能力暂时停用，恢复源仍为 MySQL 备份，预览/执行接口返回 501 ROLLBACK_NOT_SUPPORTED_ON_POSTGRES。 -->
<!-- Update time: 2026-07-22 CST | Update content: Retire the unused compute monthly target table while preserving external compute facts and the external_compute_new_customer opening slice. -->
<!-- Update time: 2026-07-20 CST | Update content: Demote the backup-based rollback to super-admin disaster recovery at prior month-end; daily errors use row-level daily correction. -->

# 恢复到上月月末的灾备能力

## ⚠️ 当前状态：暂时停用（Postgres 迁移遗留）

主库已由 MySQL 8.4 迁移到 PostgreSQL 17，但本能力的**恢复源**仍是打包的 MySQL 备份（`docker-compose.rollback.yml` 里的 `mysql:8.4`、端口 3306），跨引擎差异比对尚未实现。因此 `cockpit/server/adminDataRollback.js` 的预览与执行接口统一返回 HTTP 501 `ROLLBACK_NOT_SUPPORTED_ON_POSTGRES`。

这是一个刻意设置的临时闸门，不是故障：

- `scripts/prepare_business_rollback_source.sh` 仍可照常校验备份、准备并复核独立只读恢复源，其中的 mysql/mysqldump 调用针对的是 MySQL 恢复源，属正确用法。
- 页面上无法发起回退，直到恢复源一并迁移到 Postgres、差异比对按 Postgres 口径重写为止。

下文描述的是该能力恢复启用后的完整口径与运维流程，其中的连接参数（3306、MySQL 客户端等）均指恢复源，不是生产库。

## 结论

该能力是**超级管理员灾难恢复工具**，采用既有备份恢复源、逐表差异预览和选择性事务恢复，不是日常纠错入口，不采用按日期删除，也不建立新的业务月快照。

数据库按天持续写入且看板从原始事实数据计算时，整月回退会连同正确数据一起丢失。单日或少量录入错误应使用[日数据精确修正](./daily-data-correction.md)；只有整批经营数据严重损坏时，才允许恢复到上月月末。

恢复点固定为上一个北京时间自然月结束后的独占边界。例如回退 2026 年 7 月发生的业务改动时，恢复点是：

```text
restore_month      = 2026-06
cutoff_exclusive   = 2026-07-01 00:00:00.000000 Asia/Shanghai
有效事务范围        = transaction_time < cutoff_exclusive
```

使用次月月初的独占边界，不使用 `2026-06-30 23:59:59`，避免漏掉带微秒的月末事务。

## 风险评估

| 方案 | 主要问题 | 风险结论 |
| --- | --- | --- |
| 按日期删除“本月数据” | 无法恢复本月删除的旧记录，也会漏掉本月对历史日期记录的修改；不同表没有统一业务日期 | 不采用 |
| 清空全部业务数据 | 真实数据接入后影响范围最大，恢复时间长，且容易误伤账号、审计、算力和配置 | 只保留为独立的永久清空能力，不作为月度回退 |
| 整库覆盖到月末备份 | 会把账号、会话、审计、导入记录和外部算力落库结果一并覆盖 | 不采用 |
| 从隔离备份源选择性回退业务表 | 可识别新增、修改、删除三类差异；事务失败可完整回滚；恢复源不接触生产库 | 采用 |

恢复操作只处理经营、售前、交付、目标与成本事实。以下内容始终保留当前状态：

- 外部算力事实和算力同步结果；算力来自接口，不参与本次回退。
- 组织、人员、渠道、来源和产品版本等基础资料；恢复源通过稳定编码映射到当前 ID。
- 账号、会话、权限、审计、导入记录、迁移台账和 AI 配置。
- `fact_opening_account_daily` 中 `opening_metric_type = 'external_compute_new_customer'` 的外部算力开户切片。

业务回退白名单固定为：

```text
fact_presale_trial_extension     fact_presale_trial_assignment
fact_presale_trial_behavior      fact_customer_refund
fact_revenue_order               fact_revenue_channel_monthly
fact_revenue_monthly_override    fact_renewal_daily
fact_version_sales_daily         fact_opening_account_daily（仅业务切片）
fact_revenue_daily
fact_delivery_order              fact_presale_trial
biz_delivery_target_monthly      biz_target_monthly
biz_channel_cost_monthly         biz_labor_cost_monthly
```

## 恢复源隔离边界

恢复源由 [docker-compose.rollback.yml](../docker-compose.rollback.yml) 提供，固定使用：

- 容器 `ceodashboard-rollback-db`；
- 数据卷 `ceodashboard_rollback_db_data`；
- 数据库 `ceo_dashboard_rollback`；
- Docker 内网 `ceodashboard_rollback_network`；
- 只读账号 `ceodashboard_rollback_reader`。

该容器没有宿主端口，不挂载生产库卷，不开启 binlog、event scheduler 或 local infile。应用只取得恢复库白名单业务表、映射维表、迁移台账和 manifest 的逐表 `SELECT` 权限，不能读取备份中可能存在的账号、会话或审计表；root 与 reader 密码文件均以 Docker secret 形式只挂入恢复源容器，应用容器只取得 reader 连接变量，永远不取得 root 密码。

准备脚本只通过 `docker exec` 访问上述固定容器，不接受数据库主机、端口、容器名、卷名或数据库名参数，因此不会连接 `ceodashboard-db` 或生产 `DB_HOST`。

## 备份产物要求

[prepare_business_rollback_source.sh](../scripts/prepare_business_rollback_source.sh) 接受 `.sql` 或 `.sql.gz` 逻辑备份。备份必须满足：

1. 已经由现有备份或 PITR 流程物化到 `cutoff_exclusive`，且只包含该边界之前提交的事务。
2. 放在指定的绝对 `backup-root` 目录中；不接受相对路径、符号链接或目录外路径，且文件不能允许组或其他用户写入。
3. 提供由备份系统单独记录的 SHA256；脚本会在校验和导入前分别重新计算并逐字比对，gzip 文件还会先执行完整性校验。
4. 只包含目标业务库的表和数据，不包含 `CREATE/DROP DATABASE`、`USE`、账号授权、全局设置、`DEFINER`、插件、文件导入导出等语句。
5. 如果现有备份是物理备份或“全量备份 + binlog”，先在备份平台的临时实例中完成 PITR，再导出满足以上条件的逻辑 SQL。该准备脚本不在生产机上自行猜测或重放 binlog 截止点。

`--restore-method` 只记录两种已物化产物：

- `full_backup`：备份本身就在独占截止点生成；
- `pitr_logical`：已由外部 PITR 流程恢复到截止点后再导出的逻辑备份。

## 首次配置

创建两个不同的随机密码文件，reader 密码不少于 24 位且只使用字母、数字和 `_@%+=:,.!-`：

```bash
sudo install -d -m 0700 /etc/ceodashboard/secrets
sudo sh -c 'umask 077; openssl rand -base64 48 | tr -d "\n" > /etc/ceodashboard/secrets/rollback-db-root-password'
sudo sh -c 'umask 077; openssl rand -hex 24 > /etc/ceodashboard/secrets/rollback-db-reader-password'
sudo chmod 0400 /etc/ceodashboard/secrets/rollback-db-*-password
```

把 [rollback-source.env.example](../docker/rollback-source.env.example) 中前五个 `ROLLBACK_DB_*` 连接变量复制到部署目录 `.env`，其中 `ROLLBACK_DB_PASSWORD` 必须与 reader 密码文件内容完全一致。`ROLLBACK_DB_ROOT_PASSWORD_FILE` 和 `ROLLBACK_DB_READER_PASSWORD_FILE` 只在执行 Compose 时由运维 shell 导出，不复制到 `.env`；它们只填写宿主机绝对路径，绝不填写密码内容。

应用连接变量为：

```text
ROLLBACK_DB_HOST=rollback-db
ROLLBACK_DB_PORT=3306
ROLLBACK_DB_NAME=ceo_dashboard_rollback
ROLLBACK_DB_USERNAME=ceodashboard_rollback_reader
ROLLBACK_DB_PASSWORD=<reader 密码>
```

## 准备和校验流程

先由备份平台确认 SHA256 和独占截止点，再在部署目录执行。以下示例回退 2026 年 7 月发生的业务改动：

```bash
cd /opt/ceodashboard

bash scripts/prepare_business_rollback_source.sh validate-backup \
  --backup-root /var/backups/ceodashboard \
  --backup /var/backups/ceodashboard/ceo-dashboard-2026-06-30.sql.gz \
  --sha256 '<备份平台记录的64位SHA256>' \
  --restore-month 2026-06 \
  --cutoff-exclusive '2026-07-01 00:00:00.000000'

bash scripts/prepare_business_rollback_source.sh prepare \
  --backup-root /var/backups/ceodashboard \
  --backup /var/backups/ceodashboard/ceo-dashboard-2026-06-30.sql.gz \
  --sha256 '<备份平台记录的64位SHA256>' \
  --restore-month 2026-06 \
  --cutoff-exclusive '2026-07-01 00:00:00.000000' \
  --confirm-cutoff 'Asia/Shanghai:2026-07-01 00:00:00.000000' \
  --restore-method full_backup \
  --root-password-file /etc/ceodashboard/secrets/rollback-db-root-password \
  --reader-password-file /etc/ceodashboard/secrets/rollback-db-reader-password \
  --base-compose aliyun \
  --compose-env-file /opt/ceodashboard/.env
```

如果固定恢复源卷已存在，`prepare` 默认停止，必须在核对旧恢复源不再使用后显式增加：

```text
--confirm-replace ceodashboard_rollback_db_data
```

准备过程依次执行：备份路径/SHA256/SQL 安全检查（包括 MySQL 可执行注释）、启动隔离容器、撤销旧 reader、重建恢复库、导入备份、确认不存在 trigger/routine/event 或额外账号、按当前 migration manifest 升级结构、校验白名单表和必需迁移、写 manifest、创建逐表 SELECT-only reader，最后同时开启持久化的 `read_only` 与 `super_read_only`。任一步失败都不会访问生产库，并会尽力把恢复源重新锁为只读；`is_verified=1` 只在全部前置校验完成后写入。

再次用 reader 独立复核：

```bash
bash scripts/prepare_business_rollback_source.sh verify \
  --reader-password-file /etc/ceodashboard/secrets/rollback-db-reader-password
```

`verify` 会检查无宿主端口、固定独立卷及其 Compose 标签、容器只连接 internal 恢复网络、双重只读开关、reader 的完整授权白名单、必需表、manifest 和当前 migration manifest SHA256。只有成功后才能让应用使用恢复源。

## 接入应用

恢复源验证成功后，用原生产 Compose 文件叠加恢复源文件重建应用服务：

```bash
export ROLLBACK_DB_ROOT_PASSWORD_FILE=/etc/ceodashboard/secrets/rollback-db-root-password
export ROLLBACK_DB_READER_PASSWORD_FILE=/etc/ceodashboard/secrets/rollback-db-reader-password
export ROLLBACK_DB_PASSWORD="$(sudo cat /etc/ceodashboard/secrets/rollback-db-reader-password)"

docker compose \
  -f docker-compose.aliyun.yml \
  -f docker-compose.rollback.yml \
  up -d cockpit rollback-db
```

叠加文件只把 reader 变量传给应用。应用启动后应依次确认：

1. `docker port ceodashboard-rollback-db` 没有任何输出；
2. `bash scripts/prepare_business_rollback_source.sh verify ...` 成功；
3. `curl http://127.0.0.1:5174/api/health` 成功；
4. 管理页面先显示恢复源状态，再生成差异预览；未生成预览、预览过期、恢复源变化或当前业务数据变化时均禁止执行。

## Manifest 固定结构

恢复库只保留当前一次准备记录：

```sql
CREATE TABLE admin_rollback_source_manifest (
  manifest_id VARCHAR(64) NOT NULL PRIMARY KEY,
  restore_month CHAR(7) NOT NULL,
  cutoff_exclusive DATETIME(6) NOT NULL,
  backup_sha256 CHAR(64) NOT NULL,
  migration_manifest_sha256 CHAR(64) NOT NULL,
  restore_method VARCHAR(32) NOT NULL,
  prepared_at DATETIME(6) NOT NULL,
  is_verified TINYINT NOT NULL
) ENGINE=InnoDB;
```

应用必须同时核对月份、独占截止点、备份标识、结构版本和 `is_verified=1`。环境变量缺失、源库不可达、manifest 不匹配、稳定编码无法映射或表结构不一致时一律 fail closed，不允许降级成日期删除。

## 清理

回退完成并经过业务验收后，清理恢复源需要对容器名和卷名分别做两次明确确认：

```bash
bash scripts/prepare_business_rollback_source.sh cleanup \
  --confirm-container ceodashboard-rollback-db \
  --confirm-volume ceodashboard_rollback_db_data
```

脚本只删除经过容器、卷及 Compose project 标签交叉验证的这两个固定对象；容器缺失时不会自动删除同名孤立卷，也不会调用 `docker compose down`。internal 恢复网络会保留，生产容器 `ceodashboard-db`、生产卷以及原始备份文件均不会被删除。

## 失败处置

- 备份校验、导入或迁移失败：不要启用应用回退入口；修复备份产物后重新 `prepare`。
- reader 校验失败：检查 `.env` 中 reader 密码是否与密码文件一致，不要改用 root。
- 恢复源月份或截止点不匹配：重新从正确截止点物化备份，禁止手工把 manifest 改成期望值。
- 预览后数据或恢复源发生变化：废弃旧预览并重新生成，禁止绕过摘要校验。
- 执行事务失败或结果未知：先查管理审计和数据库状态，不要重复点击；恢复逻辑必须保持幂等审计和事务后校验。
