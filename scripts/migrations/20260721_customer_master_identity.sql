-- 更新时间: 2026-07-21
-- 更新内容: 建立稳定客户主数据与二进制精确别名表，并为收入订单、售前试用和退款事实补充客户外键。
-- 回填原则: 优先使用售前 customer_code；名称只做确定性规范化后的唯一精确匹配，歧义保持 NULL。

CREATE TABLE IF NOT EXISTS dim_customer (
  customer_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '客户主数据ID',
  customer_code VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT '跨来源稳定客户编码',
  canonical_name VARCHAR(255) NOT NULL COMMENT '客户标准展示名称',
  normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT '标准名称的二进制精确匹配键',
  is_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (customer_id),
  UNIQUE KEY uq_dim_customer_code (customer_code),
  KEY idx_dim_customer_normalized_name (normalized_name),
  KEY idx_dim_customer_enabled_name (is_enabled, canonical_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='客户主数据；稳定编码承载跨收入、售前与退款事实的统一身份';

CREATE TABLE IF NOT EXISTS dim_customer_alias (
  alias_id BIGINT NOT NULL AUTO_INCREMENT COMMENT '客户别名ID',
  customer_id BIGINT NOT NULL COMMENT '客户主数据ID',
  alias_name VARCHAR(255) NOT NULL COMMENT '客户别名展示值',
  normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT '别名二进制精确匹配键；全局唯一避免误归属',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (alias_id),
  UNIQUE KEY uq_dim_customer_alias_normalized_name (normalized_name),
  KEY idx_dim_customer_alias_customer (customer_id),
  CONSTRAINT fk_dim_customer_alias_customer
    FOREIGN KEY (customer_id) REFERENCES dim_customer (customer_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='客户名称别名；一个规范化名称只能明确归属一个客户';

-- 即使表来自一次未完成的预发布初始化，也强制把身份键收敛为二进制精确比较。
ALTER TABLE dim_customer
  MODIFY normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
    COMMENT '标准名称的二进制精确匹配键';
ALTER TABLE dim_customer_alias
  MODIFY normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
    COMMENT '别名二进制精确匹配键；全局唯一避免误归属';

DROP PROCEDURE IF EXISTS migrate_customer_master_identity_columns;
DELIMITER $$

CREATE PROCEDURE migrate_customer_master_identity_columns()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing table: fact_revenue_order';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_presale_trial'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing table: fact_presale_trial';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_customer_refund'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Missing table: fact_customer_refund';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order' AND COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_revenue_order
      ADD COLUMN customer_id BIGINT NULL COMMENT '客户主数据ID；无法可靠匹配时保持为空' AFTER customer_name;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'
      AND INDEX_NAME = 'idx_revenue_order_customer'
  ) THEN
    ALTER TABLE fact_revenue_order ADD KEY idx_revenue_order_customer (customer_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_presale_trial' AND COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD COLUMN customer_id BIGINT NULL COMMENT '客户主数据ID；无法可靠匹配时保持为空' AFTER customer_name;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_presale_trial'
      AND INDEX_NAME = 'idx_presale_trial_customer_id'
  ) THEN
    ALTER TABLE fact_presale_trial ADD KEY idx_presale_trial_customer_id (customer_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_customer_refund' AND COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_customer_refund
      ADD COLUMN customer_id BIGINT NULL COMMENT '客户主数据ID；无法可靠匹配时保持为空' AFTER customer_name;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_customer_refund'
      AND INDEX_NAME = 'idx_customer_refund_customer'
  ) THEN
    ALTER TABLE fact_customer_refund ADD KEY idx_customer_refund_customer (customer_id);
  END IF;
END$$

DELIMITER ;
CALL migrate_customer_master_identity_columns();
DROP PROCEDURE migrate_customer_master_identity_columns;

-- 售前 customer_code 是现有最可靠的稳定身份来源。同一编码多次试用时取最近名称作为标准展示名。
INSERT INTO dim_customer (
  customer_code, canonical_name, normalized_name, is_enabled
)
SELECT
  ranked.customer_code,
  ranked.canonical_name,
  ranked.normalized_name,
  1
FROM (
  SELECT
    TRIM(trial.customer_code) AS customer_code,
    TRIM(trial.customer_name) AS canonical_name,
    (LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin) AS normalized_name,
    ROW_NUMBER() OVER (
      PARTITION BY BINARY TRIM(trial.customer_code)
      ORDER BY trial.updated_at DESC, trial.trial_id DESC
    ) AS row_num
  FROM fact_presale_trial AS trial
  WHERE CHAR_LENGTH(TRIM(trial.customer_code)) > 0
    AND CHAR_LENGTH(LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', ''))) > 0
) AS ranked
WHERE ranked.row_num = 1
ON DUPLICATE KEY UPDATE customer_code = VALUES(customer_code);

-- 若同一规范化名称在售前历史中对应多个稳定编码，该名称明确进入歧义集合，后续不得按名称回填。
DROP TEMPORARY TABLE IF EXISTS tmp_customer_ambiguous_name;
CREATE TEMPORARY TABLE tmp_customer_ambiguous_name (
  normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO tmp_customer_ambiguous_name (normalized_name)
SELECT (LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin) AS normalized_name
FROM fact_presale_trial AS trial
JOIN dim_customer AS customer
  ON BINARY customer.customer_code = BINARY TRIM(trial.customer_code)
WHERE CHAR_LENGTH(LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', ''))) > 0
GROUP BY (LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin)
HAVING COUNT(DISTINCT customer.customer_id) > 1;

-- 一个规范化售前名称只有在仅对应一个稳定 customer_code 时才登记为别名。
INSERT INTO dim_customer_alias (customer_id, alias_name, normalized_name)
SELECT
  MIN(customer.customer_id) AS customer_id,
  MIN(TRIM(trial.customer_name)) AS alias_name,
  (LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin) AS normalized_name
FROM fact_presale_trial AS trial
JOIN dim_customer AS customer
  ON BINARY customer.customer_code = BINARY TRIM(trial.customer_code)
WHERE CHAR_LENGTH(LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', ''))) > 0
GROUP BY (LOWER(REGEXP_REPLACE(TRIM(trial.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin)
HAVING COUNT(DISTINCT customer.customer_id) = 1
ON DUPLICATE KEY UPDATE normalized_name = VALUES(normalized_name);

-- 退款优先复用应用已经写入的 NFKC 规范化键；其他来源仅做 trim、去空格和大小写归一。
DROP TEMPORARY TABLE IF EXISTS tmp_customer_name_source;
CREATE TEMPORARY TABLE tmp_customer_name_source (
  normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  representative_name VARCHAR(255) NOT NULL,
  PRIMARY KEY (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO tmp_customer_name_source (normalized_name, representative_name)
SELECT source.normalized_name, MIN(source.representative_name)
FROM (
  SELECT
    (LOWER(REGEXP_REPLACE(TRIM(revenue.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin) AS normalized_name,
    TRIM(revenue.customer_name) AS representative_name
  FROM fact_revenue_order AS revenue
  WHERE revenue.customer_name IS NOT NULL
    AND CHAR_LENGTH(LOWER(REGEXP_REPLACE(TRIM(revenue.customer_name), '[[:space:]]+', ''))) > 0

  UNION ALL

  SELECT
    (COALESCE(
      NULLIF(LOWER(REGEXP_REPLACE(TRIM(refund.customer_name_normalized), '[[:space:]]+', '')), ''),
      LOWER(REGEXP_REPLACE(TRIM(refund.customer_name), '[[:space:]]+', ''))
    ) COLLATE utf8mb4_bin) AS normalized_name,
    TRIM(refund.customer_name) AS representative_name
  FROM fact_customer_refund AS refund
  WHERE CHAR_LENGTH(COALESCE(
    NULLIF(LOWER(REGEXP_REPLACE(TRIM(refund.customer_name_normalized), '[[:space:]]+', '')), ''),
    LOWER(REGEXP_REPLACE(TRIM(refund.customer_name), '[[:space:]]+', ''))
  )) > 0
) AS source
GROUP BY source.normalized_name;

-- 没有稳定编码的历史名称使用确定性哈希编码建档；已与售前客户重合或歧义的名称不另造身份。
INSERT INTO dim_customer (
  customer_code, canonical_name, normalized_name, is_enabled
)
SELECT
  CONCAT('LEGACY_NAME_', UPPER(LEFT(SHA2(source.normalized_name, 256), 52))),
  source.representative_name,
  source.normalized_name,
  1
FROM tmp_customer_name_source AS source
WHERE NOT EXISTS (
  SELECT 1 FROM dim_customer AS customer
  WHERE customer.normalized_name = source.normalized_name
)
  AND NOT EXISTS (
    SELECT 1 FROM dim_customer_alias AS alias_row
    WHERE alias_row.normalized_name = source.normalized_name
  )
  AND NOT EXISTS (
    SELECT 1 FROM tmp_customer_ambiguous_name AS ambiguous
    WHERE ambiguous.normalized_name = source.normalized_name
  )
ON DUPLICATE KEY UPDATE customer_code = VALUES(customer_code);

INSERT INTO dim_customer_alias (customer_id, alias_name, normalized_name)
SELECT customer.customer_id, source.representative_name, source.normalized_name
FROM tmp_customer_name_source AS source
JOIN dim_customer AS customer
  ON BINARY customer.customer_code = BINARY CONCAT(
    'LEGACY_NAME_', UPPER(LEFT(SHA2(source.normalized_name, 256), 52))
  )
 AND customer.normalized_name = source.normalized_name
ON DUPLICATE KEY UPDATE normalized_name = VALUES(normalized_name);

DROP TEMPORARY TABLE IF EXISTS tmp_customer_unique_name_match;
CREATE TEMPORARY TABLE tmp_customer_unique_name_match (
  normalized_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  customer_id BIGINT NOT NULL,
  PRIMARY KEY (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- canonical 与 alias 合并后仍只指向一个 customer_id 的名称，才可用于事实回填。
INSERT INTO tmp_customer_unique_name_match (normalized_name, customer_id)
SELECT candidate.normalized_name, MIN(candidate.customer_id)
FROM (
  SELECT normalized_name, customer_id FROM dim_customer WHERE CHAR_LENGTH(normalized_name) > 0
  UNION ALL
  SELECT normalized_name, customer_id FROM dim_customer_alias WHERE CHAR_LENGTH(normalized_name) > 0
) AS candidate
WHERE NOT EXISTS (
  SELECT 1 FROM tmp_customer_ambiguous_name AS ambiguous
  WHERE ambiguous.normalized_name = candidate.normalized_name
)
GROUP BY candidate.normalized_name
HAVING COUNT(DISTINCT candidate.customer_id) = 1;

UPDATE fact_presale_trial AS trial
JOIN dim_customer AS customer
  ON BINARY customer.customer_code = BINARY TRIM(trial.customer_code)
SET trial.customer_id = customer.customer_id
WHERE trial.customer_id IS NULL;

UPDATE fact_revenue_order AS revenue
JOIN tmp_customer_unique_name_match AS matched
  ON matched.normalized_name = (
    LOWER(REGEXP_REPLACE(TRIM(revenue.customer_name), '[[:space:]]+', '')) COLLATE utf8mb4_bin
  )
SET revenue.customer_id = matched.customer_id
WHERE revenue.customer_id IS NULL
  AND revenue.customer_name IS NOT NULL;

UPDATE fact_customer_refund AS refund
JOIN tmp_customer_unique_name_match AS matched
  ON matched.normalized_name = (COALESCE(
    NULLIF(LOWER(REGEXP_REPLACE(TRIM(refund.customer_name_normalized), '[[:space:]]+', '')), ''),
    LOWER(REGEXP_REPLACE(TRIM(refund.customer_name), '[[:space:]]+', ''))
  ) COLLATE utf8mb4_bin)
SET refund.customer_id = matched.customer_id
WHERE refund.customer_id IS NULL;

DROP TEMPORARY TABLE tmp_customer_unique_name_match;
DROP TEMPORARY TABLE tmp_customer_name_source;
DROP TEMPORARY TABLE tmp_customer_ambiguous_name;

DROP PROCEDURE IF EXISTS migrate_customer_master_identity_foreign_keys;
DELIMITER $$

CREATE PROCEDURE migrate_customer_master_identity_foreign_keys()
BEGIN
  IF EXISTS (
    SELECT 1 FROM fact_revenue_order AS fact
    LEFT JOIN dim_customer AS customer ON customer.customer_id = fact.customer_id
    WHERE fact.customer_id IS NOT NULL AND customer.customer_id IS NULL
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fact_revenue_order.customer_id 存在无效客户引用';
  END IF;
  IF EXISTS (
    SELECT 1 FROM fact_presale_trial AS fact
    LEFT JOIN dim_customer AS customer ON customer.customer_id = fact.customer_id
    WHERE fact.customer_id IS NOT NULL AND customer.customer_id IS NULL
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fact_presale_trial.customer_id 存在无效客户引用';
  END IF;
  IF EXISTS (
    SELECT 1 FROM fact_customer_refund AS fact
    LEFT JOIN dim_customer AS customer ON customer.customer_id = fact.customer_id
    WHERE fact.customer_id IS NOT NULL AND customer.customer_id IS NULL
    LIMIT 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fact_customer_refund.customer_id 存在无效客户引用';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_revenue_order'
      AND COLUMN_NAME = 'customer_id' AND REFERENCED_TABLE_NAME = 'dim_customer'
      AND REFERENCED_COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_revenue_order
      ADD CONSTRAINT fk_fact_revenue_order_customer
      FOREIGN KEY (customer_id) REFERENCES dim_customer (customer_id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_presale_trial'
      AND COLUMN_NAME = 'customer_id' AND REFERENCED_TABLE_NAME = 'dim_customer'
      AND REFERENCED_COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_presale_trial
      ADD CONSTRAINT fk_fact_presale_trial_customer
      FOREIGN KEY (customer_id) REFERENCES dim_customer (customer_id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fact_customer_refund'
      AND COLUMN_NAME = 'customer_id' AND REFERENCED_TABLE_NAME = 'dim_customer'
      AND REFERENCED_COLUMN_NAME = 'customer_id'
  ) THEN
    ALTER TABLE fact_customer_refund
      ADD CONSTRAINT fk_fact_customer_refund_customer
      FOREIGN KEY (customer_id) REFERENCES dim_customer (customer_id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END$$

DELIMITER ;
CALL migrate_customer_master_identity_foreign_keys();
DROP PROCEDURE migrate_customer_master_identity_foreign_keys;

INSERT INTO schema_migrations (version, description)
VALUES (
  '20260721_customer_master_identity',
  '建立客户主数据与二进制精确全局唯一别名；收入、售前和退款事实增加可空客户外键并保守回填'
)
ON DUPLICATE KEY UPDATE description = VALUES(description);
