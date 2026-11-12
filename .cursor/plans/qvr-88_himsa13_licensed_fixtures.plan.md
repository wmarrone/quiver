---
name: QVR-88 HIMSA fixtures
overview: Build plan for the licensed HIMSA 1.3 sample pack in the audiogram parser fixtures. The pack is on QVR-88 at 8181cc6d, which already contains QVR-108 through fb3e7617. Blackhat's decoded re-scan of that commit stands until a pack file changes. All_Records.nhax stays under the 5,242,880 cap by a path-and-SHA-256 pin. The fixture PR is cut fresh from master, and its history holds only the final scanned set. Stage 2 follows that pull request and the base-PR gate.
isProject: false
---

# QVR-88: licensed HIMSA 1.3 fixtures

Two commits. QVR-108 code is cited at `fb3e7617`. The pack commit is `8181cc6d`. GitHub `master` was `c08380e0` when this plan was first written, and that commit has no `gitleaks` job. `QVR-88` at `8181cc6d` contains QVR-108's commits and the pack. Records are cited by id. Fields are cited by name. Counts, kinds, sizes, and paths are in this plan. Pack values are not.

## Gates

```mermaid
flowchart TD
  branchNow["QVR-88 at 8181cc6d"]
  scan["Decoded re-scan of 8181cc6d"]
  office["Re-extract 33 Office files from the zip"]
  rescan["Fresh decoded re-scan of the final set"]
  qvr108["QVR-108 merges to master"]
  planPr["Plan-only PR cut from master"]
  fixture["Stage 1 fixture PR, final set only"]
  markMerge["Mark merge and AC6 date"]
  basePrs["Base-PR gate: PRs 42, 43, 44"]
  stage2["Stage 2 implementation cut from master"]
  branchNow --> scan
  scan --> office
  office --> rescan
  rescan --> fixture
  qvr108 --> fixture
  planPr --> stage2
  fixture --> markMerge
  markMerge --> stage2
  basePrs --> stage2
  classDef done fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#f57f17,color:#1a1a1a
  classDef todo fill:#ef6c00,stroke:#e65100,color:#ffffff
  class branchNow,scan,qvr108 done
  class basePrs progress
  class office,rescan,planPr,fixture,markMerge,stage2 todo
```

Green is done. Yellow is in progress. Orange has not started. The decoded re-scan of `8181cc6d` is already done. QVR-108 is green because this branch already contains its commits through `fb3e7617`. Pull request 109 merging that work to master is not a blocker for this branch. The recommended path replaces the 33 Office files from the original zip, then Blackhat scans that tree. Accepting those files as-is skips the re-extract and keeps the `8181cc6d` report for those bytes. The fixture pull request is a new branch, cut fresh from master, and its history contains only the final scanned set. A green `gitleaks` run is not that scan. `gitleaks dir` does not decode `.nhax` or `.bin` (`ci-pr.yml:61` @ `fb3e7617`). Any change to a pack file under `licensed/` needs a new decoded re-scan. Stage 2 also waits on the base-PR gate below.

## How the pull requests are cut

Each of these is cut from master. The current `QVR-88` branch is not any of them. It carries QVR-108's commits through `fb3e7617` and the pack at `8181cc6d`.

- Plan-only pull request. Cut from master. It contains this plan file. It does not contain QVR-108's commits and it does not contain the pack.
- Stage 1 fixture pull request. Cut fresh from master. This branch already carries QVR-108 through `fb3e7617`, so pull request 109 merging to master is not a blocker (AC10). `8181cc6d` is not an ancestor. The history contains only the final scanned set: the licensed tree, the manifest hashes, the allowlist entry, the path-and-SHA-256 pin, the CODEOWNERS line, the two-way hash test, and the AC4 CODEOWNERS test. Ingest-guard walks every commit in the pull-request range (`ingest-guard.sh:526-529` @ `fb3e7617` calls `scan_commit` at `:491-524`). A commit that adds `All_Records.nhax` before the pin still fails, and a later commit does not clear it (`ingest-guard.sh:8` @ `fb3e7617`). A green CI run is not a decoded scan. `gitleaks dir` does not decode `.nhax` or `.bin`. Any change to a pack file under `licensed/` after the scan requires a new decoded Blackhat re-scan before merge.
- Stage 2 implementation pull request. Cut from master after the fixture pull request is on master, and after the base-PR gate is settled. Bob and Blackhat review, a human merges.

## What this card does not change

Leave these as QVR-108 left them, except the Stage 1 edits this plan names: the allowlist entry, the one CODEOWNERS line, and, once Mark confirms it, a path-and-SHA-256 pin for `All_Records.nhax` in the allowlist or the guard. `MAX_BYTES` stays 5,242,880. The cap is not raised for the repo.

