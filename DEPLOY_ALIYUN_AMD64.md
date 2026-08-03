# 阿里云 AMD64 Docker 离线部署说明

更新时间: 2026-08-03 CST
更新内容: 内置积分调度器新增健康分完整连续 180 天日表检查；有缺日或历史不足时自动回拉补齐，失败时重试并阻止错误健康分展示。

更新时间: 2026-07-27 CST
更新内容: 内置积分同步定时器触发时间从北京时间 00:10 调整为 06:00。00:10 时上游平台尚未完成前一日（D-1）聚合，导致 D-1 长期落成空值、次日才被回填；06:00 已在上游收盘之后可拿到 D-1 真实数据。

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17（`pgvector/pgvector:pg17`）。离线镜像、空卷种子（`docker/db-init-pg/`）、就绪等待（`pg_isready`）、备份（`pg_dump`）和验收 SQL 全部改为 Postgres 口径；`.env` 增加 `DB_CLIENT=postgres`，端口 5432、账号 postgres；Postgres 关闭 JIT。同时合入 `install.sh`/`update.sh` 迁移循环只执行第一条迁移的修复（清单改用 fd 3 读取）与新增的 `reinstall.sh`（见 2.3），两者的数据库操作已改为 `pg_dump`/`psql`。业务数据回退暂不可用，恢复源仍是 MySQL 备份。

更新时间: 2026-07-22 13:20:00 CST
更新内容: 补充“用当前生产数据库快照打包”变体（见 2.2）：打包后用实时 mysqldump 覆盖 db-init 样例种子，使 install.sh 首启即带真实数据（含客户、账号）。记录 Apple Silicon 打包机上 mysql:8.4 amd64 镜像需按 digest 预拉取，以及含密钥/账号哈希/客户数据的交付包安全边界。

更新时间: 2026-07-20 15:50:00 CST
更新内容: 交付包加入独立只读备份恢复源编排、校验脚本和操作文档；安装升级不会自动启动或覆盖恢复源卷。

更新时间: 2026-07-20 11:04:00 CST
更新内容: 交付脚本补齐共享 manifest 的 `customer` 迁移阶段；旧卷升级会在账号结构后执行客户名称匹配表迁移，不再因未知阶段中断。

更新时间: 2026-07-17 22:10:00 CST
更新内容: 补充账号系统迁移、生产自动登录禁用、首个超级管理员初始化和登录态验收要求。

更新时间: 2026-07-17 11:50:00 CST
更新内容: 外部积分实时查询与 `sync:compute` 定时落库统一截止到北京时间 D-1 完整日；月初自动同步上月完整月。

更新时间: 2026-07-17 11:00:00 CST
更新内容: 交付包改用共享迁移 manifest，旧卷先建立迁移台账，再按基础表、完整性、运行时、经营维护、积分和售前顺序升级；补齐关键 schema 并统一版本跳过与恢复指引。

更新时间: 2026-07-17 10:32:43 CST
更新内容: `cockpit` 容器内置积分同步定时器，每天北京时间 00:10 自动执行外部积分 API 落库并回填报告月逐日
          开户数，部署后无需宿主机 crontab；手动 `npm run sync:compute` 保留用于首次初始化和跨月补数。

更新时间: 2026-07-16 23:30:00 CST
更新内容: 交付包新增售前试用生命周期、客户开户、实际购买版本与未知付款空值的幂等迁移，并补充数据库接口验收项。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 交付包新增积分客户快照版本级 dedup key 迁移；运维可在容器内执行 `npm run sync:compute` 定时同步外部积分 API 到本地库。

更新时间: 2026-07-16 12:06:00 CST
更新内容: 外部积分同步脚本默认窗口改为本月自然月至当前时间，首页今日开户数使用今日至当前时间。

