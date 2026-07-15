<!-- Updated: 2026-07-15 18:24 CST | Recorded the completed cleanup, verification results, and intentionally deferred high-risk follow-ups. -->

# Repository Cleanup Plan

## Objective

Make the repository easier to understand, safer to change, smaller to build and deploy, and faster to load without changing dashboard calculations or deleting intentionally dormant features.

The cleanup was implemented as small, independently verified commits on `codex/repo-cleanup-audit`. This document now records both the original audit and the delivered result.

## Execution Results

- Restored a green verification baseline: lint has zero warnings; 274 tests pass and 2 workbook-dependent tests skip; the production build succeeds.
- Removed retired frontend experiments, draggable layouts, obsolete channel-panel UI, stale tests, and unused dependencies. The branch currently removes about 11,600 lines while adding about 1,100 lines of migration, documentation, and focused replacement code.
- Reduced `cockpit/public` from about 43 MB to 4.6 MB and the built `dist` from about 51 MB to roughly 7 MB by separating runtime assets from retained mascot authoring assets.
- Replaced request-time schema mutation with ordered migrations, a migration runner, and startup schema checks. The current database was not migrated during cleanup.
- Lazy-loaded maintenance, compute, delivery, and assistant surfaces and replaced full ECharts imports with a modular runtime. Initial JavaScript fell from about 2.23 MB / 732 kB gzip to 1.03 MB / 341 kB gzip.
- Consolidated living documentation under `/doc`, retained completed plans and specifications under `/doc/archive`, and narrowed SQL ignores to explicitly named local dumps and backups.
- Verified the built frontend fails closed when its API is unavailable: it shows the real-data load error instead of rendering fake business totals, with no browser console errors.

## Follow-up Boundaries

- `MaintenancePage.jsx`, `dashboardData.js`, `ComputeUsagePage.jsx`, and `mock.js` remain large. Broadly splitting these calculation-heavy modules was deferred because it would create a large behavioral diff without improving the verified runtime result; future work should extract one feature at a time with contract tests.
- The Aliyun packaging script was left structurally unchanged. Extracting its generated shell templates requires an isolated package build and deployment smoke test, which was outside this database-preserving cleanup run.
- Vite still reports its generic 500 kB chunk warning for the 1.03 MB initial chunk. The measured gzip payload is 53% smaller, and further reduction should follow feature-level module boundaries rather than warning suppression.

## Guardrails

- Preserve the real production data and all migrations needed to reproduce the current database.
- Keep login and authentication code disabled but available; it was intentionally disabled, not retired.
- Do not remove active Live2D/Pixi mascot behavior as part of general cleanup.
- Do not rewrite Git history. Current-tree cleanup is sufficient unless clone size later becomes a separate problem.
- Keep user-facing behavior and statistical definitions unchanged unless a separate feature request explicitly changes them.
- Apply one purpose per commit, check each diff before staging, and keep concurrent-session changes separate.
- Add the required update-time/update-content note to every changed file.

## Current Baseline

| Area | Finding | Impact |
| --- | --- | --- |
| Repository | 311 tracked files; the frontend source contains about 50,800 JS/JSX/CSS lines | The project is large enough that cleanup needs staged ownership boundaries |
| Build | Production main bundle is about 2.23 MB, 732 KB gzip; Vite reports a chunk-size warning | Initial dashboard loading and parsing can improve |
| Assets | `cockpit/public` is about 43 MB; the built `dist` is about 51 MB | Source and preview assets are being shipped to users |
| Tests | 328 tests: 299 pass, 27 fail, 2 skip | There is no trustworthy green baseline for refactoring |
| Test design | 37 frontend test files inspect JSX/CSS source text directly | Harmless layout changes frequently break tests |
| Lint | Lint passes with 11 warnings | Hook dependency and unused-symbol warnings hide future mistakes |
| Modules | 31 non-test JS/CSS modules are unreachable from current entry points | Old visual experiments and superseded layout code remain in the tree |
| Dependencies | Several packages are unused or only support unreachable modules/build scripts | Install and browser dependency surfaces are larger than necessary |
| Database | Some request handlers create or alter schema at runtime | Deployments can mutate schema unpredictably and are harder to verify |
| Documentation | Living docs are split between `/doc`, `/docs`, and root files | The documented source of truth is unclear |
| File headers | Some files have 100-600 lines of historical update comments before imports | Source files are harder to scan; Git already records this history |

## Phase 0: Restore a Trustworthy Baseline

**Goal:** distinguish real regressions from stale assertions before deleting or reorganizing code.

