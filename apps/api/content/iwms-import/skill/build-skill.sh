#!/usr/bin/env bash
# Build quiver-import-prep.skill (the installable bundle) from this source folder.
# Usage: ./build-skill.sh   ->   produces quiver-import-prep.skill
set -e
cd "$(dirname "$0")"
OUT="quiver-import-prep.skill"
rm -f "$OUT"
zip -rq "$OUT" SKILL.md reference -x '*.DS_Store'
echo "built $OUT  (install via Cowork: Save skill -> Settings > Capabilities)"
