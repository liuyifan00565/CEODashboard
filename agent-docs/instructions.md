## Read More When Relevant

- Docker service restarts, deployment, or the Aliyun packaging pipeline → read `agent-docs/docker-rules.md`.
- Frontend visual styling (cards, buttons, panels, tables, chart tooltips) → read `agent-docs/ui-rules.md`.
- Unsure why a rule exists, or considering changing one → read `agent-docs/rationale.md`.

## Git Workflow Rules

- Treat `C:/David/CEODashboard` as the primary checkout: keep it on `main`, use it to fast-forward merged changes from `origin/main`, and run the default local preview from it. Do not develop features directly in this checkout.
- Treat `origin` as the canonical GitHub remote. Feature work is pushed to a feature branch first and reaches `origin/main` through a PR/merge; a successful feature-branch push does not mean `main` changed.
- Record every file change with Git.
- Check `git status` before and after changes.
- Keep each commit focused on a single purpose.
- One commit per feature. Amend the existing commit while iterating on the same feature; start a new commit only for a different feature or task.
- Keep commit messages short — a plain list of features/changes. No verbatim user prompts.
- If uncommitted changes already exist, keep them separate from this task's commit.
- This repo has other concurrent agent sessions (Claude Code, Codex) editing it at the same time. Before staging, diff each modified file against HEAD to confirm the changes are yours — don't `git add -A` blindly. Never revert or overwrite unstaged changes you didn't make.
- Start each new task in its own sibling `git worktree` (`git worktree add ../<name> -b <branch>`) rather than sharing or switching the primary checkout — isolates file edits and branches per session/task, avoiding interleaved-edit and branch-collision problems.
- After a focused feature commit, push the feature branch and create/update one PR for that branch unless the user says not to; later commits update the same PR.
- For small, obvious, low-risk edits, direct local merge into `main` is okay when the user approves it.
- Prefer GitHub PR merge for normal feature work after explicit user approval (`merge`, `ship it`, etc.); if PR creation/merge is unavailable, fall back to local branch merge.
- Before PR update or merge, fetch latest `main`, integrate it into the feature branch, resolve conflicts, and rerun relevant verification.
- After merge and push, remove the worktree and delete the merged branch locally and remotely. Never force-push `main` or any shared branch.
- After a PR is merged, fast-forward the primary checkout from `origin/main` before treating the default local preview as current.
- If a task is abandoned or superseded, remove its clean worktree immediately; delete its branch only after confirming no needed work remains.
- For long-idle worktrees, summarize the branch purpose and status, then ask whether to keep working from it or delete it.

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