更新时间: 2026-07-14 18:55:42 CST
更新内容: 完整性迁移同步建立年度回款选源、公司月度分摊、统一退款和有效目标视图；保持 MySQL 就绪、停止旧 cockpit、迁移、再启动应用的顺序。

更新时间: 2026-07-14 17:57:00 CST
更新内容: 安装与升级在数据库迁移前停止旧 cockpit，防止迁移期间继续写库，迁移成功后再启动应用。

更新时间: 2026-07-14 17:09:11 CST
更新内容: 交付包新增数据库完整性迁移，并调整升级顺序为 MySQL 就绪、执行迁移、再启动新版应用。

更新时间: 2026-07-14 16:30:00 CST
更新内容: 公司月度业绩导入限定为 4-6 月明细表和现有四渠道，不读取 Sheet1、其它渠道或目标。

更新时间: 2026-07-14 13:18:00 CST
更新内容: 补充服务器自营收入 Excel 导入、演示数据清理、重启和接口验收流程。

## 1) 打包

打包机需安装 Docker（含 buildx）和 Node.js 20+。在项目根目录执行：

```bash
bash scripts/package_aliyun_amd64.sh
```

默认读取 `cockpit/.env.local`，校验并复制为交付包内 `.env`。如果要复用历史交付包里的生产配置，可显式指定：

```bash
bash scripts/package_aliyun_amd64.sh --env-file deploy_artifacts/ceodashboard-aliyun-amd64-20260710-162023/.env
```

脚本会：

- 交叉构建 `linux/amd64` 应用镜像，镜像 tag 为本次包唯一值。
- 拉取并导出 `pgvector/pgvector:pg17` 的 `linux/amd64` 镜像。
- 校验 `.env` 必填项，不打印密钥明文。
- 生成安装、升级、迁移、版本和密钥状态文件。

输出示例：

```text
deploy_artifacts/ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS/
deploy_artifacts/ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS.tar.gz
```

## 2) 交付包内容

必须包含：

- `install.sh`：首次部署
- `update.sh`：升级部署
- `reinstall.sh`：重装部署；备份现有数据库后清空数据卷，用包内快照重新初始化（需显式 `--wipe-data`，见 2.3）
- `docker-compose.yml`：生产编排文件
- `docker-compose.aliyun.yml`：供恢复源准备脚本显式叠加的同版生产编排文件
- `docker-compose.rollback.yml`：可选的独立只读备份恢复源编排；无宿主端口且使用独立数据卷
- `.env`：生产运行时配置，包含真实 `DASHSCOPE_API_KEY`、数据库密码和 `APP_IMAGE_TAG`
- `.env.example`：占位示例，不用于直接上线
- `ENV_KEY_STATUS.txt`：关键环境变量是否为 `SET`
- `VERSION.txt`：包名、镜像、平台、Git 提交和打包时工作区状态
- `images/ceodashboard-cockpit-*.tar.gz`：应用镜像，`linux/amd64`
- `images/pgvector-pgvector-pg17-amd64.tar.gz`：PostgreSQL 镜像，`linux/amd64`
- `docker/db-init-pg/ceo_dashboard_full.sql`：PostgreSQL 空卷首次初始化数据
- `docker/rollback-source.env.example`：恢复源 reader 连接及 root/reader Docker secret 文件路径示例
- `scripts/prepare_business_rollback_source.sh`：校验既有备份、准备/复核/清理独立恢复源的 fail-closed 脚本
- `scripts/rollback-migration-manifest.tsv`：恢复源升级使用的原始迁移清单及校验哈希来源
- `doc/business-data-rollback.md`：月度差异回退的风险边界与完整运维流程
- `docker/migrations/manifest.tsv`：唯一迁移执行清单；记录版本、包内文件、依赖阶段和是否属于启动必需版本
- `docker/migrations/20260709_compute_token_usage_tables.sql`：升级时补齐积分表结构
- `docker/migrations/20260713_cost_components.sql`：升级时拆分渠道月运营成本与人力成本，并修复渠道月份唯一键
- `docker/migrations/20260714_self_operated_revenue_tables.sql`：升级时补齐自营收入订单级事实表，用于导入真实 Excel 明细
- `docker/migrations/20260714_revenue_monthly_tables.sql`：升级时补齐公司级月度回款事实表
- `docker/migrations/20260714_database_integrity.sql`：建立年度回款选源、公司月度金额守恒分摊、统一退款、父组织优先的有效目标、部门月度覆盖、迁移台账、自然唯一键和应用写入表自增主键
- `docker/migrations/20260715_runtime_schema.sql`：建立登录角色、账号和会话表，并补齐订单导入运行时字段
- `docker/migrations/20260717_operating_maintenance_health.sql`：补齐经营看板与数据维护共同依赖的成本、退款结构及约束健康修复
- `docker/migrations/20260717_revenue_reporting_cutoff.sql`：统一实际回款、版本、续费、交付、开户和积分事实的北京时间 D-1 报告截止日
- `docker/migrations/20260716_compute_usage_daily_upsert_key.sql`：升级时补齐积分日汇总的周期起点唯一键
- `docker/migrations/20260716_compute_customer_snapshot_level_key.sql`：升级时补齐积分客户快照版本级 dedup key
- `docker/migrations/20260716_presale_trial_tables.sql`：空库或旧版本升级时建立售前试用生命周期、行为、人员归属与延期流水表
- `docker/migrations/20260717_presale_trial_customer_fields.sql`：幂等补充客户开户日期与实际购买版本字段、索引和外键，并把实际付款列改为可空；不用意向版本或预计金额回填未知实际值
- `docker/migrations/20260717_account_system.sql`：建立固定三级角色、首次改密与账号审计结构，并迁移存量账号角色
- `docker/migrations/20260717_customer_name_matching.sql`：建立客户名称匹配退款流水表，支撑真实客户工作簿导入与客户全量视图

