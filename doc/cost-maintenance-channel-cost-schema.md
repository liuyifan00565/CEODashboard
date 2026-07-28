更新时间: 2026-07-21 CST
更新内容: 增加交付部人力维护并纳入公司总成本；页面将退款口径明确为收入调整，销售人力继续由渠道汇总只读。

# 成本维护：按渠道拆分运营成本与人力成本

## 业务口径

- 成本维护的最小粒度是“月份 + 渠道”。例如华东线下的运营成本和人力成本都属于华东线下，不与其他渠道共用。
- 每个渠道月份同时维护 `运营成本`、`人力成本`，两项均可填写，允许明确填写为 `0`。
- 销售部人力成本 = 四个渠道人力成本之和，只读自动汇总，不再单独填写。
- 市场部人力成本独立填写，不分摊到四个渠道。
- 交付部人力成本独立填写，不分摊到四个销售渠道。
- 渠道总成本 = 运营成本 + 人力成本。
- 毛回款来自 `v_revenue_gross_canonical`，退款来自 `v_revenue_refund_canonical`；净实际回款 = 毛回款 - 退款。退款可以大于当月毛回款，此时净实际回款允许为负数。
- 退款不是运营成本，也不是人力成本，不进入 `totalCost`；运营成本和人力成本只参与成本与费比。
- 渠道费比 = 渠道总成本 / (净实际回款 ÷ 1.06)，即分母为不含税净回款。净回款为 0 时费比记为 0，页面显示 —。ROI 已全面下线，接口不再返回 `roi`。
- 公司总人力成本 = 销售部人力成本 + 市场部人力成本 + 交付部人力成本。
- 公司总成本 = 四个渠道运营成本 + 销售部人力成本 + 市场部人力成本 + 交付部人力成本。
- 季度、年度数据由对应月份聚合，不单独写库。

## 数据库设计

渠道月成本统一存储在 `biz_channel_cost_monthly`：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `cost_id` | `BIGINT` | 自增主键 |
| `year_month` | `CHAR(7)` | 月份，格式 `YYYY-MM` |
| `channel_id` | `BIGINT` | 渠道 ID |
| `operations_amount_yuan` | `DECIMAL(18,2)` | 该渠道运营成本，单位元 |
| `labor_amount_yuan` | `DECIMAL(18,2) NULL` | 该渠道人力成本，单位元；`NULL` 表示尚未迁移/配置 |
| `refund_amount_yuan` | `DECIMAL(18,2) NULL` | 人工退款覆盖，单位元；`NULL` 表示未维护并回退收入事实，`0` 表示明确覆盖为零 |

`refund_amount_yuan` 与成本字段共用“月份 + 渠道”维护粒度，但统计语义独立：它只从毛回款中扣减，不能并入运营成本、人力成本或公司总成本。读取时以 `v_revenue_refund_canonical` 为统一入口，视图的 `source_kind` 用于标识维护数据或真实业务数据来源。

唯一约束为 `uq_channel_cost_month (year_month, channel_id)`，保证一个渠道一个月份只有一行。保存运营成本或人力成本时均原子更新同一行，避免两类成本相互覆盖或产生重复记录。

市场部和交付部月人力成本存储在 `biz_labor_cost_monthly`：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `labor_cost_id` | `BIGINT` | 自增主键 |
| `year_month` | `CHAR(7)` | 月份，格式 `YYYY-MM` |
| `cost_type` | `VARCHAR` | 可维护值为 `marketing`、`delivery`；历史兼容值为 `sales` |
| `amount_yuan` | `DECIMAL(18,2)` | 市场部人力成本，单位元 |

唯一约束为 `(year_month, cost_type)`。销售部人力不再向该表写入 `sales` 行；历史 `sales` 行保留为迁移过渡期兜底，直到对应月份全部启用渠道都已配置 `labor_amount_yuan`。`marketing` 和 `delivery` 始终分别计入公司人力和总成本，不参与销售渠道费比分摊。

成本迁移由 `cockpit` 目录下的 `npm run db:migrate` 按序调用 `scripts/migrate_cost_components.sql`，可重复执行。脚本会：

