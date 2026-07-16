-- 更新时间: 2026-07-16 23:30:00 CST
-- 更新内容: 本地售前试用种子补充开户日期，并仅为已成交验收记录写入实际购买版本，保持意向与购买字段语义分离。

DROP TEMPORARY TABLE IF EXISTS tmp_presale_trial_seed;
CREATE TEMPORARY TABLE tmp_presale_trial_seed (
  trial_code VARCHAR(64) NOT NULL,
  customer_code VARCHAR(64) NOT NULL,
  customer_name VARCHAR(255) NOT NULL,
  channel_key VARCHAR(50) NOT NULL,
  owner_staff_code VARCHAR(50) NULL,
  version_key VARCHAR(50) NULL,
  trial_start_date DATE NOT NULL,
  base_expiry_date DATE NOT NULL,
  first_login_at DATETIME NULL,
  initialization_completed_at DATETIME NULL,
  product_sync_completed_at DATETIME NULL,
  script_supplement_completed_at DATETIME NULL,
  trial_completed_at DATETIME NULL,
  deal_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  lost_at DATETIME NULL,
  actual_deal_amount_yuan DECIMAL(18,2) NOT NULL,
  status VARCHAR(20) NOT NULL,
  PRIMARY KEY (trial_code)
);

INSERT INTO tmp_presale_trial_seed VALUES
  ('SEED-PT-001', 'SEED-C-001', '华东历史延续客户A', 'east', 'DEL-2101', 'qihang', '2026-02-10', '2026-07-28', '2026-02-11 09:00:00', '2026-02-11 14:00:00', '2026-02-12 10:00:00', '2026-02-12 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-002', 'SEED-C-002', '华南历史延续客户A', 'south', 'DEL-2102', 'zhuoyue', '2026-03-05', '2026-08-05', '2026-03-06 09:00:00', '2026-03-06 14:00:00', '2026-03-07 10:00:00', '2026-03-07 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-003', 'SEED-C-003', '线上历史临期客户', 'online', 'DEL-2103', 'zhizun', '2026-04-12', '2026-07-18', '2026-04-13 09:00:00', '2026-04-13 14:00:00', '2026-04-14 10:00:00', '2026-04-14 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-004', 'SEED-C-004', '代理历史今日到期客户', 'agent', 'DEL-2104', 'qihang', '2026-05-01', '2026-07-16', '2026-05-02 09:00:00', '2026-05-02 14:00:00', '2026-05-03 10:00:00', '2026-05-03 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-005', 'SEED-C-005', '华东已延期客户', 'east', 'DEL-2101', 'qihang', '2026-06-02', '2026-07-13', '2026-06-03 09:00:00', '2026-06-03 14:00:00', '2026-06-04 10:00:00', '2026-06-04 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-006', 'SEED-C-006', '华东转交客户', 'east', 'DEL-2105', 'zhuoyue', '2026-06-05', '2026-07-25', '2026-06-06 09:00:00', '2026-06-06 14:00:00', '2026-06-07 10:00:00', '2026-06-07 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-007', 'SEED-C-007', '华南定制意向客户', 'south', 'DEL-2102', 'custom', '2026-06-06', '2026-07-30', '2026-06-07 09:00:00', '2026-06-07 14:00:00', '2026-06-08 10:00:00', '2026-06-08 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-008', 'SEED-C-008', '线上八月到期客户', 'online', 'DEL-2103', 'zhuoyue', '2026-06-09', '2026-08-08', '2026-06-10 09:00:00', '2026-06-10 14:00:00', '2026-06-11 10:00:00', '2026-06-11 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-009', 'SEED-C-009', '代理超期客户', 'agent', 'DEL-2104', 'qihang', '2026-06-10', '2026-07-15', '2026-06-11 09:00:00', '2026-06-11 14:00:00', '2026-06-12 10:00:00', '2026-06-12 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-010', 'SEED-C-010', '华东超期客户', 'east', 'DEL-2101', 'zhizun', '2026-06-12', '2026-07-14', '2026-06-13 09:00:00', '2026-06-13 14:00:00', '2026-06-14 10:00:00', '2026-06-14 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-011', 'SEED-C-011', '华南临期客户', 'south', 'DEL-2102', 'qihang', '2026-06-14', '2026-07-20', '2026-06-15 09:00:00', '2026-06-15 14:00:00', '2026-06-16 10:00:00', '2026-06-16 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-012', 'SEED-C-012', '线上未选版本客户', 'online', 'DEL-2103', NULL, '2026-06-15', '2026-08-15', '2026-06-16 09:00:00', '2026-06-16 14:00:00', '2026-06-17 10:00:00', '2026-06-17 16:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-013', 'SEED-C-013', '华东待配置客户', 'east', 'DEL-2101', 'qihang', '2026-07-01', '2026-08-01', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-014', 'SEED-C-014', '华南配置中客户', 'south', 'DEL-2102', 'zhuoyue', '2026-07-02', '2026-08-02', '2026-07-02 10:00:00', '2026-07-03 10:00:00', NULL, NULL, NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-015', 'SEED-C-015', '线上配置中预计客户', 'online', 'DEL-2103', 'zhuoyue', '2026-07-03', '2026-07-22', '2026-07-03 10:00:00', '2026-07-04 10:00:00', '2026-07-05 10:00:00', NULL, NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-016', 'SEED-C-016', '代理试用中临期客户', 'agent', 'DEL-2104', 'qihang', '2026-07-04', '2026-07-19', '2026-07-04 10:00:00', '2026-07-05 10:00:00', '2026-07-06 10:00:00', '2026-07-07 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-017', 'SEED-C-017', '华东试用中超期客户', 'east', 'DEL-2105', 'zhuoyue', '2026-07-05', '2026-07-12', '2026-07-05 10:00:00', '2026-07-06 10:00:00', '2026-07-07 10:00:00', '2026-07-08 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-018', 'SEED-C-018', '华南本月预计客户', 'south', 'DEL-2102', 'qihang', '2026-07-06', '2026-07-31', '2026-07-06 10:00:00', '2026-07-07 10:00:00', '2026-07-08 10:00:00', '2026-07-09 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-019', 'SEED-C-019', '线上待分配人员客户', 'online', NULL, 'zhizun', '2026-07-07', '2026-08-07', '2026-07-07 10:00:00', '2026-07-08 10:00:00', '2026-07-09 10:00:00', '2026-07-10 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-020', 'SEED-C-020', '代理稳定试用客户', 'agent', 'DEL-2104', 'zhuoyue', '2026-07-08', '2026-08-08', '2026-07-08 10:00:00', '2026-07-09 10:00:00', '2026-07-10 10:00:00', '2026-07-11 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-021', 'SEED-C-021', '华东定制预计客户', 'east', 'DEL-2105', 'custom', '2026-07-09', '2026-07-27', '2026-07-09 10:00:00', '2026-07-10 10:00:00', '2026-07-11 10:00:00', '2026-07-12 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-022', 'SEED-C-022', '华南待登录客户', 'south', 'DEL-2102', 'qihang', '2026-07-10', '2026-08-10', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-023', 'SEED-C-023', '线上临期客户', 'online', 'DEL-2103', 'zhuoyue', '2026-07-11', '2026-07-17', '2026-07-11 10:00:00', '2026-07-12 10:00:00', '2026-07-13 10:00:00', '2026-07-14 10:00:00', NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-024', 'SEED-C-024', '代理配置中客户', 'agent', 'DEL-2104', 'qihang', '2026-07-12', '2026-08-12', '2026-07-12 10:00:00', '2026-07-13 10:00:00', NULL, NULL, NULL, NULL, NULL, NULL, 0, 'active'),
  ('SEED-PT-025', 'SEED-C-025', '华东七月成交客户A', 'east', 'DEL-2101', 'qihang', '2026-06-20', '2026-07-08', '2026-06-21 09:00:00', '2026-06-21 14:00:00', '2026-06-22 10:00:00', '2026-06-22 16:00:00', '2026-07-08 11:00:00', '2026-07-10 15:00:00', NULL, NULL, 15456, 'won'),
  ('SEED-PT-026', 'SEED-C-026', '华南七月成交客户A', 'south', 'DEL-2102', 'zhuoyue', '2026-06-22', '2026-07-09', '2026-06-23 09:00:00', '2026-06-23 14:00:00', '2026-06-24 10:00:00', '2026-06-24 16:00:00', '2026-07-09 11:00:00', '2026-07-12 15:00:00', NULL, NULL, 36616, 'won'),
  ('SEED-PT-027', 'SEED-C-027', '线上七月成交客户A', 'online', 'DEL-2103', 'zhizun', '2026-07-01', '2026-07-10', '2026-07-02 09:00:00', '2026-07-02 14:00:00', '2026-07-03 10:00:00', '2026-07-03 16:00:00', '2026-07-10 11:00:00', '2026-07-14 15:00:00', NULL, NULL, 91816, 'won'),
  ('SEED-PT-028', 'SEED-C-028', '代理七月成交客户A', 'agent', 'DEL-2104', 'custom', '2026-06-25', '2026-07-11', '2026-06-26 09:00:00', '2026-06-26 14:00:00', '2026-06-27 10:00:00', '2026-06-27 16:00:00', '2026-07-11 11:00:00', '2026-07-15 15:00:00', NULL, NULL, 172960, 'won'),
  ('SEED-PT-029', 'SEED-C-029', '华东七月成交客户B', 'east', 'DEL-2105', 'zhuoyue', '2026-06-29', '2026-07-12', '2026-06-30 09:00:00', '2026-06-30 14:00:00', '2026-07-01 10:00:00', '2026-07-01 16:00:00', '2026-07-12 11:00:00', '2026-07-16 15:00:00', NULL, NULL, 36616, 'won'),
  ('SEED-PT-030', 'SEED-C-030', '线上已完成待成交客户', 'online', 'DEL-2103', 'qihang', '2026-06-30', '2026-07-13', '2026-07-01 09:00:00', '2026-07-01 14:00:00', '2026-07-02 10:00:00', '2026-07-02 16:00:00', '2026-07-13 11:00:00', NULL, NULL, NULL, 0, 'completed'),
  ('SEED-PT-031', 'SEED-C-031', '华南已完成待成交客户', 'south', 'DEL-2102', 'zhuoyue', '2026-07-05', '2026-07-14', '2026-07-06 09:00:00', '2026-07-06 14:00:00', '2026-07-07 10:00:00', '2026-07-07 16:00:00', '2026-07-14 11:00:00', NULL, NULL, NULL, 0, 'completed'),
  ('SEED-PT-032', 'SEED-C-032', '代理七月流失客户', 'agent', 'DEL-2104', 'qihang', '2026-07-06', '2026-08-06', '2026-07-07 09:00:00', '2026-07-07 14:00:00', NULL, NULL, NULL, NULL, NULL, '2026-07-12 11:00:00', 0, 'lost'),
  ('SEED-PT-033', 'SEED-C-033', '华东六月成交客户A', 'east', 'DEL-2101', 'qihang', '2026-05-20', '2026-06-07', '2026-05-21 09:00:00', '2026-05-21 14:00:00', '2026-05-22 10:00:00', '2026-05-22 16:00:00', '2026-06-07 11:00:00', '2026-06-10 15:00:00', NULL, NULL, 15456, 'won'),
  ('SEED-PT-034', 'SEED-C-034', '华南六月成交客户A', 'south', 'DEL-2102', 'zhuoyue', '2026-05-22', '2026-06-08', '2026-05-23 09:00:00', '2026-05-23 14:00:00', '2026-05-24 10:00:00', '2026-05-24 16:00:00', '2026-06-08 11:00:00', '2026-06-12 15:00:00', NULL, NULL, 36616, 'won'),
  ('SEED-PT-035', 'SEED-C-035', '线上六月成交客户A', 'online', 'DEL-2103', 'qihang', '2026-06-01', '2026-06-10', '2026-06-02 09:00:00', '2026-06-02 14:00:00', '2026-06-03 10:00:00', '2026-06-03 16:00:00', '2026-06-10 11:00:00', '2026-06-14 15:00:00', NULL, NULL, 15456, 'won'),
  ('SEED-PT-036', 'SEED-C-036', '代理六月成交客户A', 'agent', 'DEL-2104', 'custom', '2026-05-25', '2026-06-11', '2026-05-26 09:00:00', '2026-05-26 14:00:00', '2026-05-27 10:00:00', '2026-05-27 16:00:00', '2026-06-11 11:00:00', '2026-06-15 15:00:00', NULL, NULL, 172960, 'won'),
  ('SEED-PT-037', 'SEED-C-037', '华东六月晚成交客户', 'east', 'DEL-2105', 'zhuoyue', '2026-05-28', '2026-06-16', '2026-05-29 09:00:00', '2026-05-29 14:00:00', '2026-05-30 10:00:00', '2026-05-30 16:00:00', '2026-06-16 11:00:00', '2026-06-18 15:00:00', NULL, NULL, 36616, 'won'),
  ('SEED-PT-038', 'SEED-C-038', '华南六月完成未成交客户', 'south', 'DEL-2102', 'qihang', '2026-06-02', '2026-06-15', '2026-06-03 09:00:00', '2026-06-03 14:00:00', '2026-06-04 10:00:00', '2026-06-04 16:00:00', '2026-06-15 11:00:00', NULL, NULL, NULL, 0, 'completed'),
  ('SEED-PT-039', 'SEED-C-039', '线上六月流失客户', 'online', 'DEL-2103', 'qihang', '2026-06-03', '2026-06-20', '2026-06-04 09:00:00', '2026-06-04 14:00:00', NULL, NULL, NULL, NULL, NULL, '2026-06-12 11:00:00', 0, 'lost'),
  ('SEED-PT-040', 'SEED-C-040', '代理六月临期后流失客户', 'agent', 'DEL-2104', 'zhuoyue', '2026-05-15', '2026-06-18', '2026-05-16 09:00:00', '2026-05-16 14:00:00', '2026-05-17 10:00:00', '2026-05-17 16:00:00', NULL, NULL, NULL, '2026-07-01 11:00:00', 0, 'lost'),
  ('SEED-PT-041', 'SEED-C-041', '华东六月预计后流失客户', 'east', 'DEL-2101', 'qihang', '2026-05-28', '2026-06-21', '2026-05-29 09:00:00', '2026-05-29 14:00:00', '2026-05-30 10:00:00', '2026-05-30 16:00:00', NULL, NULL, NULL, '2026-06-25 11:00:00', 0, 'lost'),
  ('SEED-PT-042', 'SEED-C-042', '华南六月预计后流失客户', 'south', 'DEL-2102', 'zhuoyue', '2026-06-02', '2026-06-26', '2026-06-03 09:00:00', '2026-06-03 14:00:00', '2026-06-04 10:00:00', '2026-06-04 16:00:00', NULL, NULL, NULL, '2026-06-28 11:00:00', 0, 'lost'),
  ('SEED-PT-043', 'SEED-C-043', '线上六月临期后流失客户', 'online', 'DEL-2103', 'qihang', '2026-06-05', '2026-06-19', '2026-06-06 09:00:00', '2026-06-06 14:00:00', '2026-06-07 10:00:00', '2026-06-07 16:00:00', NULL, NULL, NULL, '2026-06-22 11:00:00', 0, 'lost');

DELETE b FROM fact_presale_trial_behavior b
JOIN fact_presale_trial t ON t.trial_id = b.trial_id
JOIN tmp_presale_trial_seed s ON s.trial_code = t.trial_code
WHERE t.data_origin = 'local_seed';

DELETE a FROM fact_presale_trial_assignment a
JOIN fact_presale_trial t ON t.trial_id = a.trial_id
JOIN tmp_presale_trial_seed s ON s.trial_code = t.trial_code
WHERE t.data_origin = 'local_seed';

DELETE e FROM fact_presale_trial_extension e
JOIN fact_presale_trial t ON t.trial_id = e.trial_id
JOIN tmp_presale_trial_seed s ON s.trial_code = t.trial_code
WHERE t.data_origin = 'local_seed';

INSERT INTO fact_presale_trial (
  trial_code, customer_code, customer_name, channel_id, config_owner_id,
  account_opened_date, expected_version_id, purchased_version_id,
  expected_price_yuan, trial_start_date, base_expiry_date,
  current_expiry_date, total_extension_days, first_login_at,
  initialization_completed_at, product_sync_completed_at,
  script_supplement_completed_at, trial_completed_at, deal_at, cancelled_at,
  lost_at, actual_deal_amount_yuan, status, data_origin
)
SELECT
  s.trial_code, s.customer_code, s.customer_name, c.channel_id, owner.staff_id,
  s.trial_start_date, version.version_id,
  CASE WHEN s.deal_at IS NOT NULL THEN version.version_id ELSE NULL END,
  version.standard_price_yuan, s.trial_start_date,
  s.base_expiry_date, s.base_expiry_date, 0, s.first_login_at,
  s.initialization_completed_at, s.product_sync_completed_at,
  s.script_supplement_completed_at, s.trial_completed_at, s.deal_at,
  s.cancelled_at, s.lost_at, s.actual_deal_amount_yuan, s.status, 'local_seed'
FROM tmp_presale_trial_seed s
JOIN dim_channel c ON c.channel_key = s.channel_key
LEFT JOIN dim_staff owner ON owner.staff_code = s.owner_staff_code
LEFT JOIN dim_product_version version ON version.version_key = s.version_key
ON DUPLICATE KEY UPDATE
  customer_code = VALUES(customer_code),
  customer_name = VALUES(customer_name),
  channel_id = VALUES(channel_id),
  config_owner_id = VALUES(config_owner_id),
  account_opened_date = VALUES(account_opened_date),
  expected_version_id = VALUES(expected_version_id),
  purchased_version_id = VALUES(purchased_version_id),
  expected_price_yuan = VALUES(expected_price_yuan),
  trial_start_date = VALUES(trial_start_date),
  base_expiry_date = VALUES(base_expiry_date),
  current_expiry_date = VALUES(current_expiry_date),
  total_extension_days = 0,
  first_login_at = VALUES(first_login_at),
  initialization_completed_at = VALUES(initialization_completed_at),
  product_sync_completed_at = VALUES(product_sync_completed_at),
  script_supplement_completed_at = VALUES(script_supplement_completed_at),
  trial_completed_at = VALUES(trial_completed_at),
  deal_at = VALUES(deal_at),
  cancelled_at = VALUES(cancelled_at),
  lost_at = VALUES(lost_at),
  actual_deal_amount_yuan = VALUES(actual_deal_amount_yuan),
  status = VALUES(status),
  data_origin = 'local_seed';

INSERT INTO fact_presale_trial_assignment
  (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
SELECT
  t.trial_id, t.channel_id, owner.staff_id,
  TIMESTAMP(s.trial_start_date, '09:00:00'), NULL, 'local-seed'
FROM tmp_presale_trial_seed s
JOIN fact_presale_trial t ON t.trial_code = s.trial_code
JOIN dim_staff owner ON owner.staff_code = s.owner_staff_code
WHERE s.trial_code <> 'SEED-PT-006';

INSERT INTO fact_presale_trial_assignment
  (trial_id, channel_id, staff_id, assigned_at, ended_at, created_by)
SELECT t.trial_id, t.channel_id, staff.staff_id, assignment.assigned_at, assignment.ended_at, 'local-seed'
FROM (
  SELECT 'DEL-2101' AS staff_code, CAST('2026-06-05 09:00:00' AS DATETIME) AS assigned_at, CAST('2026-07-05 09:00:00' AS DATETIME) AS ended_at
  UNION ALL
  SELECT 'DEL-2105', CAST('2026-07-05 09:00:00' AS DATETIME), NULL
) assignment
JOIN fact_presale_trial t ON t.trial_code = 'SEED-PT-006'
JOIN dim_staff staff ON staff.staff_code = assignment.staff_code;

DROP TEMPORARY TABLE IF EXISTS tmp_presale_behavior_seed;
CREATE TEMPORARY TABLE tmp_presale_behavior_seed (
  trial_code VARCHAR(64) NOT NULL,
  behavior_at DATETIME NOT NULL,
  PRIMARY KEY (trial_code, behavior_at)
);

INSERT INTO tmp_presale_behavior_seed VALUES
  ('SEED-PT-005', '2026-06-03 10:00:00'),
  ('SEED-PT-006', '2026-06-06 10:00:00'),
  ('SEED-PT-007', '2026-06-07 10:00:00'),
  ('SEED-PT-008', '2026-06-10 10:00:00'),
  ('SEED-PT-009', '2026-06-11 10:00:00'),
  ('SEED-PT-010', '2026-06-13 10:00:00'),
  ('SEED-PT-011', '2026-06-15 10:00:00'),
  ('SEED-PT-012', '2026-06-16 10:00:00'),
  ('SEED-PT-033', '2026-06-02 10:00:00'),
  ('SEED-PT-034', '2026-06-03 10:00:00'),
  ('SEED-PT-035', '2026-06-05 10:00:00'),
  ('SEED-PT-036', '2026-06-06 10:00:00'),
  ('SEED-PT-037', '2026-06-07 10:00:00'),
  ('SEED-PT-038', '2026-06-08 10:00:00'),
  ('SEED-PT-039', '2026-06-09 10:00:00'),
  ('SEED-PT-040', '2026-06-10 10:00:00'),
  ('SEED-PT-041', '2026-06-11 10:00:00'),
  ('SEED-PT-042', '2026-06-12 10:00:00'),
  ('SEED-PT-043', '2026-06-13 10:00:00'),
  ('SEED-PT-001', '2026-07-02 10:00:00'),
  ('SEED-PT-005', '2026-07-03 10:00:00'),
  ('SEED-PT-006', '2026-07-04 10:00:00'),
  ('SEED-PT-007', '2026-07-05 10:00:00'),
  ('SEED-PT-011', '2026-07-06 10:00:00'),
  ('SEED-PT-013', '2026-07-07 10:00:00'),
  ('SEED-PT-015', '2026-07-08 10:00:00'),
  ('SEED-PT-018', '2026-07-09 10:00:00'),
  ('SEED-PT-025', '2026-07-01 10:00:00'),
  ('SEED-PT-025', '2026-07-04 10:00:00'),
  ('SEED-PT-026', '2026-07-02 10:00:00'),
  ('SEED-PT-027', '2026-07-05 10:00:00'),
  ('SEED-PT-028', '2026-07-06 10:00:00'),
  ('SEED-PT-029', '2026-07-07 10:00:00'),
  ('SEED-PT-030', '2026-07-08 10:00:00'),
  ('SEED-PT-031', '2026-07-09 10:00:00');

INSERT INTO fact_presale_trial_behavior
  (trial_id, behavior_type, behavior_at, source, payload_json)
SELECT t.trial_id, 'trial_usage', seed.behavior_at, 'local_seed', JSON_OBJECT('scenario', 'delivery-dashboard')
FROM tmp_presale_behavior_seed seed
JOIN fact_presale_trial t ON t.trial_code = seed.trial_code;

INSERT INTO fact_presale_trial_extension (
  trial_id, additional_days, previous_expiry_date, new_expiry_date, reason,
  requested_by, approved_by, created_by, request_key, approved_at
)
SELECT
  t.trial_id, 14, t.base_expiry_date, DATE_ADD(t.base_expiry_date, INTERVAL 14 DAY),
  '客户需要完成跨区域商品数据校验', '陈晨', '售前负责人', 'local-seed',
  'local-seed-extension-SEED-PT-005', '2026-07-10 14:00:00'
FROM fact_presale_trial t
WHERE t.trial_code = 'SEED-PT-005';

UPDATE fact_presale_trial
SET current_expiry_date = DATE_ADD(base_expiry_date, INTERVAL 14 DAY),
    total_extension_days = 14
WHERE trial_code = 'SEED-PT-005';

DROP TEMPORARY TABLE IF EXISTS tmp_presale_behavior_seed;
DROP TEMPORARY TABLE IF EXISTS tmp_presale_trial_seed;