安装和升级脚本只复制上述恢复源文件，不会自动启动 `rollback-db`，也不会创建、覆盖或删除 `ceodashboard_rollback_db_data`。真实数据月度回退必须由运维单独核验备份 SHA256 与北京时间月初排他截止点，再按包内 `doc/business-data-rollback.md` 操作。

## 2.1) 导入真实自营收入 Excel

完成 `install.sh` 或 `update.sh` 后，在部署目录执行：

```bash
docker cp "/path/to/2026年1-4月自营收入明细.xlsx" ceodashboard-cockpit:/tmp/self-operated-revenue.xlsx
docker exec ceodashboard-cockpit node server/importSelfOperatedRevenue.js /tmp/self-operated-revenue.xlsx --replace-demo-data
docker restart ceodashboard-cockpit
curl -fsS http://127.0.0.1:5174/api/dashboard-data
```

首次切换真实数据使用 `--replace-demo-data`，它会在同一事务中清理演示事实、目标和成本表。后续更新同类工作簿时可不带该参数；默认替换旧的自营收入订单，避免重复累计。导入结果会输出总行数、缺失日期行数、销售额、退款额、净回款、人员和线索来源。

公司级月度汇总在订单明细之后导入：

```bash
docker cp "/path/to/福客2026业绩(2026.04-06).xlsx" ceodashboard-cockpit:/tmp/company-revenue.xlsx
docker exec ceodashboard-cockpit node server/importCompanyRevenue.js /tmp/company-revenue.xlsx
docker restart ceodashboard-cockpit
curl -fsS http://127.0.0.1:5174/api/dashboard-data
```

该导入幂等替换同名工作簿事实，只读取 `福客2026年4-6月业绩` 工作表。`直营`、`代理`、`其中线下：华南`、`其中线下：华东` 分别映射到线上、代理、华南线下、华东线下；忽略 `Sheet1`、线下父级合计、代理细分、南棠渠道、特殊渠道和目标。KPI、月/年趋势和渠道结构优先使用公司级月度数据；订单明细保留用于人员下钻。

