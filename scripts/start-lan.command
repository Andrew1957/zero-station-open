#!/bin/bash
set -eu
cd "$(dirname "$0")"
if [ -f serve.mjs ]; then cd ..; fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)'; then
  echo '请安装 Node.js 22 或更高版本，然后再启动小队服务。'
  exit 1
fi
echo '保持这个窗口打开。完成游戏后按 Control-C 停止。'
exec node scripts/serve.mjs --lan
