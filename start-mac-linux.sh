#!/usr/bin/env sh
set -e
cd "$(dirname "$0")"
npm install
printf '\nCertiChain will run at http://localhost:3000\n'
npm start
