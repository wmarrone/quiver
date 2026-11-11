---
name: QVR-108 CI plan
overview: Write a plan-only build plan for QVR-108 on branch QVR-108. It locks the gitleaks job and the ingest-guard job from LeBron’s spec, and it keeps the existing CODEOWNERS default.
todos:
  - id: write-plan-file
    content: Add .cursor/plans/qvr-108-ci-ingest-guard.md on branch QVR-108 with this plan and no other files
    status: pending
isProject: false
---

# QVR-108 CI ingest guard (plan only)

Plan only. After this is confirmed, the only repo change is a new file, [`.cursor/plans/qvr-108-ci-ingest-guard.md`](.cursor/plans/qvr-108-ci-ingest-guard.md), on branch `QVR-108`. That branch is `master` at `a4a968d7677e722e2514873dc6d1627fa37dea91`. No workflow, script, allowlist, or CODEOWNERS edit lands in this step.

Card: https://linear.app/arrow-audiology/issue/QVR-108/ci-ingest-guard-require-gitleaks-on-master-block-raw-clinical-exports

The spec was written against `master` `27560cc1`. Line cites below were re-read on `a4a968d`. Where the repo has moved, this plan follows the repo and records the difference.

## Delivery

- Two pull requests, same as the house rule and [`.cursor/plans/qvr-93-fast-ci-plan-only.md`](.cursor/plans/qvr-93-fast-ci-plan-only.md). This one is `(plan only)`. Merging it is Build Plan Approved. The code is one later `(implementation)` pull request.
- That implementation pull request is still one change for both checks. Gitleaks and ingest-guard ship together. The card’s “single-PR” sentence is kept for the code, and the plan stays a separate pull request.
- Blackhat reviews the plan and the implementation. Bob reviews if asked. Mark merges. This plan does not move the Linear card.
- Implementation touches only: [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) (two new jobs), `.github/scripts/ingest-guard.sh`, `.github/scripts/ingest-guard.test.sh`, `.github/ingest-guard/allowlist.yml`, `.gitleaks.toml`, and append-only lines in [`.github/CODEOWNERS`](.github/CODEOWNERS). It does not edit an existing job, loosen a required check, or change a ruleset.

## What unblocks QVR-88

QVR-88’s fixture pull request can open once this implementation is on `master` and the `gitleaks` job exists there. The `himsa13/licensed/` allowlist entry and its CODEOWNERS line stay on the QVR-88 fixture pull request. Mark’s post-merge ruleset (AC10) is his step after merge. It is not part of either pull request, and it is not the QVR-88 gate.

```mermaid
flowchart TD
  pr[Pull request to master]
  changes[changes job]
  heavy[Existing required jobs]
  gitleaks[gitleaks always runs]
  ingest[ingest-guard always runs]
  pr --> changes
  pr --> gitleaks
  pr --> ingest
  changes -->|plan_only false| heavy
  changes -->|plan_only true| skipped[Heavy jobs take the fast path]
```

## Drift from the spec

- [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) already has workflow `permissions: contents: read` (lines 3–4), the `changes` job, and `plan_only` skips. QVR-93 is on master. Leave that wiring alone.
- Required jobs now also include `sanitize integration tests`, `terraform fmt & validate (sanitize)`, and `terraform fmt & validate (security-audit)`. Their names stay byte-identical. Do not add `paths`, `paths-ignore`, or `types` to `on.pull_request` (lines 6–8). Do not change `concurrency.cancel-in-progress` (lines 10–12).
- Checkout in `changes` stays `fetch-depth: 2` (lines 22–25). The two new jobs use their own checkout with `fetch-depth: 0`.
- Existing actions stay on major tags (`actions/checkout@v5` and the others). Only actions inside the two new jobs are pinned to a full commit SHA, with a `# v5` comment for checkout. The SHA is whatever tag `v5` points at on the implementation day.
- [`.github/CODEOWNERS`](.github/CODEOWNERS) line 5 is `* @mark-arrowaud`. QVR-80’s plan keeps that line. Engineering-standards R8.4 cites it. This plan keeps it. Part 2c’s “drop the `*`” instruction is not followed. AC13 is restated below so the test does not fail because `*` exists.
- `packages/definitions/` already has a CODEOWNERS line (line 14) and the directory exists. `packages/ci-gate/`, `coverage/baseline.json`, and `apps/api/scripts/apiCoverageInclude.ts` are still absent. `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` is still absent. No CODEOWNERS line is added for a path that is not on disk. QVR-88 adds the `licensed/` line with the files.
- No `.gitattributes` file exists. R9 still fails a new `filter=lfs` attribute.

