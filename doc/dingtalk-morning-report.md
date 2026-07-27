<!-- Update time: 2026-07-27 CST | Update content: 新增钉钉经营早报——08:30 定时推送经营简报/异常项/在险客户,记录数据口径、异常规则、配置与降级行为。 -->

# 钉钉经营早报推送

每天北京时间 08:30,服务端把「经营简报 + 异常项 + 在险客户」以 markdown 消息推送到钉钉群自定义机器人,让驾驶舱主动找 CEO,而不是等人打开页面。

## 数据口径(与驾驶舱页面同源)

早报不引入任何新口径,三段内容全部复用页面已有逻辑:

| 段落 | 数据来源 | 复用逻辑 |
|---|---|---|
| 一、经营简报 | `buildDashboardSnapshot`(本地 MySQL,D-1 截止) | `src/lib/businessBrief.js` 的 `buildBusinessBrief`,输入 `kpi / kpiDerived / channels / versions`,与页面 AI 小助手的本地简报逐字一致 |
| 二、异常项 | 同上 + 算力快照日期 | 只复用既有规则,不新造阈值(见下) |
| 三、在险客户 | `loadComputeDbCustomerPage` 全量分页(最新 `fact_compute_customer_snapshot`) | `src/lib/computeRisk.js` 的 `buildCustomerRiskProfile`(自算力页下沉的共享模块),免费版/个人版/试用版不纳入判断 |

### 异常项规则(全部为既有口径)

1. **完成率落后时间进度**:`operatingOverviewMetrics.monthPaceDelta < 0` 时输出完成率与落后百分点(首页经营总览同款指标)。
2. **渠道 ROI 告警**:`channelRoi` 中 `warn = roi > 0 && roi < 2` 的渠道(与渠道 ROI 卡标红口径一致)。
3. **算力快照新鲜度**:`fact_compute_customer_snapshot` 最新日期早于北京时间 D-2 时提示未更新(与 `/api/compute-data` 的 503 底线一致);完全无快照时提示尚未落库。

无异常时该段输出「无」。

### 在险客户段

- 汇总:低余额 / 零用量 / 低用量家数 + 纳入判断总家数。
- 明细:仅列低余额 TOP3(余额升序),附账号类型、余额(万点)与建议动作;更多明细引导回驾驶舱查看,避免完整客户名单进入群聊。

## 配置

| 环境变量 | 必填 | 说明 |
|---|---|---|
| `DINGTALK_WEBHOOK_URL` | 是 | 钉钉群自定义机器人的 webhook 地址;未配置时定时器直接跳过(开发/预览环境天然不推送) |
| `DINGTALK_WEBHOOK_SECRET` | 否 | 机器人安全设置选「加签」时的 secret;配置后请求 URL 追加 `timestamp` + HMAC-SHA256 `sign`。选「自定义关键词」模式(消息含「经营早报」即可)则留空 |

机器人安全设置不建议用 IP 白名单——服务器出口 IP 变化会导致推送中断。

## 运行与验证

- 定时:`server.js` 启动时挂载 `startMorningReportScheduler()`(`server/morningReport.js`),每天北京时间 08:30 运行;失败 30 分钟后重试一次,再失败等待次日。定时器 `unref`,不阻止进程退出;Vite dev 中间件模式不启动定时器。
- 手动触发:`npm run report:morning`(读取 `.env.local`/环境变量),配置好 webhook 后可立即实测一条。
- 健康检查:`/api/health` 返回 `morningReportConfigured` 表示生产环境变量是否已生效。

## 降级行为

- 经营快照读取失败:整次推送失败,进入 30 分钟重试。
- 算力客户读取失败或无快照:早报仍发送,简报与经营异常照常,在险客户段降级为「算力客户数据缺失」;快照过期会在异常项中明示日期。
- 消息里始终带「数据截止 YYYY-MM-DD(经营口径 D-1)」,避免旧数据被当成当日数据。
