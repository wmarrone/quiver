---
name: QVR-88 HIMSA fixtures
overview: Build plan for bringing the unmodified licensed HIMSA 1.3 sample pack into the audiogram parser fixtures. Stage 1 is Thomas’s fixture PR after QVR-108 is on master. Stage 2 is the builder work after that PR and the QVR-70/71/72 base work are on master. No pack files are added by this plan.
isProject: false
---

# QVR-88: licensed HIMSA 1.3 fixtures

Read at `fb3e7617` on branch `QVR-88` (same commit as open QVR-108 PR 109). GitHub `master` is `c08380e0`. The himsa paths cited below are identical between those two commits. QVR-108 is not on `c08380e0`: that commit has no `gitleaks` job. This plan adds no pack files, no pack values, and no fixture bytes. Records are cited by id. Fields are cited by name.

## Gates

```mermaid
flowchart TD
  masterNow[master c08380e0]
  qvr108[QVR-108 PR 109]
  scan[Blackhat re-scan of the committed set]
  fixture[Stage 1 fixture PR]
  markMerge[Mark merge and AC6 date]
  stage2[Stage 2 implementation]
  masterNow --> qvr108
  qvr108 --> fixture
  fixture --> scan
  scan --> markMerge
  markMerge --> stage2
```

Stage 2 also waits on the QVR-70, QVR-71, and QVR-72 base work. See the PR state below.

## What this card does not change

Leave these as QVR-108 left them, except the two edits Stage 1 names: one allowlist entry and one CODEOWNERS line.

- [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml). The `gitleaks` job already has `contents: read` (`ci-pr.yml:36-37` @ `fb3e7617`), `fetch-depth: 0` (`ci-pr.yml:41`), and `gitleaks dir` over `apps/api/src/cdr/adapters/suno/__tests__/himsa13` (`ci-pr.yml:60-61`). Once `licensed/` exists, that dir scan covers it.
- [`.gitleaks.toml`](.gitleaks.toml) has no path exclusion (`gitleaks.toml:4-6` @ `fb3e7617`).
- [`.github/scripts/ingest-guard.sh`](.github/scripts/ingest-guard.sh) and [`.github/scripts/ingest-guard.test.sh`](.github/scripts/ingest-guard.test.sh). The new AC4 test is a separate unit test, on the pattern of [`determination.test.ts:90-93`](infra/ops/sanitize/src/determination.test.ts) @ `fb3e7617`.
- [`.github/CODEOWNERS`](.github/CODEOWNERS) beyond the one `himsa13/licensed/` line. The catch-all stays (`CODEOWNERS:4`). The unowned `/.github/` block stays (`CODEOWNERS:23-28`).

## Stage 1, fixture PR

Thomas assembles this by hand after QVR-108 PR 109 is on master. It is not builder work. A human merges it. This plan commit does not open it.

The pack is copied in unmodified. Mark, 2026-11-10 3:58 PM CT: nothing is stripped or deleted, and the `.nhax` files stay. The synthetic records stay in `records/`. No folder holds both kinds.

### Layout

- Synthetic files stay at `apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/`. Today that folder is 31 `.xml` and 29 `.bin`, 60 files, and it has no README.
- Licensed files go in the new sibling `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/`, plus `licensed/README.md`.

### README

`licensed/README.md` contains all of the following.

- The HIMSA licence citation for the 1.3 pack Arrow purchased, and Mark’s 2026-10-20 ruling: “we are not ever building medical software against made up standards. we do not need contract permission to have our agents use licensed product we purchased to build software we sell.” The same note records the refinement that a test may fake results and may not fake official reference data.
- Mark’s PHI ruling, quoted, with the date 2026-11-10 3:37 PM CT: “these files are sample/test data provided by HIMSA. all the data in them is fake even though they look real. there is no PHI issue here.”
- The pack must never be in a public or forked repo. Quiver stays private. Collaborators, CI runners, Cursor cloud agents, and the rx indexes on the agent box may use it. There is no CI check for that.
- A blank slot Mark fills when he merges: the date he re-checked repo visibility and the collaborator list. The PR does not merge with that slot empty (AC6).

`records/README.md` is Stage 2. It is the AC3 label for the synthetic folder. Stage 1 does not move or rewrite the synthetic files.

### CODEOWNERS

Add one line, owned by `@mark-arrowaud`, with the other owned prefixes and above the unowned block:

`apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/ @mark-arrowaud`

Last match wins. The line has no glob characters, so [`codeowners.test.ts:28-35`](packages/definitions/src/__tests__/codeowners.test.ts) @ `fb3e7617` still passes. `*` already assigns Mark; AC4’s test requires this exact line anyway. QVR-108’s CODEOWNERS check does not look for it (`ingest-guard.test.sh:844-869` @ `fb3e7617`). Files under `licensed/` then resolve to Mark. Edits under `/.github/`, including this CODEOWNERS line and the allowlist, stay unowned, which is the QVR-108 shape.

### Allowlist

Append one entry to [`.github/ingest-guard/allowlist.yml`](.github/ingest-guard/allowlist.yml). Leave the two existing entries (`allowlist.yml:1-18` @ `fb3e7617`). The entry has to land in the same commit as the files: a path that matches nothing fails the guard (`ingest-guard.sh:270-272`).

Shape, from `ingest-guard.sh:136-184` @ `fb3e7617`:

- `path`: `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` with no leading slash. The last fixed folder is `licensed`, which the guard allows (`ingest-guard.sh:120-124`).
- `kind: reference`
- `standard`, `edition`, `whole_pack`, and `version`. This pack is a whole pack, so it uses `whole_pack` plus `version` rather than `table` or `section`. Use HIMSA, edition 1.3, whole pack “HIMSA 1.3 sample pack”, version 1.3, card `QVR-88`. The reason states that it is the licensed HIMSA 1.3 sample pack, unmodified, and that Mark ruled there is no PHI.
- `limits.extensions` and `limits.max_bytes` come from the committed files, measured in that commit. Do not reuse the census ceiling of 368525.

How the measurement drives the two fields:

- Extension matching uses the lowercased suffix after the last dot, and the suffix before that for a compound name such as `sql.gz` (`ingest-guard.sh:277-304`). The array lists those suffixes with no dot.
- Inventory every pack file in `licensed/`. The extension list is the set of suffixes actually present, including `nhax` when a `.nhax` file is present. `.nhax` trips R2 at any size unless it is listed and within `max_bytes` (`ingest-guard.sh:380-381`). Leave `md` off the list. The README does not trip a size or extension rule.
- `max_bytes` is the largest `git cat-file -s` blob size among the pack files whose suffix is listed. Exemption is size less than or equal to that integer (`ingest-guard.sh:361`). The integer must be from 0 through 5242880 (`ingest-guard.sh:9` and `:165`).
- R8 still fires above 5242880 even when a file is otherwise exempt (`ingest-guard.sh:409-410`). If any pack blob is over 5242880, stop. Do not raise the cap and do not edit `ingest-guard.sh`.
- An `.xml` or `.json` blob over 1048576 trips R6 unless its suffix is listed and the size is within `max_bytes` (`ingest-guard.sh:392-393`). A name containing `export`, `dump`, `backup`, or `extract` trips R7 for `csv`, `tsv`, `xml`, `json`, `txt`, `xls`, and `xlsx` (`ingest-guard.sh:397-400`). Those files keep their names. Their suffixes have to be on the list.
- A file with no dot cannot be exempted by the extension list. It is allowed only when it trips no rule and is at most 5 MiB.

### SHA-256

The only home for the hashes is [`manifest.ts`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts). Stage 1 adds one entry per licensed file: the path relative to `licensed/`, and the SHA-256 of the file bytes. That digest is not a git object id. The synthetic `HIMSA_13_RECORDS` computation stays as it is until Stage 2.

Nothing else stores the hashes. The scan report’s SHA-256 column is the evidence the reviewer compares to the manifest before merge. The README, the allowlist, the PR body, and the commit message do not become a second list.

`HIMSA_13_RECORD_IDS` stays ids and names only. Stage 1 does not edit [`himsa13Ids.ts`](packages/types/src/audiogram/himsa13Ids.ts) or the export at [`index.ts:1897`](packages/types/src/index.ts) @ `fb3e7617`. `@quiver/types` publishes `dist` only (`packages/types/package.json:15-17`), and the build excludes tests (`packages/types/tsconfig.build.json:15-16`).

### Blackhat re-scan

After the unmodified files are committed, Blackhat scans that commit’s `licensed/` tree, including decoded `.bin` and `.nhax` payloads. The report is in the PR body. It gives findings and counts, and a SHA-256 for each licensed file. It does not quote PHI, secrets, or pack values. The reviewer checks those digests against the manifest. If any licensed blob changes after the scan, the report is void and the scan is run again on the new set. The PR does not merge without a report for the exact set (AC8).

