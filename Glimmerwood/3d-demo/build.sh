#!/usr/bin/env bash
# Bundles src/main.js + three into game.js (a classic script, so index.html also runs from file://).
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules/three ] || npm install --no-audit --no-fund
npx --yes esbuild@0.24 src/main.js --bundle --format=iife --target=es2020 --outfile=game.js --minify "$@"