1. 将旧 `investment_amount_yuan` 回填到 `operations_amount_yuan`。
2. 新增可空的 `labor_amount_yuan`，不对旧的全局人力成本做不可靠的渠道分摊。
3. 合并历史重复的渠道月份记录后建立唯一键。
4. 补齐成本表自增主键。

数据库完整性迁移 `scripts/migrate_database_integrity.sql` 会把退款字段统一为 `DECIMAL(18,2)`，并建立 `v_revenue_gross_canonical` 与 `v_revenue_refund_canonical`。成本维护读取毛回款时只使用前者；读取成本与退款时，以“月份 + 渠道”的全键集合并 `biz_channel_cost_monthly` 和后者。因此即使某月某渠道没有成本行，对应退款仍会返回；此时 `labor_amount_yuan` 保持 `NULL`，仍表示人力成本未配置。

如果测试版曾创建过 `NOT NULL DEFAULT 0` 的人力字段，迁移会先改为可空，并把其中无法区分“未配置”的零值恢复为 `NULL`；迁移完成后，用户在新页面明确保存的 `0` 仍作为已配置零值保留。

## 旧数据兼容

旧表 `biz_labor_cost_monthly` 中的 `marketing` 行仍作为市场部人力的正式数据来源，新增 `delivery` 行作为交付部人力的正式来源，成本维护页都可以读取和保存；历史 `sales` 行只用于迁移前月份的兼容兜底，不再由页面新增或更新。旧总额不会平均分摊给华东线下或其他渠道。

看板兼容规则：

1. 当某个月任一启用渠道的 `labor_amount_yuan` 仍为 `NULL` 或缺少成本行时，销售部人力使用旧表 `sales`，保证逐渠道迁移期间不发生断崖式下降。
2. 只有该月全部启用渠道都已配置 `labor_amount_yuan`（明确 `0` 也算已配置）后，销售部人力才改用渠道月表汇总；市场部和交付部始终分别读取独立的 `marketing`、`delivery` 行。
3. 渠道费比只使用该渠道的运营成本和人力成本，不把市场部人力强行分摊到渠道。

## 接口与页面

- `GET /api/maintenance/data?page=cost-maintenance&year=YYYY` 返回各渠道的月度 `operations`、`labor`、`totalCost`、毛回款兼容字段 `actual`、收入调整字段 `refund`、`netRecovered` 和 `roi`，并额外返回 `laborRows`：销售部只读汇总行、市场部和交付部独立维护行。
- `POST /api/maintenance/save` 的渠道成本记录同时包含 `operations_amount_wan`、`labor_amount_wan` 和 `refund_amount_wan`；`laborRows` 只接受 `cost_type=marketing` 或 `cost_type=delivery`，拒绝页面覆盖只读的销售汇总。
- 页面在每个渠道月份单元格内分别显示“运营”和“人力”输入框；华东线下与其他渠道使用相同规则。
- 页面在渠道成本矩阵下方显示部门人力矩阵：销售部随四个渠道输入自动汇总，市场部和交付部月份可独立填写。
- 如果旧月份的人力成本尚未配置，用户只修改运营成本或退款时，保存仍保留人力字段为 `NULL`；只有实际编辑人力输入框（包括明确填 `0`）才会将其标记为已配置。
- 如果退款来自公司月度或订单事实，用户只修改运营/人力成本时仍保存 `refund_amount_yuan=NULL`，不会把事实退款固化成人工覆盖；只有实际编辑退款输入框才写入人工值。
- 公司月度收入和自营订单导入只更新各自事实表中的退款，不再写入或覆盖 `biz_channel_cost_monthly.refund_amount_yuan`。
- 保存或导入发生事务回滚时返回 500；全部行被跳过、整次零写入时返回 422。前端仅在 2xx 且确有写入时清空草稿并展示成功。
- 成本页或渠道页删除渠道/来源前会检查经营事实引用；存在引用时拒绝删除，来源外键同时使用 `ON DELETE RESTRICT` 保留历史归因。
更新时间: 2026-07-14 18:32:40 CST
更新内容: 停用或无法归属到当前启用渠道的历史回款、退款和成本仍进入“全部渠道”总计，但不生成可编辑明细行。