## Stage 2, builder work

Starts after the fixture PR is on master, and after the base-PR question below is settled. Normal Ford flow from there: Bob and Blackhat review, a human merges, then the implementation PR. Entry point for the value checks is `pnpm test` through `projectAudgFromHimsa` ([`himsa13Records.test.ts:8`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/himsa13Records.test.ts) @ `fb3e7617`) or the harvest projection.

### Base PRs, checked 2026-11-11

None of the three is open. GitHub reports each closed and not merged on 2026-10-21.

- PR 42, QVR-71, draft, closed, not merged. Head `b90f543a` is contained in master `c08380e0`.
- PR 43, QVR-72, draft, closed, not merged. Head `57724a6f` is contained in master `c08380e0`. The guard test the card assigns to this PR is already in the tree at `himsa13Records.test.ts:204-229`.
- PR 44, QVR-70, draft, closed, not merged. Head `b28166a9` is not contained in master `c08380e0`.

Linear marks QVR-70, QVR-71, and QVR-72 Released. QVR-75 is Specifying Requirements and is blocked by QVR-88. No successor PR is open. Stage 2 does not start on the assumption that “merged” is already satisfied. That is the first question for LeBron.

### Manifest

[`manifest.ts:52-69`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) @ `fb3e7617` builds every row from the id list. Format comes from `formatForNumber` (`manifest.ts:36-42`, called at `:61`). Defects come from `unfixedDefectsFor` (`manifest.ts:44-50`, called at `:67`). Stage 2 replaces both with a literal on each record. For each current synthetic id, the literal is the value those functions return for that id today, so the synthetic tally does not move just because the formula is gone.

Each record then has `id`, `format`, `unfixedDefects`, and `source` of `synthetic` or `licensed`.

- HIMSA01–HIMSA31 stay in that order and are never renumbered.
- A pack record whose module name is not already the `name` of an existing id gets the next id from HIMSA32 upward.
- An existing id with no licensed file stays `source: 'synthetic'`, and its files stay under `records/`.
- A licensed record’s files are the paths under `licensed/`. The Stage 1 hash entries are the digests AC5 checks.
- Ids and names stay in `HIMSA_13_RECORD_IDS` (`himsa13Ids.ts:6` @ `fb3e7617`). File names and hashes stay in the test manifest. A row that gains a field other than `id` and `name` breaks AC9. An id past HIMSA99 does not match `^HIMSA\d\d$`. Stop and ask LeBron before widening that pattern.
- The comment at `himsa13Ids.ts:3-4` says HIMSA05–HIMSA31 are placeholders until the pack replaces them. The card also says those ids are never renumbered and that a pack record with no matching id is new. The match rule is the second question for LeBron. Until he answers, a pack record matches an existing id only when its module name is already that row’s `name`. Today those names are the four at `himsa13Ids.ts:7-10`. HIMSA05–HIMSA31 stay `synthetic-NN`.

`records/README.md` says the files there are made-up test records, not the licensed pack and not official reference data.

### Two-way hash test

One test lists every file under `himsa13/licensed/` except `README.md`. It fails if a file on disk has no manifest hash entry, if a manifest hash entry has no file, or if the file’s SHA-256 differs from the manifest. The reviewer separately confirms the manifest digests equal the scan report’s SHA-256 column. The test reads the manifest only.

### Count and tally pins

Card cites were measured at master `ba222921`. These are the same pins at `fb3e7617`. Each change is in the Stage 2 PR, with the reason in the PR body. The reason names ids and counts. It does not name pack values.