1. Review the 27 failures against the current accepted UI and classify each as a real regression or stale test.
2. Replace brittle source/CSS substring checks with behavior, selector, pure-function, and focused visual tests where practical.
3. Split the 2,281-line `App.layout.test.js` into feature-oriented suites.
4. Add explicit `npm test`, focused frontend/server test scripts, and a single verification command.
5. Resolve all 11 lint warnings, especially React hook dependency warnings, without changing behavior.
6. Add CI only after the local test baseline is green.

**Verification:** lint has zero warnings; all retained tests pass; production build succeeds; dashboard smoke tests cover reload, channel drilldowns, maintenance pages, and real-data loading.

**Commit boundaries:** test corrections; test organization/scripts; lint fixes; CI setup.

## Phase 1: Remove Confirmed Dead Code and Dependencies

**Goal:** delete only code proven unreachable and no longer intentionally retained.

### High-confidence review list

- Old visual experiments: `ColorBends`, `DotField`, `Silk`, `CircularText`, and `ElectricBorder`.
- Superseded draggable dashboard layers and their layout helpers.
- Unused `DateRangePicker`, `ThemeToggle`, old `KpiCard`/`NumberRoll`, and associated styles.
- Unused 3D mascot stage/rig and `FluidGlass`, subject to the mascot asset decision gate.
- `HighlightBeam` after confirming its only consumers are also removed.
- Split `ChannelMemberModal` from the otherwise obsolete `ChannelPanel` before deleting the panel.

### Dependency changes after deletion

- Remove `html2canvas` if the import audit remains empty.
- Remove `flatpickr` with the unused date picker.
- Remove `@react-three/fiber`, `@react-three/drei`, and `maath` if the dormant 3D UI is retired.
- Move `pngjs` to development dependencies because it is test-only.
- Move `three` and `meshoptimizer` to development dependencies if they remain limited to asset-generation scripts.
- Run the package manager to update the lockfile only after source deletions are verified.

**Verification:** import-graph scan has no newly unreachable active modules; lint and all tests pass; build succeeds; key dashboard routes render.

**Commit boundaries:** one commit per coherent component family, followed by a separate dependency/lockfile commit.

## Phase 2: Separate Runtime Assets from Authoring Assets

**Goal:** ship only files the browser uses.

1. Build a runtime asset manifest from source imports and public URL references.
2. Move generator inputs, previews, and source references out of `cockpit/public` into a versioned authoring location such as `tools/mascot-assets`.
3. Delete superseded generated outputs only after comparing them with the runtime manifest and generation scripts.
4. Keep the active Live2D files and current dashboard imagery in `public`.
5. Update asset scripts and documentation to use the new authoring paths.

Likely non-runtime candidates include old mascot previews, gray-model files, source reference PNGs, older idle animations, and the 18 MB `ai-mascot.glb` if the unreachable 3D stage is retired. This phase should reduce the deployment artifact by roughly 25-35 MB, pending final manifest validation.

**Verification:** production `dist` contains only runtime assets; browser network requests have no 404s; mascot states and dashboard imagery render; Docker package size is measured before and after.

**Commit boundaries:** asset relocation/script updates; confirmed asset deletions.

## Phase 3: Make Database Changes Migration-Only

**Goal:** prevent normal API requests from creating or altering tables.

1. Inventory schema mutations in dashboard, maintenance, authentication, and revenue-import handlers.
2. Convert all schema changes into ordered, idempotent SQL migrations under one migrations directory.
3. Add one migration runner and a startup schema-version check.
4. Remove request-time DDL calls such as cost-schema setup, auth table creation, and revenue-import `ALTER TABLE` operations.
5. Preserve the full empty-database initialization path and all historical migrations required for existing installations.
6. Update schema, import, deployment, and field-mapping documentation in the same commits.

**Verification:** migrate both an empty database and a copy at the current version; rerun migrations to prove idempotence; compare schema and representative dashboard totals before and after; test maintenance imports and saves.

**Commit boundaries:** migration inventory/tests; migration runner and SQL; handler cleanup; documentation sync.

## Phase 4: Split Oversized Modules Along Existing Features

**Goal:** improve maintainability without introducing a new framework or changing behavior.

### Server dashboard data

- Move pure calculations and response mapping from `server/dashboardData.js` into a snapshot/mapping module.
- Move SQL statements and database access into a query module.
- Leave a thin endpoint coordinator in `dashboardData.js`.

### Maintenance UI

- Split `MaintenancePage.jsx` into target, cost, organization, channel, and update-monitor feature modules.
- Extract only shared controls and hooks that are used by at least two maintenance features.
- Split the matching 1,768-line stylesheet by the same feature boundaries.

### Compute usage

- Extract pure metric transformations and chart-option builders from `ComputeUsagePage.jsx`.
- Move the customer table into its own component.
- Keep page data loading and composition in the page module.

