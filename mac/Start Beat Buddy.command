#!/bin/bash
set -e
cd "$(dirname "$0")/Studio"
echo 'Beat Buddy for Mac — THIS IS IN BETA AND VERY LIKELY BROKEN'
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)'; then
  echo 'Install Node.js 22 or newer from https://nodejs.org and try again.'
  exit 1
fi
export PORT=0
exec node server.mjs "$@"
