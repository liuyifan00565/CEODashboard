#!/usr/bin/env bash
# 更新时间: 2026-08-03 CST
# 更新内容: 新增 Git 钩子安装脚本，把 core.hooksPath 指向版本化的 scripts/githooks。
#
# 用法: bash scripts/githooks/install.sh
# 每个克隆仓库的人都要执行一次；core.hooksPath 是本地配置，不随仓库分发。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

chmod +x scripts/githooks/pre-commit
git config core.hooksPath scripts/githooks

echo "OK: core.hooksPath -> scripts/githooks"
echo "已启用 pre-commit 种子数据门禁；用 git commit --no-verify 可临时绕过。"