## 2.2) 用当前生产数据库快照打包（可选）

默认交付包内 `docker/db-init-pg/ceo_dashboard_full.sql` 是演示种子，空卷首次启动只会得到演示数据。如需 `install.sh` 首启即带真实生产数据（订单、目标、售前试用、客户主数据、账号等），在打包完成后用实时快照覆盖该文件，再重新压缩交付包：

```bash
PKG=deploy_artifacts/ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS
docker exec ceodashboard-db sh -c \
  'pg_dump -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB" --no-owner --no-privileges' \
  > "$PKG/docker/db-init-pg/ceo_dashboard_full.sql"
( cd deploy_artifacts && rm -f "$(basename "$PKG").tar.gz" && tar -czf "$(basename "$PKG").tar.gz" "$(basename "$PKG")" )
```

快照已记录 `schema_migrations`，`install.sh`/`update.sh` 的 `run_migrations` 会跳过已应用版本；迁移到 Postgres 后结构以 `scripts/postgres/baseline.sql` 为基线，`docker/migrations/*.sql` 属于 MySQL 时期的历史脚本，已迁移库上不会有实际动作。快照仅在**空 PostgreSQL 卷**首次初始化时执行；对已有 `ceodashboard_db_data` 卷升级不会覆盖现有数据。

注意：

- **安全边界**：该变体交付包内含真实密钥（`.env` 的 `COMPUTE_API_TOKEN`、`DB_PASSWORD`、`DASHSCOPE_API_KEY`）、账号密码哈希和客户数据，等同一份完整生产备份。只能通过安全渠道传输，不得提交 Git 或放入共享位置（`deploy_artifacts/` 已在 `.gitignore` 中）。
- **Apple Silicon 打包机**：`docker pull --platform linux/amd64 pgvector/pgvector:pg17` 在 Docker Desktop 经典镜像库下可能仍拉取 arm64，导致平台校验失败。可先按 amd64 digest 预拉取镜像（`docker manifest inspect pgvector/pgvector:pg17` 取 amd64 digest → `docker pull pgvector/pgvector:pg17@<digest>` → 打标签 `pgvector/pgvector:pg17`）后再打包，打包结束记得把本机 `pgvector/pgvector:pg17` 还原为 arm64；或在 Docker Desktop 启用 containerd 镜像库。

## 2.3) 用交付包快照替换服务器现有数据库（reinstall.sh）

`update.sh` 只做结构迁移，不会覆盖已有 `ceodashboard_db_data` 卷里的业务数据。若要让服务器改用 2.2 打进包里的快照数据，用 `reinstall.sh`：

```bash
bash reinstall.sh /opt/ceodashboard --wipe-data
```

不带 `--wipe-data` 会直接退出并提示，避免误清空。执行顺序：

1. 启动 `db`，把现有数据库完整导出到 `/opt/ceodashboard/backups/pre-wipe-<时间戳>.sql.gz`；导出失败或为空即中止，不会清空任何数据。
2. `docker compose down -v` 删除本 compose 项目的容器与 `ceodashboard_db_data` 卷。该命令只作用于 `docker-compose.yml` 声明的容器和具名卷，不会影响服务器上的其他容器、卷或文件；恢复源卷 `ceodashboard_rollback_db_data` 未在该文件中声明，不受影响。
3. 重新启动 `db`，空卷触发 `docker/db-init-pg/ceo_dashboard_full.sql` 导入，并校验 `schema_migrations` 行数不少于 manifest 条目数；导入不完整即中止。
4. 执行 `run_migrations`（快照已含全部版本，应全部输出 `Skipping applied migration`），启动 cockpit 并等待 `/api/health`。

回退：如需恢复重装前的数据，用第 1 步生成的备份文件导入即可：

