---
name: QVR-108 CI plan
overview: This file is the QVR-108 build plan of record. One pull request adds the gitleaks job and the ingest-guard job. Mark merges it to master.
isProject: false
---

# QVR-108 CI ingest guard

This file is the approved plan (F3, BH108P-9). Card: QVR-108.

Checked against `master` `a21a139c`. The spec was written against `master` `27560cc1`. Line cites below were re-read on `a21a139c`. Where they differ, this plan follows `a21a139c` and the R1 fold-ins.

## Delivery

- One pull request. It carries this plan and the implementation. Mark merges it to `master`.
- Blackhat reviews the plan and the implementation. Bob reviews if asked. This plan does not move the Linear card.
- Implementation touches only:
  - [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml): two new jobs, added after `changes`. No edit to an existing job.
  - `.github/scripts/ingest-guard.sh`
  - `.github/scripts/ingest-guard.test.sh`
  - `.github/scripts/gitleaks-merge-commit.test.sh`, the gitleaks job's self-test.
  - `.github/scripts/path-match.lib.sh`, the one path matcher for the allowlist and CODEOWNERS, with the case tables `path-match-cases.tsv` and `codeowners-cases.tsv`. [`packages/definitions/src/__tests__/codeowners.test.ts`](packages/definitions/src/__tests__/codeowners.test.ts) runs the same tables through its TypeScript port.
  - [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh): one additive W91 change. W03–W10 stay as they are. W15 stays `changes` as the first job.
  - `.github/ingest-guard/allowlist.yml`
  - `.gitleaks.toml`
  - [`.github/CODEOWNERS`](.github/CODEOWNERS): `* @mark-arrowaud` stays as the catch-all (Mark's ruling of 2026-11-11). The named list below is added, and six folders are exempt with no owner: `/.github/`, `/.cursor/`, `/.vscode/`, `/.claude/`, `/planning/` and `/tasks/`.
  - [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) R8.4 (line 317) and the R8.7 register row (line 335) that repeats the catch-all.
  - [infra/envs/prod/README.md](infra/envs/prod/README.md) line 196.
  - [`.cursor/plans/qvr-80-measured-rule-enforcement.md`](.cursor/plans/qvr-80-measured-rule-enforcement.md) QVR-80-AC21, and the rows in that plan that say the catch-all stays.
- It does not loosen a required check and it does not edit a ruleset. `deploy-test.yml` and `release-prod.yml` stay untouched. Existing action tags on existing jobs stay on their major tags.

## What unblocks QVR-88

The QVR-88 fixture pull request can open once this implementation is on `master` and the `gitleaks` job is in the workflow there. The `himsa13/licensed/` allowlist entry and its CODEOWNERS line stay on that fixture pull request.

Before the QVR-88 fixture pull request merges, Mark adds a repository ruleset that targets `master`, requires `gitleaks` and `ingest-guard` with source GitHub Actions, and has an empty bypass list (BH108P-4, BH108P-8). That ruleset is not required before the fixture pull request opens. He confirms code-owner review is on and writes a dated comment on QVR-108. Builders do not edit branch protection.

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

- [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml) already has workflow `permissions: contents: read`, the `changes` job, and `plan_only` skips. Leave that wiring alone. `changes` stays the first job so W15 still reads `.jobs | keys_unsorted | .[0]` as `changes`.
- Required jobs now also include `sanitize integration tests`, `terraform fmt & validate (sanitize)`, and `terraform fmt & validate (security-audit)`. Their names stay byte-identical. Do not add `paths`, `paths-ignore`, or `types` to `on.pull_request`. Do not change `concurrency.cancel-in-progress`.
- Checkout in `changes` stays `fetch-depth: 2`. The two new jobs use their own checkout with `fetch-depth: 0` and `persist-credentials: false`.
- `sanitize-integration` on `a21a139c` uses `runs-on: ubuntu-24.04` (`.github/workflows/ci-pr.yml` line 200). Both new jobs use that same runner label.
- Existing actions stay on major tags. The two new jobs pin `actions/checkout` to the peeled commit of tag `v5`, `fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09`, with a `# v5` comment (BH108P-10). No other new action. The gitleaks binary is a `run` step, not an action.
- W91 today rejects every `uses` value except the existing major tags. The implementation adds one allowed string, exactly `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09`. No wildcard. W03–W10 are not edited.
- No `.gitattributes` file exists. R9 still fails a new `filter=lfs` attribute.
- A fork pull request that is waiting for approval leaves a required check pending, which blocks the merge. A run cancelled by `concurrency.cancel-in-progress` is a cancelled check, not a pass.

## Gitleaks job

Add job id `gitleaks`, `name: gitleaks`, after `changes`.

- `runs-on: ubuntu-24.04`, `timeout-minutes: 15`, `permissions` exactly `{contents: read}`. No secrets. No `if:`, no `needs:`, no `continue-on-error`. It runs on plan-only pull requests.
- Checkout with `fetch-depth: 0` and `persist-credentials: false`, `uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09`.
- Download one named official gitleaks release for linux amd64. The version is chosen in the implementation. The workflow contains that version and the SHA-256 from that release’s official checksums file. The job hashes the binary and fails on a mismatch. Do not use the gitleaks GitHub Action. Do not use a floating tag.
- Config file `.gitleaks.toml` at the repo root. It turns on that release’s default rules. It has no allowlist and no path exclusion whose path contains `himsa13/`. The exact config key is copied from that release’s config docs.
- Two scans, both with `--config .gitleaks.toml` and `--redact`. Either finding fails the job.
  - `gitleaks git` over the pull request’s own commits. `BASE_SHA` and `HEAD_SHA` come from `github.event.pull_request.base.sha` and `github.event.pull_request.head.sha` through `env:`. They are not pasted with `${{ }}` inside `run:`. `--log-opts` includes the range `$BASE_SHA..$HEAD_SHA` and a merge-diff flag, `--remerge-diff` or `--cc`, so a secret that exists only in a merge commit is scanned (BH108P-3).
  - `gitleaks dir` over `apps/api/src/cdr/adapters/suno/__tests__/himsa13/`, which covers `records/` and, once QVR-88 adds it, `licensed/`.
- A repo test fails if `.gitleaks.toml` allowlists or excludes `himsa13/`. It checks behavior, not text: it runs the job's own `gitleaks dir` command on a dummy token placed in a temporary himsa13 tree and requires a finding. It lives in `gitleaks-merge-commit.test.sh`, which runs in the `gitleaks` job on every pull request.
- The shape test asserts this job’s `permissions` is exactly `{contents: read}` and that its checkout sets `persist-credentials: false`.

Hermetic red case (BH108P-3): a temporary git repo has a merge commit whose combined diff introduces the dummy test token assembled in `.github/scripts/gitleaks-merge-commit.test.sh`, and neither parent has that token. The test runs the job's own `gitleaks git` command from `ci-pr.yml`, with no flag of its own, and it fails. A second case plants a token with the shape of a GitHub personal access token, assembled at runtime in the temporary repo only, so the case goes red if `useDefault` is removed. Cases that remove the dummy-token rule, `useDefault`, or `--remerge-diff` must scan clean. The committed dummy token is not shaped like a cloud key.

## Ingest-guard job

Add job id `ingest-guard`, `name: ingest-guard`, beside `gitleaks`.

- `runs-on: ubuntu-24.04`, `timeout-minutes: 10`, `permissions` exactly `{contents: read}`. No secrets. No `if:`, no `needs:`, no `continue-on-error`. The shape test asserts that permissions object and `persist-credentials: false` on its checkout.
- Checkout is the same pinned SHA, `fetch-depth: 0`, `persist-credentials: false`.
- Run `bash .github/scripts/ingest-guard.test.sh`, then `bash .github/scripts/ingest-guard.sh`.
- Tools are bash, git, yq, and jq, which already ship on the runner. The test follows the yq/jq load in [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh). No new package, no download, no token.
- `BASE_SHA` and `HEAD_SHA` are passed the same way as the gitleaks job. The range is `merge-base(BASE_SHA, HEAD_SHA)..HEAD_SHA`. The guard never uses `HEAD` as the pull request head, because a `pull_request` checkout is GitHub’s merge ref. The ingest script takes the two SHAs from the environment.
- Non-merge commits: `git diff-tree -r --raw --no-renames -z` against the parent. Merge commits in the range: `git diff-tree -r -c --no-renames -z`. Statuses A, M, and T are checked. D is ignored. A file added and later deleted still fails.
- Size is `git cat-file -s` on that commit’s blob. 1 KiB is 1,024 bytes. A limit fails only when the size is strictly greater.
- Symlinks are judged by the link path and the link blob, and are not followed. An LFS `filter` attribute is read with `git check-attr --source=<commit>`. Any `filter=lfs`, and any `.gitattributes` change that sets it, fails. No allowlist entry can exempt that.
- The script reads paths, modes, attributes, blob sizes, the allowlist, and `.gitattributes`. It does not read blob contents of the files it checks. Missing allowlist, bad YAML, missing merge base, shallow clone, or any script error fails the job.
- Each violation is one `::error file=<path>::` line with the rule id, path, blob size, the first commit SHA in the range that added the path, and the allowlist path. Then the card’s exact fix line, then a count line. Paths print as-is. Contents never print.

The fix line, quoted from the card:

`Rewrite the PR branch so no commit contains this file; deleting it in a later commit still fails. If the file holds real patient data, stop and tell Mark and Blackhat.`

The output test fails unless the annotation includes the allowlist path and that fix line.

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

### AC7 baseline on `a21a139c`

Two files trip a rule. Each passes through an allowlist entry. The implementation stops only when a file outside this list trips a rule.

- `apps/api/src/cdr/adapters/suno/__tests__/fixtures/noahKbExportMinimal.xml` trips R7 because the name contains `export`. It passes the existing fixture entry: folder `apps/api/src/cdr/adapters/suno/__tests__/fixtures/`, `kind: fixture`, `extensions: [xml]`, `max_bytes: 65536`, `card: QVR-108`. Reason: it is the minimal synthetic Noah export. Confirm the git blob is at or under 65,536 bytes. If it is over, stop.
- `infra/ops/sanitize/census/dhc-zcta-p1.csv` trips R5. The git blob at `a21a139c` is 368,524 bytes. It passes one new single-file entry, no glob:
  - `path`: `infra/ops/sanitize/census/dhc-zcta-p1.csv`
  - `kind: reference`
  - `standard`: US Census DHC
  - `edition`: 2020
  - `table`: ZCTA table P1
  - `max_bytes`: 368525
  - `card`: QVR-108
  - `reason`: `public census reference data, no patient data`
  - Mark reviews this entry as allowlist owner.

The `himsa13/licensed/` reference entry is not added here.

### Allowlist shape and globs

Every entry has `path`, `kind` (`fixture` or `reference`), `limits.extensions`, `limits.max_bytes`, `card`, and `reason`. A `reference` entry also needs `standard`, `edition`, and one of `table`, `section`, or `whole_pack` plus `version`.

- Globs are anchored at the repo root, with no leading `/`.
- `*` matches any characters inside one path segment and never matches `/`. `**` matches zero or more whole segments and appears only as a full segment.
- `?`, character classes, and braces are not supported.
- A `path` ending in `/` covers everything below that folder, matched at a `/` boundary, so `…/fixtures/` does not match `…/fixtures-evil/x`.
- Path matching is case-sensitive. Extension matching, including a compound extension such as `.sql.gz`, is case-insensitive.
- A file is exempt only when it matches an entry’s `path`, its extension is in that entry’s `extensions`, and its blob size is at most `max_bytes`. R8 still applies. R9 is never exempt.
- A folder or wildcard entry may not start with `*` or `**`, needs at least three fixed folder levels before any wildcard, and its last fixed folder must be named `fixtures`, `records`, `licensed`, or `reference`. An exact single-file `path` is exempt from those three constraints.
- Every entry must match at least one file in the head tree.

## CODEOWNERS

Mark later ruled that `* @mark-arrowaud` stays, so he owns every file, and that these paths have no owner: `/.github/`, `/.cursor/`, `/.vscode/`, `/.claude/`, `/planning/`, and `/tasks/`. He accepted that `.github/` changes do not need his code-owner review. The named paths below stay listed for `@mark-arrowaud` as well:

Part 2c paths that exist on `a21a139c`, other than the unowned folders above:

- `/infra/`
- `/docs/`
- `apps/api/scripts/checkAssistantCoverage.ts`
- `apps/api/scripts/assistantCoverageFiles.ts`
- `packages/eslint-config/`
- `/eslint.config.mjs`
- `/turbo.json`
- `/pnpm-workspace.yaml`
- `/packages/definitions/`
- `/infra/ops/sanitize/expert-determination.yaml`

Plus:

- `/.gitleaks.toml`
- `apps/api/src/migrations/`
- `apps/api/src/middleware/`
- `/package.json`
- `/pnpm-lock.yaml`

Paths that are not on disk stay off this file. QVR-88 adds `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` with the files. QVR-80 adds `packages/ci-gate/`, `coverage/baseline.json`, and `apps/api/scripts/apiCoverageInclude.ts` when those paths exist. QVR-81 adds its two files when their names are fixed.

AC13: `ingest-guard.test.sh` reads CODEOWNERS with last-match-wins. It requires `* @mark-arrowaud`. It fails if a pattern is exactly `/*` or `**`. It fails if a path in the named list resolves to an owner other than `@mark-arrowaud`, or if a file under an exempt folder has an owner. Vitest configs are covered by `*`. A `**` pattern fails the definitions CODEOWNERS test, which allows `*` as the only glob.

R8.4 at [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) line 317, the R8.7 register row at line 335, [infra/envs/prod/README.md](infra/envs/prod/README.md) line 196, [docs/dev/craftsmanship-audit.md](docs/dev/craftsmanship-audit.md), and QVR-80-AC21 describe this catch-all and the unowned folders.

## Tests the implementation must include

`ingest-guard.test.sh` builds a temporary git repo per case and runs the real `ingest-guard.sh`, on the pattern of [`.github/scripts/classify-pr-paths.test.sh`](.github/scripts/classify-pr-paths.test.sh). Fixture ids and the mutation that turns each red are in the script header. The case list is the card’s AC5 list:

- One failing case per rule R1–R10, plus `.SQL`, `.sql.gz`, a nested `.dump`, a CSV at 100 KiB plus 1 byte, a JSON file at 1 MiB plus 1 byte, a `.txt` at 5 MiB plus 1 byte, a `.sql` renamed to `.txt` and over 5 MiB, a file moved out of the allowlisted folder, a disallowed extension and an over-ceiling file inside it, a `fixtures-evil/` prefix, add-then-delete, a file added only by a merge commit, an LFS path, a `.gitattributes` line that adds `filter=lfs`, a symlink named like a dump, a path with a space and a path with a newline, a reference `.xlsx` with no entry, a reference `.pdf` with no entry, and an LFS pointer committed after the attribute line.
- Passing cases: a CSV at exactly 100 KiB, the existing template TSVs, a `.ts` file named `exportPatients.ts`, `noahKbExportMinimal.xml` in place, the census CSV in place, a merge of master, a delete-only change, and the same reference `.xlsx` and `.pdf` with a valid `kind: reference` entry.
- Fail closed: missing allowlist, unparseable allowlist, no merge base, shallow clone.
- Allowlist shape cases from AC8, including `max_bytes` over 5 MiB and a folder entry that does not end in `fixtures`, `records`, `licensed`, or `reference`.
- Workflow shape for both new jobs: names present once, no `if` / `needs` / `continue-on-error`, each job’s `permissions` is exactly `{contents: read}`, no `secrets.`, checkout `fetch-depth: 0`, `persist-credentials: false`, `runs-on: ubuntu-24.04`, and the checkout `uses` value is exactly `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09`.
- CODEOWNERS cases from AC13, as restated above.
- One output case: the annotation contains the rule id, path, size, commit SHA, the allowlist path, the fix line quoted above, and the count line. The script contains no read of a checked blob’s contents.
- The gitleaks merge-commit case under the gitleaks job.

Nothing planted for those cases stays in the implementation branch. There is no force-push of the implementation branch.

One throwaway pull request, closed unmerged, carries the obviously fake gitleaks dummy and an empty or synthetic ingest-guard dummy (F4, BH108P-7). GitHub shows a red `gitleaks` run and a red `ingest-guard` run on that pull request. The implementation pull request links both run URLs. The dummy is not shaped like a cloud key and is not PHI.

AC2 proof: a draft plan-only pull request, markdown under `.cursor/plans/` only, shows both new jobs ran.

AC7 proof: the implementation pull request records a guard run over the full tree at its base. Stop only if a file outside the two-file list above trips a rule.

Red first: the first implementation commit adds `ingest-guard.test.sh` and the workflow job before `ingest-guard.sh` exists, that Actions run is red, and the next commit adds the script and goes green. Both run URLs go in the pull request description before review.

## Rollback

Mark removes `gitleaks` and `ingest-guard` from the ruleset before any revert of the jobs (BH108P-6). A false positive is fixed only by an allowlist pull request that Mark reviews. It is never fixed by adding a bypass actor.

## Out of scope

PHI content scanning. A pre-commit hook. The licensed HIMSA files and the `himsa13/licensed/` allowlist entry. Edits to `deploy-test.yml`, `release-prod.yml`, existing job bodies, action tags on existing jobs, or rulesets. Application types, routes, UI, operator docs beyond the two catch-all sentences named above, and `pnpm updocs`. This change has no application surface and no PHI. The test that fails without it is `ingest-guard.test.sh`, plus the throwaway red runs.

## Changes since plan R1

- F3, BH108P-9: this file is the plan of record. The pending todo and the `.cursor/plans/qvr-108-ci-ingest-guard.md` line are gone. The missing plan-file precedent is gone. The base is `master` `a21a139c`. Delivery is one pull request, and Mark merges it to `master`.
- F1, BH108P-1, as changed by Mark's ruling of 2026-11-11: `* @mark-arrowaud` stays as the catch-all, and `/.github/`, `/.cursor/`, `/.vscode/`, `/.claude/`, `/planning/` and `/tasks/` are exempt with no owner. `@mark-arrowaud` is also listed on the Part 2c paths plus `/.gitleaks.toml`, `apps/api/src/migrations/`, `apps/api/src/middleware/`, `/package.json`, and `/pnpm-lock.yaml`. AC13 fails on a pattern that is exactly `/*` or `**`, on any listed path that is not owned by `@mark-arrowaud`, and on an exempt folder that has an owner. R8.4, the R8.7 row, the prod README, and QVR-80-AC21 are updated in the implementation.
- F2: the AC7 baseline names the two tripping files and how each passes. The census CSV gets one exact-path `kind: reference` entry. The stop rule fires only for a file outside that list.
- BH108P-2, BH108P-10: `classify-pr-paths.test.sh` is in the touched-file list. W91 gains only the exact peeled `actions/checkout` SHA. `changes` stays the first job.
- BH108P-3: `gitleaks git` `--log-opts` includes a merge-diff flag and the pull request range. A hermetic red case plants a fake token only in a merge commit.
- BH108P-4, BH108P-8: the ruleset requires both checks, source GitHub Actions, empty bypass list, and it is done before the QVR-88 fixture pull request merges, not before that pull request opens.
- BH108P-5: both jobs check out with `persist-credentials: false`. The shape test asserts each job’s `permissions` is exactly `{contents: read}`. W03–W10 stay unchanged.
- BH108P-6: Rollback says Mark removes both checks from the ruleset before any revert, and a false positive is fixed only by an allowlist pull request.
- F4, BH108P-7: the gitleaks red run and the ingest-guard red run share one throwaway pull request, closed unmerged. The dummy is obviously fake and not shaped like a cloud key. The implementation branch is not force-pushed. The implementation pull request links the run URLs.
- Card parity: AC2 is a draft plan-only pull request where both jobs ran. The annotation test requires the allowlist path and the card’s exact fix line. Glob rules are stated in Allowlist shape and globs. Fork pull requests stay pending, and a cancelled run is not a pass. Both jobs use `runs-on: ubuntu-24.04`, the same label as `sanitize-integration` on `a21a139c`.
