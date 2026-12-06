#!/usr/bin/env bash
set -euo pipefail

PORT=8080
if [ -d '/agent/repos/demo-project' ]; then
  cd '/agent/repos/demo-project'
elif [ -f '.cursor/start.sh' ]; then
  cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
else
  echo 'demo-project repository checkout not found' >&2
  exit 1
fi

if ss -tln 2>/dev/null | grep -q ":${PORT} "; then
  echo "HTTP server already listening on ${PORT}"
  exit 0
fi

exec python3 -m http.server "${PORT}" --bind 127.0.0.1