- `himsa13Records.test.ts:90` expects 31 records. It becomes 31 plus the number of new ids from HIMSA32 up. Reason: each unmatched pack record appends an id, and HIMSA01–31 stay.
- `himsa13Records.test.ts:92` expects 29 records inside the 2026-10-14 tally. A new id is outside that tally, on the same rule as HIMSA30 and HIMSA31 (`manifest.ts:21-22` and `:62`, `n > 29`). The 29 stays unless a matched existing id leaves the tally because its explicit format replaces the computed one. Reason: either “new ids are outside the 2026-10-14 tally” or which existing id moved, and why.
- `himsa13Records.test.ts:95` compares the tally to the imported `HIMSA_13_PUBLISHED_FORMAT_TALLY` at `manifest.ts:71` (`{ 100: 1, 200: 7, 500: 11, 502: 10 }`). The test asserts that object as a literal and drops the import. The constant’s only reader is this test. Remove the export in the same PR. Update the literal only when an in-tally record’s explicit format changes the counts. Reason: the same sentence as the 29.
- `himsa13Records.test.ts:96-98` expects the outside-tally ids to be HIMSA30 and HIMSA31. Append every new id. Reason: those ids are past the 29.
- `himsa13Records.test.ts:106` expects 29 distinct `binFile` names. It becomes the new distinct count. HIMSA01 and HIMSA02 share one name today (`manifest.ts:34`, asserted at `himsa13Records.test.ts:108-113`). A shared name still counts once. A null `binFile` still does not count. Reason: how many new bin names were added, and which ids still share a file.
- `himsa13Records.test.ts:237` expects `31 + 3` payloads. The 31 are the xml files. The 3 are the LocalSession bins for HIMSA01, HIMSA02, and HIMSA03 (`manifest.ts:33`). The new literal is xml payloads plus bin audiogram payloads. Reason: which new ids contribute an xml payload, and which also contribute a bin payload.
- `himsa13Ids.test.ts:6` expects 31 ids. It becomes the same length as the manifest. Reason: one id per record.
- `himsa13Ids.test.ts:7-8` builds HIMSA01 through the length. Keep generating through the new last id, and assert that the first 31 strings are still HIMSA01–HIMSA31 in order. Reason: the new ids were appended and the old ids were not renumbered.

Adjacent assertions, not on the card’s list, fail for the same cause. Update them in the same PR with a reason, or the suite fails closed:

- `himsa13Records.test.ts:99-101` expects every outside-tally record to be format 500. A new id with another format fails it.
- `himsa13Records.test.ts:180-182` expects the only format 100 id to be HIMSA12. A second format 100 record fails it. The QVR-75 un-park uses this test.
- `himsa13Records.test.ts:114` expects every `privateBlobFile` to be null. A pack record that names a private blob fails it. The file name stays in the test manifest (`manifest.ts:27-28`).
- `himsa13Records.test.ts:115` expects no `D3`. An explicit defect list that includes `D3` fails it.

The stand-in loop at `himsa13Records.test.ts:118-177` projects every manifest row and expects the synthetic corrected token, a Normal hearing-level point, and no Weber or additional masking. Licensed rows do not go through that loop. They get their own tests. The synthetic expectations stay.

### Un-park QVR-70, QVR-71, QVR-72, and QVR-75

Expected values are spec literals in the test. They are not imported, and they are not read back from the fixture. The PR lists one test name per check. A manifest test fails if a `source: 'licensed'` id is missing from that list.

- QVR-72. The guard at `himsa13Records.test.ts:204-229` requires a parsed-value check for the three names in `QVR72_RECORD_NAMES` (`himsa13Records.test.ts:13`): Format502AudSample, GSI 2.11, and OtoAccess 2.2. Today it expects those names to be absent (`:217`). When a name is on an id, the loop only checks that some Weber or additional-masking point was retained (`:223-225`). Replace that with spec literals for `weber` and `additionalMasking` on the licensed record: `earSide`, `frequencyHz`, `lateralization`, and `maskingLevelDb`, through `projectAudgFromHimsa`. AC1’s proof for these three is this guard. Every other licensed record needs its own parsed-value check too.
- QVR-70. The nine D4 records are not invented on the synthetic ids (`manifest.ts:10-13`). `Format500CNTDNT` is the inline synthetic at [`d4TonePointStatusCharacterization.test.ts:92`](apps/api/src/cdr/adapters/suno/__tests__/d4TonePointStatusCharacterization.test.ts) @ `fb3e7617`. For each of the nine, assert `status` and that the point is absent from the Bullseye and Arrow Speech Index maps. QVR-70’s own card says 10 records including `Format500CNTDNT`. Which nine this card means is the third question for LeBron.
- QVR-71. The format 100 stand-in asserts no `StimulusdBWeighting` and a hearing-level unit (`himsa13Records.test.ts:180-192`). The licensed format 100 record asserts `levelUnit` from its weighting field, and an SPL point stays out of both maps. `hearingLevelDb` still withholds `spl` (`audgDataV1.ts:199`, test at `audgDataV1.test.ts:219` @ `fb3e7617`).
- QVR-75. The carried check is whether the licensed format 100 record is SPL, asserted as the `levelUnit` literal above. Conversion stays on QVR-75. This card adds no ANSI or ISO table and does not change `hearingLevelDb`.