### Runtime dashboard store

- Split `mock.js` into runtime snapshot state, static navigation/channel configuration, and domain selectors/formatters.
- Move actual demo fixtures to tests only so production rendering cannot fall back to fake business totals.
- Preserve explicit loading and error states while real API data is unavailable.

### Shared utilities

- Consolidate repeated formatters such as `formatWan`, `formatPct`, and `round1` only after tests prove their semantics are identical.

**Verification:** snapshot/API contract tests pass; real-data totals match the pre-change baseline; pages render identically at supported desktop widths; maintenance save/import paths still work.

**Commit boundaries:** one feature/module family per commit. Do not combine these splits into a single repository-wide refactor.

## Phase 5: Improve Frontend Loading

**Goal:** reduce the initial JavaScript cost after module boundaries are clearer.

1. Lazy-load page-level code for compute usage, delivery, maintenance, and other non-initial views.
2. Lazy-load the AI assistant and active mascot libraries when their UI first needs them, where behavior allows.
3. Review ECharts imports and chart registration to avoid shipping chart types that are not used.
4. Measure bundle chunks and page interaction timing after each change; avoid optimization based only on source size.

**Verification:** no Vite main-chunk warning or a documented justified exception; initial main-bundle gzip size decreases materially; route loading, reloads, and drilldowns remain responsive; browser console is clean.

**Commit boundaries:** page lazy loading; assistant/mascot loading; chart import optimization.

## Phase 6: Consolidate Documentation and Repository Layout

**Goal:** make it obvious where current documentation and operational files belong.

1. Make `/doc` the home for living feature and operational documentation, matching `AGENTS.md`.
2. Move still-useful historical plans/specifications into `/doc/archive/design-history`; delete only documents confirmed superseded.
3. Move root-level visual/document artifacts into relevant `/doc/assets` locations or remove them after reference review.
4. Correct stale documentation about the tracked `AGENTS.md`/`CLAUDE.md` symlinks.
5. Simplify `.gitignore`: keep database migrations and initialization SQL trackable while explicitly ignoring local dumps and backups.
6. Replace long per-file update-comment histories with the required current update note, subject to the header-history decision gate.

**Verification:** internal Markdown links and source references resolve; no required operational doc disappears; `git status` ignores local dumps but reports new migration SQL; clean clone setup still works.

**Commit boundaries:** docs relocation/link repair; `.gitignore` policy; header-history cleanup.

## Phase 7: Simplify Deployment Tooling

**Goal:** make packaging scripts easier to review while preserving the current Aliyun deployment contract.

1. Extract large heredoc-generated install/update/environment files into versioned templates under a deployment directory.
2. Keep the packaging script responsible only for validation, parameter substitution, build, and archive assembly.
3. Add shell syntax checks and package-content assertions.
4. Update deployment docs alongside the script changes.

**Verification:** follow `agent-docs/docker-rules.md`; run shell checks and frontend build; build the deployment archive; inspect its required files; perform container smoke tests only in an isolated environment.

**Commit boundaries:** templates/script refactor; packaging tests/docs.

## Decision Gates

These choices should be confirmed before the affected implementation phase:

1. **File update history:** keep only the latest required update note at the top of each file and rely on Git for older history, or preserve existing comment logs?
2. **Historical design docs:** archive useful superseded plans under `/doc/archive`, or delete them after confirming they are no longer needed?
3. **Dormant 3D mascot:** retire the unreachable React Three Fiber implementation and its large GLB assets, or retain them as a future experiment outside the production asset tree?
4. **Authoring assets:** keep all mascot source/preview inputs in Git outside `public`, or retain only inputs required to reproduce active runtime assets?

Authentication is not a decision gate for deletion: it must remain disabled but retained unless a future request explicitly changes that requirement.

## Recommended Execution Order

Start with Phase 0, then implement the unambiguous portions of Phases 1 and 2. That establishes reliable tests and removes deployment weight before touching database migrations or splitting core data modules. Complete Phase 3 before further import/schema feature work so the database has one predictable upgrade path. Phases 4 and 5 can then proceed feature by feature, followed by documentation and deployment cleanup.

## Definition of Done

- All retained tests pass and lint has no warnings.
- Production builds and smoke tests are repeatable from a clean checkout.
- No request handler performs schema DDL.
- Production code has no fake business-data fallback.
- Public assets are runtime assets only, with authoring inputs stored separately.
- Initial bundle and deployment package sizes are measured and materially reduced.
- Large modules have feature-based ownership boundaries without behavior changes.
- Living documentation is under `/doc`, links resolve, and local SQL dumps stay untracked while migrations remain trackable.
- Every cleanup commit is focused, reviewed against HEAD, and reversible on its own.