- [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml). The `gitleaks` job already has `contents: read` (`ci-pr.yml:36-37` @ `fb3e7617`), `fetch-depth: 0` (`ci-pr.yml:41`), `gitleaks git` (`ci-pr.yml:59`), and `gitleaks dir` over `apps/api/src/cdr/adapters/suno/__tests__/himsa13` (`ci-pr.yml:61`). A green run of that job is not a decoded scan. `gitleaks dir` reads the stored files. It does not decode `.nhax` or `.bin`. Any change to a pack file under `licensed/` needs a decoded Blackhat re-scan. `README.md` and `.gitattributes` are non-pack files, so the AC5 licence citation leaves the decoded scan of the pack blobs standing.
- [`.gitleaks.toml`](.gitleaks.toml) has no path exclusion (`gitleaks.toml:4-6` @ `fb3e7617`).
- [`.github/scripts/ingest-guard.test.sh`](.github/scripts/ingest-guard.test.sh) stays as QVR-108 wrote it. The pin does not change `ac8-max-over` (`ingest-guard.test.sh:43` and `:532-539` @ `fb3e7617`), which still fails an ordinary entry whose `max_bytes` is 5,242,881. The AC4 test is a separate unit test, on the pattern of [`determination.test.ts:90-93`](infra/ops/sanitize/src/determination.test.ts) @ `fb3e7617`.
- [`.github/CODEOWNERS`](.github/CODEOWNERS) beyond the one `himsa13/licensed/` line. The catch-all stays (`CODEOWNERS:4` @ `fb3e7617`, and still `CODEOWNERS:4` @ `8181cc6d`). The unowned `/.github/` block stays.

## Stage 1, fixture PR

Thomas assembles this by hand. It is not builder work. A human merges it. The byte source is the HIMSA zip in "Original archive" below. `8181cc6d` is the tree on this branch, copied from the synced handoff folder. Mark, 2026-11-10 3:58 PM CT, and again in the office on 2026-11-12: the pack goes in unmodified, nothing is stripped, the `.nhax` files stay, and that includes `All_Records.nhax` at 10,061,887 bytes. The synthetic records stay in `records/`. No folder holds both kinds. The two-way hash test and the AC4 CODEOWNERS test land in this pull request, with the files. Bob and Blackhat both flagged that gap, and both tests stay in Stage 1.

### Layout

- Synthetic files stay at `apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/`. At `fb3e7617` that folder is 31 `.xml` and 29 `.bin`, 60 files, and it has no README.
- Licensed files are at `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` on `8181cc6d`. The pack files there are 31 `.xml`, 29 `.bin`, 32 `.nhax`, 1 `.nha`, 32 `.docx`, 1 `.doc`, and 2 `.txt` (128 files). The `.bin` files and the 2 `.txt` files are under `licensed/Binary actions/`. The `.xml` files are in `licensed/` itself.
- Two non-pack files sit beside them: `licensed/README.md` and `licensed/.gitattributes`.

### What a licensed record is

One record is one id. Its parsed files are its `.xml` and, when the pack has one, its `.bin`. The `.nhax`, `.nha`, `.docx`, `.doc`, and `.txt` files are carried in the folder and are not parsed.

The 31 `.xml` files are the 31 licensed records. The 29 `.bin` files pair with 29 of those records, and both paths are written on the manifest row. The bins live under `Binary actions/` and their names are not `${id}.bin`. Two records have an `.xml` and no `.bin`: `Measure6.4.0.xml` and `INNOFORCEENTstatistics6.0.1934.xml`. Their companions under `Binary actions/` are `Measure6.4.0.txt` and `ENTStatistics6.0.txt`. Those `.txt` files are carried, and `binFile` for those two ids is null.

`All_Records.nhax` is the extra `.nhax` (32 `.nhax` files, 31 records). `Template.docx` is the extra `.docx` (32 `.docx` files, 31 records). The `.doc`, the `.nha`, and every descriptive `.docx` are carried. A record's descriptive `.docx` is a source the value checks may cite. It is not parser input.

### README

`licensed/README.md` on `8181cc6d` already has Mark's 2026-10-20 ruling, the quoted 2026-11-10 3:37 PM CT PHI ruling, the private-repo sentence, and a blank AC6 date. It does not yet cite the HIMSA licence. AC5 and the README list below require that citation. Stage 1 adds the citation. This plan edit does not change the README. `README.md` is a non-pack file and is outside `HIMSA_13_LICENSED_SHA256`, so adding the citation leaves the decoded scan of the pack blobs standing.

