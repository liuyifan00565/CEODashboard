# Rationale

The why behind the rules in `instructions.md`, `docker-rules.md`, and `ui-rules.md` — kept separate so the operative files stay short. Read this when a rule choice isn't obvious, or before changing one.

## File header comment convention

Pre-existing project convention (predates this doc). Every file in the codebase already carries an update-time/content comment at the top, so it was clearly still load-bearing when it briefly went missing: it got dropped when the docs were first translated from a stale copy of `main`'s `CLAUDE.md`, then restored after a check confirmed every real file in the repo still followed it.

*Prompt:* "ok, can you add the docker and packaging rules in as well as the UI rules? Don't add the dual remote git push rules. Also, can you verify that everything on the new .md is good practice?"

## Read More When Relevant / file split

Modeled on the user's Obsidian vault `CLAUDE.md`, which keeps a short always-read file plus pointers to smaller files read only when relevant — so the agent isn't parsing Docker packaging minutiae during a pure UI tweak, or UI glass-system rules during a backend fix.

*Prompt:* "In this project, we decided to have a top level .md file that was more of a directory that pointed to a couple smaller .md files for different purposes. That way the agent wouldn't have to read every single command even if it was completely unrelated to the current task. Do you think that's a good structural change? Does it apply to our project?" → recommended splitting out Docker Packaging Rules and UI Rules as the clearest narrow/conditional candidates → "yes."

## Commit messages: no verbatim prompt

