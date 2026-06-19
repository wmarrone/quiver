#!/usr/bin/env bash
# Build quiver-requirement.skill (the installable bundle) from this source folder.
# Usage: ./build-skill.sh   ->   produces quiver-requirement.skill
set -e
cd "$(dirname "$0")"
OUT="quiver-requirement.skill"
rm -f "$OUT"
zip -rq "$OUT" SKILL.md reference -x '*.DS_Store'
echo "built $OUT  (install via Cowork: Save skill -> Settings > Capabilities)"