The finished README contains all of the following.

- The HIMSA licence citation for the 1.3 pack Arrow purchased, and Mark's 2026-10-20 ruling: "we are not ever building medical software against made up standards. we do not need contract permission to have our agents use licensed product we purchased to build software we sell." The same note records the refinement that a test may fake results and may not fake official reference data.
- Mark's PHI ruling, quoted, with the date 2026-11-10 3:37 PM CT: "these files are sample/test data provided by HIMSA. all the data in them is fake even though they look real. there is no PHI issue here."
- The pack must never be in a public or forked repo. Quiver stays private. Collaborators, CI runners, Cursor cloud agents, and the rx indexes on the agent box may use it. There is no CI check for that.
- A blank slot Mark fills when he merges: the date he re-checked repo visibility and the collaborator list. The pull request does not merge with that slot empty (AC6).

`records/README.md` is Stage 2. It is the AC3 label for the synthetic folder. Stage 1 does not move or rewrite the synthetic files.

### Original archive

The committed set is extracted from the HIMSA zip, directly, and not from a synced document library. The archive is `TestAudRecordsJuly9_2027.zip`, 26,653,379 bytes, the sibling of the unpackaged folder that was copied into `8181cc6d`. Its SHA-256 is filled in from the machine that holds the zip:

`HIMSA_13_SOURCE_ZIP_SHA256: (pending)`

The decoded re-scan of `8181cc6d` found SharePoint metadata on the 32 `.docx` files and the 1 `.doc`. Those 33 files were copied from the synced handoff folder. The recommended Stage 1 repair extracts those 33 members from the zip above, replaces the copies, updates their rows in `HIMSA_13_LICENSED_SHA256`, and gets a fresh decoded Blackhat re-scan of that tree. The fixture pull request carries the scanned bytes. Mark's question on accepting the 33 as-is is below. Accepting them keeps the `8181cc6d` bytes and that report.

### Byte stability

`licensed/.gitattributes` at `8181cc6d` is one line, `* -text` (`.gitattributes:1`). Git does not treat that tree as text, so checkout writes the blob bytes unchanged. The SHA-256 entries are hashes of those file bytes. A checkout of the commit reproduces the bytes that were hashed. Removing the attribute lets a text checkout rewrite `.xml` and `.txt`, and the hash test then fails.

### CODEOWNERS

The line is already on `8181cc6d` at `CODEOWNERS:21`:

`apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/ @mark-arrowaud`

Last match wins. The line has no glob characters, so [`codeowners.test.ts:28-35`](packages/definitions/src/__tests__/codeowners.test.ts) @ `fb3e7617` still passes. `* @mark-arrowaud` stays (`CODEOWNERS:4` @ `fb3e7617`). Mark's ruling of 2026-11-11 keeps that catch-all. The card sentence that says AC4 drops the `*` catch-all is out of date. LeBron updates the card text. That is a question below, and it is not a code change.

AC4's test reads `.github/CODEOWNERS` and fails when that exact `himsa13/licensed/` line is missing. The test lands in this fixture pull request, with the files. QVR-108's CODEOWNERS check does not look for the line (`ingest-guard.test.sh:844-869` @ `fb3e7617`). Files under `licensed/` resolve to Mark. Edits under `/.github/`, including this CODEOWNERS line and the allowlist, stay unowned, which is the QVR-108 shape.

### Allowlist

`8181cc6d` already appends one entry at `allowlist.yml:19-29`. The two QVR-108 entries stay (`allowlist.yml:1-18` @ `fb3e7617`). The entry has to match at least one file (`ingest-guard.sh:270-272` @ `fb3e7617`).

Shape, from `ingest-guard.sh:136-184` @ `fb3e7617`:

- `path`: `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` with no leading slash. The last fixed folder is `licensed` (`ingest-guard.sh:120-124` @ `fb3e7617`).
- `kind: reference`
- `standard` HIMSA, `edition` 1.3, `whole_pack` "HIMSA 1.3 sample pack", `version` 1.3, `card` QVR-88. The reason states that it is the licensed HIMSA 1.3 sample pack, unmodified, and that Mark ruled there is no PHI.
- `limits.extensions` on `8181cc6d` are `bin`, `doc`, `docx`, `nha`, `nhax`, `txt`, `xml` (`allowlist.yml:26` @ `8181cc6d`). That is the suffix set of the 128 pack files. `md` stays off the list.

