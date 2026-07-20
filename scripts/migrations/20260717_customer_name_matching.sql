-- 更新时间: 2026-07-17 23:50:00 CST
-- 更新内容: 新增按规范化客户名称关联的正金额退款流水表，保留每次退款与提成扣除原始信息。

CREATE TABLE IF NOT EXISTS fact_customer_refund (
  refund_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '客户退款流水ID',
  customer_name VARCHAR(255) NOT NULL COMMENT 'Excel 原始客户名称',
  customer_name_normalized VARCHAR(255) NOT NULL COMMENT 'NFKC、去空白并统一 ASCII 大小写后的精确匹配键',
  refund_at DATETIME NOT NULL COMMENT '退款发生时间',
  payment_at DATETIME NULL COMMENT '原回款时间；仅作客户级退款追溯',
  refund_amount_yuan DECIMAL(18,2) NOT NULL COMMENT '退款金额；正数保存',
  sales_staff_id BIGINT NULL COMMENT '销售人员ID；由销售姓名映射 dim_staff',
  sales_name_raw VARCHAR(100) NULL COMMENT 'Excel 原始销售姓名',
  manager_name_raw VARCHAR(100) NULL COMMENT 'Excel 原始 +1 管理姓名',
  sales_commission_deduction_yuan DECIMAL(18,2) NULL COMMENT '扣除销售提成；不参与客户退款金额计算',
  manager_commission_deduction_yuan DECIMAL(18,2) NULL COMMENT '扣除管理提成；不参与客户退款金额计算',
  data_origin VARCHAR(30) NOT NULL DEFAULT 'customer_workbook' COMMENT '数据来源',
  source_workbook VARCHAR(255) NOT NULL COMMENT '来源工作簿名',
  source_sheet VARCHAR(100) NOT NULL COMMENT '来源工作表',
  source_row_no INT NOT NULL COMMENT '来源 Excel 行号',
  source_row_hash CHAR(64) NOT NULL COMMENT '规范化退款事实哈希；用于幂等更新',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (refund_id),
  UNIQUE KEY uk_customer_refund_source_hash (source_row_hash),
  KEY idx_customer_refund_name (customer_name_normalized),
  KEY idx_customer_refund_date (refund_at),
  KEY idx_customer_refund_sales (sales_staff_id),
  CONSTRAINT fk_customer_refund_sales_staff
    FOREIGN KEY (sales_staff_id) REFERENCES dim_staff (staff_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_customer_refund_amount CHECK (refund_amount_yuan > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='客户名称精确匹配的独立退款流水；多次及部分退款逐笔保留';

INSERT INTO schema_migrations (version, description)
VALUES ('20260717_customer_name_matching', '新增客户名称匹配退款流水表')
ON DUPLICATE KEY UPDATE description = VALUES(description);