```bash
gzip -dc /opt/ceodashboard/backups/pre-wipe-<时间戳>.sql.gz \
  | docker exec -i ceodashboard-db sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB"'
docker restart ceodashboard-cockpit
```

日常升级仍用 `update.sh`，不要用 `reinstall.sh`。

## 3) 必填环境变量

`.env` 至少包含：

```env
DB_CLIENT=postgres
DB_HOST=db
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your-production-postgres-password
DB_NAME=ceo_dashboard
PORT=5174
COCKPIT_PORT=5174
NODE_ENV=production
AUTH_DEV_AUTO_LOGIN=false
APP_IMAGE_REPO=ceodashboard-cockpit
APP_IMAGE_TAG=aliyun-amd64-YYYYMMDD-HHMMSS

DASHSCOPE_API_KEY=your-dashscope-api-key
DASHSCOPE_MODEL=qwen3.7-max-2026-05-20
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
DASHSCOPE_ENABLE_THINKING=false
```

外部积分 API 可选，但必须成对配置：

```env
COMPUTE_API_BASE_URL=https://pre.zhihuige.cc/csrc
COMPUTE_API_TOKEN=your-compute-api-token
COMPUTE_PLATFORM_BOARD_PATH=/api/v1/customer-management/getPlatformBoard
COMPUTE_CUSTOMER_BOARD_PATH=/api/v1/customer-management/getCustomerBoardList
```

## 4) 生产部署

首次部署：

```bash
tar -xzf ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS.tar.gz
cd ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS
bash install.sh /opt/ceodashboard
```

后续升级：

```bash
docker exec ceodashboard-db sh -c 'pg_dump -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB" --no-owner --no-privileges' > ceo_dashboard-before-update-$(date +%Y%m%d-%H%M%S).sql
tar -xzf ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS.tar.gz
cd ceodashboard-aliyun-amd64-deploy-YYYYMMDD-HHMMSS
bash update.sh /opt/ceodashboard
```

若本次上线要用交付包快照替换服务器现有业务数据，改用 `reinstall.sh`，见 2.3。

`install.sh` 和 `update.sh` 都会：

- 导入包内离线镜像。
- 复制 `docker-compose.yml`、`.env.example`、初始化 SQL、迁移 manifest 和迁移 SQL；部署目录中旧的迁移 SQL 会先清理，避免已移除文件继续执行。
- 如果包内带 `.env`，先备份服务器旧 `.env` 再覆盖。
- 校验 `.env` 必填项，禁止示例密码上线。
- 只启动 PostgreSQL，并等待 `pg_isready` 就绪。
- 停止旧 `cockpit` 容器，确保迁移期间没有本项目应用继续写库。
- 在读取任何历史版本前先执行 `CREATE TABLE IF NOT EXISTS schema_migrations`，兼容没有迁移台账的旧数据卷。
- 严格按 `docker/migrations/manifest.tsv` 执行“基础表 → 完整性 → runtime → 经营维护 → 积分唯一键 → 售前 → account → customer”依赖顺序；已存在的版本跳过，每个文件成功后才写入台账。
- `account` 阶段执行 `20260717_account_system.sql`，建立固定三级角色、账号生命周期字段和管理审计表；现有 `admin` 账号提升为超级管理员，所有存量账号首次登录强制改密。
- `customer` 阶段执行 `20260717_customer_name_matching.sql`，补齐真实客户工作簿导入和全量客户视图依赖的退款流水结构。
- 数据库迁移成功后再启动或切换到新版 `cockpit` 容器。
- 等待 `http://127.0.0.1:${COCKPIT_PORT}/api/health` 最多 120 秒。

PostgreSQL 数据使用 Docker named volume `ceodashboard_db_data`（容器内 `/var/lib/postgresql/data`）持久化；升级不会删除卷。