`max_bytes` on that commit is 4,120,632 (`allowlist.yml:27` @ `8181cc6d`), the largest pack blob other than `All_Records.nhax`. Exemption is size less than or equal to that integer (`ingest-guard.sh:361` @ `fb3e7617`). `All_Records.nhax` is 10,061,887 bytes, so this entry does not exempt it. `max_bytes` stays at or below 5,242,880. The global cap is not raised.

On `8181cc6d` the guard fires three rules for `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/All_Records.nhax`:

- Per-file ceiling. The suffix is on the entry and the size is above that entry's `max_bytes`, so `ceiling` is set at `ingest-guard.sh:363-364` and emitted at `:405-406` @ `fb3e7617`.
- R2. The suffix is `nhax` and the file is not exempt (`ingest-guard.sh:380-381` @ `fb3e7617`).
- R8. The size is above `MAX_BYTES` (`ingest-guard.sh:9`, 5,242,880). The emit is at `ingest-guard.sh:409-410` @ `fb3e7617`, after the exempt block closes at `:408`. An allowlist hit does not suppress R8. `ingest-guard.sh:165` rejects an allowlist `max_bytes` above 5,242,880, so this entry cannot be set to 10,061,887.

Mark's 2026-11-12 ruling keeps the file in the unmodified pack. The preferred pass is a narrow pin. Stage 1 adds a path-and-SHA-256 exception for that one path. The digest is the one already stored for `All_Records.nhax` in `HIMSA_13_LICENSED_SHA256`. The pin lives in the allowlist or in the guard. A blob at that path passes only when its SHA-256 equals the pin. Every other path, and the same path with any other digest, still hits the per-file ceiling, R2, and R8. `MAX_BYTES` stays 5,242,880. `ingest-guard.test.sh:532-539` @ `fb3e7617` still fails an ordinary entry whose `max_bytes` is 5,242,881. Blackhat reviews the guard or allowlist diff. Mark confirms the pin in his own words. That question is below. Until he does, `max_bytes` stays 4,120,632 and the file fails those three rules.

Extension matching uses the lowercased suffix after the last dot, and the suffix before that for a compound name such as `sql.gz` (`ingest-guard.sh:277-304` @ `fb3e7617`). An `.xml` blob over 1,048,576 trips R6 unless its suffix is listed and the size is within `max_bytes` (`ingest-guard.sh:392-393` @ `fb3e7617`). A name containing `export`, `dump`, `backup`, or `extract` trips R7 for `csv`, `tsv`, `xml`, `json`, `txt`, `xls`, and `xlsx` (`ingest-guard.sh:397-400` @ `fb3e7617`). The pack names on `8181cc6d` do not contain those words. Those files keep their names.

### SHA-256

The only home for the hashes is [`manifest.ts`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts). `8181cc6d` adds `HIMSA_13_LICENSED_SHA256` at `manifest.ts:74`: one entry per pack file, path relative to `licensed/`, SHA-256 of the file bytes. That digest is not a git object id. `README.md` and `.gitattributes` are not in that list. Replacing the 33 Office files rewrites those 33 rows before the fresh decoded scan. The zip digest in "Original archive" is not one of these rows. The synthetic `HIMSA_13_RECORDS` builder at `manifest.ts:52-69` @ `8181cc6d` is unchanged on that commit and still derives `xmlFile` and `binFile` from the id. Stage 2 replaces that derivation for licensed rows.

Nothing else stores the hashes. The scan report's SHA-256 column is the evidence the reviewer compares to the manifest before merge. The README, the allowlist, the pull request body, and the commit message do not become a second list.

`HIMSA_13_RECORD_IDS` stays ids and names only. The pack commit does not edit [`himsa13Ids.ts`](packages/types/src/audiogram/himsa13Ids.ts) or the export at [`index.ts:1897`](packages/types/src/index.ts) @ `fb3e7617`. `@quiver/types` publishes `dist` only (`packages/types/package.json:15-17` @ `fb3e7617`), and the build excludes tests (`packages/types/tsconfig.build.json:15-16` @ `fb3e7617`).

### Two-way hash test

This test lands in the fixture pull request, with the files. It lists every file under `himsa13/licensed/` except `README.md` and `.gitattributes`. It fails if a pack file on disk has no manifest hash entry, if a manifest hash entry has no file, or if the file's SHA-256 differs from the manifest. The reviewer separately confirms the manifest digests equal the scan report's SHA-256 column. The test reads the manifest only.

### Blackhat re-scan

The re-scan of commit `8181cc6d` is a decoded scan of the committed `licensed/` tree, including decoded `.bin` and `.nhax` payloads. The report gives findings and counts, and a SHA-256 for each licensed file. It does not quote PHI, secrets, or pack values. The reviewer checks those digests against `HIMSA_13_LICENSED_SHA256`.

