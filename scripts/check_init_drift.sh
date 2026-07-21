#!/usr/bin/env bash
# 更新时间: 2026-07-21
# 更新内容: 校验 docker/db-init/ceo_dashboard_full.sql 与 migration 链是否漂移。
#
# 原理: 初始化 dump 是"已应用全部迁移"的快照，且所有迁移可安全重复执行。
# 把 dump 装载进临时库后，再按 manifest 顺序重放全部迁移，表结构必须零变化；
# 若有变化，说明有迁移改了结构但 dump 没有同步更新（或反之）。
#
# 用法: bash scripts/check_init_drift.sh
#   默认通过 docker exec 访问本地 ceodashboard-db 容器；
#   可用 DB_EXEC 覆盖，例如 DB_EXEC='mysql -h127.0.0.1 -uroot -pxxx'。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SCHEMA="init_drift_check"
DB_EXEC="${DB_EXEC:-docker exec -i ceodashboard-db sh -c}"
MANIFEST="$ROOT_DIR/cockpit/server/migration-manifest.tsv"
DUMP="$ROOT_DIR/docker/db-init/ceo_dashboard_full.sql"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

run_sql() { # run_sql <database-or-empty> < sql-on-stdin
  local db="$1"
  $DB_EXEC "mysql --default-character-set=utf8mb4 -uroot -p\"\$MYSQL_ROOT_PASSWORD\" $db"
}

snapshot() { # snapshot <outfile> — structure-only dump, normalized
  $DB_EXEC "mysqldump -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --no-data --skip-comments \"$SCHEMA\"" \
    | sed -E 's/ AUTO_INCREMENT=[0-9]+//' > "$1"
}

echo "== loading init dump into temporary schema $SCHEMA"
echo "DROP DATABASE IF EXISTS \`$SCHEMA\`; CREATE DATABASE \`$SCHEMA\`;" | run_sql ""
run_sql "$SCHEMA" < "$DUMP"
snapshot "$WORK_DIR/before.sql"

echo "== replaying all manifest migrations on top (must be structural no-ops)"
while IFS='|' read -r version source_file _package _phase _required; do
  [[ -z "$version" || "$version" == \#* ]] && continue
  echo "   - $version"
  run_sql "$SCHEMA" < "$ROOT_DIR/$source_file"
done < "$MANIFEST"
snapshot "$WORK_DIR/after.sql"

echo "DROP DATABASE IF EXISTS \`$SCHEMA\`;" | run_sql ""

if diff -u "$WORK_DIR/before.sql" "$WORK_DIR/after.sql"; then
  echo "OK: init dump and migration chain are in sync."
else
  echo "DRIFT: replaying migrations changed the schema — update docker/db-init/ceo_dashboard_full.sql to match." >&2
  exit 1
fi