The original rule (inherited from the project's pre-existing `CLAUDE.md`/`AGENTS.md`) required every commit message to include the user's original prompt verbatim, for traceability. The user asked to drop this going forward; when flagged that it conflicted with the documented rule, the user paused to work out the doc structure first, then confirmed directly.

*Prompts:* "ok, in the future, when you commit, don't add the coauthored by AI stuff. Keep it concise and simple. Don't add my prompt. Just list the features implemented." Later: "ok, don't add the exact prompt and keep the commits simple. The actual change information is stored in docs anyway right?" — the per-file header comment and doc-sync updates already capture the "why" for logic/schema changes, so the prompt in the commit message was redundant.

## One commit per feature, amend during iteration

Observed pattern: many small sequential commits during back-and-forth refinement of the same piece of work (e.g. separate commits for moving a button, adding spacing, fixing alignment — all really one "sidebar visual polish" feature). Amending is safe here specifically because nothing gets pushed until asked.

*Prompt:* "Also, for the github rules, what if I wanted a single commit per feature implemented rather than a bunch of tiny commits of code going back and forth" — demonstrated immediately by retroactively squashing three interim doc-reorg commits into one.

## Concurrency-awareness rule (diff against HEAD before staging)

This repo has had real, repeated damage-risk from concurrent agent sessions (Claude Code and/or Codex) editing it at the same time:
- `dashboard.css` was edited by a concurrent session mid-task multiple times; staging required manual git-plumbing (`hash-object` + `update-index`) to commit only the current session's hunks without sweeping up the other session's in-progress work.
- A branch named `account-visual-changes` (created for this doc-reorg work) turned out to already have a commit (`a1d55a6`, "Refine sidebar account controls") from a separate session independently reworking the exact same sidebar UI area — landing in the middle of this session's own commit sequence.
- `origin/main` was force-pushed at one point with both `CLAUDE.md` and `AGENTS.md` deleted entirely by an unknown session.

Blindly staging everything (`git add -A`/`git add .`) in this environment risks committing someone else's incomplete work or losing track of whose changes are whose.

*Origin:* not a direct request — flagged as a recommendation ("A few things stand out as genuinely missing...") after being asked "anything else you think can be added or optimized?", approved with "do all 3."

## Worktrees for concurrent sessions

The same incidents above (interleaved `dashboard.css` edits, the `account-visual-changes` branch collision) are exactly what `git worktree` prevents structurally: each session gets its own working directory and branch off the same `.git`, so there's no shared working-tree state to interleave or collide over. Doesn't prevent *logical* duplication (two sessions independently solving the same task) — that still needs task-level coordination — but removes the file/branch-level interference entirely.

*Prompt:* "what's a good practice for running concurrent agents so that they don't interfere with each other?" → recommended worktrees as the top practice → "I want you to add the worktrees recommendation as a rule."

## Push and PR per feature branch

The original rule mandated pushing to two remotes after every commit; that was dropped, leaving the docs silent on pushing at all (risk: defaulting back to pushing automatically). The first replacement was "don't push unless explicitly asked" — safe, but doesn't scale: never pushing means concurrent sessions can't see each other's work at all, which is exactly what let the `a1d55a6` duplicate-effort collision happen unnoticed.

The alternative considered was "always push, pull first" — rejected because it conflicts with "one commit per feature, amend while iterating": amending an already-pushed commit means every subsequent push mid-iteration needs a force-push, and force-pushing is what caused the worst incident this session (`main` force-pushed with `CLAUDE.md`/`AGENTS.md` deleted).

Landed on: push once a feature is complete (explicit confirmation, or moving on to unrelated work with no outstanding correction), not after every intermediate amend. Always pull first. Force-pushing your *own* isolated worktree branch after an amend is fine — nobody else should be building on it — but never force-push `main` or any shared branch. When it's ambiguous whether a feature is done, default to not pushing yet; a conversational pause isn't the same as "done."

*Prompts:* "no, don't push it. We're still in development phase so it'll be annoying to login every time" (original no-push signal) → "ok, explain if it's better to push or not. What if I always push but pull before every push?" → "do the feature complete push. But how do you know if a feature is complete?"

Later revision: prefer one GitHub PR per feature branch. Creating a PR is not repeated for every edit; later pushes update the same PR. This gives the user and other agents visibility without landing unreviewed work on `main`. If the agent cannot create or merge the PR itself, fall back to the normal local branch merge path, then still clean up the worktree and branch.

*Prompt:* "make it so that the PR method is preferred... If the agent is not able to create a PR and merge the PR by itself, then fall back to a regular merging with the branch and clean up the branch either way."

Later revision: keep PRs as the default, but allow direct local merge into `main` for small, obvious, low-risk edits when the user approves that shortcut. The branch/worktree still exists first, and the agent still pulls, verifies, merges, pushes, and cleans up.

*Prompt:* "For small, trivial edits, can we directly merge into main? I think creating a PR entirely just for a couple of small edits is overkill."

Later revision: clean up superseded worktrees immediately and surface long-idle worktrees for user choice. The important distinction is that a clean worktree can be removed safely, but an unmerged branch may still contain useful work and should be summarized before deletion.

*Prompt:* "if a work tree has not been touched for a very long time, it summarizes what it does and then asks the user if they want to keep the work tree and continue working on it, or delete it entirely."

## Docker Service Restart Rules — rewritten, not just translated

The inherited version referenced services (`weilin-dashboard-api`, `weilin-dashboard-web`, `weilin-sync-worker`, `weilin-backend`) and a file (`view/app.py`) that don't exist anywhere in this codebase — confirmed via `grep -rl weilin` (zero hits) and no `view/app.py` file. Almost certainly copied from a different project's template and never adapted. Verified the actual services via `docker ps` and `docker-compose.yml`: `ceodashboard-cockpit` (one Node/Express + Vite service, API + frontend) and `ceodashboard-db` (MySQL). Rewrote the rule around the real names and the real mechanism — the Vite dev server's backend middleware is only evaluated at container startup, so backend edits need a restart while frontend edits hot-reload via Vite's file-watcher.

Later revision: `ceodashboard-db` was migrated from MySQL 8.4 to PostgreSQL 17 (`pgvector/pgvector:pg17`, host port `5432`). Only the database identity changed — the service names and the restart mechanism above still hold.

*Prompt:* same "verify everything is good practice" request above.

## Docker Packaging Rules — verified, unchanged

Checked `scripts/package_aliyun_amd64.sh`, `install.sh`/`update.sh` generation, and `DEPLOY_ALIYUN_AMD64.md`/`README.md` all exist as described. No factual corrections needed, only wording trimmed later.

## UI Rules — verified, one wording softened

Checked `GlassSurface` and all referenced CSS variables exist in `cockpit/src/index.css`. Softened "four maintenance pages" to just "maintenance pages" since only two (target, cost) are currently visible in the sidebar — org/channel maintenance are hidden per a separate, unrelated commit, though the underlying code/API still exists. Hardcoding "four" would go stale as visibility changes.

## Dual-remote push rule — deliberately excluded

The original rule required pushing every commit to both `origin` (`liuyifan00565/CEODashboard`) and `ttoswar` (`ttoswar/CEODashboard`). `git remote -v` on this machine shows only `origin → ttoswar/CEODashboard` — `liuyifan00565` isn't configured as a remote here at all, so the rule was already unenforceable as written regardless of whether it's wanted in principle.

*Prompt:* "Don't add the dual remote git push rules."

## agent-docs/ folder + root symlinks

`CLAUDE.md` and `AGENTS.md` both have to exist at the project root because Claude Code and Codex each hardcode their own filename to look for — there's no single filename that serves both. To avoid duplicating content across two tracked files, and to stop this from being shared/committed at all, the real content lives in one file inside `agent-docs/`, and the two root files are symlinks into it.

The real file was originally also named `agent-docs/AGENTS.md` — same basename as the root symlink — which looked like two copies of the same file. That was a naming mistake, not intentional duplication; renamed to `agent-docs/instructions.md` to remove the confusion.

*Prompts:* "can you just place all the new md files into a folder and then gitignore that folder? That way it'll be better organized and also more easily scalable." Separately: "do we need an Agents and claude md file because one is for codex and one is for claude? Also, why are there 2 copies of Agents.md"

## Gitignored, not tracked in git; purged from branch history

`origin/main` had both `CLAUDE.md` and `AGENTS.md` deleted entirely via a force-push by an unknown session before this work started — whatever was there wasn't being kept safe in shared git history anyway. Combined with the goal of making this "more specific to me" (personalized, not team-shared policy), the decision was to keep the combined file local-only and gitignored. Since the three commits that had tracked it were never pushed anywhere, a plain `git reset --hard` back to the branch's starting point removed them from history with no data-loss risk.

*Prompt:* "add the combined version to gitignore and delete the original version. Delete the combined version from previous commits as well."

## Development Specifications — trimmed, demoted from stray heading

This section was a downloaded generic template (not project-specific), originally its own file with its own `# CLAUDE.md` title; once merged into one file, that read as a stray second top-level heading mid-document. Trimmed the restated sub-headers, rhetorical framing ("Ask yourself: would a senior engineer..."), and retrospective meta-commentary ("These guidelines are working if...") — none of that changes what to actually do; it's context useful to a human reader, not an agent.

*Origin:* part of the "anything else to add or optimize" recommendation, approved with "do all 3."

## "Push back if you know a better method" — broadened, not new

"Think Before Coding" already had "push back if a simpler approach exists," which is narrower than what was asked for: pushing back on a *better* remembered approach isn't only about simplicity (could be about robustness, avoiding a known pitfall, or a more idiomatic tool), so the line was broadened rather than left as a near-duplicate addition.

*Prompt:* "can you add the line that I want you to push back if there's a better method from your memory into the docs (unless it already has that meaning built in)."

## 2026-07-21 revision: how-to-run, path fix, git regroup, color semantics

Four changes from a review of `instructions.md`:

- **Project & How to Run section added.** The rules demanded verification ("rerun relevant verification") but never said how — every session had to rediscover the stack, run commands, and `npm run verify` from scratch. Commands verified against `cockpit/package.json`, `ONBOARDING.md`, and `docker-compose.yml`.
- **Primary checkout path corrected to `~/Projects/CEODashboard`.** The old `C:/David/CEODashboard` was a Windows path inherited from the original machine's docs; this checkout is macOS, so the rule was unactionable as written.
- **Git section regrouped by lifecycle** (checkout/remote → worktrees → commits → PR/merge) with duplicates merged: "Record every file change" + "single purpose" + "one commit per feature" collapsed into one bullet; "check `git status` before and after" dropped as subsumed by the diff-against-HEAD-before-staging rule; the two PR/local-merge bullets merged into one. No rule *meanings* changed.
- **ui-rules.md gained color-semantics rules.** Verified against `cockpit/src/lib/format.js` (`COLOR`) and the `RiskColorSemantics`/`HighFruitPalette` tests, which already enforce them: green = healthy only, rose = risk only, champagne gold = goal reached, flat violet progress fill, categorical palettes never green/red. The glass-system bullets were re-verified as current (GlassSurface + tokens present in both themes) and kept unchanged.

Note: the earlier "Gitignored, not tracked in git" section is historical — commit `08569f9` later re-tracked `AGENTS.md`, `CLAUDE.md`, and `agent-docs/` as shared canonical instructions.

*Prompt:* "ok, can you fix it up? Add a clear how to run, fix the pathing (~/Projects/CEODashboard). Clean up Git, organize worktree instructions, remove duplicates, update ui rules to be according to our current project setup."

## Branch preview server per worktree

The user wants to see a feature branch's changes running before approving a merge, without disturbing the primary preview on 5174. Mechanism verified end-to-end before writing the rule: the Express API runs as Vite middleware (all handlers imported in `cockpit/vite.config.js`), and compose maps the database to host `5432` (MySQL on `3306` when this rule was first verified; now PostgreSQL) — so a host-run `npm run dev -- --port 5175 --strictPort` from a worktree serves frontend + API against the same Docker database (`/api/health` returned `dbConfigured: true` on 5175 while Docker kept 5174). The worktree needs `cockpit/.env.local` copied from the primary checkout (gitignored, so absent in fresh worktrees) and its own `npm install`. `--strictPort` makes a port collision fail loudly instead of silently hopping; concurrent sessions take the next free port. The server is stopped at merge/abandon time, before worktree removal.

Kept "Project & How to Run" always-read rather than splitting it into a conditional file: it's ~7 lines, the verify commands apply to any code change, and with this rule every feature branch runs a preview — so the section is relevant to nearly every task, unlike the Docker-packaging/UI detail files.

*Prompt:* "can you also add a section that when changes are made in a branch to run a vite server on a different port so that I can see the changes and then get rid of the vite server when I choose to merge? Also should the how to run section really be read every time or just when i'm trying to run the project?"

## Project orientation: domain line + doc/README.md pointer, not a written overview

instructions.md had a stack line but nothing about what the product *is* or where its business logic is documented. Fixed with one always-read domain line (pages + data-entry paths) and two conditional pointers: `doc/README.md` (the authoritative, doc-sync-maintained feature-doc index — agents were told to write to `/doc` but never to read it) and root `README.md` for its import/sync commands only. Deliberately did **not** point at root `README.md` for orientation (it's a dated changelog + operational runbook, one sentence of overview) and did not write a fuller overview into instructions.md itself — it would duplicate `doc/` and drift, since the doc-sync rules only keep `/doc` fresh.

*Prompt:* "does the instructions.md reference the readme? Or have any understanding about the overview of the entire project? If not, should it?" → recommendation approved with "yes. Add them."

## Design system: enforce in code, point in docs

Asked whether to write a design-system/theme document for consistency. Decided against a standalone spec — a doc that copies values out of the code is a third source of truth that drifts silently (doc-sync rules cover metrics/schemas, not styling). Instead: (a) centralized the categorical chart palette as `CATEGORICAL`/`CATEGORICAL_LIGHT` in `lib/theme.js` with `CategoricalPalette.test.js` banning raw hexes in chart components (PR #34), and (b) added a "Where colors live" pointer section to `ui-rules.md` that names the sources of truth instead of copying their values. Consistency comes from tokens + tests, not documentation discipline.

*Prompt:* "do you think it's good to create a design system/theme around our current theme for future reference and just to keep everything (colors, style, theme, layout, etc.) consistent or is that done automatically?" → recommended enforcement-in-code + thin pointers over a static spec → "ok do 2 and 3."
