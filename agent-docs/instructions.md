## Read More When Relevant

- Docker service restarts, deployment, or the Aliyun packaging pipeline → read `agent-docs/docker-rules.md`.
- Frontend visual styling (cards, buttons, panels, tables, chart tooltips) → read `agent-docs/ui-rules.md`.
- Unsure why a rule exists, or considering changing one → read `agent-docs/rationale.md`.

## Git Workflow Rules

- Record every file change with Git.
- Check `git status` before and after changes.
- Keep each commit focused on a single purpose.
- One commit per feature. Amend the existing commit while iterating on the same feature; start a new commit only for a different feature or task.
- Keep commit messages short — a plain list of features/changes. No verbatim user prompts.
- If uncommitted changes already exist, keep them separate from this task's commit.
- This repo has other concurrent agent sessions (Claude Code, Codex) editing it at the same time. Before staging, diff each modified file against HEAD to confirm the changes are yours — don't `git add -A` blindly. Never revert or overwrite unstaged changes you didn't make.
- Start each new task in its own `git worktree` (`git worktree add ../<name> -b <branch>`) rather than sharing the main working directory — isolates file edits and branches per session/task, avoiding interleaved-edit and branch-collision problems.
- Once a worktree's branch is merged into main and pushed, remove the worktree (`git worktree remove <path>`) and delete the branch — don't leave merged worktrees sitting around.
- Push once a feature is complete — signaled by explicit confirmation ("looks good," "ship it") or by moving on to a different task with no outstanding correction on the current one. If it's ambiguous whether a feature is done, don't push; wait for the next signal.
- Always pull before pushing. Force-pushing your own isolated feature branch after an amend is fine; never force-push `main` or any shared branch.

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