A green CI run is not that scan. `gitleaks dir` (`ci-pr.yml:61` @ `fb3e7617`) reads stored bytes and does not decode `.nhax` or `.bin`. Any change to a pack file under `licensed/` voids the report for the changed bytes and requires a new decoded re-scan. `README.md` and `.gitattributes` are non-pack files. The AC5 licence citation does not void the pack scan.

The `8181cc6d` report found SharePoint metadata on the 32 `.docx` files and the 1 `.doc`. The recommended repair replaces those 33 files from the zip, updates `HIMSA_13_LICENSED_SHA256`, and Blackhat scans the new tree. The fixture pull request body carries the report for the bytes in its history (AC8). It does not merge on the `8181cc6d` report once a pack file has changed.

## Stage 2, builder work

Starts after the fixture pull request is on master, and after the base-PR gate below is settled. Entry point for the value checks is `pnpm test` through `projectAudgFromHimsa` ([`himsa13Records.test.ts:8`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/himsa13Records.test.ts) @ `fb3e7617`) or the harvest projection.

### Base-PR gate, checked 2026-11-11

None of the three is open. GitHub reports each closed and not merged on 2026-10-21.

- PR 42, QVR-71, draft, closed, not merged. Head `b90f543a` is contained in master `c08380e0`.
- PR 43, QVR-72, draft, closed, not merged. Head `57724a6f` is contained in master `c08380e0`. The guard test the card assigns to this PR is already in the tree at `himsa13Records.test.ts:204-229` @ `fb3e7617`.
- PR 44, QVR-70, draft, closed, not merged. Head `b28166a9` is not contained in master `c08380e0`.

Linear marks QVR-70, QVR-71, and QVR-72 Released. QVR-75 is Specifying Requirements and is blocked by QVR-88. No successor pull request is open. Stage 2 does not start on the assumption that "merged" is already satisfied. That is the first question for LeBron.

### Manifest

[`manifest.ts:52-69`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) @ `fb3e7617` (same lines at `8181cc6d`) builds every row from the id list. Format comes from `formatForNumber` (`manifest.ts:36-42`, called at `:61`). Defects come from `unfixedDefectsFor` (`manifest.ts:44-50`, called at `:67`). `outsidePublishedTally` is `n > 29` (`manifest.ts:62`). `xmlFile` is `${id}.xml` and `binFile` is chosen from the id (`manifest.ts:54-57` and `:63-64`).

Stage 2 replaces that builder with an explicit row for each record. For each current synthetic id, `format` and `unfixedDefects` are the values those functions return for that id today, so the synthetic tally does not move just because the formula is gone. `outsidePublishedTally` is a literal on the row: false for HIMSA01–HIMSA29, true for HIMSA30 and HIMSA31.

A licensed row does not derive paths from the id. It stores the pack paths:

- `xmlFile`: the `.xml` path relative to `licensed/`.
- `binFile`: the `Binary actions/` path, or null for `Measure6.4.0.xml` and `INNOFORCEENTstatistics6.0.1934.xml`.
- `source`: `'licensed'`.
- `outsidePublishedTally`: true. Licensed records sit outside the 2026-10-14 tally. If a pack record reuses HIMSA01–HIMSA29, that id's flag becomes true and the 29 pin changes in the same pull request, naming the id.

Each record then has `id`, `format`, `unfixedDefects`, `outsidePublishedTally`, and `source` of `synthetic` or `licensed`.

- HIMSA01–HIMSA31 stay in that order and are never renumbered.
- A pack `.xml` whose module name is not already the `name` of an existing id gets the next id from HIMSA32 upward. There are 31 `.xml` records to place.
- An existing id with no licensed `.xml` stays `source: 'synthetic'`, and its files stay under `records/`. Its `xmlFile` and `binFile` stay the synthetic names, written as literals.
- Ids and names stay in `HIMSA_13_RECORD_IDS` (`himsa13Ids.ts:6` @ `fb3e7617`). File names and hashes stay in the test manifest. A row in the shipped array that gains a field other than `id` and `name` breaks AC9. An id past HIMSA99 does not match `^HIMSA\d\d$`. Stop and ask LeBron before widening that pattern.
- The comment at `himsa13Ids.ts:3-4` says HIMSA05–HIMSA31 are placeholders until the pack replaces them. The card also says those ids are never renumbered and that a pack record with no matching id is new. The match rule is the second question for LeBron. Until he answers, a pack record matches an existing id only when its module name is already that row's `name`. Today those names are the four at `himsa13Ids.ts:7-10` @ `fb3e7617`. HIMSA05–HIMSA31 stay `synthetic-NN`.

