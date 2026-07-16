-- 更新时间: 2026-07-16 23:30:00 CST
-- 更新内容: 售前试用基线表补充客户开户日期与实际购买版本，并允许未知付款金额保持为空。

CREATE TABLE IF NOT EXISTS fact_presale_trial (
  trial_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '试用生命周期ID',
  trial_code VARCHAR(64) NOT NULL COMMENT '业务侧稳定试用编码',
  customer_code VARCHAR(64) NOT NULL COMMENT '客户稳定编码；指标按客户去重',
  customer_name VARCHAR(255) NOT NULL COMMENT '客户名称',
  channel_id BIGINT NOT NULL COMMENT '试用归属渠道',
  config_owner_id BIGINT NULL COMMENT '当前配置负责人；历史归属以 assignment 流水为准',
  account_opened_date DATE NULL COMMENT '客户实际开户日期；未知时保持为空',
  expected_version_id BIGINT NULL COMMENT '当前意向升级版本',
  purchased_version_id BIGINT NULL COMMENT '实际购买版本；未成交或未知时保持为空',
  expected_price_yuan DECIMAL(18,2) NULL COMMENT '记录意向版本时锁定的预计标准价；为空时回退版本维表价格',
  trial_start_date DATE NOT NULL COMMENT '试用开始日期',
  base_expiry_date DATE NOT NULL COMMENT '原始试用到期日期；延期不得覆盖',
  current_expiry_date DATE NOT NULL COMMENT '叠加全部已批准延期后的当前到期日期',
  total_extension_days INT NOT NULL DEFAULT 0 COMMENT '已批准累计延期天数，作为并发写入校验字段',
  first_login_at DATETIME NULL COMMENT '首次登录启用时间',
  initialization_completed_at DATETIME NULL COMMENT '初始化配置完成时间',
  product_sync_completed_at DATETIME NULL COMMENT '商品同步完成时间',
  script_supplement_completed_at DATETIME NULL COMMENT '补充话术完成时间',
  trial_completed_at DATETIME NULL COMMENT '实际试用完成时间',
  deal_at DATETIME NULL COMMENT '成功成交时间；平均试用周期以此为结束点',
  cancelled_at DATETIME NULL COMMENT '取消试用时间',
  lost_at DATETIME NULL COMMENT '确认流失时间',
  actual_deal_amount_yuan DECIMAL(18,2) NULL COMMENT '实际付款金额；未知时保持为空',
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT '当前状态：active/completed/won/lost/cancelled',
  data_origin VARCHAR(30) NOT NULL DEFAULT 'business' COMMENT '数据来源：business/import/local_seed 等',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (trial_id),
  UNIQUE KEY uk_presale_trial_code (trial_code),
  KEY idx_presale_trial_customer (customer_code),
  KEY idx_presale_trial_start (trial_start_date),
  KEY idx_presale_trial_status_expiry (status, current_expiry_date),
  KEY idx_presale_trial_channel_start (channel_id, trial_start_date),
  KEY idx_presale_trial_owner_status (config_owner_id, status),
  KEY idx_presale_trial_purchased_version (purchased_version_id),
  KEY idx_presale_trial_deal (deal_at),
  CONSTRAINT fk_presale_trial_channel FOREIGN KEY (channel_id) REFERENCES dim_channel (channel_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_presale_trial_owner FOREIGN KEY (config_owner_id) REFERENCES dim_staff (staff_id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_presale_trial_version FOREIGN KEY (expected_version_id) REFERENCES dim_product_version (version_id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_presale_trial_purchased_version FOREIGN KEY (purchased_version_id) REFERENCES dim_product_version (version_id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_presale_trial_extension_days CHECK (total_extension_days >= 0),
  CONSTRAINT chk_presale_trial_dates CHECK (current_expiry_date >= base_expiry_date),
  CONSTRAINT chk_presale_trial_status CHECK (status IN ('active', 'completed', 'won', 'lost', 'cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='售前试用客户级生命周期；保留可按历史统计日重建状态的关键事件时间';

CREATE TABLE IF NOT EXISTS fact_presale_trial_behavior (
  behavior_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '试用行为流水ID',
  trial_id BIGINT NOT NULL COMMENT '试用生命周期ID',
  behavior_type VARCHAR(40) NOT NULL DEFAULT 'trial_usage' COMMENT '行为类型；转化分母仅使用 trial_usage',
  behavior_at DATETIME NOT NULL COMMENT '行为发生时间',
  source VARCHAR(50) NULL COMMENT '行为来源系统',
  payload_json JSON NULL COMMENT '原始行为补充信息',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (behavior_id),
  UNIQUE KEY uk_presale_behavior_event (trial_id, behavior_type, behavior_at),
  KEY idx_presale_behavior_time_trial (behavior_at, trial_id),
  CONSTRAINT fk_presale_behavior_trial FOREIGN KEY (trial_id) REFERENCES fact_presale_trial (trial_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='售前试用行为流水；允许同一客户多次使用，指标按 customer_code 去重';

CREATE TABLE IF NOT EXISTS fact_presale_trial_assignment (
  assignment_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '配置负责人归属流水ID',
  trial_id BIGINT NOT NULL COMMENT '试用生命周期ID',
  channel_id BIGINT NOT NULL COMMENT '本次归属发生时的渠道',
  staff_id BIGINT NOT NULL COMMENT '配置/交付人员ID',
  assigned_at DATETIME NOT NULL COMMENT '接手时间',
  ended_at DATETIME NULL COMMENT '结束负责时间；为空表示仍负责',
  created_by VARCHAR(100) NULL COMMENT '操作人',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (assignment_id),
  UNIQUE KEY uk_presale_assignment_event (trial_id, staff_id, assigned_at),
  KEY idx_presale_assignment_staff_time (staff_id, assigned_at),
  KEY idx_presale_assignment_channel_time (channel_id, assigned_at),
  CONSTRAINT fk_presale_assignment_trial FOREIGN KEY (trial_id) REFERENCES fact_presale_trial (trial_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_presale_assignment_channel FOREIGN KEY (channel_id) REFERENCES dim_channel (channel_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_presale_assignment_staff FOREIGN KEY (staff_id) REFERENCES dim_staff (staff_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT chk_presale_assignment_range CHECK (ended_at IS NULL OR ended_at >= assigned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='配置人员归属历史；渠道联动和历史人员完成情况按统计日读取有效归属';

CREATE TABLE IF NOT EXISTS fact_presale_trial_extension (
  extension_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '试用延期流水ID',
  trial_id BIGINT NOT NULL COMMENT '试用生命周期ID',
  additional_days INT NOT NULL COMMENT '本次批准的延期天数',
  previous_expiry_date DATE NOT NULL COMMENT '延期前有效到期日',
  new_expiry_date DATE NOT NULL COMMENT '延期后有效到期日',
  reason VARCHAR(500) NULL COMMENT '延期原因',
  requested_by VARCHAR(100) NULL COMMENT '申请人',
  approved_by VARCHAR(100) NULL COMMENT '审批人',
  created_by VARCHAR(100) NULL COMMENT '系统操作人',
  request_key VARCHAR(80) NOT NULL COMMENT '客户端幂等键，防止重复点击重复叠加',
  approved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '批准生效时间；历史统计只累计统计日前记录',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (extension_id),
  UNIQUE KEY uk_presale_extension_request (request_key),
  KEY idx_presale_extension_trial_time (trial_id, approved_at),
  CONSTRAINT fk_presale_extension_trial FOREIGN KEY (trial_id) REFERENCES fact_presale_trial (trial_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_presale_extension_days CHECK (additional_days BETWEEN 1 AND 365),
  CONSTRAINT chk_presale_extension_dates CHECK (new_expiry_date > previous_expiry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='试用延期审批流水；主表保存当前累计值，历史回放以本表 approved_at 为准';

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO schema_migrations (version, description)
VALUES ('20260716_presale_trial_lifecycle', '新增售前试用生命周期、行为、配置归属及延期流水表')
ON DUPLICATE KEY UPDATE description = VALUES(description);