外部积分 API 定时落库已内置在 `cockpit` 容器中：`server.js` 启动后每天北京时间 06:00 自动同步一次
并检查健康分近 180 天日表是否逐日完整；中间缺日、尾部滞后或历史不足都会逐日自动回拉、幂等替换，补齐失败时 30 分钟后重试一次，
且页面和健康分快照都不会使用不完整窗口。无需配置宿主机 crontab，也不再需要常规人工补天。
未配置 `COMPUTE_API_BASE_URL`/`COMPUTE_API_TOKEN` 时自动跳过。

首次部署后如不想等到次日凌晨，可手动执行一次初始化同步（也可用于跨月开户数补数）：

```bash
docker exec ceodashboard-cockpit npm run sync:compute -- --page-size=500
```

该命令默认写入北京时间报告月首日至 D-1 23:59:59 的完整窗口；每月 1 日自动同步上月完整月。重复执行依赖唯一键 upsert 去重；同一报告日重复执行时，周期汇总表只保留最终快照；客户快照按日期、手机号、客户名和版本等级去重。

## 5) 运维验收

```bash
cd /opt/ceodashboard
docker compose -f docker-compose.yml ps
docker image inspect ceodashboard-cockpit:$(grep '^APP_IMAGE_TAG=' .env | cut -d= -f2) pgvector/pgvector:pg17 --format '{{join .RepoTags ","}} {{.Os}}/{{.Architecture}}'
curl -fsS http://127.0.0.1:5174/api/health
curl -fsS http://127.0.0.1:5174/
docker exec ceodashboard-db sh -c 'psql -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB" -c "SELECT version, applied_at FROM schema_migrations ORDER BY applied_at;" -c "SELECT table_name, column_name, is_identity FROM information_schema.columns WHERE table_schema = current_schema() AND is_identity = '\''YES'\'' ORDER BY table_name;"'
docker exec ceodashboard-db sh -c 'psql -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB" -c "SELECT column_name, is_nullable, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '\''fact_presale_trial'\'' AND column_name IN ('\''account_opened_date'\'', '\''purchased_version_id'\'', '\''actual_deal_amount_yuan'\'');"'
```

业务接口要求登录，不能再用匿名 `curl` 验证。浏览器中分别以超级管理员、管理员和员工登录并检查权限矩阵；首次迁移后先为存量账号完成强制改密。若数据库没有账号，在受控终端内执行：

```bash
docker exec ceodashboard-cockpit npm run seed:user -- admin '请替换为至少8位的临时密码' '超级管理员' super_admin true
```

生产环境无论 `AUTH_DEV_AUTO_LOGIN` 配置为何都不会自动登录，仍应明确设置为 `false`。临时密码只通过安全渠道交付，不写入命令历史、工单或日志。

健康检查返回 `"aiAvailable":true` 代表 `DASHSCOPE_API_KEY` 已被服务端读取。

域名侧由运维反向代理 `bi.freecallai.cn` 到：

```text
http://服务器内网或本机:5174
```

## 6) 失败排查

- `pgvector/pgvector:pg17` 找不到：确认包内存在 `images/pgvector-pgvector-pg17-amd64.tar.gz`，并检查 `install.sh` 镜像导入日志。
- `APP_IMAGE_TAG is required`：检查服务器 `/opt/ceodashboard/.env` 是否来自本次包。
- `aiAvailable:false`：检查 `ENV_KEY_STATUS.txt` 和服务器 `.env` 的 `DASHSCOPE_API_KEY` 是否为 `SET`。
- 健康检查超时：执行 `docker compose -f docker-compose.yml logs --tail 200 cockpit db`。
- 日志提示数据库结构版本落后：回到本次交付包目录执行 `bash update.sh /opt/ceodashboard`；生产镜像内不执行源码迁移命令。
- 业务数据为空：确认首次启动前 `docker/db-init-pg/ceo_dashboard_full.sql` 已在包内，且 PostgreSQL 卷首次初始化时不是旧空卷。