`records/README.md` says the files there are made-up test records, not the licensed pack and not official reference data.

### Value checks

`HIMSA_13_LICENSED_VALUE_CHECKS` lives in the test manifest, next to the records. One row per licensed id. The columns are `id`, `check` (the test name), `status` (`active` or `parked`), and `source`. `source` is a HIMSA 1.3 spec section, or the path of that record's descriptive `.docx`. The expected literals in an active test are copied from that named source. They are not the parser's output, not an imported constant, and not a value read back from the `.xml` or `.bin`.

A test walks every `source: 'licensed'` row and fails if that id has no row in `HIMSA_13_LICENSED_VALUE_CHECKS`. The pull request body is not the list.

A licensed record that the parser rejects, throws on, or returns empty is parked the same way a wrong field is parked. The row's `status` becomes `parked`, and the defect is named by record id and field (or by "parser rejected", "parser threw", or "parser returned empty"). The suite does not catch that failure and continue. A missing row is a test failure. A parked row is a named defect for LeBron, and this card does not change the parser.

### Count and tally pins

Card cites were measured at master `ba222921`. These are the same pins at `fb3e7617`. Each change is in the Stage 2 pull request, with the reason in the pull request body. The reason names ids and counts. It does not name pack values.

- `himsa13Records.test.ts:90` expects 31 records. It becomes 31 synthetic ids plus every new id from HIMSA32 up, minus any existing id that became licensed and is no longer an extra row. The manifest length is one row per id. Reason: each unmatched pack `.xml` appends an id, and HIMSA01–31 stay.
- `himsa13Records.test.ts:92` expects 29 records inside the 2026-10-14 tally. Licensed rows are outside that tally. The 29 stays while every licensed record is a new id. It drops by one for each HIMSA01–HIMSA29 id whose explicit `outsidePublishedTally` becomes true. Reason: which ids are outside, and why.
- `himsa13Records.test.ts:95` compares the tally to the imported `HIMSA_13_PUBLISHED_FORMAT_TALLY` at `manifest.ts:71` (`{ 100: 1, 200: 7, 500: 11, 502: 10 }`). The test asserts that object as a literal and drops the import. The constant's only reader is this test. Remove the export in the same pull request. Update the literal only when an in-tally record's explicit format changes the counts, or when an in-tally id moves outside. Reason: the same sentence as the 29.
- `himsa13Records.test.ts:96-98` expects the outside-tally ids to be HIMSA30 and HIMSA31. Append every id whose explicit flag is true, including every licensed id. Reason: the flag is a literal, and licensed records are outside the 2026-10-14 tally.
- `himsa13Records.test.ts:106` expects 29 distinct `binFile` names. It becomes the new distinct count. HIMSA01 and HIMSA02 share one name today (`manifest.ts:34`, asserted at `himsa13Records.test.ts:108-113` @ `fb3e7617`). A shared name still counts once. A null `binFile` still does not count. The pack contributes 29 `.bin` paths under `Binary actions/`. Reason: how many new bin paths were added, and which ids still share a file.
- `himsa13Records.test.ts:237` expects `31 + 3` payloads. The 31 are the synthetic xml files. The 3 are the LocalSession bins for HIMSA01, HIMSA02, and HIMSA03 (`manifest.ts:33` @ `fb3e7617`). The new literal is xml payloads plus bin audiogram payloads, counted from the explicit paths. A licensed row with `binFile` null adds an xml payload only. Reason: which ids contribute an xml payload, and which also contribute a bin payload.
- `himsa13Ids.test.ts:6` expects 31 ids. It becomes the same length as the manifest. Reason: one id per record.
- `himsa13Ids.test.ts:7-8` builds HIMSA01 through the length. Keep generating through the new last id, and assert that the first 31 strings are still HIMSA01–HIMSA31 in order. Reason: the new ids were appended and the old ids were not renumbered.

Adjacent assertions, not on the card's list, fail for the same cause. Update them in the same pull request with a reason, or the suite fails closed:

- `himsa13Records.test.ts:99-101` expects every outside-tally record to be format 500. A licensed id with another format fails it. The explicit format replaces that expectation.
- `himsa13Records.test.ts:180-182` expects the only format 100 id to be HIMSA12. A second format 100 record fails it. The QVR-75 un-park uses this test.
- `himsa13Records.test.ts:114` expects every `privateBlobFile` to be null. A pack record that names a private blob fails it. The file name stays in the test manifest (`manifest.ts:27-28` @ `fb3e7617`).
- `himsa13Records.test.ts:115` expects no `D3`. An explicit defect list that includes `D3` fails it.

