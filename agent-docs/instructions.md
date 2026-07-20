## Read More When Relevant

- Docker service restarts, deployment, or the Aliyun packaging pipeline → read `agent-docs/docker-rules.md`.
- Frontend visual styling (cards, buttons, panels, tables, chart tooltips) → read `agent-docs/ui-rules.md`.
- Unsure why a rule exists, or considering changing one → read `agent-docs/rationale.md`.

## Project Map and Verification

- The application lives in `cockpit/`: React frontend code is in `cockpit/src/`, backend/API code is in `cockpit/server/`, and database/support scripts are in `cockpit/scripts/`.
- Feature-logic documentation lives in `doc/`; deployment and packaging assets live in `docker/`, `scripts/`, and the root Docker Compose files.
- Run application checks from `cockpit/`. Use the narrowest relevant check for a small change; use `npm run verify` for broad or cross-cutting application changes.

## Git Workflow Rules

- Record every file change with Git.
- Check `git status` before and after changes.
- Keep each commit focused on a single purpose.
- One commit per feature. Amend the existing commit while iterating on the same feature; start a new commit only for a different feature or task.
- Keep commit messages short — a plain list of features/changes. No verbatim user prompts.
- If uncommitted changes already exist, keep them separate from this task's commit.
- This repo has other concurrent agent sessions (Claude Code, Codex) editing it at the same time. Before staging, diff each modified file against HEAD to confirm the changes are yours — don't `git add -A` blindly. Never revert or overwrite unstaged changes you didn't make.
- Start each file-changing task in its own worktree when working from the shared checkout. If the task already runs in a dedicated or Codex-managed worktree, use the current worktree and do not create a nested one. Read-only tasks do not need a new worktree.
- After a focused feature commit, push the feature branch and create/update one PR for that branch unless the user says not to; later commits update the same PR.
- For small, obvious, low-risk edits, direct local merge into `main` is okay when the user approves it.
- Prefer GitHub PR merge for normal feature work after explicit user approval (`merge`, `ship it`, etc.); if PR creation/merge is unavailable, fall back to local branch merge.
- Before PR update or merge, fetch latest `main`, integrate it into the feature branch, resolve conflicts, and rerun relevant verification.
- After merge and push, remove the worktree and delete the merged branch locally and remotely. Never force-push `main` or any shared branch.
- If a task is abandoned or superseded, remove its clean worktree immediately; delete its branch only after confirming no needed work remains.
- For long-idle worktrees, summarize the branch purpose and status, then ask whether to keep working from it or delete it.

## Documentation Sync Rules

- Feature-logic docs live in `/doc`, in Markdown.
- Update the relevant doc in the same task whenever a statistical definition, sync logic, field mapping, table schema, API field, or metric calculation changes.
- If the user only asks for a doc update, commit it separately.
- Add an update-time/content note at the top of each doc too.

## Definition of Done

- Run the relevant automated checks before handoff. For behavior changes, also verify the affected page or API when the local runtime is available.
- Report which checks were run and call out anything that could not be verified.