## Gitleaks job

Add job id `gitleaks`, `name: gitleaks`, to [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml).

- `runs-on: ubuntu-latest`, `timeout-minutes: 15`, `permissions: contents: read`. No secrets. No `if:`, no `needs:`, no `continue-on-error`. It runs on plan-only pull requests. That matches QVR-93 ruling 6 and the spec’s no-skip rule.
- Checkout with `fetch-depth: 0` and `persist-credentials: false`.
- Download one named official gitleaks release for linux amd64. The version is chosen in the implementation pull request. The workflow contains that version and the SHA-256 from that release’s official checksums file. The job hashes the binary and fails on a mismatch. Do not use the gitleaks GitHub Action. Do not use a floating tag.
- Config file `.gitleaks.toml` at the repo root. It turns on that release’s default rules. It has no allowlist and no path exclusion whose path contains `himsa13/`. The exact config key is copied from that release’s config docs.
- Two scans, both with `--config .gitleaks.toml` and `--redact`. Either finding fails the job.
  - `gitleaks git` over the pull request’s own commits. `BASE_SHA` and `HEAD_SHA` come from `github.event.pull_request.base.sha` and `github.event.pull_request.head.sha` through `env:`. The log range is those two SHAs. They are not pasted with `${{ }}` inside `run:`.
  - `gitleaks dir` over `apps/api/src/cdr/adapters/suno/__tests__/himsa13/`, which covers `records/` and, once QVR-88 adds it, `licensed/`.
- A repo test reads `.gitleaks.toml` and fails if `himsa13/` is allowlisted or excluded. It lives in `ingest-guard.test.sh`, which runs on every pull request.

Fail-once proof: a temporary commit adds an empty or synthetic dummy finding, the run goes red, and that commit is removed before the reviewed history. `gitleaks git` scans every commit in the range, so a later delete on the same branch would stay red. The implementation pull request description links the red run and the later green run. The dummy is not a real secret and not PHI.

## Ingest-guard job

Add job id `ingest-guard`, `name: ingest-guard`, beside `gitleaks`.

- Same permissions, runner, no-skip rule, and SHA-pinned checkout with `fetch-depth: 0`. `timeout-minutes: 10`.
- Run `bash .github/scripts/ingest-guard.test.sh`, then `bash .github/scripts/ingest-guard.sh`.
- Tools are bash, git, yq, and jq, which already ship on the runner. The test follows the yq/jq load in [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh) (lines 24–36). No new package, no download, no token.
- `BASE_SHA` and `HEAD_SHA` are passed the same way as the gitleaks job. The range is `merge-base(BASE_SHA, HEAD_SHA)..HEAD_SHA`. The guard never uses `HEAD` as the pull request head, because a `pull_request` checkout is GitHub’s merge ref. [`.github/scripts/classify-merge-diff.sh`](.github/scripts/classify-merge-diff.sh) already refuses to run unless `GITHUB_REF` is `refs/pull/*/merge` (lines 6–13). The ingest script takes the two SHAs from the environment instead of assuming that merge ref is the range.
- Non-merge commits: `git diff-tree -r --raw --no-renames -z` against the parent. Merge commits in the range: `git diff-tree -r -c --no-renames -z`. Statuses A, M, and T are checked. D is ignored. A file added and later deleted still fails.
- Size is `git cat-file -s` on that commit’s blob. 1 KiB is 1,024 bytes. A limit fails only when the size is strictly greater.
- Symlinks are judged by the link path and the link blob, and are not followed. An LFS `filter` attribute is read with `git check-attr --source=<commit>`. Any `filter=lfs`, and any `.gitattributes` change that sets it, fails. No allowlist entry can exempt that.
- The script reads paths, modes, attributes, blob sizes, the allowlist, and `.gitattributes`. It does not read blob contents of the files it checks. Missing allowlist, bad YAML, missing merge base, shallow clone, or any script error fails the job.
- Each violation is one `::error file=<path>::` line with the rule id, path, blob size, the first commit SHA in the range that added the path, and the allowlist path, then one fix sentence and a count line. Paths print as-is. Contents never print.

