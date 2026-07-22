# Docker Rules

Read when touching Docker service restarts, deployment, or the Aliyun packaging pipeline.

## Service Restart Rules

- The default local preview at `http://localhost:5174` runs from the primary `C:/David/CEODashboard` checkout on `main`.
- To review an unmerged feature branch, recreate only `ceodashboard-cockpit` from that branch's worktree with the same Compose project and port; clearly report the previewed branch and path. After review, recreate it from the primary checkout so port `5174` returns to `main`.
- Restart the affected Docker service after any code/config change, then verify via a real endpoint or page.
- Services: `ceodashboard-cockpit` (Node/Express + Vite, API + frontend), `ceodashboard-db` (PostgreSQL 17, image `pgvector/pgvector:pg17`, host port `5432`). DB shell: `docker compose exec db psql -U postgres -d ceo_dashboard`.
- Backend changes (`cockpit/server/*.js`, `cockpit/server.js`, `cockpit/vite.config.js`) → `docker restart ceodashboard-cockpit`.
- Frontend-only changes (`cockpit/src/**`) → browser refresh is enough; restart only if Docker/Vite config changed.
- Verify with `curl http://localhost:5174/api/health` or the running page.

## Packaging Rules

- Generate Aliyun delivery packages via `scripts/package_aliyun_amd64.sh` only.
- Packages must include `install.sh` (first install/reinstall) and `update.sh` (upgrades).
- Update `DEPLOY_ALIYUN_AMD64.md` and `README.md` when packaging/deploy scripts or structure change.
