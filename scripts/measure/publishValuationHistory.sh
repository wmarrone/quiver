#!/bin/bash
# Copy the new snapshot onto the chore/valuation-history checkout and push a fast-forward.
# Refuses any argument. Refuses to run unless GITHUB_REF is the default branch.
# Does not create the branch. The only push is a fast-forward.
set -euo pipefail

if [ "$#" -ne 0 ]; then
  echo "refused: unexpected argument" >&2
  exit 1
fi

default_branch="${DEFAULT_BRANCH:-}"
if [ -z "$default_branch" ]; then
  default_branch=master
fi
ref="${GITHUB_REF:-}"
if [ "$ref" != "refs/heads/${default_branch}" ]; then
  echo "refused: not the default branch" >&2
  exit 1
fi

mkdir -p snapshots reports

if [ -n "${VALUATION_INCOMING:-}" ]; then
  sha="$(node -e 'const fs=require("node:fs"); const snap=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!/^[0-9a-f]{40}$/.test(snap.commitSha||"")) process.exit(2); process.stdout.write(snap.commitSha)' "$VALUATION_INCOMING")"
  cp "$VALUATION_INCOMING" "snapshots/${sha}.json"
fi

if [ -n "${VALUATION_TOOL:-}" ]; then
  pnpm --dir "$VALUATION_TOOL" exec tsx "${VALUATION_TOOL}/scripts/measure/rebuildTrend.ts" "$PWD"
fi

git add -- snapshots reports valuation-trend.csv
status="$(git status --porcelain)"
extra="$(printf '%s\n' "$status" | while IFS= read -r line; do
  [ -z "$line" ] && continue
  path="${line:3}"
  case "$path" in
    snapshots/*|reports/*|valuation-trend.csv) ;;
    *) printf '%s\n' "$path" ;;
  esac
done)"
if [ -n "$extra" ]; then
  echo "refused: path outside the valuation allowlist" >&2
  exit 1
fi

if [ -z "$status" ]; then
  echo "nothing to publish"
  exit 0
fi

git -c user.email="valuation-bot@users.noreply.github.com" -c user.name="valuation" commit -m "valuation snapshot"
git push origin HEAD:refs/heads/chore/valuation-history
