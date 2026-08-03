# 新同事环境搭建说明

更新时间: 2026-07-22 CST
更新内容: 数据库由 MySQL 8.4 迁移到 PostgreSQL 17（`pgvector/pgvector:pg17`），端口改 5432、账号改 postgres，空卷种子改为 `docker/db-init-pg/ceo_dashboard_full.sql`。

更新时间: 2026-07-17 22:10:00 CST
更新内容: 同步三级账号权限、首次强制改密、数据库迁移和 5174 端口；移除已失效的旧功能分支与种子 SQL 提示。

本文档面向**新加入项目的同事**，目标是让你在 20 分钟内把 CEO 经营驾驶舱在本机跑起来，且环境与线上阿里云一致。

## 你要做的 5 步

### 1. 拉取代码

```bash
git clone https://github.com/ttoswar/CEODashboard.git CEODashboard
cd CEODashboard
git checkout main
git pull --ff-only
```

日常开发请从最新 `main` 创建自己的功能分支；不要继续使用已合并的旧功能分支。

拉取后**必须执行一次**钩子安装，启用种子文件业务数据门禁：

```bash
bash scripts/githooks/install.sh
```

`core.hooksPath` 是本地配置、不随仓库分发，所以每个克隆都要装一次。它拦截把真实客户、手机号、回款和口令散列提交进 `docker/db-init*/` 种子 SQL 的操作——这类内容一旦进入 Git 历史就无法通过删文件消除。口径见 [`doc/database-integrity-schema.md`](doc/database-integrity-schema.md) 的「种子文件内容边界」。

### 2. 安装 Docker Desktop

下载安装 [Docker Desktop](https://www.docker.com/products/docker-desktop/)（Windows/Mac 均可）。安装完启动它，等右下角/托盘图标变为运行状态。

> 这是一次性操作，以后不用重复装。

### 3. 启动项目

任选其一：

- **桌面脚本**（如果桌面上有 `start-ceo.bat`）：双击即可，会自动起 Docker + 项目 + 开浏览器。
- **命令行**：

```bash
docker compose up -d --build
docker compose exec cockpit npm run db:migrate
```

首次启动会拉 PostgreSQL 17（`pgvector/pgvector:pg17`）和 Node 20 镜像、安装 npm 依赖、自动初始化 `ceo_dashboard` 库结构，约 3~5 分钟。后续启动只需几秒。

`docker/db-init-pg/ceo_dashboard_full.sql` 已随仓库维护，空数据卷首次启动会自动初始化。该种子只含表结构、迁移台账与参照维度（角色、渠道、客户来源、产品版本、部门），**不含任何业务数据**：新装起来后看板是空的，业务数据需通过 Excel 导入或同步任务写入。已有数据卷必须执行上面的迁移命令。迁移后若数据库没有账号，可创建首个超级管理员：

```bash
docker compose exec cockpit npm run seed:user -- admin '请替换为至少8位的临时密码' '超级管理员' super_admin true
```

完成后打开浏览器：**http://127.0.0.1:5174**。首次登录会要求修改临时密码。

### 4. 配置通义 API Key（AI 分析功能）

AI 分析、悬浮气泡接口依赖通义千问 API Key，**密钥不入 git 仓库**，请向前端负责人索取，填入：

```
cockpit/.env.local
```

字段（参考 `cockpit/.env.example`）：

```bash
DASHSCOPE_API_KEY=sk-xxxx
DASHSCOPE_MODEL=qwen3.7-max-2026-05-20
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
DASHSCOPE_ENABLE_THINKING=false
AUTH_DEV_AUTO_LOGIN=false
```

生产环境始终关闭自动登录。只有非生产环境显式设置 `AUTH_DEV_AUTO_LOGIN=true` 才会启用开发自动登录。

> 数据库连接（`DB_*`）**不用你配**——`docker-compose.yml` 已写好，容器内自动指向数据库服务。`cockpit/.env.local` 里如果 `DB_HOST` 是 `127.0.0.1`，在 Docker 环境下会被 compose 的 `DB_HOST=db` 覆盖，无需改动。

### 5. 验证

```bash
curl http://127.0.0.1:5174/api/health
```

返回 JSON 且健康状态正常即表示服务已启动。`/api/dashboard-data` 等业务接口现在必须登录，请在浏览器登录后验证经营、积分和交付页面。

## 日常开发

```bash
docker compose up -d      # 起服务（已起着不用重复）
# 改 cockpit/src 下代码 → 浏览器自动热更新（HMR）
docker compose down       # 停服务（数据保留在卷里，下次还在）
docker compose down -v    # 彻底重置数据库数据
```

- 前端代码：`cockpit/src/`
- 后端接口：`cockpit/server/`（`dashboardData.js` 数据聚合、`dashscope.js` AI 分析）
- 改后端代码后需 `docker compose restart cockpit` 才生效（Vite dev 不自动重载 server 模块）。

## 不用 Docker 的备选方式

如果因故不能用 Docker，可走裸 npm 方式（需自备 PostgreSQL 17 并手动导入数据，参考 `cockpit/README.md`）：

```bash
cd cockpit
npm install
npm run dev
```

> 不推荐。环境与线上不一致，且要自己装 PostgreSQL + 导数据 + 配连接，耗时较长。

## 常见问题

| 现象 | 处理 |
|---|---|
| `docker compose up` 报连不上 Docker | 先确认 Docker Desktop 已启动且托盘图标为运行状态 |
| `/api/dashboard-data` 报错 | `docker compose logs db` 看数据库是否 healthy；首次启动未导完数据时稍等 |
| AI 分析接口 500 | 检查 `cockpit/.env.local` 的 `DASHSCOPE_API_KEY` 是否填了正确值 |
| 端口 5174/5432 被占 | 改 `docker-compose.yml` 的端口映射，或停掉占用程序 |
| 登录后要求改密 | 存量账号和临时密码账号的正常安全门禁；按页面提示先修改密码 |

## 说明

- 本文档面向**本地开发联调**（Docker + Vite dev）。生产部署到阿里云见 `DEPLOY_ALIYUN_AMD64.md`。
- 账号、工作簿导入与清空操作见 `doc/account-system-data-governance.md`；真实密码和生产密钥不得提交到仓库。