Rules, limits stored in the allowlist file:

- R1, any size: `.sql`, `.dump`, `.dmp`, `.bak`, `.db`, `.sqlite`, `.sqlite3`, `.mdb`, `.accdb`, `.ibd`, `.frm`, `.myd`
- R2, any size: `.nhax`, `.hl7`, `.ccd`, `.ccda`, `.ndjson`, `.jsonl`
- R3, any size: `.xls`, `.xlsx`, `.xlsm`, `.xlsb`, `.ods`, `.parquet`
- R4, any size: `.zip`, `.gz`, `.tgz`, `.tar`, `.7z`, `.rar`, `.xz`, `.bz2`, `.zst`, `.lz4`
- R5: `.csv` or `.tsv` over 100 KiB
- R6: `.xml` or `.json` over 1 MiB
- R7, any size: a `.csv`, `.tsv`, `.xml`, `.json`, `.txt`, `.xls`, or `.xlsx` whose name contains `export`, `dump`, `backup`, or `extract`. Code files are not matched by name.
- R8: any file over 5 MiB. No allowlist `max_bytes` may exceed 5 MiB. R8 still applies to allowlisted files.
- R9: git LFS, never exemptable
- R10, any size: `.pdf`

The only allowlist entry in this pull request is `apps/api/src/cdr/adapters/suno/__tests__/fixtures/`, `kind: fixture`, `extensions: [xml]`, `max_bytes: 65536`, `card: QVR-108`. Reason: `noahKbExportMinimal.xml` is the minimal synthetic Noah export whose name trips R7. Re-measure that file at implementation. If it is over 65,536 bytes, stop and report it. Do not raise the ceiling to fit a larger file. The `himsa13/licensed/` reference entry is not added here.

Allowlist shape: `path`, `kind` (`fixture` or `reference`), `limits.extensions`, `limits.max_bytes`, `card`, `reason`. A `reference` entry also needs `standard`, `edition`, and one of `table`, `section`, or `whole_pack` plus `version`. Globs are anchored at the repo root. `*` does not match `/`. `**` is a whole segment. Folder and wildcard entries need three fixed segments and a last fixed folder named `fixtures`, `records`, `licensed`, or `reference`. An exact file path is exempt from that shape rule. Every entry must match at least one file in the head tree.

## CODEOWNERS

Keep every current line in [`.github/CODEOWNERS`](.github/CODEOWNERS), including line 5 `* @mark-arrowaud`.

Append explicit `@mark-arrowaud` lines, last match wins, for the Part 2c paths that exist and do not already have their own line:

- `apps/api/scripts/checkAssistantCoverage.ts`
- `apps/api/scripts/assistantCoverageFiles.ts`
- `packages/eslint-config/`
- `**/vitest.config.ts`
- `**/vitest.integration.config.ts`

