## Project & How to Run

- CEO 经营驾驶舱 — an operating dashboard for the CEO: revenue/KPI overview (经营), compute usage (算力), presale delivery (交付), plus data-maintenance and account-admin modules. Data enters via Excel imports and a nightly external compute-API sync into PostgreSQL.
- Stack: React 19 + Vite + ECharts frontend (`cockpit/src/`), Express API (`cockpit/server/`), PostgreSQL 17 (image `pgvector/pgvector:pg17`; pgvector is preinstalled for a future RAG layer but unused today). Two Docker services: `ceodashboard-cockpit`, `ceodashboard-db`. `DB_CLIENT=postgres` selects the driver in `cockpit/server/db.js`.
- Run: `docker compose up -d --build`, then open http://127.0.0.1:5174. A fresh DB volume auto-seeds from `docker/db-init-pg/ceo_dashboard_full.sql`. Schema is baselined at `scripts/postgres/baseline.sql` with `schema_migrations` carried over from MySQL, so `docker compose exec cockpit npm run db:migrate` no-ops on a migrated database. DB shell: `docker compose exec db psql -U postgres -d ceo_dashboard`. Full setup: `ONBOARDING.md`.
- Frontend edits hot-reload via Vite; backend (`cockpit/server/`) edits need `docker compose restart cockpit` (for a worktree preview server: restart its `npm run dev` process).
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
- Branch preview: once a branch has visible changes, run its own dev server so the user can compare against the primary preview on 5174 — copy `cockpit/.env.local` from the primary checkout into the worktree, `npm install` in `<worktree>/cockpit`, then `npm run dev -- --port 5175 --strictPort` (next free port if 5175 is taken). The host-run server reaches the Docker PostgreSQL at `127.0.0.1:5432` and serves the API as Vite middleware — no extra containers.
- Stop the branch's preview server when the user decides to merge or abandon the branch, before removing the worktree.
- After merge, clean up in this order and confirm each step actually succeeded — do not assume `gh pr merge --delete-branch` did it:
  1. `cd` to the **primary checkout** and `git pull --ff-only` so `main` includes the merge.
  2. `git worktree remove ../<name>` (add `--force` only if the user agrees the leftover changes are disposable).
  3. `git branch -d <branch>` locally.
  4. `git push origin --delete <branch>` remotely.
  5. Verify with `git worktree list` and `git branch -a`; the branch must appear in neither.
- `gh pr merge --delete-branch` fails when `main` is checked out in another worktree (`fatal: 'main' is already used by worktree at ...`). The PR still merges — check `gh pr view <n> --json state` before assuming failure, then finish steps 1–5 by hand.
- If a task is abandoned or superseded, remove its clean worktree immediately; delete its branch only after confirming no needed work remains.
- For long-idle worktrees, summarize the branch purpose and status, then ask whether to keep working from it or delete it.

### Commits

- Record every file change with Git: one focused commit per feature. Amend while iterating on the same feature; start a new commit only for a different feature or task.
- Concrete test before every commit: if the change extends work already committed on this branch and the PR is not yet merged, **amend** (`git commit --amend`) and force-push the feature branch — do not add another commit. A verified step is not a commit boundary; a different feature or task is. Force-pushing your own unmerged feature branch is expected here; `main` and shared branches are still off-limits.
- Commit messages: short plain list of changes. No verbatim user prompts.
- Before staging, diff each modified file against HEAD to confirm the changes are yours — don't `git add -A` blindly. Never revert or overwrite unstaged changes you didn't make; keep pre-existing uncommitted changes out of this task's commit.

### PR & merge

- After a focused feature commit, push the feature branch and create/update one PR for that branch unless the user says not to; later commits update the same PR.
- Merge only on explicit user approval (`merge`, `ship it`, etc.). Prefer GitHub PR merge. Pick the merge mode by what the branch actually contains:
  - **One logical change → `gh pr merge <n> --squash`.** Write the squash message as the feature's summary, not a list of the branch's intermediate commits.
  - **More than one logical change → `gh pr merge <n> --rebase`,** so each lands on `main` as its own commit. The test: if the PR description needs more than one bullet to say *what changed*, it is more than one change. Squashing these together makes them impossible to `git revert` or `git bisect` separately — an unrelated bug fix riding along with a feature should not become unrevertable because they shared a branch.
  - `--rebase` requires every commit on the branch to stand on its own: each must build and pass tests, because `bisect` will land on it. If they don't, either clean them up first (`git commit --fixup <sha>` while iterating, then `git rebase -i --autosquash`) or squash instead.
  - If PR creation/merge is unavailable — or for small, obvious, low-risk edits the user approves — fall back to direct local merge into `main`.
- Prefer landing a PR once its change is done over letting one branch keep absorbing new requests; a branch that accumulates several unrelated features is what forces the bad merge-mode choice above.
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
