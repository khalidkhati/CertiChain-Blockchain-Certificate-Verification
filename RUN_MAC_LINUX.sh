#!/usr/bin/env sh
cd "$(dirname "$0")/application" || exit 1
npm install
npm start
