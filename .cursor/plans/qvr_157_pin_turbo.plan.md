---
name: QVR-157 pin turbo
overview: Pin the root turbo dependency to the exact version the lockfile already resolves, and fail CI if it drifts back to latest or a range.
isProject: false
---

# QVR-157 R1: pin turbo

## Goal

AC1. The root `package.json` names an exact `turbo` version, and a self-test fails when that specifier is `latest`, a range, or missing.

## Version

`2.11.7`. The root importer in `pnpm-lock.yaml` (`.:` / `devDependencies.turbo`) already resolved `turbo` to `2.11.7` while the specifier was `latest`. The lockfile has one `turbo@` entry, `turbo@2.11.7`, plus the matching platform packages at the same version. Nothing else in the workspace depends on `turbo`, so there was no second version to choose. This change does not upgrade or downgrade the binary.

## Files

- `package.json` — `devDependencies.turbo` from `latest` to `2.11.7`
- `pnpm-lock.yaml` — that importer's `specifier` line only, from `latest` to `2.11.7`. The resolved `version` stays `2.11.7`
- `.github/scripts/pin-turbo.test.sh` — the AC1 self-test
- `.github/workflows/ci-pr.yml` — the existing `changes` job runs that script. The job name stays `classify changed paths`
- `.github/scripts/classify-pr-paths.test.sh` — the changes-job step count moves from 3 to 4, the new step has no `if`, and its `run` is the pin script
- `.cursor/plans/qvr_157_pin_turbo.plan.md` — this file

## AC1 test

`pin-turbo.test.sh` reads a `package.json` with `jq`. `dependencies.turbo` and `devDependencies.turbo` must include at least one value, and every value that is set must be an exact `MAJOR.MINOR.PATCH` (optional prerelease). It rejects `latest`, `^`, `~`, `>`, `<`, `*`, `x`, `X`, `||`, a space, a missing turbo key, and a mixed pair where one side is exact and the other is `latest`.

The passing case is an exact `2.11.7` devDependency. The failing cases include `latest`, a caret range, and `*`. The same check is applied to the root `package.json`, so putting `latest` back turns the script red.

The `changes` job runs it on every ci-pr, including a plan-only pull request. No new job, and no required-check name changes.

Out of scope: the Turbo cache (R2), the workflow changes in R3–R8, any other dependency bumps, and sanitize MySQL (QVR-207).
