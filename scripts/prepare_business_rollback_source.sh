#!/usr/bin/env bash
# 更新时间: 2026-07-22
# 更新内容: 主库迁移到 PostgreSQL 17 后，业务数据回退功能暂时停用；本脚本逻辑未改动。
#
# ⚠️ 当前状态：功能已在应用层关闭
#   本脚本准备的是独立只读**恢复源**，其数据来自打包的 MySQL 备份，
#   因此恢复源容器（docker-compose.rollback.yml）仍是 mysql:8.4，本脚本也仍用
#   mysql/mysqldump 客户端——这部分是正确的，不需要改成 psql。
#   但回退的**目标库**已经是 Postgres，跨引擎差异比对尚未实现，所以
#   cockpit/server/adminDataRollback.js 的预览/执行接口统一返回
#   HTTP 501 ROLLBACK_NOT_SUPPORTED_ON_POSTGRES。
#   这是一个刻意设置的临时闸门：在恢复源迁移到 Postgres 之前，本脚本可以照常
#   准备并校验恢复源，但页面上无法发起回退。详见 doc/business-data-rollback.md。

set -Eeuo pipefail

umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
REPOSITORY_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
readonly REPOSITORY_ROOT
readonly OVERLAY_FILE="$REPOSITORY_ROOT/docker-compose.rollback.yml"
if [[ -f "$REPOSITORY_ROOT/cockpit/server/migration-manifest.tsv" ]]; then
  MIGRATION_MANIFEST="$REPOSITORY_ROOT/cockpit/server/migration-manifest.tsv"
else
  MIGRATION_MANIFEST="$REPOSITORY_ROOT/scripts/rollback-migration-manifest.tsv"
fi
readonly MIGRATION_MANIFEST
readonly ROLLBACK_CONTAINER="ceodashboard-rollback-db"
readonly ROLLBACK_VOLUME="ceodashboard_rollback_db_data"
readonly ROLLBACK_NETWORK="ceodashboard_rollback_network"
readonly ROLLBACK_DATABASE="ceo_dashboard_rollback"
readonly ROLLBACK_READER="ceodashboard_rollback_reader"

COMMAND="${1:-}"
[[ -n "$COMMAND" ]] && shift || true

BACKUP_FILE=""
BACKUP_ROOT="/var/backups/ceodashboard"
EXPECTED_SHA256=""
RESTORE_MONTH=""
CUTOFF_EXCLUSIVE=""
RESTORE_METHOD="full_backup"
ROOT_PASSWORD_FILE=""
READER_PASSWORD_FILE=""
BASE_COMPOSE="aliyun"
COMPOSE_ENV_FILE=""
CONFIRM_CUTOFF=""
CONFIRM_REPLACE=""
CONFIRM_CONTAINER=""
CONFIRM_VOLUME=""

ROOT_PASSWORD=""
READER_PASSWORD=""
CANONICAL_BACKUP=""
MIGRATION_MANIFEST_SHA256=""
EXPECTED_CUTOFF=""
LAYOUT_PROJECT=""

usage() {
  cat <<'USAGE'
用法：
  # 只校验备份，不启动容器
  bash scripts/prepare_business_rollback_source.sh validate-backup \
    --backup-root /var/backups/ceodashboard \
    --backup /var/backups/ceodashboard/ceo-dashboard-2026-06-30.sql.gz \
    --sha256 <64位SHA256> \
    --restore-month 2026-06 \
    --cutoff-exclusive "2026-07-01 00:00:00.000000"

  # 恢复到独立 MySQL，并在校验通过后锁为只读
  bash scripts/prepare_business_rollback_source.sh prepare \
    --backup-root /var/backups/ceodashboard \
    --backup /var/backups/ceodashboard/ceo-dashboard-2026-06-30.sql.gz \
    --sha256 <64位SHA256> \
    --restore-month 2026-06 \
    --cutoff-exclusive "2026-07-01 00:00:00.000000" \
    --confirm-cutoff "Asia/Shanghai:2026-07-01 00:00:00.000000" \
    --restore-method full_backup \
    --root-password-file /etc/ceodashboard/secrets/rollback-db-root-password \
    --reader-password-file /etc/ceodashboard/secrets/rollback-db-reader-password \
    --base-compose aliyun

  # 用只读账号复核恢复源
  bash scripts/prepare_business_rollback_source.sh verify \
    --reader-password-file /etc/ceodashboard/secrets/rollback-db-reader-password

  # 清理固定的独立容器和独立卷；两个确认参数缺一不可
  bash scripts/prepare_business_rollback_source.sh cleanup \
    --confirm-container ceodashboard-rollback-db \
    --confirm-volume ceodashboard_rollback_db_data

prepare 在目标卷已存在时还必须增加：
  --confirm-replace ceodashboard_rollback_db_data

可选参数：
  --base-compose local|aliyun   默认 aliyun
  --compose-env-file ABS_PATH   Compose 插值环境文件；生产通常为 /opt/ceodashboard/.env
  --restore-method full_backup|pitr_logical
USAGE
}

die() {
  printf '错误: %s\n' "$*" >&2
  exit 1
}

log() {
  printf '[rollback-source] %s\n' "$*"
}

