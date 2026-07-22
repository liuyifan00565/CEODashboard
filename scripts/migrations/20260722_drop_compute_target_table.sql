DROP TABLE IF EXISTS biz_compute_target_monthly;
INSERT INTO schema_migrations (version, description)
VALUES ('20260722_drop_compute_target_table', 'Drop retired compute monthly target table')
ON DUPLICATE KEY UPDATE description = VALUES(description);
