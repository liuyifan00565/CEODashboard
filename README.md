# CEO Dashboard

更新时间: 2026-08-03 CST
更新内容: 积分调度器会自动检查健康分完整连续 180 天日表、补齐缺失日期，并在补齐失败时阻止页面展示错误健康分；本地 Vite 与生产服务使用同一套检查。

更新时间: 2026-07-31 CST
更新内容: 平台同步不再生成试用版、正式版或其它版本的开户日报；生产任务每天北京时间 06:00 保存 D-1 账号等级快照，账号阶段失败时重试一次，保证相邻日转化识别不断档。

更新时间: 2026-07-27 CST
更新内容: 公司月度回款导入改读「福客2026年1-6月业绩」（新增玺承/玺承退款两列），新增 `--months` 按月份导入，替换范围由工作表名改为本次导入的月份。

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17（`pgvector/pgvector:pg17`，向量能力留给后续 RAG 层，当前未使用）；端口改 5432、账号改 postgres、新增 `DB_CLIENT=postgres`，空卷种子改为 `docker/db-init-pg/ceo_dashboard_full.sql`。业务数据回退的恢复源仍是 MySQL 备份，接口暂时返回 501。

更新时间: 2026-07-20 15:50:00 CST
更新内容: 全量数据管理新增基于既有备份的本月业务差异回退；恢复源使用独立只读 MySQL，积分、基础资料、账号和审计不参与回退，也不新增月度快照。

更新时间: 2026-07-20 11:04:00 CST
更新内容: 阿里云交付脚本的迁移阶段与共享 manifest 保持一致，升级会在账号结构之后继续执行客户名称匹配迁移，避免真实客户工作簿功能因 `customer` 阶段未识别而中断。

更新时间: 2026-07-17 11:45:00 CST
更新内容: 首页日级指标、经营时间进度、外部积分查询与定时落库统一采用北京时间 D-1 完整日；月累计截止 D-1，月初自动回落到上月完整月。

更新时间: 2026-07-17 11:00:00 CST
更新内容: 数据库迁移统一由共享 manifest 管理；阿里云旧卷升级先建立迁移台账，再按依赖顺序执行完整性、运行时、经营维护、积分与售前迁移，启动门禁同步强制关键结构版本。

更新时间: 2026-07-17 10:32:43 CST
更新内容: 生产服务内置积分同步定时器（每天北京时间 00:10，含报告月逐日开户数自动回填），阿里云部署后无需宿主机 crontab。

更新时间: 2026-07-16 23:30:00 CST
更新内容: 阿里云交付包补充售前试用生命周期、客户开户、实际购买版本与未知付款空值的幂等迁移。

更新时间: 2026-07-16 11:03:00 CST
更新内容: 新增外部积分 API 定时落库脚本 `npm run sync:compute`，客户快照按日期、手机号、客户名和版本等级去重；阿里云交付包同步包含该 dedup key 迁移。

更新时间: 2026-07-16 12:06:00 CST
更新内容: 外部积分开户数和同步脚本统一使用本月自然月至当前时间口径，今日开户数使用今日至当前时间口径。

更新时间: 2026-07-14 18:55:42 CST
更新内容: 阿里云交付包的完整性迁移同步建立年度回款选源、公司月度分摊、统一退款和有效目标视图；建表迁移先执行，完整性迁移最后执行。

更新时间: 2026-07-14 17:57:00 CST
更新内容: 阿里云安装与升级流程在数据库迁移前停止旧 cockpit，避免迁移期间产生并发写入。

更新时间: 2026-07-14 17:09:11 CST
更新内容: 数据库新增统一毛回款聚合、部门月度覆盖、自增主键和迁移台账；交付脚本改为先迁移数据库再启动新版应用。

更新时间: 2026-07-14 16:30:00 CST
更新内容: 公司月度业绩仅导入 4-6 月明细表，按线上、代理、华南线下、华东线下展示，不读取 Sheet1 或其它渠道列。

更新时间: 2026-07-14 13:18:00 CST
更新内容: 新增自营收入 Excel 服务器导入命令，支持替换演示数据并按真实最新月份展示完整订单下钻。

CEO Dashboard 是经营驾驶舱项目。前端位于 `cockpit/`，生产运行时由 Node 服务同时提供 React 静态页面、真实 PostgreSQL 数据接口、外部积分接口代理和 AI 小人分析接口。

## 本地开发

本地 Docker 联调：

```bash
docker compose up -d --build
```

已有本地数据卷升级后，在应用容器内执行统一迁移命令，再重启服务：

```bash
docker exec ceodashboard-cockpit npm run db:migrate
docker restart ceodashboard-cockpit
```

访问：

```text
http://127.0.0.1:5174
```

更多前端和业务口径说明见 `cockpit/README.md`。

## 导入真实自营收入

本地或服务器容器运行后，将 Excel 复制到应用容器并执行事务导入：