require_value() {
  [[ $# -ge 2 && -n "$2" ]] || die "$1 缺少参数值"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --backup) require_value "$@"; BACKUP_FILE="$2"; shift 2 ;;
    --backup-root) require_value "$@"; BACKUP_ROOT="$2"; shift 2 ;;
    --sha256) require_value "$@"; EXPECTED_SHA256="$2"; shift 2 ;;
    --restore-month) require_value "$@"; RESTORE_MONTH="$2"; shift 2 ;;
    --cutoff-exclusive) require_value "$@"; CUTOFF_EXCLUSIVE="$2"; shift 2 ;;
    --restore-method) require_value "$@"; RESTORE_METHOD="$2"; shift 2 ;;
    --root-password-file) require_value "$@"; ROOT_PASSWORD_FILE="$2"; shift 2 ;;
    --reader-password-file) require_value "$@"; READER_PASSWORD_FILE="$2"; shift 2 ;;
    --base-compose) require_value "$@"; BASE_COMPOSE="$2"; shift 2 ;;
    --compose-env-file) require_value "$@"; COMPOSE_ENV_FILE="$2"; shift 2 ;;
    --confirm-cutoff) require_value "$@"; CONFIRM_CUTOFF="$2"; shift 2 ;;
    --confirm-replace) require_value "$@"; CONFIRM_REPLACE="$2"; shift 2 ;;
    --confirm-container) require_value "$@"; CONFIRM_CONTAINER="$2"; shift 2 ;;
    --confirm-volume) require_value "$@"; CONFIRM_VOLUME="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "未知参数：$1" ;;
  esac
done

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "缺少命令：$1"
}