The stand-in loop at `himsa13Records.test.ts:118-177` @ `fb3e7617` projects every manifest row and expects the synthetic corrected token, a Normal hearing-level point, and no Weber or additional masking. Licensed rows do not go through that loop. They get their own tests. The synthetic expectations stay.

### Un-park QVR-70, QVR-71, QVR-72, and QVR-75

Each row below is one entry in `HIMSA_13_LICENSED_VALUE_CHECKS`. The `source` column is filled when the literal is written: a HIMSA 1.3 spec section, or that record's descriptive `.docx` path.

- QVR-72. The guard at `himsa13Records.test.ts:204-229` @ `fb3e7617` requires a parsed-value check for the three names in `QVR72_RECORD_NAMES` (`himsa13Records.test.ts:13`): Format502AudSample, GSI 2.11, and OtoAccess 2.2. Today it expects those names to be absent (`:217`). When a name is on an id, the loop only checks that some Weber or additional-masking point was retained (`:223-225`). Replace that with spec literals for `weber` and `additionalMasking` on the licensed record: `earSide`, `frequencyHz`, `lateralization`, and `maskingLevelDb`, through `projectAudgFromHimsa`. Source: the HIMSA 1.3 section for those fields, or `Format502AudSample.docx`, `GSI Suite 2.11.docx`, and `OtoAccess2.2.docx` for the record that owns the name. Every other licensed id has its own row too.
- QVR-70. The nine D4 records are not invented on the synthetic ids (`manifest.ts:10-13` @ `fb3e7617`). `Format500CNTDNT` is the inline synthetic at [`d4TonePointStatusCharacterization.test.ts:92`](apps/api/src/cdr/adapters/suno/__tests__/d4TonePointStatusCharacterization.test.ts) @ `fb3e7617`. For each of the nine, assert `status` and that the point is absent from the Bullseye and Arrow Speech Index maps. Source: the HIMSA 1.3 section for tone-point status, or that record's descriptive `.docx`. QVR-70's own card says 10 records including `Format500CNTDNT`. Which nine this card means is the third question for LeBron.
- QVR-71. The format 100 stand-in asserts no `StimulusdBWeighting` and a hearing-level unit (`himsa13Records.test.ts:180-192` @ `fb3e7617`). The licensed format 100 record asserts `levelUnit` from its weighting field, and an SPL point stays out of both maps. Source: the HIMSA 1.3 section for `StimulusdBWeighting`, or `Format 100 Test Audiogram.docx`. `hearingLevelDb` still withholds `spl` (`audgDataV1.ts:199`, test at `audgDataV1.test.ts:219` @ `fb3e7617`).
- QVR-75. The carried check is whether the licensed format 100 record is SPL, asserted as the `levelUnit` literal above, with the same source. Conversion stays on QVR-75. This card adds no ANSI or ISO table and does not change `hearingLevelDb`.

### Parser defects

When a licensed record's parsed field disagrees with the spec literal, or the parser rejects the record, throws, or returns empty, park that check. Set the value-check row to `parked`. Name the record id and the field, or the empty or thrown result, under "Questions for LeBron" in the implementation pull request. LeBron opens the card. This card does not change the parser.

## AC traceability

