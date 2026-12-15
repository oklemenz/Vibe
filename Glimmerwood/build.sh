#!/usr/bin/env bash
# Bundles main.js + game/ + engine/ into game.js (a classic script, so index.html also runs from file://).
set -euo pipefail
cd "$(dirname "$0")"
npx --yes esbuild@0.24 main.js --bundle --format=iife --target=es2020 --outfile=game.js "$@"
