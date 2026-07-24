#!/usr/bin/env bash
# 更新时间: 2026-07-22
# 更新内容: 数据库迁移到 PostgreSQL 17 后本脚本暂不适用，逻辑保持 MySQL 原样未改。
#
# ⚠️ 当前状态：不可用（MySQL 时期脚本，未随库迁移移植）
#   本脚本的前提是“初始化 dump 是已应用全部迁移的快照，且迁移可重复执行”，
#   因此它依赖 scripts/migrations/*.sql 这条 MySQL 迁移链。迁移到 Postgres 后：
#     - 空卷种子改为 docker/db-init-pg/ceo_dashboard_full.sql（pg_dump 产物）；
#     - 结构以 scripts/postgres/baseline.sql 为基线，schema_migrations 台账沿用，
#       原 migration 链属于历史脚本，在 Postgres 上不再执行。
#   即“可重放的迁移链”这一前提已不存在，漂移校验无对象可校验。下面的 mysql /
#   mysqldump 逻辑原样保留，供后续按 Postgres 迁移链重新移植时参考；在移植完成前
#   直接运行本脚本会失败。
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