canonical_regular_file() {
  local path="$1"
  local label="$2"
  [[ "$path" = /* ]] || die "$label 必须是绝对路径"
  [[ -f "$path" ]] || die "$label 不存在或不是普通文件：$path"
  [[ ! -L "$path" ]] || die "$label 不允许是符号链接：$path"
  realpath -e -- "$path"
}

canonical_directory() {
  local path="$1"
  local label="$2"
  [[ "$path" = /* ]] || die "$label 必须是绝对路径"
  [[ -d "$path" ]] || die "$label 不存在或不是目录：$path"
  realpath -e -- "$path"
}

read_secret() {
  local path="$1"
  local label="$2"
  local canonical mode secret
  canonical="$(canonical_regular_file "$path" "$label")"
  mode="$(stat -c '%a' "$canonical")"
  [[ "$mode" == "600" || "$mode" == "400" ]] || die "$label 权限必须是 0600 或 0400，当前为 $mode"
  secret="$(<"$canonical")"
  [[ -n "$secret" ]] || die "$label 为空"
  [[ "$secret" != *$'\n'* && "$secret" != *$'\r'* ]] || die "$label 只能包含一行"
  printf '%s' "$secret"
}

calculate_expected_cutoff() {
  [[ "$RESTORE_MONTH" =~ ^([0-9]{4})-(0[1-9]|1[0-2])$ ]] || die "restore-month 必须为 YYYY-MM"
  local year="${BASH_REMATCH[1]}"
  local month="${BASH_REMATCH[2]}"
  local next_year next_month
  if ((10#$month == 12)); then
    next_year=$((10#$year + 1))
    next_month=1
  else
    next_year=$((10#$year))
    next_month=$((10#$month + 1))
  fi
  printf -v EXPECTED_CUTOFF '%04d-%02d-01 00:00:00.000000' "$next_year" "$next_month"
  if [[ "$CUTOFF_EXCLUSIVE" == "${EXPECTED_CUTOFF%.000000}" ]]; then
    CUTOFF_EXCLUSIVE="$EXPECTED_CUTOFF"
  fi
  [[ "$CUTOFF_EXCLUSIVE" == "$EXPECTED_CUTOFF" ]] || die "cutoff-exclusive 必须是恢复月次月 1 日 00:00:00.000000（Asia/Shanghai）：$EXPECTED_CUTOFF"
}

sql_stream() {
  case "$CANONICAL_BACKUP" in
    *.sql.gz) gzip -dc -- "$CANONICAL_BACKUP" ;;
    *.sql) cat -- "$CANONICAL_BACKUP" ;;
    *) die "备份文件只支持 .sql 或 .sql.gz" ;;
  esac
}

# 移除 SQL 字符串字面量后再检查控制语句，避免业务文本误报；MySQL 的 /*!...*/
# 可执行注释会被保留，因此其中的 DEFINER、全局设置或账号语句同样会被拒绝。
sql_control_stream() {
  sql_stream | LC_ALL=C awk '
    BEGIN { single = 0; double = 0; quote = sprintf("%c", 39) }
    {
      line = $0
      output = ""
      for (i = 1; i <= length(line); i++) {
        character = substr(line, i, 1)
        next_character = substr(line, i + 1, 1)
        if (single) {
          output = output " "
          if (character == "\\" && i < length(line)) { i++; output = output " "; continue }
          if (character == quote && next_character == quote) { i++; output = output " "; continue }
          if (character == quote) single = 0
          continue
        }
        if (double) {
          output = output " "
          if (character == "\\" && i < length(line)) { i++; output = output " "; continue }
          if (character == "\"" && next_character == "\"") { i++; output = output " "; continue }
          if (character == "\"") double = 0
          continue
        }
        if (character == quote) { single = 1; output = output " "; continue }
        if (character == "\"") { double = 1; output = output " "; continue }
        output = output character
      }
      combined = carry " " output
      print combined
      carry = length(combined) > 512 ? substr(combined, length(combined) - 511) : combined
    }
    END { if (single || double) print "ROLLBACK_UNTERMINATED_SQL_STRING" }
  '
}

validate_backup() {
  require_command realpath
  require_command sha256sum
  require_command grep
  [[ -n "$BACKUP_FILE" ]] || die "缺少 --backup"
  [[ -n "$EXPECTED_SHA256" ]] || die "缺少 --sha256"
  [[ -n "$RESTORE_MONTH" ]] || die "缺少 --restore-month"
  [[ -n "$CUTOFF_EXCLUSIVE" ]] || die "缺少 --cutoff-exclusive"
  [[ "$RESTORE_METHOD" == "full_backup" || "$RESTORE_METHOD" == "pitr_logical" ]] || die "restore-method 只允许 full_backup 或 pitr_logical"
  [[ "${EXPECTED_SHA256,,}" =~ ^[0-9a-f]{64}$ ]] || die "sha256 必须是 64 位十六进制"
  EXPECTED_SHA256="${EXPECTED_SHA256,,}"
  calculate_expected_cutoff

  local canonical_root actual_sha256 backup_mode backup_mode_decimal
  canonical_root="$(canonical_directory "$BACKUP_ROOT" "backup-root")"
  CANONICAL_BACKUP="$(canonical_regular_file "$BACKUP_FILE" "backup")"
  case "$CANONICAL_BACKUP" in
    "$canonical_root"/*) ;;
    *) die "backup 必须位于 backup-root 内：$canonical_root" ;;
  esac
  case "$CANONICAL_BACKUP" in
    *.sql.gz)
      require_command gzip
      gzip -t -- "$CANONICAL_BACKUP" || die "gzip 完整性校验失败"
      ;;
    *.sql) ;;
    *) die "备份文件只支持 .sql 或 .sql.gz" ;;
  esac

  backup_mode="$(stat -c '%a' "$CANONICAL_BACKUP")"
  backup_mode_decimal=$((8#$backup_mode))
  (( (backup_mode_decimal & 0022) == 0 )) || die "备份文件不能允许组或其他用户写入，当前权限为 $backup_mode"

  actual_sha256="$(sha256sum -- "$CANONICAL_BACKUP" | awk '{print $1}')"
  [[ "$actual_sha256" == "$EXPECTED_SHA256" ]] || die "备份 SHA256 不匹配：实际 $actual_sha256"

  local unsafe_pattern
  # shellcheck disable=SC2016  # 正则中的反引号是 MySQL 标识符，不是 shell 命令替换。
  unsafe_pattern='(^|[^[:alnum:]_])((CREATE|DROP)[[:space:]]+DATABASE|USE[[:space:]]+|SET[[:space:]]+(@@)?GLOBAL|SET[[:space:]]+PERSIST(_ONLY)?|RESET[[:space:]]+(PERSIST|MASTER)|CREATE[[:space:]]+(USER|ROLE|PROCEDURE|FUNCTION|TRIGGER|EVENT|SERVER)|ALTER[[:space:]]+(USER|INSTANCE|SERVER)|DROP[[:space:]]+(USER|ROLE|PROCEDURE|FUNCTION|TRIGGER|EVENT|SERVER)|GRANT[[:space:]]+|REVOKE[[:space:]]+|FLUSH[[:space:]]+PRIVILEGES|INSTALL[[:space:]]+PLUGIN|UNINSTALL[[:space:]]+PLUGIN|SHUTDOWN|SOURCE[[:space:]]+|DELIMITER[[:space:]]+|LOAD[[:space:]]+(DATA|XML).*INFILE|(CREATE|ALTER|DROP)[[:space:]]+TABLESPACE|CHANGE[[:space:]]+(MASTER|REPLICATION)|START[[:space:]]+(SLAVE|REPLICA)|CLONE[[:space:]]+)|DEFINER[[:space:]]*=|SQL[[:space:]]+SECURITY[[:space:]]+DEFINER|INTO[[:space:]]+(OUTFILE|DUMPFILE)|DATA[[:space:]]+DIRECTORY|`?(mysql|sys|performance_schema|information_schema)`?[[:space:]]*\.|ROLLBACK_UNTERMINATED_SQL_STRING'
  if sql_control_stream | LC_ALL=C grep -Eai "$unsafe_pattern" >/dev/null; then
    die "备份包含数据库切换、账号权限、全局设置、文件访问或 DEFINER 等危险语句；请先在备份区生成仅含 ceo_dashboard 的干净逻辑备份"
  fi

  MIGRATION_MANIFEST_SHA256="$(sha256sum -- "$MIGRATION_MANIFEST" | awk '{print $1}')"
  log "备份校验通过：$CANONICAL_BACKUP"
  log "backup_sha256=$EXPECTED_SHA256"
  log "migration_manifest_sha256=$MIGRATION_MANIFEST_SHA256"
  log "cutoff_exclusive=$CUTOFF_EXCLUSIVE (Asia/Shanghai)"
}

assert_backup_unchanged() {
  local current_path current_sha256
  current_path="$(canonical_regular_file "$BACKUP_FILE" "backup")"
  [[ "$current_path" == "$CANONICAL_BACKUP" ]] || die "备份路径在校验后发生变化"
  current_sha256="$(sha256sum -- "$CANONICAL_BACKUP" | awk '{print $1}')"
  [[ "$current_sha256" == "$EXPECTED_SHA256" ]] || die "备份内容在校验后发生变化，拒绝导入"
}

base_compose_path() {
  case "$BASE_COMPOSE" in
    local) printf '%s/docker-compose.yml' "$REPOSITORY_ROOT" ;;
    aliyun) printf '%s/docker-compose.aliyun.yml' "$REPOSITORY_ROOT" ;;
    *) die "base-compose 只允许 local 或 aliyun" ;;
  esac
}

compose() {
  local base
  base="$(base_compose_path)"
  local -a args=(docker compose --project-directory "$REPOSITORY_ROOT")
  if [[ -n "$COMPOSE_ENV_FILE" ]]; then
    args+=(--env-file "$COMPOSE_ENV_FILE")
  fi
  args+=(-f "$base" -f "$OVERLAY_FILE")
  ROLLBACK_DB_ROOT_PASSWORD_FILE="$ROOT_PASSWORD_FILE" \
    ROLLBACK_DB_READER_PASSWORD_FILE="$READER_PASSWORD_FILE" \
    ROLLBACK_DB_PASSWORD="$READER_PASSWORD" \
    "${args[@]}" "$@"
}

wait_for_database() {
  local attempt status
  for ((attempt = 1; attempt <= 60; attempt++)); do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$ROLLBACK_CONTAINER" 2>/dev/null || true)"
    [[ "$status" == "healthy" ]] && return 0
    [[ "$status" == "unhealthy" || "$status" == "exited" || "$status" == "dead" ]] && die "rollback-db 启动失败，状态：$status"
    sleep 2
  done
  die "等待 rollback-db 健康检查超时"
}

assert_container_layout() {
  docker inspect "$ROLLBACK_CONTAINER" >/dev/null 2>&1 || die "找不到固定恢复源容器：$ROLLBACK_CONTAINER"
  local service published volume project networks internal volume_project volume_role network_project network_role
  service="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$ROLLBACK_CONTAINER")"
  [[ "$service" == "rollback-db" ]] || die "固定容器名已被非 rollback-db 服务占用，拒绝继续"
  project="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$ROLLBACK_CONTAINER")"
  [[ -n "$project" ]] || die "rollback-db 缺少 Compose project 标签，拒绝继续"
  published="$(docker port "$ROLLBACK_CONTAINER" 2>/dev/null || true)"
  [[ -z "$published" ]] || die "rollback-db 意外发布了宿主端口：$published"
  volume="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/mysql"}}{{.Name}}{{end}}{{end}}' "$ROLLBACK_CONTAINER")"
  [[ "$volume" == "$ROLLBACK_VOLUME" ]] || die "rollback-db 未使用固定独立卷：期望 $ROLLBACK_VOLUME，实际 ${volume:-无}"
  volume_project="$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$ROLLBACK_VOLUME")"
  volume_role="$(docker volume inspect --format '{{index .Labels "com.docker.compose.volume"}}' "$ROLLBACK_VOLUME")"
  [[ "$volume_project" == "$project" && "$volume_role" == "rollback_db_data" ]] || die "恢复源卷 Compose 标签不匹配，拒绝继续"
  networks="$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$ROLLBACK_CONTAINER" | sed '/^[[:space:]]*$/d')"
  [[ "$networks" == "$ROLLBACK_NETWORK" ]] || die "rollback-db 只能连接固定恢复内网，实际：${networks:-无}"
  internal="$(docker network inspect --format '{{.Internal}}' "$ROLLBACK_NETWORK")"
  network_project="$(docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$ROLLBACK_NETWORK")"
  network_role="$(docker network inspect --format '{{index .Labels "com.docker.compose.network"}}' "$ROLLBACK_NETWORK")"
  [[ "$internal" == "true" && "$network_project" == "$project" && "$network_role" == "rollback_source" ]] || die "恢复源网络不是同一 Compose project 的 internal 专用网络"
  LAYOUT_PROJECT="$project"
}

root_mysql() {
  docker exec -i "$ROLLBACK_CONTAINER" sh -ceu '
    option_file="$(mktemp)"
    trap '\''rm -f "$option_file"'\'' EXIT HUP INT TERM
    {
      printf "[client]\nuser=%s\npassword=" "$1"
      cat "$2"
      printf "\n"
    } > "$option_file"
    chmod 600 "$option_file"
    shift 2
    mysql --defaults-extra-file="$option_file" "$@"
  ' sh root /run/secrets/rollback_db_root_password \
    --protocol=socket --default-character-set=utf8mb4 "$@"
}

reader_mysql() {
  docker exec -i "$ROLLBACK_CONTAINER" sh -ceu '
    option_file="$(mktemp)"
    trap '\''rm -f "$option_file"'\'' EXIT HUP INT TERM
    {
      printf "[client]\nuser=%s\npassword=" "$1"
      cat "$2"
      printf "\n"
    } > "$option_file"
    chmod 600 "$option_file"
    shift 2
    mysql --defaults-extra-file="$option_file" "$@"
  ' sh "$ROLLBACK_READER" /run/secrets/rollback_db_reader_password \
    --protocol=tcp -h127.0.0.1 --default-character-set=utf8mb4 "$@"
}

lock_source_best_effort() {
  if [[ -n "$ROOT_PASSWORD" ]] && docker inspect "$ROLLBACK_CONTAINER" >/dev/null 2>&1; then
    root_mysql --execute='SET PERSIST read_only = ON; SET PERSIST super_read_only = ON;' >/dev/null 2>&1 || true
  fi
}

assert_no_unexpected_database() {
  local unexpected
  unexpected="$(root_mysql --batch --skip-column-names --execute="
    SELECT SCHEMA_NAME
      FROM INFORMATION_SCHEMA.SCHEMATA
     WHERE SCHEMA_NAME NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys', '$ROLLBACK_DATABASE');
  ")"
  [[ -z "$unexpected" ]] || die "独立卷中存在非恢复源数据库，拒绝覆盖：$unexpected"
}

assert_no_executable_objects_or_accounts() {
  local executable_count unexpected_accounts
  executable_count="$(root_mysql --batch --skip-column-names --execute="
    SELECT
      (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA = '$ROLLBACK_DATABASE') +
      (SELECT COUNT(*) FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA = '$ROLLBACK_DATABASE') +
      (SELECT COUNT(*) FROM INFORMATION_SCHEMA.EVENTS WHERE EVENT_SCHEMA = '$ROLLBACK_DATABASE');
  ")"
  [[ "$executable_count" == "0" ]] || die "恢复库包含 trigger、routine 或 event，拒绝继续"

  unexpected_accounts="$(root_mysql --batch --skip-column-names --execute="
    SELECT CONCAT(User, '@', Host)
      FROM mysql.user
     WHERE NOT (
       (User = 'root' AND Host = 'localhost') OR
       (User = 'mysql.infoschema' AND Host = 'localhost') OR
       (User = 'mysql.session' AND Host = 'localhost') OR
       (User = 'mysql.sys' AND Host = 'localhost') OR
       (User = '$ROLLBACK_READER' AND Host = '%')
     );
  ")"
  [[ -z "$unexpected_accounts" ]] || die "恢复容器出现非预期账号，拒绝继续：$unexpected_accounts"
}

kill_reader_sessions() {
  local process_id
  while IFS= read -r process_id; do
    [[ "$process_id" =~ ^[0-9]+$ ]] || continue
    root_mysql --execute="KILL $process_id" >/dev/null 2>&1 || true
  done < <(root_mysql --batch --skip-column-names --execute="
    SELECT PROCESSLIST_ID
      FROM performance_schema.threads
     WHERE PROCESSLIST_USER = '$ROLLBACK_READER'
       AND PROCESSLIST_ID IS NOT NULL;
  ")
}

restore_backup() {
  log "撤销旧只读账号并重建独立恢复库"
  root_mysql --execute="
    SET PERSIST super_read_only = OFF;
    SET PERSIST read_only = OFF;
    DROP USER IF EXISTS '$ROLLBACK_READER'@'%';
    DROP USER IF EXISTS 'root'@'%';
  "
  kill_reader_sessions
  root_mysql --execute="
    DROP DATABASE IF EXISTS \`$ROLLBACK_DATABASE\`;
    CREATE DATABASE \`$ROLLBACK_DATABASE\`
      CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
  "
  assert_backup_unchanged
  log "向独立容器导入已校验备份"
  sql_stream | root_mysql "$ROLLBACK_DATABASE"
}

run_migrations() {
  log "按当前 migration manifest 升级恢复源结构"
  root_mysql "$ROLLBACK_DATABASE" --execute="
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) NOT NULL,
      description VARCHAR(255) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
  "

  local raw_line version source_file package_file phase requirement extra applied migration_path description
  while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
    [[ -z "${raw_line//[[:space:]]/}" || "$raw_line" =~ ^[[:space:]]*# ]] && continue
    IFS='|' read -r version source_file package_file phase requirement extra <<<"$raw_line"
    requirement="${requirement%$'\r'}"
    [[ -z "${extra:-}" ]] || die "migration manifest 字段数量非法：$raw_line"
    [[ "$version" =~ ^[0-9]{8}_[a-z0-9_]+$ ]] || die "migration version 非法：$version"
    [[ "$source_file" =~ ^scripts/[A-Za-z0-9_./-]+\.sql$ ]] || die "migration 路径非法：$source_file"
    [[ "$package_file" =~ ^[A-Za-z0-9_.-]+\.sql$ ]] || die "migration package 文件名非法：$package_file"
    [[ "$phase" =~ ^(base|integrity|runtime|maintenance|compute|presale|account|customer)$ ]] || die "migration phase 非法：$phase"
    [[ "$requirement" == "required" || "$requirement" == "optional" ]] || die "migration requirement 非法：$requirement"
    if [[ -f "$REPOSITORY_ROOT/$source_file" ]]; then
      migration_path="$(realpath -e -- "$REPOSITORY_ROOT/$source_file")"
      case "$migration_path" in
        "$REPOSITORY_ROOT/scripts/"*) ;;
        *) die "migration 路径越界：$source_file" ;;
      esac
    else
      migration_path="$(realpath -e -- "$REPOSITORY_ROOT/docker/migrations/$package_file")"
      case "$migration_path" in
        "$REPOSITORY_ROOT/docker/migrations/"*) ;;
        *) die "交付包 migration 路径越界：$package_file" ;;
      esac
    fi
    applied="$(root_mysql "$ROLLBACK_DATABASE" --batch --skip-column-names --execute="SELECT COUNT(*) FROM schema_migrations WHERE version = '$version';")"
    [[ "$applied" == "0" ]] || continue
    log "应用迁移 $version"
    root_mysql "$ROLLBACK_DATABASE" < "$migration_path"
    description="$(basename "$source_file")"
    root_mysql "$ROLLBACK_DATABASE" --execute="
      INSERT INTO schema_migrations (version, description)
      VALUES ('$version', '$description')
      ON DUPLICATE KEY UPDATE description = VALUES(description);
    "
  done < "$MIGRATION_MANIFEST"
}

required_source_tables() {
  cat <<'TABLES'
dim_department
dim_staff
dim_channel
dim_channel_source
dim_product_version
fact_presale_trial_extension
fact_presale_trial_assignment
fact_presale_trial_behavior
fact_customer_refund
fact_revenue_order
fact_revenue_channel_monthly
fact_revenue_monthly_override
fact_renewal_daily
fact_version_sales_daily
fact_opening_account_daily
fact_revenue_daily
fact_delivery_order
fact_presale_trial
biz_delivery_target_monthly
biz_target_monthly
biz_channel_cost_monthly
biz_labor_cost_monthly
schema_migrations
TABLES
}

required_reader_tables() {
  required_source_tables
  printf '%s\n' 'admin_rollback_source_manifest'
}

assert_source_schema_with_root() {
  local table count raw_line version source_file _package_file _phase requirement extra
  while IFS= read -r table; do
    count="$(root_mysql --batch --skip-column-names --execute="
      SELECT COUNT(*)
        FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = '$ROLLBACK_DATABASE'
         AND TABLE_NAME = '$table'
         AND TABLE_TYPE = 'BASE TABLE'
         AND ENGINE = 'InnoDB';
    ")"
    [[ "$count" == "1" ]] || die "恢复源缺少 InnoDB 基础表：$table"
  done < <(required_source_tables)

  while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
    [[ -z "${raw_line//[[:space:]]/}" || "$raw_line" =~ ^[[:space:]]*# ]] && continue
    IFS='|' read -r version source_file _package_file _phase requirement extra <<<"$raw_line"
    requirement="${requirement%$'\r'}"
    [[ "$requirement" == "required" ]] || continue
    count="$(root_mysql "$ROLLBACK_DATABASE" --batch --skip-column-names --execute="SELECT COUNT(*) FROM schema_migrations WHERE version = '$version';")"
    [[ "$count" == "1" ]] || die "恢复源缺少必需迁移：$version"
  done < "$MIGRATION_MANIFEST"
}

write_verified_manifest_and_reader() {
  log "写入恢复源 manifest 并创建 SELECT-only 账号"
  root_mysql "$ROLLBACK_DATABASE" --execute="
    DROP TABLE IF EXISTS admin_rollback_source_manifest;
    CREATE TABLE admin_rollback_source_manifest (
      manifest_id VARCHAR(64) NOT NULL,
      restore_month CHAR(7) NOT NULL,
      cutoff_exclusive DATETIME(6) NOT NULL,
      backup_sha256 CHAR(64) NOT NULL,
      migration_manifest_sha256 CHAR(64) NOT NULL,
      restore_method VARCHAR(32) NOT NULL,
      prepared_at DATETIME(6) NOT NULL,
      is_verified TINYINT NOT NULL,
      PRIMARY KEY (manifest_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    INSERT INTO admin_rollback_source_manifest (
      manifest_id, restore_month, cutoff_exclusive, backup_sha256,
      migration_manifest_sha256, restore_method, prepared_at, is_verified
    ) VALUES (
      UUID(), '$RESTORE_MONTH', '$CUTOFF_EXCLUSIVE', '$EXPECTED_SHA256',
      '$MIGRATION_MANIFEST_SHA256', '$RESTORE_METHOD', NOW(6), 0
    );
  "
  printf "DROP USER IF EXISTS '%s'@'%%';\nCREATE USER '%s'@'%%' IDENTIFIED BY '%s';\n" \
    "$ROLLBACK_READER" "$ROLLBACK_READER" "$READER_PASSWORD" | root_mysql
  local table
  while IFS= read -r table; do
    root_mysql --execute="GRANT SELECT ON \`$ROLLBACK_DATABASE\`.\`$table\` TO '$ROLLBACK_READER'@'%';"
  done < <(required_reader_tables)
  root_mysql "$ROLLBACK_DATABASE" --execute='UPDATE admin_rollback_source_manifest SET is_verified = 1;'
  root_mysql --execute='SET PERSIST read_only = ON; SET PERSIST super_read_only = ON;'
}

verify_source() {
  require_command docker
  require_command sha256sum
  docker compose version >/dev/null 2>&1 || die "Docker Compose 不可用"
  [[ -n "$READER_PASSWORD_FILE" ]] || die "缺少 --reader-password-file"
  READER_PASSWORD="$(read_secret "$READER_PASSWORD_FILE" "reader-password-file")"
  [[ ${#READER_PASSWORD} -ge 24 ]] || die "reader 密码至少 24 个字符"
  [[ "$READER_PASSWORD" =~ ^[A-Za-z0-9_@%+=:,\.\!-]+$ ]] || die "reader 密码仅允许字母、数字和 _@%+=:,.!-"
  assert_container_layout
  local host_reader_sha container_reader_sha
  host_reader_sha="$(sha256sum -- "$READER_PASSWORD_FILE" | awk '{print $1}')"
  container_reader_sha="$(docker exec "$ROLLBACK_CONTAINER" sha256sum /run/secrets/rollback_db_reader_password | awk '{print $1}')"
  [[ "$host_reader_sha" == "$container_reader_sha" ]] || die "reader-password-file 与容器挂载的 reader secret 不一致"

  local readonly_values manifest_row manifest_id restore_month cutoff backup_sha migration_sha restore_method prepared_at verified grants count table grant_line granted_table usage_grant select_grant_pattern
  readonly_values="$(reader_mysql --batch --skip-column-names --execute='SELECT @@GLOBAL.read_only, @@GLOBAL.super_read_only;')"
  [[ "$readonly_values" == $'1\t1' ]] || die "恢复源尚未同时开启 read_only 与 super_read_only：$readonly_values"

  manifest_row="$(reader_mysql "$ROLLBACK_DATABASE" --batch --skip-column-names --execute="
    SELECT manifest_id, restore_month,
           DATE_FORMAT(cutoff_exclusive, '%Y-%m-%d %H:%i:%s.%f'),
           backup_sha256, migration_manifest_sha256, restore_method,
           DATE_FORMAT(prepared_at, '%Y-%m-%d %H:%i:%s.%f'), is_verified
      FROM admin_rollback_source_manifest
     ORDER BY prepared_at DESC LIMIT 1;
  ")"
  IFS=$'\t' read -r manifest_id restore_month cutoff backup_sha migration_sha restore_method prepared_at verified <<<"$manifest_row"
  [[ -n "$manifest_id" && "$verified" == "1" ]] || die "恢复源 manifest 不存在或未验证"
  [[ "$restore_month" =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]] || die "manifest.restore_month 非法"
  [[ "$cutoff" =~ ^[0-9]{4}-[0-9]{2}-01[[:space:]]00:00:00\.000000$ ]] || die "manifest.cutoff_exclusive 不是月初独占边界：$cutoff"
  [[ "$backup_sha" =~ ^[0-9a-f]{64}$ ]] || die "manifest.backup_sha256 非法"
  MIGRATION_MANIFEST_SHA256="$(sha256sum -- "$MIGRATION_MANIFEST" | awk '{print $1}')"
  [[ "$migration_sha" == "$MIGRATION_MANIFEST_SHA256" ]] || die "恢复源使用的 migration manifest 与当前代码不一致"
  [[ "$restore_method" == "full_backup" || "$restore_method" == "pitr_logical" ]] || die "manifest.restore_method 非法"

  while IFS= read -r table; do
    count="$(reader_mysql --batch --skip-column-names --execute="
      SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = '$ROLLBACK_DATABASE'
         AND TABLE_NAME = '$table'
         AND TABLE_TYPE = 'BASE TABLE' AND ENGINE = 'InnoDB';
    ")"
    [[ "$count" == "1" ]] || die "只读复核发现缺少 InnoDB 基础表：$table"
  done < <(required_source_tables)

  grants="$(reader_mysql --batch --skip-column-names --execute='SHOW GRANTS FOR CURRENT_USER;')"
  usage_grant="GRANT USAGE ON *.* TO \`$ROLLBACK_READER\`@\`%\`"
  select_grant_pattern="^GRANT SELECT ON \`$ROLLBACK_DATABASE\`\.\`([A-Za-z0-9_]+)\` TO \`$ROLLBACK_READER\`@\`%\`$"
  while IFS= read -r grant_line; do
    if [[ "$grant_line" == "$usage_grant" ]]; then
      continue
    fi
    if [[ "$grant_line" =~ $select_grant_pattern ]]; then
      granted_table="${BASH_REMATCH[1]}"
      grep -Fxq "$granted_table" < <(required_reader_tables) || die "reader 账号存在白名单外授权：$grant_line"
      continue
    fi
    die "reader 账号存在非 USAGE/逐表 SELECT 授权：$grant_line"
  done <<< "$grants"
  while IFS= read -r table; do
    grep -Fq "GRANT SELECT ON \`$ROLLBACK_DATABASE\`.\`$table\`" <<<"$grants" || die "reader 账号缺少表级 SELECT 授权：$table"
  done < <(required_reader_tables)

  log "恢复源复核通过：manifest_id=$manifest_id"
  log "restore_month=$restore_month cutoff_exclusive=$cutoff Asia/Shanghai"
  log "backup_sha256=$backup_sha restore_method=$restore_method prepared_at=$prepared_at"
}

prepare_source() {
  require_command docker
  docker compose version >/dev/null 2>&1 || die "Docker Compose 不可用"
  [[ -n "$ROOT_PASSWORD_FILE" ]] || die "缺少 --root-password-file"
  [[ -n "$READER_PASSWORD_FILE" ]] || die "缺少 --reader-password-file"
  validate_backup
  [[ "$CONFIRM_CUTOFF" == "Asia/Shanghai:$EXPECTED_CUTOFF" ]] || die "必须用 --confirm-cutoff 明确确认独占截止点：Asia/Shanghai:$EXPECTED_CUTOFF"
  ROOT_PASSWORD="$(read_secret "$ROOT_PASSWORD_FILE" "root-password-file")"
  READER_PASSWORD="$(read_secret "$READER_PASSWORD_FILE" "reader-password-file")"
  [[ ${#ROOT_PASSWORD} -ge 24 ]] || die "root 密码至少 24 个字符"
  [[ ${#READER_PASSWORD} -ge 24 ]] || die "reader 密码至少 24 个字符"
  [[ "$READER_PASSWORD" =~ ^[A-Za-z0-9_@%+=:,\.\!-]+$ ]] || die "reader 密码仅允许字母、数字和 _@%+=:,.!-"
  [[ "$ROOT_PASSWORD" != "$READER_PASSWORD" ]] || die "root 与 reader 密码不能相同"
  if [[ -n "$COMPOSE_ENV_FILE" ]]; then
    COMPOSE_ENV_FILE="$(canonical_regular_file "$COMPOSE_ENV_FILE" "compose-env-file")"
  fi

  if docker volume inspect "$ROLLBACK_VOLUME" >/dev/null 2>&1; then
    [[ "$(docker volume inspect --format '{{index .Labels "com.docker.compose.volume"}}' "$ROLLBACK_VOLUME")" == "rollback_db_data" ]] || die "同名卷不属于 rollback_db_data，拒绝接管"
    [[ "$CONFIRM_REPLACE" == "$ROLLBACK_VOLUME" ]] || die "恢复源独立卷已存在；确认覆盖必须增加 --confirm-replace $ROLLBACK_VOLUME"
  fi
  if docker network inspect "$ROLLBACK_NETWORK" >/dev/null 2>&1; then
    [[ "$(docker network inspect --format '{{.Internal}}' "$ROLLBACK_NETWORK")" == "true" ]] || die "同名网络不是 internal 网络，拒绝接管"
    [[ "$(docker network inspect --format '{{index .Labels "com.docker.compose.network"}}' "$ROLLBACK_NETWORK")" == "rollback_source" ]] || die "同名网络不属于 rollback_source，拒绝接管"
  fi

  log "启动无宿主端口的独立恢复源容器"
  compose up -d rollback-db
  wait_for_database
  assert_container_layout
  assert_no_unexpected_database

  trap lock_source_best_effort ERR INT TERM
  restore_backup
  assert_no_unexpected_database
  assert_no_executable_objects_or_accounts
  run_migrations
  assert_no_unexpected_database
  assert_no_executable_objects_or_accounts
  assert_source_schema_with_root
  write_verified_manifest_and_reader
  trap - ERR INT TERM
  verify_source
  log "准备完成。应用只能使用 $ROLLBACK_READER；root 密码文件未传入应用容器。"
}

cleanup_source() {
  require_command docker
  [[ "$CONFIRM_CONTAINER" == "$ROLLBACK_CONTAINER" ]] || die "第一次确认必须是 --confirm-container $ROLLBACK_CONTAINER"
  [[ "$CONFIRM_VOLUME" == "$ROLLBACK_VOLUME" ]] || die "第二次确认必须是 --confirm-volume $ROLLBACK_VOLUME"

  if ! docker inspect "$ROLLBACK_CONTAINER" >/dev/null 2>&1; then
    if docker volume inspect "$ROLLBACK_VOLUME" >/dev/null 2>&1; then
      die "恢复源容器不存在，无法证明同名卷归属；拒绝自动删除，请人工核验"
    fi
    log "独立恢复源容器和卷均不存在，无需清理"
    return
  fi
  assert_container_layout
  log "删除已明确确认的独立恢复源容器 $ROLLBACK_CONTAINER"
  docker rm -f "$ROLLBACK_CONTAINER" >/dev/null
  if docker volume inspect "$ROLLBACK_VOLUME" >/dev/null 2>&1; then
    [[ "$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$ROLLBACK_VOLUME")" == "$LAYOUT_PROJECT" ]] || die "恢复源卷 project 标签在删除容器后发生变化，拒绝删除"
    [[ "$(docker volume inspect --format '{{index .Labels "com.docker.compose.volume"}}' "$ROLLBACK_VOLUME")" == "rollback_db_data" ]] || die "恢复源卷逻辑标签不匹配，拒绝删除"
    log "删除已明确确认的独立恢复源卷 $ROLLBACK_VOLUME"
    docker volume rm "$ROLLBACK_VOLUME" >/dev/null
  else
    log "独立恢复源卷不存在"
  fi
  log "清理完成；仅删除已验证归属的恢复源容器和卷，internal 网络保留。生产库未被访问。"
}

case "$COMMAND" in
  validate-backup) validate_backup ;;
  prepare) prepare_source ;;
  verify) verify_source ;;
  cleanup) cleanup_source ;;
  help|-h|--help|'') usage ;;
  *) die "未知子命令：$COMMAND" ;;
esac
