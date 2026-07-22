# Remove Compute Monthly Target Table Design

> Update time: 2026-07-22 CST | Update content: retire the unused compute monthly target table while preserving externally synchronized compute facts.

## Decision

Retire `biz_compute_target_monthly`. The live table contains exactly one legacy initialization seed row (`compute_target_id=911000`, `year_month=2026-06`, `target_usage_points=126000000`, `target_capacity_points=292000000`, `target_reply_rate=90.50`) and no imported business data. It has no foreign-key or view dependencies, has no business write path, and is not used by dashboard calculations. The current runtime only mentions it in the update monitor and in administrative preservation copy.

## Scope

- Add one required, idempotent migration that drops only `biz_compute_target_monthly` and records its version.
- Remove the table definition and legacy demo seed row from the initialization SQL.
- Remove the obsolete compute-target update-monitor group and administrative preservation copy.
- Preserve all externally synchronized compute facts, the protected external-compute opening slice, account data, dimensions, imports, and audit records.
- Update current tests and documentation. Historical archived plans remain unchanged.

## Safety and verification

The migration uses `DROP TABLE IF EXISTS` and does not touch any other table. Before applying it, verify the live table contains only the exact legacy seed row described above; stop if any other row or value is present. After applying it, verify the table is absent, the migration ledger contains the new version, required schema checks pass, and the full application verification suite passes.
