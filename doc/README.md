<!-- Update time: 2026-07-31 CST | Update content: Added the authoritative customer-health and conversion-renewal population, scoring, and two-card layout reference. -->
<!-- Update time: 2026-07-31 CST | Update content: Documented exact daily customer-health snapshots in the platform-account reference. -->
<!-- Update time: 2026-07-30 CST | Update content: Added the trial-version behavior tier reference. -->
<!-- Update time: 2026-07-30 CST | Update content: Archived the daily-correction reference after the page was removed; account governance now covers per-account visible pages. -->
<!-- Update time: 2026-07-28 CST | Update content: Added the merged platform account table reference. -->
<!-- Update time: 2026-07-27 CST | Update content: Added the live current-customer dashboard integration reference. -->
<!-- Update time: 2026-07-24 CST | Update content: Added the super-admin two-factor authentication (TOTP) reference. -->
<!-- Update time: 2026-07-23 CST | Update content: Added the Fxiaoke CRM integration reference. -->
<!-- Update time: 2026-07-20 CST | Update content: Added the data-maintenance and system-governance responsibility boundary reference. -->
<!-- Update time: 2026-07-15 17:24 CST | Update content: Added the authoritative documentation index and archive boundary. -->

# Project Documentation

Documents directly under this directory describe the current application, data contracts, and supported workflows.

## Current References

- `dashboard-data-aggregation.md`: dashboard source selection, aggregation, and API payload behavior.
- `database-integrity-schema.md`: canonical revenue schema and integrity rules.
- `data-maintenance-responsibility-boundaries.md`: role, authority, and risk boundaries among future planning, operational imports, full snapshots, scoped clear, and permanent clear-all; also records the retired daily-correction and customer-workbook entries.
- `account-system-data-governance.md`: account roles, the per-account visible-page list and its role presets, and super-administrator data-governance operations.
- `super-admin-two-factor-auth.md`: super-administrator TOTP two-factor authentication — enrollment, login challenge, recovery codes, and lockout.
- `cost-maintenance-channel-cost-schema.md`: cost maintenance storage and calculations.
- `compute-points-schema.md`: compute points data model.
- `compute-api-integration.md`: external compute API integration.
- `compute-trial-health.md`: trial-version behavior tiers — active days and week-over-week usage only, no quota or achievement ratio.
- `compute-renewal-opportunity.md`: authoritative mutual-exclusion rules for formal health, trial conversion, expired renewal, and formal accounts awaiting activation; renewal-opportunity heuristic and two-card layout.
- `current-customer-dashboard.md`: current-customer page data source, filters, fields, dashboard behavior, and the trial-to-paid deal pipeline.
- `platform-account-table.md`: `dim_platform_account` + account/level/health daily facts, join key, usage window semantics, exact health comparisons, backfill, and sync.
- `crm-fxiaoke-integration.md`: Fxiaoke CRM authentication convention, landing schema, and synced objects.
- `crm-schema/`: generated per-object CRM field reference (no business data; financial option lists redacted).
- `operating-overview-channel-structure.md`: operating overview channel definitions.
- `presale-trial-delivery-dashboard.md`: presale delivery dashboard behavior.
- `mascot-live2d.md`: active mascot runtime and assets.
- `ai-mascot-business-assistant-design.md`: implemented business assistant behavior.
- `repository-cleanup-plan.md`: scope and verification record for the repository cleanup.

## Archive

`archive/` contains completed implementation plans, superseded visual experiments, and historical change records. These files are retained for decision history and are not current implementation instructions.