### Parser defects

When a licensed record’s parsed field disagrees with the spec literal, park that check. Name the record id and the field under “Questions for LeBron” in the implementation PR. LeBron opens the card. This card does not change the parser.

## AC traceability

- AC1. Proof: the QVR-72 guard, plus a test that every `source: 'licensed'` id has a parsed-value test that calls `projectAudgFromHimsa`. Breaks if a licensed row has no `source`, or has no parsed-value check.
- AC2. Proof: one test name per check in the PR, for the nine D4 records, the Weber and masking values, and the format 100 SPL check. Breaks if a check stays parked, or an expected value is imported or read from the fixture.
- AC3. Proof: a manifest test that every `synthetic` file is under `records/` and every `licensed` file is under `licensed/`, and `records/README.md` says the files are made-up test records. Breaks if a file sits in the wrong folder for its `source`.
- AC4. Proof: a unit test that reads `.github/CODEOWNERS` and fails when the exact `himsa13/licensed/` line is missing. The line lands in Stage 1. The test lands in Stage 2, so the line is not a failing check until then. Breaks if the line is removed.
- AC5. Proof: reviewer check of `licensed/README.md` for the licence citation, the 2026-10-20 ruling, and the quoted 2026-11-10 3:37 PM CT PHI ruling. Proof: the two-way hash test. The reviewer also matches the manifest to the scan report. Breaks if the README is missing, or a licensed file is added, removed, or changed without a matching manifest hash.
- AC6. Proof: Mark’s merge-time check, and the date he writes into the README. No test. Breaks if the fixture PR merges with the slot empty.
- AC7. Proof: the QVR-108 gitleaks job, Mark’s PHI ruling in the README, Blackhat’s zero-PHI result for the scanned set, and a reviewer check of the PR text and Linear for PHI and secrets. This plan, its commit message, later PR text, snapshots, and logs also stay free of pack values. Breaks if PHI or a secret appears in a snapshot, a log line, PR text, or Linear.
- AC8. Proof: Blackhat’s re-scan report of the exact committed set, in the fixture PR body, with a SHA-256 column and no quoted PHI or secrets. Breaks if the PR merges without that report, or the set changed after the scan.
- AC9. Proof: the `himsa13Ids` test checks every row. The only keys are `id` and `name`. Each `id` matches `^HIMSA\d\d$`. Each `name` is `synthetic-\d\d` or one of the official module names listed in the test. The export stays [`index.ts:1897`](packages/types/src/index.ts). Breaks if a row gains a field, an id or name has another shape, or a file name or reference value is added to `@quiver/types`.
- AC10. Pointer to QVR-108 Part 1. Proof: the `gitleaks` job is on master before the fixture PR opens. Breaks if the fixture PR opens first.

## Questions for LeBron

- PRs 42, 43, and 44 are closed and were not merged. The heads of 42 and 43 are already in master `c08380e0`. The head of 44 is not. QVR-70, QVR-71, and QVR-72 are Released, and the Weber guard is already at `himsa13Records.test.ts:204`. Does Stage 2 still wait for a GitHub merge of those three numbers?
- A pack record matches an existing id only when its module name is already that row’s name, which today is HIMSA01–HIMSA04. HIMSA05–HIMSA31 stay synthetic. `himsa13Ids.ts:4` says those placeholders are there until the pack replaces them. Which rule is the match?
- QVR-88 un-parks nine D4 records. QVR-70 says 10 records, including `Format500CNTDNT`, which already has an inline test. Are the nine every D4 record except that inline synthetic?

Parser defects found in Stage 2 are added here later, by record id and field name. They are not fixed on this card.

## Questions for Mark

None. The 2026-11-11 11:15 AM CT rulings stand: `HIMSA_13_RECORD_IDS` stays in `@quiver/types` with ids and names only, and Thomas assembles the Stage 1 PR.

His remaining actions are gates, not open questions. He re-scans through Blackhat against the exact committed set, he merges the fixture PR, and he writes the AC6 date into the README after he re-checks visibility and collaborators. If a pack blob is over 5 MiB, Stage 1 stops for a new ruling. The 5 MiB cap stays.
