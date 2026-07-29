## Project & How to Run

- CEO 经营驾驶舱 — an operating dashboard for the CEO: revenue/KPI overview (经营), compute usage (算力), presale delivery (交付), plus data-maintenance and account-admin modules. Data enters via Excel imports and a nightly external compute-API sync into MySQL.
- Stack: React 19 + Vite + ECharts frontend (`cockpit/src/`), Express API (`cockpit/server/`), MySQL 8.4. Two Docker services: `ceodashboard-cockpit`, `ceodashboard-db`.
- Run: `docker compose up -d --build`, then open http://127.0.0.1:5174. A fresh DB volume auto-seeds; an existing volume needs `docker compose exec cockpit npm run db:migrate` after code updates. Full setup: `ONBOARDING.md`.
- Frontend edits hot-reload via Vite; backend (`cockpit/server/`) edits need `docker compose restart cockpit` (for a worktree preview server: restart its `npm run dev` process). **Skipping the restart fails silently, not loudly.** Vite loads `cockpit/server/*` once at startup via `configureServer`, so a field you just added to an API response stays `undefined` in the browser while your own `node` scripts read it fine. This has bitten twice: `service_expires_at` made 「过期待续约」render 0 家 (real: 372 家 / 0.91 亿点), and `consumedWindowDays` made 「年化利用率」render `0% · 本期无消耗` (real: 74.4%, with 1.59 亿点 actually consumed). **If a number you just wired up reads 0/empty in the browser but correct from a `node` script, restart the server before debugging anything else.** Also give such fields a fallback — a confidently wrong `0` is worse than an empty state.
- Verify: `cd cockpit && npm run verify` (lint + tests + build); `npm test` for tests alone.
- Production deploy (Aliyun): `DEPLOY_ALIYUN_AMD64.md`.

## Read More When Relevant

- Understanding a feature's business logic, metric definitions, or table schemas → start from `doc/README.md`, the authoritative index of feature docs.
- Importing business Excel data or syncing external compute data → root `README.md` (import/sync commands).
- Docker service restarts, deployment, or the Aliyun packaging pipeline → read `agent-docs/docker-rules.md`.
- Frontend visual styling (colors, cards, buttons, panels, tables, chart tooltips) → read `agent-docs/ui-rules.md`.
- Unsure why a rule exists, or considering changing one → read `agent-docs/rationale.md`.

## Git Workflow Rules

### Primary checkout & remote

- `~/Projects/CEODashboard` is the primary checkout: keep it on `main`, fast-forward it from `origin/main` after merges, and run the default local preview from it. Do not develop features directly in it.
- `origin` is the canonical GitHub remote. Feature work reaches `origin/main` only through a PR/merge; a successful feature-branch push does not mean `main` changed.

### Worktrees — one per task

- Start each task in its own sibling worktree (`git worktree add ../<name> -b <branch>`); this repo has concurrent agent sessions (Claude Code, Codex), and worktrees isolate each session's edits and branches.
- Branch preview: once a branch has visible changes, run its own dev server so the user can compare against the primary preview on 5174 — copy `cockpit/.env.local` from the primary checkout into the worktree, `npm install` in `<worktree>/cockpit`, then `npm run dev -- --port 5175 --strictPort` (next free port if 5175 is taken). The host-run server reaches the Docker MySQL at `127.0.0.1:3306` and serves the API as Vite middleware — no extra containers.
- Stop the branch's preview server when the user decides to merge or abandon the branch, before removing the worktree.
- After merge and push: remove the worktree and delete the merged branch locally and remotely.
- If a task is abandoned or superseded, remove its clean worktree immediately; delete its branch only after confirming no needed work remains.
- For long-idle worktrees, summarize the branch purpose and status, then ask whether to keep working from it or delete it.

### Commits

- Record every file change with Git: one focused commit per feature. Amend while iterating on the same feature; start a new commit only for a different feature or task.
- Commit messages: short plain list of changes. No verbatim user prompts.
- Before staging, diff each modified file against HEAD to confirm the changes are yours — don't `git add -A` blindly. Never revert or overwrite unstaged changes you didn't make; keep pre-existing uncommitted changes out of this task's commit.

### PR & merge

- After a focused feature commit, push the feature branch and create/update one PR for that branch unless the user says not to; later commits update the same PR.
- Merge only on explicit user approval (`merge`, `ship it`, etc.). Prefer GitHub PR merge; if PR creation/merge is unavailable — or for small, obvious, low-risk edits the user approves — fall back to direct local merge into `main`.
- Before PR update or merge: fetch latest `main`, integrate it into the feature branch, resolve conflicts, and rerun relevant verification.
- Never force-push `main` or any shared branch.

## Documentation Sync Rules

- Feature-logic docs live in `/doc`, in Markdown.
- Update the relevant doc in the same task whenever a statistical definition, sync logic, field mapping, table schema, API field, or metric calculation changes.
- If the user only asks for a doc update, commit it separately.
- Add an update-time/content note at the top of each doc too.

## Development Specifications

### 1. Think Before Coding

- State assumptions explicitly; ask if uncertain.
- Present multiple interpretations rather than picking silently.
- Push back if you recall a simpler or better approach — don't default silently to the first idea that comes to mind.
- Stop and ask if something is unclear.

### 2. Simplicity First

- No features beyond what was asked; no speculative abstractions, flexibility, or error-handling for impossible cases.
- If 200 lines could be 50, rewrite it.

### 3. Surgical Changes

- Touch only what you must: don't refactor working code, don't "improve" adjacent formatting/comments, match existing style.
- Remove imports/variables/functions your changes made unused; don't remove pre-existing dead code unless asked.
- Every changed line should trace to the user's request.

### 4. Goal-Driven Execution

- Turn tasks into verifiable goals (e.g. "fix the bug" → write a failing test, then make it pass).
- For multi-step tasks, state a brief plan with a verify step per item.