- AC1. Proof: `HIMSA_13_LICENSED_VALUE_CHECKS` in the manifest, and a test that every `source: 'licensed'` id has a row whose active check calls `projectAudgFromHimsa`. The QVR-72 guard remains the check for Format502AudSample, GSI 2.11, and OtoAccess 2.2. Breaks if a licensed id has no row, or an active row has no parser call.
- AC2. Proof: each active row's literals name a HIMSA 1.3 spec section or that record's descriptive `.docx`. The nine D4 checks, the Weber and masking checks, and the format 100 SPL check are rows in that const. Breaks if a check stays unlisted, or an expected value is imported, read from the fixture, or taken from parser output.
- AC3. Proof: a manifest test that every `synthetic` record's files are under `records/` and every `licensed` record's `xmlFile` and `binFile` are under `licensed/`, and `records/README.md` says the files are made-up test records. Breaks if a record's files sit in the wrong folder for its `source`.
- AC4. Proof: a unit test in the fixture pull request that reads `.github/CODEOWNERS` and fails when the exact `himsa13/licensed/` line is missing. The line is `CODEOWNERS:21` @ `8181cc6d`. `* @mark-arrowaud` stays. Breaks if the dedicated line is removed. The card text that drops the catch-all is a LeBron question, not a code change.
- AC5. Proof: Stage 1 adds the HIMSA licence citation to `licensed/README.md`. `8181cc6d` has the 2026-10-20 ruling and the quoted 2026-11-10 3:37 PM CT PHI ruling, and does not yet have the licence citation. `README.md` is a non-pack file, so that edit leaves the decoded pack scan standing. The two-way hash test in the same pull request excludes `README.md` and `.gitattributes`. The reviewer also matches the manifest to the scan report. Breaks if the licence citation is still missing at merge, or a pack file is added, removed, or changed without a matching manifest hash and a decoded re-scan of the changed bytes.
- AC6. Proof: Mark's merge-time check, and the date he writes into the README. No test. Breaks if the fixture pull request merges with the slot empty.
- AC7. Proof: the QVR-108 gitleaks job on stored bytes, Mark's PHI ruling in the README, Blackhat's decoded zero-PHI result for the bytes the fixture pull request merges, and a reviewer check of the pull request text and Linear for PHI and secrets. A green `gitleaks` run does not decode `.nhax` or `.bin`. This plan, its commit message, later pull request text, snapshots, and logs also stay free of pack values. Breaks if PHI or a secret appears in a snapshot, a log line, pull request text, or Linear, or if a pack-file change has no decoded re-scan.
- AC8. Proof: Blackhat's decoded re-scan, copied into the fixture pull request body, with a SHA-256 column and no quoted PHI or secrets. The `8181cc6d` report covers unchanged pack blobs. The 33 Office files, if replaced from the zip, need a fresh decoded report, and `HIMSA_13_LICENSED_SHA256` is updated to match. A green CI run is not this proof. Breaks if the pull request merges without a decoded report for the pack bytes in its history, or a pack file changed after that scan. A README-only edit does not void it.
- AC9. Proof: the `himsa13Ids` test checks every row. The only keys are `id` and `name`. Each `id` matches `^HIMSA\d\d$`. Each `name` is `synthetic-\d\d` or one of the official module names listed in the test. The export stays [`index.ts:1897`](packages/types/src/index.ts) @ `fb3e7617`. Breaks if a row gains a field, an id or name has another shape, or a file name or reference value is added to `@quiver/types`.
- AC10. Pointer to QVR-108 Part 1. Proof: the `gitleaks` job is already on this branch at `fb3e7617`. That job is the stored-byte scan. Pull request 109 landing on master is not a blocker for this branch. The decoded re-scan is AC8. Breaks if a green `gitleaks` run is treated as the decoded scan.

## Questions for LeBron

- PRs 42, 43, and 44 are closed and were not merged. The heads of 42 and 43 are already in master `c08380e0`. The head of 44 is not. QVR-70, QVR-71, and QVR-72 are Released, and the Weber guard is already at `himsa13Records.test.ts:204` @ `fb3e7617`. Does Stage 2 still wait for a GitHub merge of those three numbers?
- A pack record matches an existing id only when its module name is already that row's name, which today is HIMSA01–HIMSA04. HIMSA05–HIMSA31 stay synthetic. `himsa13Ids.ts:4` @ `fb3e7617` says those placeholders are there until the pack replaces them. Which rule is the match?
- QVR-88 un-parks nine D4 records. QVR-70 says 10 records, including `Format500CNTDNT`, which already has an inline test. Are the nine every D4 record except that inline synthetic?
- Card AC4 still says the proof depends on dropping the `*` catch-all. Mark's 2026-11-11 ruling keeps `* @mark-arrowaud` (`CODEOWNERS:4` @ `fb3e7617`). Please update the card so AC4 matches that ruling. The dedicated `himsa13/licensed/` line stays.

Parser defects found in Stage 2, including a reject, a throw, or an empty parse, are added here later, by record id and field name. They are not fixed on this card.

## Questions for Mark

- Please confirm in your own words on QVR-88 how Stage 1 passes ingest-guard for the 10,061,887-byte All_Records.nhax (proposed: path+SHA-256 pin). The global cap stays 5,242,880. On `8181cc6d` the file trips the per-file ceiling (`ingest-guard.sh:363-364` and `:405-406` @ `fb3e7617`), R2 (`:380-381`), and R8 (`:409-410`). Blackhat reviews the guard or allowlist diff.
- Replace the 33 Office files with original bytes (recommended) or accept them as-is? The decoded re-scan of `8181cc6d` found SharePoint metadata on the 32 `.docx` files and the 1 `.doc`. Replacing them means a fresh extract from `TestAudRecordsJuly9_2027.zip`, an update to `HIMSA_13_LICENSED_SHA256`, and a new decoded re-scan.

He merges the fixture pull request, and he writes the AC6 date into the README after he re-checks visibility and collaborators.
