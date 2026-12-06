#!/usr/bin/env bash
set -euo pipefail

# Resolve repo root: cloud agents use /agent/repos/demo-project; local dev uses workspace parent.
if [ -d '/agent/repos/demo-project' ]; then
  cd '/agent/repos/demo-project'
elif [ -f '.cursor/cloud-agent-install.sh' ]; then
  cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
else
  echo 'demo-project repository checkout not found' >&2
  exit 1
fi

command -v git >/dev/null
command -v python3 >/dev/null
git rev-parse --is-inside-work-tree >/dev/null
test -f README.md

echo "demo-project bootstrap ok ($(git rev-parse --short HEAD))"