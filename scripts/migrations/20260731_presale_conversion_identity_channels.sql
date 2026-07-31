-- 更新时间: 2026-07-31
-- 更新内容: 补齐两条六月售前成交与平台账号的稳定客户别名。
--           转化事件读取侧另行优先使用售前明细的显式渠道，避免平台销售代称把已知渠道降为待归属。

WITH aliases(customer_code, alias_name, normalized_name) AS (
  VALUES
    (
      'june-customer-77aca9adb5e31b8164ab7d750f3015bf',
      '广水乐尧纺织有限公司-主账号',
      '广水乐尧纺织有限公司-主账号'
    ),
    (
      'june-customer-2bdb3947640dc36641e614eb048c88b3',
      '杭州市第一人民医院&福客',
      '杭州市第一人民医院&福客'
    )
)
INSERT INTO dim_customer_alias (customer_id, alias_name, normalized_name)
SELECT customer.customer_id, aliases.alias_name, aliases.normalized_name
FROM aliases
JOIN dim_customer customer ON customer.customer_code = aliases.customer_code
ON CONFLICT (normalized_name) DO UPDATE SET
  customer_id = EXCLUDED.customer_id,
  alias_name = EXCLUDED.alias_name;

-- 当前库立即生效；后续平台账号整表重建后，resolveComputeCustomerIds 会从上述别名重新挂接。
UPDATE dim_platform_account AS account
SET customer_id = alias.customer_id
FROM dim_customer_alias AS alias
WHERE account.nick_name = alias.alias_name
  AND account.customer_id IS DISTINCT FROM alias.customer_id;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260731_presale_conversion_identity_channels',
  '补齐六月成交客户别名；售前显式渠道优先于平台销售代称'
)
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description;
