#!/usr/bin/env bash
# Create the next calver release tag for prod deploys.
#
# Tag format:  vYYYY.MM.DD.N
#   - YYYY.MM.DD : America/Chicago date — matches the team's wall-clock working
#                  day (DST-aware: UTC-6 in winter, UTC-5 in summer). Switch the
#                  TZ assignment below to `CST6` if you want fixed UTC-6 with
#                  no DST adjustment instead.
#   - N          : day-counter; the first release of the day is .1, second .2, ...
#                  Computed by scanning existing tags for today's date.
#
# Usage:
#   pnpm release                          # tag HEAD with the next calver value
#   pnpm release "ship the OTP fix"       # custom annotation message
#   pnpm release --dry-run                # print the would-be tag, don't create it
#
# Safety checks (refuse to tag unless all hold):
#   - On branch `master` (the trunk; prod deploys only from here)
#   - Local master is up to date with origin/master (no unpushed/missing commits)
#   - Working tree is clean (no uncommitted changes)
#   - HEAD is not already tagged with a vYYYY.MM.DD.N tag
#
# After creating the tag, prints the explicit `git push` command. The script
# never pushes on your behalf — pushing a tag triggers `release-prod.yml`,
# which deploys to production. That's not a "fire and forget" action.
#
# The API digest is produced later in release-prod.yml, so this script cannot
# write terraform.tfvars. After that workflow is green, before any local
# terraform apply in infra/envs/prod:
#   pnpm tf:sync-prod-digests

set -euo pipefail

PREFIX='[release]'

DRY_RUN=0
ANNOTATION=''
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      # Print the leading comment block (lines after the shebang, up to the
      # first non-comment line). Robust to edits — no hardcoded line range.
      awk 'NR>1 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "$0"
      exit 0
      ;;
    *)
      if [ -z "$ANNOTATION" ]; then
        ANNOTATION="$arg"
      else
        echo "$PREFIX unexpected extra arg: $arg" >&2
        exit 2
      fi
      ;;
  esac
done

# --- Preflight ---------------------------------------------------------------

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "$PREFIX not inside a git repo" >&2
  exit 1
fi

branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != 'master' ]; then
  echo "$PREFIX refuse: not on master (current: $branch). Prod tags ship from master only." >&2
  exit 1
fi

# Fetch latest refs (tags + remote master) so the up-to-date and tag-collision
# checks below are accurate. Quiet unless something fails.
if ! git fetch --tags origin master >/dev/null 2>&1; then
  echo "$PREFIX warning: git fetch failed; proceeding with local refs" >&2
fi

local_head="$(git rev-parse HEAD)"
remote_head="$(git rev-parse origin/master 2>/dev/null || true)"
if [ -z "$remote_head" ]; then
  echo "$PREFIX refuse: cannot resolve origin/master; configure the remote first" >&2
  exit 1
fi
if [ "$local_head" != "$remote_head" ]; then
  echo "$PREFIX refuse: local master ($local_head) differs from origin/master ($remote_head)." >&2
  echo "$PREFIX run \`git pull --ff-only\` (or push your work) and retry." >&2
  exit 1
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "$PREFIX refuse: working tree has uncommitted changes" >&2
  exit 1
fi

# Reject tagging a commit that already carries a vYYYY.MM.DD.N tag — that's
# almost always a re-run-by-mistake.
existing_on_head="$(git tag --points-at HEAD --list 'v????.??.??.*' | head -n1 || true)"
if [ -n "$existing_on_head" ]; then
  echo "$PREFIX refuse: HEAD is already tagged $existing_on_head" >&2
  echo "$PREFIX (push it with: git push origin $existing_on_head)" >&2
  exit 1
fi

# --- Compute next tag --------------------------------------------------------

today="$(TZ='America/Chicago' date +%Y.%m.%d)"

# `git tag --list` with --sort=-version:refname returns the highest .N first.
# Match `v????.??.??.*` to avoid picking up unrelated tag patterns; pattern is
# fnmatch (glob), not regex, so `?` is "one char" which is exactly what we want
# for fixed-width date fields.
last="$(git tag --list "v${today}.*" --sort=-version:refname | head -n1 || true)"
if [ -z "$last" ]; then
  n=1
else
  # Strip everything up to and including the last dot to get the trailing N.
  n=$(( ${last##*.} + 1 ))
fi
tag="v${today}.${n}"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "$PREFIX would tag HEAD ($local_head) as $tag"
  exit 0
fi

# --- Create the tag ----------------------------------------------------------

if [ -z "$ANNOTATION" ]; then
  ANNOTATION="release ${tag}"
fi

git tag -a "$tag" -m "$ANNOTATION"

echo "$PREFIX created $tag on $local_head"
echo "$PREFIX message: $ANNOTATION"
echo
echo "$PREFIX next step (this triggers the prod deploy):"
echo "$PREFIX     git push origin $tag"
echo
echo "$PREFIX after release-prod.yml is green — before any local terraform apply:"
echo "$PREFIX     pnpm tf:sync-prod-digests"
echo "$PREFIX that writes the new API digest into gitignored terraform.tfvars so a later local apply cannot roll the API back."