```bash
docker cp "2026年1-4月自营收入明细(1).xlsx" ceodashboard-cockpit:/tmp/self-operated-revenue.xlsx
docker exec ceodashboard-cockpit node server/importSelfOperatedRevenue.js /tmp/self-operated-revenue.xlsx --replace-demo-data
docker restart ceodashboard-cockpit
```

`--replace-demo-data` 会清空现有演示事实、目标和成本数据，再导入真实收入明细；不带该参数时只替换 `fact_revenue_order`。导入会保留来源工作表和行号，缺少日期的原始行也会入库，但不进入按日期统计的 KPI。

公司级月度汇总另行导入，避免与上述订单明细重复累计：

```bash
docker cp "福客2026业绩(2026.01-06).xlsx" ceodashboard-cockpit:/tmp/company-revenue.xlsx
docker exec ceodashboard-cockpit node server/importCompanyRevenue.js /tmp/company-revenue.xlsx
docker restart ceodashboard-cockpit
```

`--months=2026-01,2026-02,2026-03` 只导入指定月份，工作簿里其它月份在库中原样保留；导入按本次覆盖到的月份替换，不再整表按工作表名清空。

公司月度事实优先驱动 KPI、趋势和渠道结构；订单表继续驱动人员级下钻。导入只读取 `福客2026年1-6月业绩`：`直营` 映射为线上，`代理` 映射为代理，`其中线下：华南/华东` 分别映射为华南线下/华东线下，`南棠渠道` 并入代理；`玺承` 和 `特殊渠道` 落为结构行（每月只允许一条，同月并存直接报错），`玺承退款` 计入月度总退款以对齐「实际营收」；不读取线下父级合计、代理细分或目标。

## 同步外部积分数据

配置好 `cockpit/.env.local` 中的 `COMPUTE_API_BASE_URL`、`COMPUTE_API_TOKEN` 和数据库连接后，在 `cockpit/` 目录执行：

```bash
npm run db:migrate
npm run sync:compute -- --page-size=500
```

脚本默认同步北京时间报告月首日至 D-1 23:59:59 的完整窗口；每月 1 日自动回落到上月完整月。重复执行同一窗口会通过唯一键 upsert 覆盖，不会重复造数；同一报告日再次执行时，周期汇总表只保留最终快照。客户快照按 `snapshot_date + phone + nick_name + level` 去重，缺失版本等级按 0 落库。

生产环境（`node server.js`，含阿里云容器部署）和本地 Vite 开发服务无需手动定时：服务启动后每天北京时间 06:00 自动执行同步。
平台账号同步不写开户日报；它每晚保存 D-1 账号等级快照并与前一快照比较，用于识别试用转正式。任务同时检查
`fact_platform_account_daily` 的健康分近 180 天窗口是否逐日完整；发现缺口会逐日调用上游接口并幂等补齐，补齐失败则按既有策略 30 分钟后重试一次。页面与健康分快照都会拒绝使用不完整窗口，服务器不会降级为只按 30 天历史计算。

## 阿里云镜像交付

运维需要阿里云 AMD64 离线部署包时，确认打包机已安装 Docker buildx 和 Node.js 20+，再在项目根目录执行：

```bash
bash scripts/package_aliyun_amd64.sh
```

脚本默认读取并校验 `cockpit/.env.local`，生成包含生产 `.env`、应用镜像、`pgvector/pgvector:pg17` 离线镜像、`install.sh`、`update.sh`、`ENV_KEY_STATUS.txt`、`VERSION.txt`、迁移 manifest、数据库迁移脚本，以及可选的隔离备份恢复源编排和准备脚本的完整交付包。共享 manifest 同时驱动 `npm run db:migrate`、schema 启动门禁和交付包文件清单，固定顺序为基础表 → 数据库完整性 → 登录/订单运行时结构 → 经营维护结构健康修复 → 积分唯一键 → 售前生命周期与客户字段 → 三级账号体系 → 客户名称匹配。迁移到 Postgres 后，库结构以 `scripts/postgres/baseline.sql` 为基线并沿用原 `schema_migrations` 台账，`scripts/migrations/*.sql` 属于 MySQL 时期的历史脚本，因此 `npm run db:migrate` 在已迁移库上不会有实际动作。安装/升级不会自动启动恢复源；业务数据回退当前不可用——恢复源仍是打包的 MySQL 备份，而目标库已是 Postgres，预览/执行接口返回 501 `ROLLBACK_NOT_SUPPORTED_ON_POSTGRES`，详见 [`doc/business-data-rollback.md`](doc/business-data-rollback.md)。

如需复用已有交付包里的运行时配置：

```bash
bash scripts/package_aliyun_amd64.sh --env-file deploy_artifacts/ceodashboard-aliyun-amd64-20260710-162023/.env
```

真实 `DASHSCOPE_API_KEY`、`COMPUTE_API_TOKEN`、数据库密码只放运行时 `.env`，不要写入源码或提交到 Git。

完整部署说明见 `DEPLOY_ALIYUN_AMD64.md`。