These already have their own line and stay as they are: `/.github/`, `/.cursor/`, `/infra/`, `/docs/`, `/eslint.config.mjs`, `/turbo.json`, `/pnpm-workspace.yaml`, `/packages/definitions/`.

AC13, restated: `ingest-guard.test.sh` reads CODEOWNERS with last-match-wins and fails if any path in that list resolves to an owner other than `@mark-arrowaud`. It does not fail because `*` exists. It fails if `*` is removed, because R8.4 and this plan require that default. The QVR-88, QVR-80, QVR-81, and QVR-83 placeholder paths are not on the list until the card that adds the files adds the line.

## Tests the implementation must include

`ingest-guard.test.sh` builds a temporary git repo per case and runs the real `ingest-guard.sh`, on the pattern of [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh). Fixture ids and the mutation that turns each red are in the script header. The case list is the card’s AC5 list:

- One failing case per rule R1–R10, plus `.SQL`, `.sql.gz`, a nested `.dump`, a CSV at 100 KiB plus 1 byte, a JSON file at 1 MiB plus 1 byte, a `.txt` at 5 MiB plus 1 byte, a `.sql` renamed to `.txt` and over 5 MiB, a file moved out of the allowlisted folder, a disallowed extension and an over-ceiling file inside it, a `fixtures-evil/` prefix, add-then-delete, a file added only by a merge commit, an LFS path, a `.gitattributes` line that adds `filter=lfs`, a symlink named like a dump, a path with a space and a path with a newline, a reference `.xlsx` with no entry, a reference `.pdf` with no entry, and an LFS pointer committed after the attribute line.
- Passing cases: a CSV at exactly 100 KiB, the existing template TSVs, a `.ts` file named `exportPatients.ts`, `noahKbExportMinimal.xml` in place, a merge of master, a delete-only change, and the same reference `.xlsx` and `.pdf` with a valid `kind: reference` entry.
- Fail closed: missing allowlist, unparseable allowlist, no merge base, shallow clone.
- Allowlist shape cases from AC8, including `max_bytes` over 5 MiB and a folder entry that does not end in `fixtures`, `records`, `licensed`, or `reference`.
- Workflow shape for both new jobs: names present once, no `if` / `needs` / `continue-on-error`, `permissions` is only `contents: read`, no `secrets.`, checkout `fetch-depth: 0`, and every action in those two jobs is a 40-hex SHA. Existing jobs are not failed for `@v5` tags.
- One output case: the annotation contains the rule id, path, size, commit SHA, and count line, and the script contains no read of a checked blob’s contents.

Nothing planted for those cases stays in the implementation branch. One throwaway pull request, closed unmerged, carries an empty or synthetic dummy so GitHub shows a red `ingest-guard` check. Link it from the implementation pull request. Separately, the implementation pull request records a clean guard run over the full tree at its base (AC7). If that run is not clean, stop. Do not add an allowlist entry to hide a file that is not the Noah fixture above.

Red first, same shape as QVR-93: the first implementation commit adds `ingest-guard.test.sh` and the workflow job before `ingest-guard.sh` exists, that Actions run is red, and the next commit adds the script and goes green. Both run URLs go in the pull request description before review.

## Left to Mark, after merge

Not in either pull request. After both checks have passed on a pull request against master, Mark adds a repository ruleset that targets master, requires the check names `gitleaks` and `ingest-guard`, and has an empty bypass list. He confirms code-owner review is on, and he writes a dated comment on QVR-108. Builders do not edit branch protection.

## Out of scope

PHI content scanning. Fork or private-repo checks. A pre-commit hook. The licensed HIMSA files and the `himsa13/licensed/` allowlist entry. Edits to `deploy-test.yml`, `release-prod.yml`, existing job bodies, action tags on existing jobs, or rulesets. Application types, routes, UI, operator docs, and `pnpm updocs`. This change has no application surface and no PHI. The test that fails without it is `ingest-guard.test.sh`, plus the gitleaks fail-once run.
