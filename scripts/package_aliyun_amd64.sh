#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARTIFACT_ROOT="$ROOT_DIR/deploy_artifacts"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
PACKAGE_NAME="ceodashboard-aliyun-amd64-deploy-$TIMESTAMP"
WORK_DIR="$ARTIFACT_ROOT/$PACKAGE_NAME"
IMAGE_REPO="${IMAGE_REPO:-ceodashboard-cockpit}"
IMAGE_TAG="${IMAGE_TAG:-aliyun-amd64-$TIMESTAMP}"
IMAGE_NAME="$IMAGE_REPO:$IMAGE_TAG"
MYSQL_IMAGE="${MYSQL_IMAGE:-mysql:8.4}"
PLATFORM="${PLATFORM:-linux/amd64}"
INCLUDE_ENV=1
SKIP_BUILD=0
ENV_FILE="$ROOT_DIR/cockpit/.env.local"

usage() {
  cat <<'USAGE'
Usage:
  bash scripts/package_aliyun_amd64.sh [options]

Options:
  --include-env          Copy a runtime env file into the package after validation. This is the default.
  --without-env          Do not package .env; install.sh will stop after creating .env.example.
  --env-file PATH        Runtime env file to package. Defaults to cockpit/.env.local.
  --skip-build           Reuse an existing ceodashboard-cockpit image with the requested tag.
  -h, --help             Show this help.

Examples:
  bash scripts/package_aliyun_amd64.sh
  bash scripts/package_aliyun_amd64.sh --include-env --env-file /c/Users/22720/Desktop/.env.local
  bash scripts/package_aliyun_amd64.sh --without-env
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --include-env)
      INCLUDE_ENV=1
      shift
      ;;
    --without-env)
      INCLUDE_ENV=0
      shift
      ;;
    --env-file)
      if [[ $# -lt 2 ]]; then
        echo "Missing value for --env-file" >&2
        exit 1
      fi
      ENV_FILE="$2"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

require_file() {
  local file="$1"
  if [[ ! -f "$file" ]]; then
    echo "Required file missing: $file" >&2
    exit 1
  fi
}

env_value() {
  local file="$1"
  local key="$2"
  awk -v key="$key" '
    BEGIN { FS = "=" }
    $0 ~ "^[[:space:]]*#" { next }
    {
      rawKey = $1
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", rawKey)
    }
    rawKey == key {
      sub(/^[^=]*=/, "")
      gsub(/\r$/, "")
      print
      exit
    }
  ' "$file"
}

env_has_value() {
  local file="$1"
  local key="$2"
  local value
  value="$(env_value "$file" "$key" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  [[ -n "$value" ]]
}

set_env_value() {
  local file="$1"
  local key="$2"
  local value="$3"
  local tmp
  tmp="$(mktemp)"
  awk -v key="$key" -v value="$value" '
    BEGIN { done = 0 }
    $0 ~ "^[[:space:]]*" key "[[:space:]]*=" && done == 0 {
      print key "=" value
      done = 1
      next
    }
    { print }
    END {
      if (done == 0) print key "=" value
    }
  ' "$file" > "$tmp"
  mv "$tmp" "$file"
}

write_env_example() {
  local file="$1"
  cat > "$file" <<'ENV'
# 更新时间: 2026-07-20 15:50:00 CST
# 更新内容: 增加可选的独立只读备份恢复源连接；真实密钥只写服务器 .env，不写源码。

DB_HOST=db
DB_PORT=3306
DB_USERNAME=root
DB_PASSWORD=change-this-mysql-password
DB_NAME=ceo_dashboard
PORT=5174
COCKPIT_PORT=5174
APP_IMAGE_REPO=ceodashboard-cockpit
APP_IMAGE_TAG=replace-with-package-image-tag

# 可选：只在准备好 docker-compose.rollback.yml 的独立只读恢复源后填写。
ROLLBACK_DB_HOST=
ROLLBACK_DB_PORT=
ROLLBACK_DB_NAME=
ROLLBACK_DB_USERNAME=
ROLLBACK_DB_PASSWORD=

DASHSCOPE_API_KEY=
DASHSCOPE_MODEL=qwen3.7-max-2026-05-20
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
DASHSCOPE_ENABLE_THINKING=false

COMPUTE_API_BASE_URL=
COMPUTE_API_TOKEN=
COMPUTE_PLATFORM_BOARD_PATH=/api/v1/customer-management/getPlatformBoard
COMPUTE_CUSTOMER_BOARD_PATH=/api/v1/customer-management/getCustomerBoardList
ENV
}

normalize_server_env() {
  local file="$1"
  set_env_value "$file" "DB_HOST" "db"
  set_env_value "$file" "DB_PORT" "3306"
  set_env_value "$file" "PORT" "5174"
  set_env_value "$file" "COCKPIT_PORT" "5174"
  set_env_value "$file" "APP_IMAGE_REPO" "$IMAGE_REPO"
  set_env_value "$file" "APP_IMAGE_TAG" "$IMAGE_TAG"

  if ! env_has_value "$file" "DB_USERNAME"; then
    set_env_value "$file" "DB_USERNAME" "root"
  fi
  if ! env_has_value "$file" "DB_NAME"; then
    set_env_value "$file" "DB_NAME" "ceo_dashboard"
  fi
  if ! env_has_value "$file" "DASHSCOPE_MODEL"; then
    set_env_value "$file" "DASHSCOPE_MODEL" "qwen3.7-max-2026-05-20"
  fi
  if ! env_has_value "$file" "DASHSCOPE_BASE_URL"; then
    set_env_value "$file" "DASHSCOPE_BASE_URL" "https://dashscope.aliyuncs.com/compatible-mode/v1"
  fi
  if ! env_has_value "$file" "DASHSCOPE_ENABLE_THINKING"; then
    set_env_value "$file" "DASHSCOPE_ENABLE_THINKING" "false"
  fi
  if ! env_has_value "$file" "COMPUTE_PLATFORM_BOARD_PATH"; then
    set_env_value "$file" "COMPUTE_PLATFORM_BOARD_PATH" "/api/v1/customer-management/getPlatformBoard"
  fi
  if ! env_has_value "$file" "COMPUTE_CUSTOMER_BOARD_PATH"; then
    set_env_value "$file" "COMPUTE_CUSTOMER_BOARD_PATH" "/api/v1/customer-management/getCustomerBoardList"
  fi
}

validate_env_file() {
  local file="$1"
  local missing=()
  local required_keys=(DB_HOST DB_PORT DB_USERNAME DB_PASSWORD DB_NAME DASHSCOPE_API_KEY APP_IMAGE_REPO APP_IMAGE_TAG)

  for key in "${required_keys[@]}"; do
    if ! env_has_value "$file" "$key"; then
      missing+=("$key")
    fi
  done

  if [[ ${#missing[@]} -gt 0 ]]; then
    echo "Runtime env validation failed. Empty required keys: ${missing[*]}" >&2
    echo "Do not commit secrets; fill them in the source env file or server .env before packaging with --include-env." >&2
    exit 1
  fi

  local compute_base_set=0
  local compute_token_set=0
  env_has_value "$file" "COMPUTE_API_BASE_URL" && compute_base_set=1
  env_has_value "$file" "COMPUTE_API_TOKEN" && compute_token_set=1
  if [[ "$compute_base_set" -ne "$compute_token_set" ]]; then
    echo "Runtime env validation failed. COMPUTE_API_BASE_URL and COMPUTE_API_TOKEN must be set together or both left empty." >&2
    exit 1
  fi

  echo "Runtime env validation:"
  for key in DB_HOST DB_PORT DB_USERNAME DB_PASSWORD DB_NAME DASHSCOPE_API_KEY COMPUTE_API_BASE_URL COMPUTE_API_TOKEN APP_IMAGE_REPO APP_IMAGE_TAG; do
    if env_has_value "$file" "$key"; then
      echo "  $key=SET"
    else
      echo "  $key=EMPTY"
    fi
  done
}

write_env_key_status() {
  local target="$1"
  local file="$2"
  {
    echo "# 更新时间: 2026-07-10 17:20:59 CST"
    echo "# 更新内容: 记录阿里云 AMD64 交付包运行时关键环境变量是否已设置，不包含任何密钥明文。"
    echo
    if [[ ! -f "$file" ]]; then
      echo "ENV_FILE=MISSING"
      return
    fi
    for key in APP_IMAGE_REPO APP_IMAGE_TAG DB_HOST DB_PORT DB_USERNAME DB_PASSWORD DB_NAME DASHSCOPE_API_KEY COMPUTE_API_BASE_URL COMPUTE_API_TOKEN ROLLBACK_DB_HOST ROLLBACK_DB_PORT ROLLBACK_DB_NAME ROLLBACK_DB_USERNAME ROLLBACK_DB_PASSWORD; do
      if env_has_value "$file" "$key"; then
        echo "$key=SET"
      else
        echo "$key=EMPTY"
      fi
    done
  } > "$target"
}

write_version_file() {
  local target="$1"
  local git_commit="unknown"
  local git_branch="unknown"
  local git_dirty="unknown"
  git_commit="$(git -C "$ROOT_DIR" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)"
  git_branch="$(git -C "$ROOT_DIR" branch --show-current 2>/dev/null || echo unknown)"
  if git -C "$ROOT_DIR" diff --quiet --ignore-submodules -- && git -C "$ROOT_DIR" diff --cached --quiet --ignore-submodules --; then
    git_dirty="false"
  else
    git_dirty="true"
  fi
  {
    echo "# 更新时间: 2026-07-10 17:20:59 CST"
    echo "# 更新内容: 记录阿里云 AMD64 交付包版本、镜像与 Git 提交，便于运维验收和回滚追踪。"
    echo
    echo "package=$PACKAGE_NAME"
    echo "built_at=$TIMESTAMP"
    echo "platform=$PLATFORM"
    echo "app_image=$IMAGE_NAME"
    echo "mysql_image=$MYSQL_IMAGE"
    echo "git_branch=$git_branch"
    echo "git_commit=$git_commit"
    echo "git_dirty=$git_dirty"
  } > "$target"
}

image_platform() {
  docker image inspect "$1" --format '{{.Os}}/{{.Architecture}}' 2>/dev/null || true
}

require_image_platform() {
  local image="$1"
  local expected="$2"
  local actual
  actual="$(image_platform "$image")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Image platform check failed: $image is ${actual:-missing}, expected $expected" >&2
    exit 1
  fi
}

save_image_gzip() {
  local image="$1"
  local target="$2"
  docker save "$image" | gzip -c > "$target"
}

write_server_script() {
  local target="$1"
  local mode="$2"
  local flow="${3:-normal}"
  cat > "$target" <<SCRIPT
#!/usr/bin/env bash
# 更新时间: 2026-07-22 14:10:00 CST
# 更新内容: 阿里云 AMD64 ${mode}脚本先建立迁移台账，再按共享 manifest 的依赖顺序升级；迁移清单改用 fd 3 读取，避免只执行第一条迁移；迁移前停止旧 cockpit，成功后重新启动并等待 /api/health 就绪。
FLOW="${flow}"
SCRIPT
  cat >> "$target" <<'SCRIPT'

set -euo pipefail

DEPLOY_DIR="/opt/ceodashboard"
WIPE_DATA=0
for arg in "$@"; do
  case "$arg" in
    --wipe-data)
      if [[ "$FLOW" != "reinstall" ]]; then
        echo "--wipe-data 只能用于 reinstall.sh。" >&2
        exit 1
      fi
      WIPE_DATA=1
      ;;
    -*)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
    *)
      DEPLOY_DIR="$arg"
      ;;
  esac
done
PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  else
    docker-compose "$@"
  fi
}

env_value() {
  local file="$1"
  local key="$2"
  awk -v key="$key" '
    BEGIN { FS = "=" }
    $0 ~ "^[[:space:]]*#" { next }
    {
      rawKey = $1
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", rawKey)
    }
    rawKey == key {
      sub(/^[^=]*=/, "")
      gsub(/\r$/, "")
      gsub(/^[[:space:]]+|[[:space:]]+$/, "")
      if (($0 ~ /^".*"$/) || ($0 ~ /^'\''.*'\''$/)) {
        $0 = substr($0, 2, length($0) - 2)
      }
      print
      exit
    }
  ' "$file"
}

env_has_value() {
  local file="$1"
  local key="$2"
  local value
  value="$(env_value "$file" "$key")"
  [[ -n "$value" ]]
}

load_images() {
  if [[ ! -d "$PACKAGE_DIR/images" ]]; then
    echo "Missing images directory: $PACKAGE_DIR/images" >&2
    exit 1
  fi
  shopt -s nullglob
  local image
  local loaded=0
  for image in "$PACKAGE_DIR"/images/*.tar.gz "$PACKAGE_DIR"/images/*.tar; do
    echo "Loading image: $(basename "$image")"
    case "$image" in
      *.tar.gz) gzip -dc "$image" | docker load ;;
      *.tar) docker load -i "$image" ;;
    esac
    loaded=1
  done
  if [[ "$loaded" -eq 0 ]]; then
    echo "No Docker image archives found in $PACKAGE_DIR/images" >&2
    exit 1
  fi
}

copy_runtime_files() {
  mkdir -p "$DEPLOY_DIR/docker/db-init" "$DEPLOY_DIR/docker/migrations" "$DEPLOY_DIR/scripts" "$DEPLOY_DIR/doc"
  cp "$PACKAGE_DIR/docker-compose.yml" "$DEPLOY_DIR/docker-compose.yml"
  cp "$PACKAGE_DIR/docker-compose.aliyun.yml" "$DEPLOY_DIR/docker-compose.aliyun.yml"
  cp "$PACKAGE_DIR/docker-compose.rollback.yml" "$DEPLOY_DIR/docker-compose.rollback.yml"
  cp "$PACKAGE_DIR/.env.example" "$DEPLOY_DIR/.env.example"
  cp "$PACKAGE_DIR/docker/rollback-source.env.example" "$DEPLOY_DIR/docker/rollback-source.env.example"
  cp "$PACKAGE_DIR/scripts/prepare_business_rollback_source.sh" "$DEPLOY_DIR/scripts/prepare_business_rollback_source.sh"
  chmod +x "$DEPLOY_DIR/scripts/prepare_business_rollback_source.sh"
  cp "$PACKAGE_DIR/scripts/rollback-migration-manifest.tsv" "$DEPLOY_DIR/scripts/rollback-migration-manifest.tsv"
  cp "$PACKAGE_DIR/doc/business-data-rollback.md" "$DEPLOY_DIR/doc/business-data-rollback.md"
  cp "$PACKAGE_DIR/docker/db-init/ceo_dashboard_full.sql" "$DEPLOY_DIR/docker/db-init/ceo_dashboard_full.sql"
  if [[ ! -f "$PACKAGE_DIR/docker/migrations/manifest.tsv" ]]; then
    echo "Missing migration manifest: $PACKAGE_DIR/docker/migrations/manifest.tsv" >&2
    exit 1
  fi
  find "$DEPLOY_DIR/docker/migrations" -maxdepth 1 -type f \( -name '*.sql' -o -name 'manifest.tsv' \) -delete
  cp "$PACKAGE_DIR/docker/migrations/manifest.tsv" "$DEPLOY_DIR/docker/migrations/manifest.tsv"
  cp "$PACKAGE_DIR"/docker/migrations/*.sql "$DEPLOY_DIR/docker/migrations/"

  if [[ -f "$PACKAGE_DIR/.env" ]]; then
    if [[ -f "$DEPLOY_DIR/.env" ]]; then
      cp "$DEPLOY_DIR/.env" "$DEPLOY_DIR/.env.backup-$(date +%Y%m%d-%H%M%S)"
    fi
    cp "$PACKAGE_DIR/.env" "$DEPLOY_DIR/.env"
  elif [[ ! -f "$DEPLOY_DIR/.env" ]]; then
    cp "$PACKAGE_DIR/.env.example" "$DEPLOY_DIR/.env"
    echo "Created $DEPLOY_DIR/.env from .env.example."
    echo "Fill real DB_PASSWORD, DASHSCOPE_API_KEY and APP_IMAGE_TAG, then rerun this script." >&2
    exit 1
  fi
}

validate_runtime_env() {
  local env_file="$DEPLOY_DIR/.env"
  local missing=()
  local key
  for key in APP_IMAGE_REPO APP_IMAGE_TAG DB_HOST DB_PORT DB_USERNAME DB_PASSWORD DB_NAME DASHSCOPE_API_KEY; do
    if ! env_has_value "$env_file" "$key"; then
      missing+=("$key")
    fi
  done

  if [[ "${#missing[@]}" -gt 0 ]]; then
    echo "Runtime env validation failed. Empty required keys: ${missing[*]}" >&2
    exit 1
  fi

  if [[ "$(env_value "$env_file" DB_PASSWORD)" == "change-this-mysql-password" ]]; then
    echo "Runtime env validation failed. DB_PASSWORD still uses the example placeholder." >&2
    exit 1
  fi

  if [[ "$(env_value "$env_file" APP_IMAGE_TAG)" == "replace-with-package-image-tag" ]]; then
    echo "Runtime env validation failed. APP_IMAGE_TAG still uses the example placeholder." >&2
    exit 1
  fi

  local compute_base_set=0
  local compute_token_set=0
  env_has_value "$env_file" "COMPUTE_API_BASE_URL" && compute_base_set=1
  env_has_value "$env_file" "COMPUTE_API_TOKEN" && compute_token_set=1
  if [[ "$compute_base_set" -ne "$compute_token_set" ]]; then
    echo "Runtime env validation failed. COMPUTE_API_BASE_URL and COMPUTE_API_TOKEN must be set together or both left empty." >&2
    exit 1
  fi
}

ensure_migration_table() {
  compose -f docker-compose.yml exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(64) NOT NULL, description VARCHAR(255) NOT NULL, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (version)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"'
}

migration_is_applied() {
  local version="$1"
  compose -f docker-compose.yml exec -T db sh -c 'mysql -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "SELECT version FROM schema_migrations"' \
    | grep -Fxq "$version"
}

record_migration() {
  local version="$1"
  local filename="$2"
  printf "INSERT INTO schema_migrations (version, description) VALUES ('%s', '%s') ON DUPLICATE KEY UPDATE description = VALUES(description);\n" "$version" "$filename" \
    | compose -f docker-compose.yml exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
}

phase_rank() {
  case "$1" in
    base) echo 0 ;;
    integrity) echo 1 ;;
    runtime) echo 2 ;;
    maintenance) echo 3 ;;
    compute) echo 4 ;;
    presale) echo 5 ;;
    account) echo 6 ;;
    customer) echo 7 ;;
    daily) echo 8 ;;
    cleanup) echo 9 ;;
    *) return 1 ;;
  esac
}

run_migrations() {
  local manifest="$DEPLOY_DIR/docker/migrations/manifest.tsv"
  if [[ ! -f "$manifest" ]]; then
    echo "Missing migration manifest: $manifest" >&2
    exit 1
  fi

  ensure_migration_table
  local previous_phase_rank=-1
  local version filename phase required migration current_phase_rank
  # 用 fd 3 读清单：循环内的 docker compose exec 会吞掉标准输入，导致只执行第一条迁移。
  while IFS='|' read -r version filename phase required <&3; do
    [[ -z "$version" || "$version" == \#* ]] && continue
    if [[ ! "$version" =~ ^[0-9]{8}_[a-z0-9_]+$ || ! "$filename" =~ ^[A-Za-z0-9_.-]+\.sql$ ]]; then
      echo "Invalid migration manifest row: $version|$filename|$phase|$required" >&2
      exit 1
    fi
    current_phase_rank="$(phase_rank "$phase")" || {
      echo "Invalid migration phase for $version: $phase" >&2
      exit 1
    }
    if (( current_phase_rank < previous_phase_rank )); then
      echo "Migration phase order regressed at $version: $phase" >&2
      exit 1
    fi
    case "$required" in
      required|optional) ;;
      *) echo "Invalid migration requirement for $version: $required" >&2; exit 1 ;;
    esac
    previous_phase_rank="$current_phase_rank"
    migration="$DEPLOY_DIR/docker/migrations/$filename"
    if [[ ! -f "$migration" ]]; then
      echo "Missing migration file: $migration" >&2
      exit 1
    fi
    if migration_is_applied "$version"; then
      echo "Skipping applied migration: $version"
      continue
    fi
    echo "Running migration [$phase]: $filename"
    compose -f docker-compose.yml exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' < "$migration"
    record_migration "$version" "$filename"
  done 3< "$manifest"
}

wait_database() {
  echo "Waiting for MySQL ..."
  for _ in $(seq 1 120); do
    if compose -f docker-compose.yml exec -T db sh -c 'mysqladmin ping -h 127.0.0.1 -uroot -p"$MYSQL_ROOT_PASSWORD" --silent' >/dev/null 2>&1; then
      echo "MySQL is ready."
      return
    fi
    sleep 1
  done

  echo "MySQL readiness check timed out after 120s. Recent logs:" >&2
  compose -f docker-compose.yml logs --tail 120 db >&2 || true
  exit 1
}

wait_health() {
  if ! command -v curl >/dev/null 2>&1; then
    echo "curl is required for the deployment health check." >&2
    exit 1
  fi

  local port
  port="$(env_value "$DEPLOY_DIR/.env" COCKPIT_PORT)"
  port="${port:-5174}"
  local url="http://127.0.0.1:${port}/api/health"
  local response=""
  echo "Waiting for $url ..."
  for _ in $(seq 1 120); do
    if response="$(curl -fsS "$url" 2>/dev/null)"; then
      if printf '%s' "$response" | grep -q '"aiAvailable":true'; then
        echo "Health check OK: $response"
        return
      fi
      echo "Health check responded, but aiAvailable is not true: $response" >&2
      exit 1
    fi
    sleep 1
  done

  echo "Health check timed out after 120s. Recent logs:" >&2
  compose -f docker-compose.yml logs --tail 120 cockpit db >&2 || true
  exit 1
}

SCRIPT

  if [[ "$flow" == "reinstall" ]]; then
    cat >> "$target" <<'SCRIPT'
require_wipe_flag() {
  if [[ "$WIPE_DATA" -ne 1 ]]; then
    echo "reinstall.sh 会清空数据库卷 ceodashboard_db_data，并用交付包内的快照重新初始化。" >&2
    echo "该操作只影响本 compose 项目声明的容器与卷，不会触碰服务器上的其他数据。" >&2
    echo "确认后请重新执行：bash reinstall.sh $DEPLOY_DIR --wipe-data" >&2
    exit 1
  fi
}

backup_database() {
  mkdir -p "$DEPLOY_DIR/backups"
  local backup="$DEPLOY_DIR/backups/pre-wipe-$(date +%Y%m%d-%H%M%S).sql.gz"
  echo "Backing up current database to $backup ..."
  if ! compose -f docker-compose.yml exec -T db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --events "$MYSQL_DATABASE"' </dev/null | gzip -c > "$backup"; then
    echo "Database backup failed; aborting before any data is wiped." >&2
    exit 1
  fi
  if [[ ! -s "$backup" ]]; then
    echo "Database backup is empty; aborting before any data is wiped." >&2
    exit 1
  fi
  echo "Backup complete: $backup"
}

wipe_database_volume() {
  echo "Removing this project's containers and database volume ..."
  compose -f docker-compose.yml down -v
}

assert_seeded() {
  local manifest="$DEPLOY_DIR/docker/migrations/manifest.tsv"
  local expected applied
  expected="$(awk 'NF && $0 !~ /^[[:space:]]*#/' "$manifest" | wc -l | tr -d '[:space:]')"
  applied="$(compose -f docker-compose.yml exec -T db sh -c 'mysql -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "SELECT COUNT(*) FROM schema_migrations"' </dev/null | tr -d '[:space:]')"
  if [[ -z "$applied" ]] || (( applied < expected )); then
    echo "Seed check failed: schema_migrations has ${applied:-0} rows, expected at least $expected." >&2
    echo "交付包快照 docker/db-init/ceo_dashboard_full.sql 未能正确导入。" >&2
    exit 1
  fi
  echo "Seed check OK: schema_migrations has $applied rows."
}

require_wipe_flag
load_images
copy_runtime_files
cd "$DEPLOY_DIR"
validate_runtime_env
compose -f docker-compose.yml up -d db
wait_database
backup_database
wipe_database_volume
compose -f docker-compose.yml up -d db
wait_database
assert_seeded
run_migrations
compose -f docker-compose.yml up -d cockpit
wait_health
compose -f docker-compose.yml ps
SCRIPT
  else
    cat >> "$target" <<'SCRIPT'
load_images
copy_runtime_files
cd "$DEPLOY_DIR"
validate_runtime_env
compose -f docker-compose.yml up -d db
wait_database
compose -f docker-compose.yml stop cockpit
run_migrations
compose -f docker-compose.yml up -d cockpit
wait_health
compose -f docker-compose.yml ps
SCRIPT
  fi
  chmod +x "$target"
}

require_file "$ROOT_DIR/cockpit/Dockerfile.prod"
require_file "$ROOT_DIR/docker-compose.aliyun.yml"
require_file "$ROOT_DIR/docker-compose.rollback.yml"
require_file "$ROOT_DIR/docker/db-init/ceo_dashboard_full.sql"
require_file "$ROOT_DIR/docker/rollback-source.env.example"
require_file "$ROOT_DIR/scripts/prepare_business_rollback_source.sh"
require_file "$ROOT_DIR/doc/business-data-rollback.md"
require_file "$ROOT_DIR/cockpit/server/migration-manifest.tsv"
require_file "$ROOT_DIR/cockpit/scripts/prepare_migration_bundle.mjs"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required to validate and prepare the migration bundle." >&2
  exit 1
fi

rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/images" "$WORK_DIR/docker/db-init" "$WORK_DIR/docker/migrations" "$WORK_DIR/scripts" "$WORK_DIR/doc"
node "$ROOT_DIR/cockpit/scripts/prepare_migration_bundle.mjs" "$WORK_DIR/docker/migrations"

if [[ "$INCLUDE_ENV" -eq 1 ]]; then
  require_file "$ENV_FILE"
  sed 's/\r$//' "$ENV_FILE" > "$WORK_DIR/.env"
  normalize_server_env "$WORK_DIR/.env"
  validate_env_file "$WORK_DIR/.env"
fi

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  docker buildx build \
    --platform "$PLATFORM" \
    -f "$ROOT_DIR/cockpit/Dockerfile.prod" \
    -t "$IMAGE_NAME" \
    --load \
    "$ROOT_DIR/cockpit"
elif ! docker image inspect "$IMAGE_NAME" >/dev/null 2>&1; then
  echo "Skip-build requested, but $IMAGE_NAME does not exist locally." >&2
  exit 1
fi

require_image_platform "$IMAGE_NAME" "$PLATFORM"

docker pull --platform "$PLATFORM" "$MYSQL_IMAGE"
require_image_platform "$MYSQL_IMAGE" "$PLATFORM"

APP_IMAGE_TAR_NAME="${IMAGE_REPO//\//_}-$IMAGE_TAG.tar.gz"
MYSQL_IMAGE_TAR_NAME="${MYSQL_IMAGE//[:\/]/-}-amd64.tar.gz"
save_image_gzip "$IMAGE_NAME" "$WORK_DIR/images/$APP_IMAGE_TAR_NAME"
save_image_gzip "$MYSQL_IMAGE" "$WORK_DIR/images/$MYSQL_IMAGE_TAR_NAME"

cp "$ROOT_DIR/docker-compose.aliyun.yml" "$WORK_DIR/docker-compose.yml"
cp "$ROOT_DIR/docker-compose.aliyun.yml" "$WORK_DIR/docker-compose.aliyun.yml"
cp "$ROOT_DIR/docker-compose.rollback.yml" "$WORK_DIR/docker-compose.rollback.yml"
cp "$ROOT_DIR/docker/db-init/ceo_dashboard_full.sql" "$WORK_DIR/docker/db-init/ceo_dashboard_full.sql"
cp "$ROOT_DIR/docker/rollback-source.env.example" "$WORK_DIR/docker/rollback-source.env.example"
cp "$ROOT_DIR/scripts/prepare_business_rollback_source.sh" "$WORK_DIR/scripts/prepare_business_rollback_source.sh"
chmod +x "$WORK_DIR/scripts/prepare_business_rollback_source.sh"
cp "$ROOT_DIR/cockpit/server/migration-manifest.tsv" "$WORK_DIR/scripts/rollback-migration-manifest.tsv"
cp "$ROOT_DIR/doc/business-data-rollback.md" "$WORK_DIR/doc/business-data-rollback.md"
write_env_example "$WORK_DIR/.env.example"
write_env_key_status "$WORK_DIR/ENV_KEY_STATUS.txt" "$WORK_DIR/.env"
write_version_file "$WORK_DIR/VERSION.txt"

write_server_script "$WORK_DIR/install.sh" "首次安装"
write_server_script "$WORK_DIR/update.sh" "更新"
write_server_script "$WORK_DIR/reinstall.sh" "重装（备份并清空数据库卷，用交付包快照重新初始化）" "reinstall"

(
  cd "$ARTIFACT_ROOT"
  tar -czf "$PACKAGE_NAME.tar.gz" "$PACKAGE_NAME"
)

echo "Package created:"
echo "  $WORK_DIR"
echo "  $ARTIFACT_ROOT/$PACKAGE_NAME.tar.gz"
