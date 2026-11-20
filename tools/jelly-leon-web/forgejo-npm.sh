#!/usr/bin/env bash
# Bouw in een eigen werkboom in de jobcontainer. De gedeelde checkout dient als bron en ontvangt de dist.
set -euo pipefail
bron=$(git rev-parse --show-toplevel)
bouwmap=$(mktemp -d "${RUNNER_TEMP:?}/jlw-npm.XXXXXXXX")
git worktree add --quiet --detach "$bouwmap" HEAD
trap 'git -C "$bron" worktree remove --force "$bouwmap"' EXIT
cd "$bouwmap"
npm ci --no-audit --no-fund
for opdracht in "$@"; do
  npm run "$opdracht"
done
if [[ -d dist ]]; then
  mkdir -p "$bron/dist"
  cp -a dist/. "$bron/dist/"
fi
