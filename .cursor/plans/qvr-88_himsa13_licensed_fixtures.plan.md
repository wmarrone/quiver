---
name: QVR-88 HIMSA fixtures
overview: Build plan for the licensed HIMSA 1.3 sample pack. The fixture pull request merges only after PR 109 and the 12 MiB ingest-guard cap (Mark 271cfed4) are on master. The 33 SharePoint-modified Office files stay at their 8181cc6d bytes (Mark 3aec083c), so Blackhat's 8181cc6d decoded re-scan (7a39c031) stands without a fresh re-scan. Stage 2 waits on that fixture pull request and the plan-only pull request.
isProject: false
---

# QVR-88: licensed HIMSA 1.3 fixtures

QVR-108 code is cited at `fb3e7617`. The pack commit is `8181cc6d` (licensed tree `d141c84b`). GitHub `master` is `c08380e0`. That commit has no ingest-guard, no allowlist, no `.gitleaks.toml`, and no `gitleaks` job. `QVR-88` at `8181cc6d` contains QVR-108's commits and the pack. Records are cited by id. Fields are cited by name. Counts, kinds, sizes, and paths are in this plan. Pack values are not.

## Gates

```mermaid
flowchart TD
  branchNow["QVR-88 at 8181cc6d"]
  scan["Decoded re-scan of 8181cc6d (7a39c031)"]
  rulings["Mark rulings: 12 MiB cap (271cfed4) & keep 33 Office files (3aec083c)"]
  localBuild["Stage 1 & Stage 2 built locally on QVR-88"]
  qvr108["PR 109 + 12 MiB cap on master"]
  planPr["Plan-only PR on master"]
  fixture["Stage 1 fixture PR, 8181cc6d pack bytes"]
  markMerge["Mark merge and AC6 date"]
  stage2["Stage 2 PR on master"]
  branchNow --> scan
  scan --> rulings
  rulings --> localBuild
  rulings --> qvr108
  scan --> fixture
  qvr108 --> fixture
  fixture --> markMerge
  markMerge --> stage2
  planPr --> stage2
  localBuild --> stage2
  classDef done fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#f57f17,color:#1a1a1a
  classDef todo fill:#ef6c00,stroke:#e65100,color:#ffffff
  class branchNow,scan,rulings,localBuild done
  class qvr108 progress
  class planPr,fixture,markMerge,stage2 todo
```

Green is done. Yellow is in progress. Orange has not started. On `QVR-88`, the decoded re-scan of `8181cc6d` (`7a39c031`), Mark's two 2026-11-12 rulings (`271cfed4` at 2:25 PM CT raising the global ingest-guard cap to 12 MiB, and `3aec083c` at 2:35 PM CT keeping the 33 SharePoint-modified Office files as they are), and the local Stage 1 and Stage 2 builds are done. Because all 128 pack blobs under `licensed/` equal tree `d141c84b` at `8181cc6d`, Blackhat's `8181cc6d` decoded re-scan (`7a39c031`) stands and **no fresh Blackhat re-scan is needed** unless a pack file under `licensed/` changes. PR 109 is open and is not yet on master, so `PR 109 + 12 MiB cap on master` stays yellow until `c08380e0`'s successor contains QVR-108 Part 1 and the 12 MiB global cap. Stage 2's pull request waits on Mark merging the fixture pull request (with the AC6 date) and the plan-only pull request being on master. There is no base-PR gate. A green `gitleaks` run is not a decoded scan. `gitleaks dir` does not decode `.nhax` or `.bin` (`ci-pr.yml:61` @ `fb3e7617`).

## How the pull requests are cut

Each of these is cut from master. The current `QVR-88` branch is not any of them. It carries QVR-108's commits through `fb3e7617` and the pack at `8181cc6d`.

- Plan-only pull request. Cut from master. It contains this plan file. It does not contain QVR-108's commits and it does not contain the pack. Stage 2 waits on this pull request being on master.
- Stage 1 fixture pull request. Cut fresh from master after PR 109 and the 12 MiB global cap (`MAX_BYTES=12582912`, Mark `271cfed4`) are on master, so the base has ingest-guard, the allowlist, `.gitleaks.toml`, and the `gitleaks` job (AC10). `8181cc6d` is not an ancestor. The history contains only the final scanned set: the licensed tree (all 128 pack blobs byte-identical to `8181cc6d` tree `d141c84b`), the manifest hashes, the allowlist entry (`max_bytes: 10061887`), the CODEOWNERS line, the two-way hash and provenance test, and the AC4 CODEOWNERS test. There is no single-path SHA-256 pin in `ingest-guard.sh`. Ingest-guard walks every commit in the pull-request range (`ingest-guard.sh:526-529` @ `fb3e7617` calls `scan_commit` at `:491-524`). A commit that adds `All_Records.nhax` before the 12 MiB cap and allowlist entry still fails, and a later commit does not clear it (`ingest-guard.sh:8` @ `fb3e7617`). Because the 128 pack blobs equal `8181cc6d`, Blackhat's `7a39c031` decoded re-scan covers them without a new scan; any later change to a pack file under `licensed/` requires a new decoded Blackhat re-scan before merge.
- Stage 2 implementation pull request. Cut from master after the fixture pull request is on master and the plan-only pull request is on master. Bob and Blackhat review, a human merges.

## What this card does not change

Leave `ci-pr.yml` and `.gitleaks.toml` as QVR-108 wrote them. They reach master with PR 109. The fixture pull request does not edit them.

Per Mark's 2026-11-12 2:25 PM CT ruling (`271cfed4`), `ingest-guard.sh` raises the global `MAX_BYTES` cap to `12,582,912` (12 MiB) for both `limits.max_bytes` validation and the R8 ceiling. There is no single-path SHA-256 pin in `ingest-guard.sh` (superseding plan R2 F7). That cap update lands on master before (or with) PR 109 ahead of the fixture pull request.

- [`.github/workflows/ci-pr.yml`](.github/workflows/ci-pr.yml). The `gitleaks` job on `fb3e7617` has `contents: read` (`ci-pr.yml:36-37`), `fetch-depth: 0` (`ci-pr.yml:41`), `gitleaks git` (`ci-pr.yml:59`), and `gitleaks dir` over `apps/api/src/cdr/adapters/suno/__tests__/himsa13` (`ci-pr.yml:61`). Master `c08380e0` does not have that job. A green run is not a decoded scan. `gitleaks dir` reads stored files. It does not decode `.nhax` or `.bin`. Any change to a pack file under `licensed/` needs a decoded Blackhat re-scan. `README.md` and `.gitattributes` are non-pack files, so the AC5 licence citation leaves the decoded scan of the pack blobs standing.
- [`.gitleaks.toml`](.gitleaks.toml) has no path exclusion (`gitleaks.toml:4-6` @ `fb3e7617`). Master `c08380e0` does not have this file.
- [`.github/scripts/ingest-guard.test.sh`](.github/scripts/ingest-guard.test.sh). `R8-txt-over`, `R8-renamed-sql`, and `ac8-max-over` are adapted to above 12 MiB (`12,582,913` bytes), and `ref-between-5-and-12-mib` verifies that a file between 5 MiB and 12 MiB in an allowlisted entry passes when within its `max_bytes`. The AC4 test is a separate unit test, on the pattern of [`determination.test.ts:90-93`](infra/ops/sanitize/src/determination.test.ts) @ `fb3e7617`.
- [`.github/CODEOWNERS`](.github/CODEOWNERS) beyond the one `himsa13/licensed/` line. The catch-all stays (`CODEOWNERS:4` @ `fb3e7617`, and still `CODEOWNERS:4` @ `8181cc6d`). Mark, 2026-11-11 1:05 PM CT, keeps `* @mark-arrowaud`. The dedicated line and its exact-line test are still required. The unowned `/.github/` block stays.

## Stage 1, fixture PR

Thomas assembles this by hand. It is not builder work. A human merges it. It opens only after PR 109 (with the 12 MiB ingest-guard cap, Mark `271cfed4`) is on master. `8181cc6d` (licensed tree `d141c84b`) is the scanned tree on this branch. Mark, 2026-11-10 3:58 PM CT: the pack goes in unmodified, nothing is stripped, and the `.nhax` files stay, including `All_Records.nhax` at 10,061,887 bytes. Mark, 2026-11-12 2:25 PM CT (`271cfed4`): raise the global ingest-guard cap to 12 MiB (`12,582,912` bytes) so `All_Records.nhax` passes through the `himsa13/licensed/` allowlist entry (`max_bytes: 10061887`). Mark, 2026-11-12 2:35 PM CT (`3aec083c`): keep the 33 SharePoint-modified Office files as they are on `8181cc6d`. The synthetic records stay in `records/`. No folder holds both kinds. The two-way hash and provenance test and the AC4 CODEOWNERS test land in this pull request, with the files.

### Layout

- Synthetic files stay at `apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/`. At `fb3e7617` that folder is 31 `.xml` and 29 `.bin`, 60 files, and it has no README. The synthetic files for HIMSA01–HIMSA04 stay in that folder with no manifest row.
- Licensed files are at `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` on `8181cc6d`. The pack files there are 31 `.xml`, 29 `.bin`, 32 `.nhax`, 1 `.nha`, 32 `.docx`, 1 `.doc`, and 2 `.txt` (128 files). The `.bin` files and the 2 `.txt` files are under `licensed/Binary actions/`.
- Two non-pack files sit beside them: `licensed/README.md` and `licensed/.gitattributes`.

### What a licensed record is

One record is one id. Its parsed files are its `.xml` and, when the table gives it one, its `.bin`. `audiogramFromBin` is true only for `Binary actions/1_500_OtometricsMeasure6.4.0.bin` and `Binary actions/1_500_Unity6.4.0.bin`. Measure and OtometricsMeasure share the first of those. The row lists that path once, and the id cell names HIMSA01 and HIMSA02. Measure's `binFile` is that shared path. HIMSA04's `binFile` is null. `.nhax`, `.docx`, and `.txt` companions are carried and not parsed. Pack-level files are `All_Records.nhax`, `Template.docx`, `Audiogram Data Standard Support Matrix.doc`, and `AudiologyEdgeNoah1.0.0.nha`.

Stage 2 copies the paths below as literals. It does not derive a path from an id or from a file stem. Several bin paths differ from their XML stem. The table is the pairing.

| path | kind | role | record | id | audiogramFromBin |
| --- | --- | --- | --- | --- | --- |
| ACAM5_5.22.23.nhax | nhax | carried-companion | ACAM5_5.22.23_01 | HIMSA32 | — |
| ACAM5_5.22.23_01.xml | xml | parsed-xml | ACAM5_5.22.23_01 | HIMSA32 | — |
| ACAM5_5_5.22.23.docx | docx | carried-companion | ACAM5_5.22.23_01 | HIMSA32 | — |
| Binary actions/1_200_ACAM5v5.22.23.bin | bin | parsed-bin | ACAM5_5.22.23_01 | HIMSA32 | — |
| Affinity Suite 2.21 TestRecord.docx | docx | carried-companion | Affinity Suite 2.21.0 | HIMSA33 | — |
| Affinity Suite 2.21.0.nhax | nhax | carried-companion | Affinity Suite 2.21.0 | HIMSA33 | — |
| Affinity Suite 2.21.0.xml | xml | parsed-xml | Affinity Suite 2.21.0 | HIMSA33 | — |
| Binary actions/1_502_Affinity Suite2.21.0.bin | bin | parsed-bin | Affinity Suite 2.21.0 | HIMSA33 | — |
| AudiologyEdge1.0.0.docx | docx | carried-companion | AudiologyEdge1.0.0 | HIMSA34 | — |
| AudiologyEdge1.0.0.nhax | nhax | carried-companion | AudiologyEdge1.0.0 | HIMSA34 | — |
| AudiologyEdge1.0.0.xml | xml | parsed-xml | AudiologyEdge1.0.0 | HIMSA34 | — |
| Binary actions/1_500_FuelMedicalAudioEdge1.0.0.bin | bin | parsed-bin | AudiologyEdge1.0.0 | HIMSA34 | — |
| AudioscanNoahModule26.1.1.docx | docx | carried-companion | AudioscanNoahModule26.1.1_01 | HIMSA35 | — |
| AudioscanNoahModule26.1.1.nhax | nhax | carried-companion | AudioscanNoahModule26.1.1_01 | HIMSA35 | — |
| AudioscanNoahModule26.1.1_01.xml | xml | parsed-xml | AudioscanNoahModule26.1.1_01 | HIMSA35 | — |
| Binary actions/1_502_AudioscanNoahModule26.1.1.bin | bin | parsed-bin | AudioscanNoahModule26.1.1_01 | HIMSA35 | — |
| Avant Audiometer 3.2.docx | docx | carried-companion | Avant Audiometer 3.2 | HIMSA36 | — |
| Avant Audiometer 3.2.nhax | nhax | carried-companion | Avant Audiometer 3.2 | HIMSA36 | — |
| Avant Audiometer 3.2.xml | xml | parsed-xml | Avant Audiometer 3.2 | HIMSA36 | — |
| Binary actions/1_200_AvantAUD3.2.bin | bin | parsed-bin | Avant Audiometer 3.2 | HIMSA36 | — |
| Baha Fitting Software 6.0.6 AUD.nhax | nhax | carried-companion | Baha Fitting Software 6.0.6 AUD | HIMSA37 | — |
| Baha Fitting Software 6.0.6 AUD.xml | xml | parsed-xml | Baha Fitting Software 6.0.6 AUD | HIMSA37 | — |
| Baha Fitting Software 6.0.6.docx | docx | carried-companion | Baha Fitting Software 6.0.6 AUD | HIMSA37 | — |
| Binary actions/1_200_CochlearBFS6.bin | bin | parsed-bin | Baha Fitting Software 6.0.6 AUD | HIMSA37 | — |
| Binary actions/1_502_Callisto Suite1.20.0.bin | bin | parsed-bin | Callisto Suite 1.20.0 | HIMSA38 | — |
| Callisto Suite 1.20 TestRecord.docx | docx | carried-companion | Callisto Suite 1.20.0 | HIMSA38 | — |
| Callisto Suite 1.20.0.nhax | nhax | carried-companion | Callisto Suite 1.20.0 | HIMSA38 | — |
| Callisto Suite 1.20.0.xml | xml | parsed-xml | Callisto Suite 1.20.0 | HIMSA38 | — |
| Binary actions/1_200_Expressfit64.bin | bin | parsed-bin | Expressfit 6.4 | HIMSA39 | — |
| EXPRESSfit 6.4.docx | docx | carried-companion | Expressfit 6.4 | HIMSA39 | — |
| Expressfit 6.4.nhax | nhax | carried-companion | Expressfit 6.4 | HIMSA39 | — |
| Expressfit 6.4.xml | xml | parsed-xml | Expressfit 6.4 | HIMSA39 | — |
| Binary actions/1_100_Format100.bin | bin | parsed-bin | Format 100 Test Audiogram | HIMSA40 | — |
| Format 100 Test Audiogram.docx | docx | carried-companion | Format 100 Test Audiogram | HIMSA40 | — |
| Format 100 Test Audiogram.nhax | nhax | carried-companion | Format 100 Test Audiogram | HIMSA40 | — |
| Format 100 Test Audiogram.xml | xml | parsed-xml | Format 100 Test Audiogram | HIMSA40 | — |
| Binary actions/1_500_Format500CNTandDNT.bin | bin | parsed-bin | Format500CNTDNT | HIMSA41 | — |
| Format500CNTDNT.nhax | nhax | carried-companion | Format500CNTDNT | HIMSA41 | — |
| Format500CNTDNT.xml | xml | parsed-xml | Format500CNTDNT | HIMSA41 | — |
| Format500CouldNotTestDidNotTestInsertPhones.docx | docx | carried-companion | Format500CNTDNT | HIMSA41 | — |
| Binary actions/1_502_Format502Record.bin | bin | parsed-bin | Format502AudSample | HIMSA42 | — |
| Format502AudSample.docx | docx | carried-companion | Format502AudSample | HIMSA42 | — |
| Format502AudSample.nhax | nhax | carried-companion | Format502AudSample | HIMSA42 | — |
| Format502AudSample.xml | xml | parsed-xml | Format502AudSample | HIMSA42 | — |
| Binary actions/1_502_GSI Suite2.11.0.bin | bin | parsed-bin | GSI Suite 2.11 | HIMSA43 | — |
| GSI Suite 2.11.docx | docx | carried-companion | GSI Suite 2.11 | HIMSA43 | — |
| GSI Suite 2.11.nhax | nhax | carried-companion | GSI Suite 2.11 | HIMSA43 | — |
| GSI Suite 2.11.xml | xml | parsed-xml | GSI Suite 2.11 | HIMSA43 | — |
| Binary actions/ENTStatistics6.0.txt | txt | carried-companion | INNOFORCEENTstatistics6.0.1934 | HIMSA04 | — |
| INNOFORCEENTstatistics6.0.1934.docx | docx | carried-companion | INNOFORCEENTstatistics6.0.1934 | HIMSA04 | — |
| INNOFORCEENTstatistics6.0.1934.nhax | nhax | carried-companion | INNOFORCEENTstatistics6.0.1934 | HIMSA04 | — |
| INNOFORCEENTstatistics6.0.1934.xml | xml | parsed-xml | INNOFORCEENTstatistics6.0.1934 | HIMSA04 | — |
| Binary actions/1_500_JabraLivelyHearingCorporation.bin | bin | parsed-bin | Jabra Enhance v1.0.0 | HIMSA44 | — |
| Jabra Enhance v1.0.0.docx | docx | carried-companion | Jabra Enhance v1.0.0 | HIMSA44 | — |
| Jabra Enhance v1.0.0.nhax | nhax | carried-companion | Jabra Enhance v1.0.0 | HIMSA44 | — |
| Jabra Enhance v1.0.0.xml | xml | parsed-xml | Jabra Enhance v1.0.0 | HIMSA44 | — |
| Binary actions/1_502_KUDUwave1.2.0.0.bin | bin | parsed-bin | KUDUwave 1.2.0.0 | HIMSA45 | — |
| KUDUwave 1.2.0.0.nhax | nhax | carried-companion | KUDUwave 1.2.0.0 | HIMSA45 | — |
| KUDUwave 1.2.0.0.xml | xml | parsed-xml | KUDUwave 1.2.0.0 | HIMSA45 | — |
| KUDUwaveNoahModule1.2.0.0.docx | docx | carried-companion | KUDUwave 1.2.0.0 | HIMSA45 | — |
| Binary actions/1_502_Maestro1.26.1.bin | bin | parsed-bin | Maestro 1.26.1 | HIMSA46 | — |
| Maestro 1.26.1.docx | docx | carried-companion | Maestro 1.26.1 | HIMSA46 | — |
| Maestro 1.26.1.nhax | nhax | carried-companion | Maestro 1.26.1 | HIMSA46 | — |
| Maestro 1.26.1.xml | xml | parsed-xml | Maestro 1.26.1 | HIMSA46 | — |
| Binary actions/1_500_OtometricsMeasure6.4.0.bin | bin | parsed-bin | Measure6.4.0, OtometricsMeasure6.4.0 | HIMSA01, HIMSA02 | true |
| Binary actions/Measure6.4.0.txt | txt | carried-companion | Measure6.4.0 | HIMSA01 | — |
| Measure6.4.0.docx | docx | carried-companion | Measure6.4.0 | HIMSA01 | — |
| Measure6.4.0.nhax | nhax | carried-companion | Measure6.4.0 | HIMSA01 | — |
| Measure6.4.0.xml | xml | parsed-xml | Measure6.4.0 | HIMSA01 | — |
| Binary actions/1_502_MedRx Studio1.3.bin | bin | parsed-bin | MedRx Studio 1.3 | HIMSA47 | — |
| MedRx Studio 1.3.docx | docx | carried-companion | MedRx Studio 1.3 | HIMSA47 | — |
| MedRx Studio 1.3.nhax | nhax | carried-companion | MedRx Studio 1.3 | HIMSA47 | — |
| MedRx Studio 1.3.xml | xml | parsed-xml | MedRx Studio 1.3 | HIMSA47 | — |
| Binary actions/1_500_Noah 4 Audiogram Module1.5.bin | bin | parsed-bin | Noah4AudiogramModule1.5 | HIMSA48 | — |
| Noah4AudiogramModule1.5.docx | docx | carried-companion | Noah4AudiogramModule1.5 | HIMSA48 | — |
| Noah4AudiogramModule1.5.nhax | nhax | carried-companion | Noah4AudiogramModule1.5 | HIMSA48 | — |
| Noah4AudiogramModule1.5.xml | xml | parsed-xml | Noah4AudiogramModule1.5 | HIMSA48 | — |
| Binary actions/1_200_Oscilla Noah module4.5.0.bin | bin | parsed-bin | Oscilla AudioConsole 4.5.0 | HIMSA49 | — |
| Oscilla AudioConsole 4.5.0.nhax | nhax | carried-companion | Oscilla AudioConsole 4.5.0 | HIMSA49 | — |
| Oscilla AudioConsole 4.5.0.xml | xml | parsed-xml | Oscilla AudioConsole 4.5.0 | HIMSA49 | — |
| OscillaAudioConsole 4.5.0.docx | docx | carried-companion | Oscilla AudioConsole 4.5.0 | HIMSA49 | — |
| Binary actions/1_502_OtoAccess2.2.bin | bin | parsed-bin | OtoAccess2.2 | HIMSA50 | — |
| OtoAccess2.2.docx | docx | carried-companion | OtoAccess2.2 | HIMSA50 | — |
| OtoAccess2.2.nhax | nhax | carried-companion | OtoAccess2.2 | HIMSA50 | — |
| OtoAccess2.2.xml | xml | parsed-xml | OtoAccess2.2 | HIMSA50 | — |
| Binary actions/1_500_OtoKiosk 1.0.bin | bin | parsed-bin | OtoKiosk | HIMSA51 | — |
| OtoKiosk 1.0.docx | docx | carried-companion | OtoKiosk | HIMSA51 | — |
| OtoKiosk 1.0.nhax | nhax | carried-companion | OtoKiosk | HIMSA51 | — |
| OtoKiosk.xml | xml | parsed-xml | OtoKiosk | HIMSA51 | — |
| Binary actions/1_500_OtoPad1.0.bin | bin | parsed-bin | OtoPad | HIMSA52 | — |
| OtoPad 1.0.docx | docx | carried-companion | OtoPad | HIMSA52 | — |
| OtoPad 1.0.nhax | nhax | carried-companion | OtoPad | HIMSA52 | — |
| OtoPad.xml | xml | parsed-xml | OtoPad | HIMSA52 | — |
| OtometricsMeasure6.4.0.docx | docx | carried-companion | OtometricsMeasure6.4.0 | HIMSA02 | — |
| OtometricsMeasure6.4.0.nhax | nhax | carried-companion | OtometricsMeasure6.4.0 | HIMSA02 | — |
| OtometricsMeasure6.4.0.xml | xml | parsed-xml | OtometricsMeasure6.4.0 | HIMSA02 | — |
| Binary actions/1_200_OTOsuite4.92.386.bin | bin | parsed-bin | Otosuite 4.92.3.386 | HIMSA53 | — |
| Otosuite 4.92.3.386.docx | docx | carried-companion | Otosuite 4.92.3.386 | HIMSA53 | — |
| Otosuite 4.92.3.386.nhax | nhax | carried-companion | Otosuite 4.92.3.386 | HIMSA53 | — |
| Otosuite 4.92.3.386.xml | xml | parsed-xml | Otosuite 4.92.3.386 | HIMSA53 | — |
| Binary actions/1_500_Primus Module4.0.0.0.bin | bin | parsed-bin | Primus 4.0.0.0 | HIMSA54 | — |
| Primus 4.0.0.0.nhax | nhax | carried-companion | Primus 4.0.0.0 | HIMSA54 | — |
| Primus 4.0.0.0.xml | xml | parsed-xml | Primus 4.0.0.0 | HIMSA54 | — |
| Primus_4.0.0.0.docx | docx | carried-companion | Primus 4.0.0.0 | HIMSA54 | — |
| Binary actions/1_500_SHOEBOX Audiometry.bin | bin | parsed-bin | SHOEBOX5.2AUD | HIMSA55 | — |
| SHOEBOX5.2AUD.nhax | nhax | carried-companion | SHOEBOX5.2AUD | HIMSA55 | — |
| SHOEBOX5.2AUD.xml | xml | parsed-xml | SHOEBOX5.2AUD | HIMSA55 | — |
| SHOEBOXPro5.2.docx | docx | carried-companion | SHOEBOX5.2AUD | HIMSA55 | — |
| Binary actions/1_502_SentiSentiero2.0.0.19113.bin | bin | parsed-bin | SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113 | HIMSA56 | — |
| SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.docx | docx | carried-companion | SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113 | HIMSA56 | — |
| SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.nhax | nhax | carried-companion | SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113 | HIMSA56 | — |
| SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.xml | xml | parsed-xml | SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113 | HIMSA56 | — |
| Binary actions/1_200_Symphony3IP.bin | bin | parsed-bin | Symphony 3.0 IP | HIMSA57 | — |
| Symphony 3.0 IP.docx | docx | carried-companion | Symphony 3.0 IP | HIMSA57 | — |
| Symphony 3.0 IP.nhax | nhax | carried-companion | Symphony 3.0 IP | HIMSA57 | — |
| Symphony 3.0 IP.xml | xml | parsed-xml | Symphony 3.0 IP | HIMSA57 | — |
| Binary actions/1_500_Synergy4.0.8.bin | bin | parsed-bin | Synergy 4.0.8 | HIMSA58 | — |
| Synergy 4.0.8.docx | docx | carried-companion | Synergy 4.0.8 | HIMSA58 | — |
| Synergy 4.0.8.nhax | nhax | carried-companion | Synergy 4.0.8 | HIMSA58 | — |
| Synergy 4.0.8.xml | xml | parsed-xml | Synergy 4.0.8 | HIMSA58 | — |
| Binary actions/1_500_Unity6.4.0.bin | bin | parsed-bin | Unity6.4.0 | HIMSA03 | true |
| Unity6.4.0.docx | docx | carried-companion | Unity6.4.0 | HIMSA03 | — |
| Unity6.4.0.nhax | nhax | carried-companion | Unity6.4.0 | HIMSA03 | — |
| Unity6.4.0.xml | xml | parsed-xml | Unity6.4.0 | HIMSA03 | — |
| All_Records.nhax | nhax | pack-level | — | — | — |
| Audiogram Data Standard Support Matrix.doc | doc | pack-level | — | — | — |
| AudiologyEdgeNoah1.0.0.nha | nha | pack-level | — | — | — |
| Template.docx | docx | pack-level | — | — | — |

Totals: 128 files. Kinds: 32 nhax, 31 xml, 32 docx, 29 bin, 2 txt, 1 doc, 1 nha. Roles: 64 carried-companion, 31 parsed-xml, 29 parsed-bin, 4 pack-level.

Stage 2 adds a test that every `HIMSA_13_LICENSED_SHA256` path is claimed exactly once. `Binary actions/1_500_OtometricsMeasure6.4.0.bin` is the only path claimed by two ids.

### README

`licensed/README.md` on `8181cc6d` already has Mark's 2026-10-20 ruling, the quoted 2026-11-10 3:37 PM CT PHI ruling, the private-repo sentence, and a blank AC6 date. It does not yet cite the HIMSA licence. Stage 1 adds the citation. This plan edit does not change the README. `README.md` is a non-pack file and is outside `HIMSA_13_LICENSED_SHA256`, so adding the citation leaves the decoded scan of the pack blobs standing.

The citation is a citation. It is not a permission step. It lists:

1. The licensor, as named on Arrow's agreement or invoice.
2. The product: HIMSA Noah ES certification audiogram test-record pack, edition 1.3, identified by archive name `TestAudRecordsJuly9_2027.zip`, size 26,653,379 bytes, archive SHA-256, and date received.
3. How Arrow holds it.
4. The agreement or order reference, and its date.
5. Where Arrow keeps the agreement, named in words, outside the repo.
6. The scope line, including Mark's 2026-10-20 ruling: "we are not ever building medical software against made up standards. we do not need contract permission to have our agents use licensed product we purchased to build software we sell." The same note records the refinement that a test may fake results and may not fake official reference data.

Mark supplies items 3 and 4 only if Thomas cannot find them.

The README also contains:

- Mark's PHI ruling, quoted, with the date 2026-11-10 3:37 PM CT: "these files are sample/test data provided by HIMSA. all the data in them is fake even though they look real. there is no PHI issue here."
- The pack must never be in a public or forked repo. Quiver stays private. Collaborators, CI runners, Cursor cloud agents, and the rx indexes on the agent box may use it. There is no CI check for that.
- A blank slot Mark fills when he merges: the date he re-checked repo visibility and the collaborator list. The pull request does not merge with that slot empty (AC6).

`records/README.md` is Stage 2. It says the files there are made-up test records, and that the synthetic files for HIMSA01–HIMSA04 stay in `records/` with no manifest row. Stage 1 does not move or rewrite the synthetic files.

### Original archive

The source archive is `TestAudRecordsJuly9_2027.zip`, 26,653,379 bytes. Its SHA-256 digest is exported as `HIMSA_13_SOURCE_ZIP_SHA256` in [`manifest.ts`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) and cited in `licensed/README.md` (it is not a row of `HIMSA_13_LICENSED_SHA256`):

`HIMSA_13_SOURCE_ZIP_SHA256: 91e0abb75d64cc36566e9b1f9b80030aa5efe4b5314b0fe9a6698e4a5de6433c`

Of the 128 committed pack files on `8181cc6d` (tree `d141c84b`):

- `95` files (`31` `.xml`, `29` `.bin`, `32` `.nhax`, `1` `.nha`, and `2` `.txt`) are byte-for-byte identical to `TestAudRecordsJuly9_2027.zip`'s members (confirmed by Blackhat's re-scan `7a39c031` and local archive comparison).
- `33` Office files (`32` `.docx` and `1` `.doc`, carried only and never read by the parser) equal the accepted `8181cc6d` bytes per Mark's 2026-11-12 2:35 PM CT ruling (`3aec083c`: "Keep the 33 SharePoint-modified Office files as they are."), retaining only the SharePoint document-library metadata delta documented in Blackhat's AC8 re-scan (`7a39c031`).

Because all 128 committed pack blobs remain identical to tree `d141c84b` at `8181cc6d`, `HIMSA_13_LICENSED_SHA256` keeps its `8181cc6d` digests and no fresh Blackhat decoded re-scan is needed. Stage 1's provenance test asserts the `95` non-Office + `33` Office (`32` `.docx`, `1` `.doc`) partition and checks that `licensed/README.md` cites `TestAudRecordsJuly9_2027.zip`, `26,653,379`, `HIMSA_13_SOURCE_ZIP_SHA256`, Mark `3aec083c`, and Blackhat `7a39c031`.

### Byte stability

`licensed/.gitattributes` at `8181cc6d` is one line, `* -text` (`.gitattributes:1`). Git does not treat that tree as text, so checkout writes the blob bytes unchanged. The SHA-256 entries are hashes of those file bytes. A checkout of the commit reproduces the bytes that were hashed. Removing the attribute lets a text checkout rewrite `.xml` and `.txt`, and the hash test then fails.

### CODEOWNERS

The line is already on `8181cc6d` at `CODEOWNERS:21`:

`apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/ @mark-arrowaud`

Last match wins. The line has no glob characters, so [`codeowners.test.ts:28-35`](packages/definitions/src/__tests__/codeowners.test.ts) @ `fb3e7617` still passes. `* @mark-arrowaud` stays (`CODEOWNERS:4` @ `fb3e7617`). Mark, 2026-11-11 1:05 PM CT, keeps that catch-all. The card AC4 text matches that ruling. The dedicated `himsa13/licensed/` line and its exact-line test are still required.

AC4's test reads `.github/CODEOWNERS` and fails when that exact line is missing. The test lands in this fixture pull request, with the files. QVR-108's CODEOWNERS check does not look for the line (`ingest-guard.test.sh:844-869` @ `fb3e7617`). Files under `licensed/` resolve to Mark. Edits under `/.github/`, including this CODEOWNERS line and the allowlist, stay unowned, which is the QVR-108 shape.

### Allowlist and the 12 MiB global cap

`8181cc6d` already appends one entry at `allowlist.yml:19-29`. The two QVR-108 entries stay (`allowlist.yml:1-18` @ `fb3e7617`). The entry has to match at least one file (`ingest-guard.sh:270-272` @ `fb3e7617`). Master `c08380e0` has no allowlist.

Shape, from `ingest-guard.sh:136-184`:

- `path`: `apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/` with no leading slash. The last fixed folder is `licensed` (`ingest-guard.sh:120-124`).
- `kind: reference`
- `standard` HIMSA, `edition` 1.3, `whole_pack` "HIMSA 1.3 sample pack", `version` 1.3, `card` QVR-88. The reason states that it is the licensed HIMSA 1.3 sample pack, unmodified, and that Mark ruled there is no PHI.
- `limits.extensions` are `bin`, `doc`, `docx`, `nha`, `nhax`, `txt`, `xml`. That is the suffix set of the 128 pack files. `md` stays off the list.
- `limits.max_bytes` is `10061887` (the real largest pack blob, `All_Records.nhax`, replacing the `4,120,632` placeholder on `8181cc6d`). Exemption is size less than or equal to that integer (`ingest-guard.sh:361`).

Per Mark's 2026-11-12 2:25 PM CT ruling (`271cfed4`, "Raise the global cap to 12 MiB"), the global cap `MAX_BYTES` in `ingest-guard.sh` increases to `12,582,912` bytes (`12 MiB`) in both the allowlist `limits.max_bytes` validation (`ingest-guard.sh:165`) and the R8 ceiling (`ingest-guard.sh:409-410`). There is no single-path SHA-256 pin for `All_Records.nhax` (superseding plan R2 F7).

The guard tests in `ingest-guard.test.sh` cover:

- A file over 12 MiB (`12,582,913` bytes) still fails R8 (`R8-txt-over`, `R8-renamed-sql`).
- A file between 5 MiB and 12 MiB (`6,291,456` bytes) in an allowlisted entry passes when within its `max_bytes` (`ref-between-5-and-12-mib`).
- An allowlist `max_bytes` above 12 MiB (`12,582,913` bytes) is still rejected (`ac8-max-over`).

Extension matching uses the lowercased suffix after the last dot, and the suffix before that for a compound name such as `sql.gz` (`ingest-guard.sh:277-304`). An `.xml` blob over 1,048,576 trips R6 unless its suffix is listed and the size is within `max_bytes` (`ingest-guard.sh:392-393`). A name containing `export`, `dump`, `backup`, or `extract` trips R7 for `csv`, `tsv`, `xml`, `json`, `txt`, `xls`, and `xlsx` (`ingest-guard.sh:397-400`). The pack names on `8181cc6d` do not contain those words. Those files keep their names.

### SHA-256

The sole home for all 128 pack-file hashes is [`manifest.ts`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts), with no exceptions (superseding plan R2 F8 now that the `All_Records.nhax` guard pin is dropped under `271cfed4`). `8181cc6d` adds `HIMSA_13_LICENSED_SHA256`: one entry per pack file, path relative to `licensed/`, SHA-256 of the file bytes. That digest is not a git object id. `README.md` and `.gitattributes` are not in that list. `HIMSA_13_SOURCE_ZIP_SHA256` records the archive SHA-256 of `TestAudRecordsJuly9_2027.zip` and is cited in `licensed/README.md` (verified by the Stage 1 provenance test); it is not one of the 128 rows in `HIMSA_13_LICENSED_SHA256`. The README, the allowlist, the pull request body, and the commit message do not become a second pack-file hash list. The synthetic `HIMSA_13_RECORDS` builder at `manifest.ts:52-69` @ `8181cc6d` is unchanged on that commit and still derives `xmlFile` and `binFile` from the id. Stage 2 replaces that derivation for licensed rows with the table above.

`HIMSA_13_RECORD_IDS` stays ids and names only. The pack commit does not edit [`himsa13Ids.ts`](packages/types/src/audiogram/himsa13Ids.ts) or the export at [`index.ts:1897`](packages/types/src/index.ts) @ `fb3e7617`. `@quiver/types` publishes `dist` only (`packages/types/package.json:15-17` @ `fb3e7617`), and the build excludes tests (`packages/types/tsconfig.build.json:15-16` @ `fb3e7617`).

### Two-way hash test

This test lands in the fixture pull request, with the files. It lists every file under `himsa13/licensed/` except `README.md` and `.gitattributes`. It fails if a pack file on disk has no manifest hash entry, if a manifest hash entry has no file, or if the file's SHA-256 differs from the manifest. The reviewer separately confirms the manifest digests equal the scan report's SHA-256 column. The test reads the manifest only.

### Blackhat re-scan

The re-scan of commit `8181cc6d` is a decoded scan of the committed `licensed/` tree, including decoded `.bin` and `.nhax` payloads. The report gives findings and counts, and a SHA-256 for each licensed file. It does not quote PHI, secrets, or pack values. The reviewer checks those digests against `HIMSA_13_LICENSED_SHA256`.

A green CI run is not that scan. `gitleaks dir` (`ci-pr.yml:61` @ `fb3e7617`) reads stored bytes and does not decode `.nhax` or `.bin`. Any change to a pack file under `licensed/` voids the report for the changed bytes and requires a new decoded re-scan. `README.md` and `.gitattributes` are non-pack files. The AC5 licence citation does not void the pack scan.

The `8181cc6d` report (`7a39c031`, tree `d141c84b`) found SharePoint metadata on the 32 `.docx` files and the 1 `.doc`, and confirmed the other 95 files are byte-identical to `TestAudRecordsJuly9_2027.zip`. Mark ruled on 2026-11-12 at 2:35 PM CT (`3aec083c`) to keep those 33 Office files as they are. Because all 128 committed pack blobs equal `8181cc6d`, `HIMSA_13_LICENSED_SHA256` is unchanged from `8181cc6d`, no fresh decoded Blackhat re-scan is needed, and the fixture pull request body carries Blackhat's `7a39c031` report (AC8).

## Stage 2, builder work

Starts after the fixture pull request is on master and the plan-only pull request is on master. Entry point for the value checks is `pnpm test` through `projectAudgFromHimsa` ([`himsa13Records.test.ts:8`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/himsa13Records.test.ts) @ `fb3e7617`) or the harvest projection.

The heads of PR 42 (`b90f543a`), PR 43 (`57724a6f`), and PR 44 (`b28166a9`) are ancestors of master `c08380e0`. QVR-70, QVR-71, and QVR-72 are Released. Those three pull requests are not a gate.

### Manifest

[`manifest.ts:52-69`](apps/api/src/cdr/adapters/suno/__tests__/himsa13/manifest.ts) @ `fb3e7617` (same lines at `8181cc6d`) builds every row from the id list. Format comes from `formatForNumber` (`manifest.ts:36-42`, called at `:61`). Defects come from `unfixedDefectsFor` (`manifest.ts:44-50`, called at `:67`). `outsidePublishedTally` is `n > 29` (`manifest.ts:62`). `xmlFile` is `${id}.xml` and `binFile` is chosen from the id (`manifest.ts:54-57` and `:63-64`).

Stage 2 replaces that builder with an explicit row for each record. For each id that stays synthetic, `format` and `unfixedDefects` are the values those functions return for that id today. `outsidePublishedTally` is a literal: false for HIMSA01–HIMSA29, true for HIMSA30–HIMSA58. HIMSA01–HIMSA04 stay false after they become licensed. There is no test that licensed rows reproduce the tally.

A licensed row stores the paths from the table:

- `xmlFile`: the `.xml` path relative to `licensed/`.
- `binFile`: the `Binary actions/` path from the table, or null for HIMSA04. HIMSA01 and HIMSA02 both store `Binary actions/1_500_OtometricsMeasure6.4.0.bin`.
- `audiogramFromBin`: true for HIMSA01, HIMSA02, and HIMSA03. False on every other row.
- `source`: `'licensed'` for HIMSA01–HIMSA04 and HIMSA32–HIMSA58. `'synthetic'` for HIMSA05–HIMSA31.
- `outsidePublishedTally`: the literal above.

Each record then has `id`, `format`, `unfixedDefects`, `outsidePublishedTally`, `audiogramFromBin`, and `source`.

- HIMSA01 = `Measure6.4.0.xml`, HIMSA02 = `OtometricsMeasure6.4.0.xml`, HIMSA03 = `Unity6.4.0.xml`, HIMSA04 = `INNOFORCEENTstatistics6.0.1934.xml`. These four become `source: 'licensed'` and keep their `@quiver/types` names (`himsa13Ids.ts:7-10` @ `fb3e7617`). HIMSA04's shipped name stays `INNOFORCE ENTstatistics 6.0`.
- HIMSA05–HIMSA31 stay `synthetic-NN` and are never renumbered. Their files stay under `records/`.
- The other 27 pack XMLs get HIMSA32–HIMSA58 in XML path order, with `name` equal to the XML stem. The table above is that order.
- The synthetic files of HIMSA01–HIMSA04 stay in `records/`, with no manifest row. `records/README.md` says so.
- Ids and names stay in `HIMSA_13_RECORD_IDS` (`himsa13Ids.ts:6` @ `fb3e7617`). File names and hashes stay in the test manifest. A row in the shipped array that gains a field other than `id` and `name` breaks AC9. An id past HIMSA99 does not match `^HIMSA\d\d$`. HIMSA58 still matches.
- The comment at `himsa13Ids.ts:3-4` is corrected. HIMSA05–HIMSA31 stay synthetic. They are not placeholders waiting for the pack to replace them.

`QVR72_RECORD_NAMES` (`himsa13Records.test.ts:13` @ `fb3e7617`) becomes `Format502AudSample`, `GSI Suite 2.11`, and `OtoAccess2.2`.

### Value checks

`HIMSA_13_LICENSED_VALUE_CHECKS` lives in the test manifest, next to the records. One row per licensed id. The columns are `id`, `check` (the test name), `status` (`active` or `parked`), and `source`. `source` is a HIMSA 1.3 spec section, or the path of that record's descriptive `.docx`. The expected literals in an active test are copied from that named source. They are not the parser's output, not an imported constant, and not a value read back from the `.xml` or `.bin`.

A test walks every `source: 'licensed'` row and fails if that id has no row in `HIMSA_13_LICENSED_VALUE_CHECKS`. The pull request body is not the list.

A licensed record that the parser rejects, throws on, or returns empty is parked the same way a wrong field is parked. The row's `status` becomes `parked`, and the defect is named by record id and field (or by "parser rejected", "parser threw", or "parser returned empty"). The suite does not catch that failure and continue. A missing row is a test failure. A parked row is a named defect, and this card does not change the parser.

### Count and tally pins

Card cites were measured at master `ba222921`. These are the same pins at `fb3e7617`. Each change is in the Stage 2 pull request, with the reason in the pull request body. The reason names ids and counts. It does not name pack values.

End state: 58 records and 58 ids. 29 are inside the 2026-10-14 tally. The outside ids are HIMSA30–HIMSA58. The tally literal stays `{ 100: 1, 200: 7, 500: 11, 502: 10 }`.

In-tally formats, written as literals, unchanged from `formatForNumber` today: HIMSA01–HIMSA11 are 500, HIMSA12 is 100, HIMSA13–HIMSA19 are 200, HIMSA20–HIMSA29 are 502. That is 11 + 1 + 7 + 10. HIMSA01–HIMSA04 keep those formats after they become licensed, which is why the 29 pin and the tally literal do not move.

Outside formats, written as literals. HIMSA30 and HIMSA31 stay 500. The HIMSA32–HIMSA58 formats are the number in that record's bin path: HIMSA32 200, HIMSA33 502, HIMSA34 500, HIMSA35 502, HIMSA36 200, HIMSA37 200, HIMSA38 502, HIMSA39 200, HIMSA40 100, HIMSA41 500, HIMSA42 502, HIMSA43 502, HIMSA44 500, HIMSA45 502, HIMSA46 502, HIMSA47 502, HIMSA48 500, HIMSA49 200, HIMSA50 502, HIMSA51 500, HIMSA52 500, HIMSA53 200, HIMSA54 500, HIMSA55 500, HIMSA56 502, HIMSA57 200, HIMSA58 500. The test asserts these literals. It does not assert that every outside row is format 500.

- `himsa13Records.test.ts:90` expects 31 records. It becomes 58. Reason: HIMSA01–HIMSA31 stay, and the other 27 pack XMLs append HIMSA32–HIMSA58.
- `himsa13Records.test.ts:92` expects 29 records inside the tally. It stays 29. Reason: HIMSA01–HIMSA29 are `outsidePublishedTally: false`, including HIMSA01–HIMSA04 once they are licensed.
- `himsa13Records.test.ts:95` compares the tally to the imported `HIMSA_13_PUBLISHED_FORMAT_TALLY` at `manifest.ts:71`. The test asserts `{ 100: 1, 200: 7, 500: 11, 502: 10 }` as a literal and drops the import. The constant's only reader is this test. Remove the export in the same pull request. The literal stays. Reason: the in-tally formats above do not change.
- `himsa13Records.test.ts:96-98` expects the outside ids to be HIMSA30 and HIMSA31. It becomes HIMSA30–HIMSA58. Reason: HIMSA30, HIMSA31, and HIMSA32–HIMSA58 are `outsidePublishedTally: true`.
- `himsa13Records.test.ts:99-101` expects every outside record to be format 500. It becomes the explicit outside formats listed above. Reason: HIMSA40 is format 100, and other outside ids are 200 or 502.
- `himsa13Records.test.ts:106` expects 29 distinct `binFile` names. It becomes 56. Reason: 29 pack bin paths, plus 27 synthetic names for HIMSA05–HIMSA31. The shared OtometricsMeasure path counts once. HIMSA04 stays null and does not count.
- `himsa13Records.test.ts:108-113` expects HIMSA01 and HIMSA02 to share `1_500_OtometricsMeasure6.4.0.bin`. The literal becomes `Binary actions/1_500_OtometricsMeasure6.4.0.bin`. Reason: the pack path is under `Binary actions/`.
- `himsa13Records.test.ts:237` expects `31 + 3` payloads. It becomes `58 + 3`. Reason: 58 records each contribute an xml payload, and HIMSA01, HIMSA02, and HIMSA03 also contribute a bin payload because `audiogramFromBin` is true.
- `himsa13Ids.test.ts:6` expects 31 ids. It becomes 58. Reason: one id per record.
- `himsa13Ids.test.ts:7-8` builds HIMSA01 through the length. Keep generating through HIMSA58, and assert that the first 31 strings are still HIMSA01–HIMSA31 in order. Reason: the new ids were appended and the old ids were not renumbered.

Adjacent assertions, updated in the same pull request:

- `himsa13Records.test.ts:180-182` expects the only format 100 id to be HIMSA12. The in-tally format 100 id stays HIMSA12. HIMSA40 is format 100 and outside the tally. The QVR-75 un-park uses the in-tally case.
- `himsa13Records.test.ts:114` expects every `privateBlobFile` to be null. It stays unless a licensed row names a private blob (`manifest.ts:27-28` @ `fb3e7617`).
- `himsa13Records.test.ts:115` expects no `D3`. An explicit defect list that includes `D3` fails it.

The stand-in loop at `himsa13Records.test.ts:118-177` @ `fb3e7617` projects synthetic rows and expects the synthetic corrected token, a Normal hearing-level point, and no Weber or additional masking. Licensed rows do not go through that loop. HIMSA01–HIMSA04 leave it when they become licensed. HIMSA05–HIMSA31 stay.

### Un-park QVR-70, QVR-71, QVR-72, and QVR-75

Each row below is one entry in `HIMSA_13_LICENSED_VALUE_CHECKS`. The `source` column is filled when the literal is written: a HIMSA 1.3 spec section, or that record's descriptive `.docx` path.

- QVR-72. The guard at `himsa13Records.test.ts:204-229` @ `fb3e7617` requires a parsed-value check for the three names in `QVR72_RECORD_NAMES`. Those names become `Format502AudSample`, `GSI Suite 2.11`, and `OtoAccess2.2` (HIMSA42, HIMSA43, HIMSA50). Today the guard expects the old names to be absent (`:217`). When a name is on an id, the loop only checks that some Weber or additional-masking point was retained (`:223-225`). Replace that with spec literals for `weber` and `additionalMasking` on the licensed record: `earSide`, `frequencyHz`, `lateralization`, and `maskingLevelDb`, through `projectAudgFromHimsa`. Source: the HIMSA 1.3 section for those fields, or `Format502AudSample.docx`, `GSI Suite 2.11.docx`, and `OtoAccess2.2.docx`. Every other licensed id has its own row too.
- QVR-70. Ten D4 records: Format500CNTDNT (HIMSA41), Avant Audiometer 3.2 (HIMSA36), KUDUwave 1.2.0.0 (HIMSA45), MedRx Studio 1.3 (HIMSA47), Noah4AudiogramModule1.5 (HIMSA48), Primus 4.0.0.0 (HIMSA54), SHOEBOX5.2AUD (HIMSA55), Unity6.4.0 (HIMSA03), Measure6.4.0 (HIMSA01), and OtometricsMeasure6.4.0 (HIMSA02). Measure, OtometricsMeasure, and Unity take their points from the `.bin`. For each of the ten, assert `status` and that the point is absent from the Bullseye and Arrow Speech Index maps. The licensed `Format500CNTDNT.xml` is asserted too. The inline synthetic test at [`d4TonePointStatusCharacterization.test.ts:92`](apps/api/src/cdr/adapters/suno/__tests__/d4TonePointStatusCharacterization.test.ts) @ `fb3e7617` stays. Source: the HIMSA 1.3 section for tone-point status, or that record's descriptive `.docx`.
- QVR-71. The format 100 stand-in asserts no `StimulusdBWeighting` and a hearing-level unit (`himsa13Records.test.ts:180-192` @ `fb3e7617`). The licensed format 100 record, HIMSA40, asserts `levelUnit` from its weighting field, and an SPL point stays out of both maps. Source: the HIMSA 1.3 section for `StimulusdBWeighting`, or `Format 100 Test Audiogram.docx`. `hearingLevelDb` still withholds `spl` (`audgDataV1.ts:199`, test at `audgDataV1.test.ts:219` @ `fb3e7617`).
- QVR-75. The carried check is whether HIMSA40 is SPL, asserted as the `levelUnit` literal above, with the same source. Conversion stays on QVR-75. This card adds no ANSI or ISO table and does not change `hearingLevelDb`.

### Parser defects

When a licensed record's parsed field disagrees with the spec literal, or the parser rejects the record, throws, or returns empty, park that check. Set the value-check row to `parked`. Name the record id and the field, or the empty or thrown result, in the implementation pull request. LeBron opens the card. This card does not change the parser.

## AC traceability

- AC1. Proof: `HIMSA_13_LICENSED_VALUE_CHECKS` in the manifest, and a test that every `source: 'licensed'` id has a row whose active check calls `projectAudgFromHimsa`. The QVR-72 guard remains the check for Format502AudSample, GSI Suite 2.11, and OtoAccess2.2. Breaks if a licensed id has no row, or an active row has no parser call.
- AC2. Proof: each active row's literals name a HIMSA 1.3 spec section or that record's descriptive `.docx`. The ten D4 checks, the Weber and masking checks, and the format 100 SPL check are rows in that const. Breaks if a check stays unlisted, or an expected value is imported, read from the fixture, or taken from parser output.
- AC3. Proof: a manifest test that every `synthetic` record's files are under `records/` and every `licensed` record's `xmlFile` and `binFile` are under `licensed/`. `records/README.md` says the files are made-up test records, and that the HIMSA01–HIMSA04 synthetic files stay there with no manifest row. Breaks if a record's files sit in the wrong folder for its `source`.
- AC4. Proof: a unit test in the fixture pull request that reads `.github/CODEOWNERS` and fails when the exact `himsa13/licensed/` line is missing. The line is `CODEOWNERS:21` @ `8181cc6d`. `* @mark-arrowaud` stays, per Mark, 2026-11-11 1:05 PM CT. The dedicated line and the exact-line test are still required. The card text matches that ruling. Breaks if the dedicated line is removed.
- AC5. Proof: Stage 1 adds the six-part HIMSA licence citation to `licensed/README.md`, including the archive SHA-256. `8181cc6d` has the 2026-10-20 ruling and the quoted 2026-11-10 3:37 PM CT PHI ruling, and does not yet have the citation. `README.md` and `.gitattributes` are excluded from the two-way hash test and from `HIMSA_13_LICENSED_SHA256`. `README.md` is a non-pack file, so the citation leaves the decoded pack scan standing. Breaks if the citation is missing at merge, or a pack file changes without a matching manifest hash and a decoded re-scan.
- AC6. Proof: Mark's merge-time check, and the date he writes into the README. No test. Breaks if the fixture pull request merges with the slot empty.
- AC7. Proof: the QVR-108 gitleaks job on stored bytes, once PR 109 is on master, Mark's PHI ruling in the README, Blackhat's decoded result for the bytes the fixture pull request merges, and a reviewer check of the pull request text and Linear for PHI and secrets. A green `gitleaks` run does not decode `.nhax` or `.bin`. This plan, its commit message, later pull request text, snapshots, and logs also stay free of pack values. Breaks if PHI or a secret appears in a snapshot, a log line, pull request text, or Linear, or if a pack-file change has no decoded re-scan.
- AC8. Proof: Blackhat's decoded re-scan of `8181cc6d` (`7a39c031`, tree `d141c84b`), copied into the fixture pull request body, with a SHA-256 column and no quoted PHI or secrets. The 95 non-Office pack files match the 26,653,379-byte `TestAudRecordsJuly9_2027.zip` (`HIMSA_13_SOURCE_ZIP_SHA256`), and the 33 Office files match the accepted `8181cc6d` bytes per Mark `3aec083c`, so no fresh decoded re-scan is needed. A green CI run is not this proof. Breaks if the pull request merges without a decoded report for the pack bytes in its history, or a pack file changed after that scan. A README-only edit does not void it.
- AC9. Proof: the `himsa13Ids` test checks every row. The only keys are `id` and `name`. Each `id` matches `^HIMSA\d\d$`. HIMSA01–HIMSA04 keep the names at `himsa13Ids.ts:7-10` @ `fb3e7617`. HIMSA05–HIMSA31 stay `synthetic-NN`. HIMSA32–HIMSA58 are the XML stems in the table. The export stays [`index.ts:1897`](packages/types/src/index.ts) @ `fb3e7617`. Breaks if a row gains a field, an id or name has another shape, or a file name or reference value is added to `@quiver/types`.
- AC10. Pointer to QVR-108 Part 1. Proof: the fixture pull request merges only after PR 109 is on master. Master `c08380e0` has no `gitleaks` job. That job is the stored-byte scan. The decoded re-scan is AC8. Breaks if the fixture pull request opens first, or if a green `gitleaks` run is treated as the decoded scan.

## LeBron's answers

LeBron PM call, Mark may override. Comment 96471183.

- Q1. No base-PR gate. The heads `b90f543a`, `57724a6f`, and `b28166a9` are ancestors of master `c08380e0`. QVR-70, QVR-71, and QVR-72 are Released. Stage 2 waits only on the fixture pull request on master and the plan-only pull request.
- Q2. The id map is the explicit table in this plan, stored as literals in `manifest.ts`. HIMSA01–HIMSA04 become licensed and keep their `@quiver/types` names. HIMSA05–HIMSA31 stay `synthetic-NN`. The other 27 pack XMLs are HIMSA32–HIMSA58 in XML path order, with `name` equal to the XML stem. `QVR72_RECORD_NAMES` becomes `Format502AudSample`, `GSI Suite 2.11`, and `OtoAccess2.2`. The comment at `himsa13Ids.ts:3-4` is corrected. The synthetic files of HIMSA01–HIMSA04 stay in `records/` with no manifest row.
- Q3. Ten D4 records, not nine: Format500CNTDNT, Avant 3.2, KUDUwave, MedRx, Noah4 Aud 1.5, Primus, SHOEBOX, Unity, Measure, and OtometricsMeasure. Measure, OtometricsMeasure, and Unity take their points from the `.bin`. The licensed `Format500CNTDNT.xml` is asserted. The inline synthetic test stays.
- Q4. Card AC4 now says the `*` catch-all stays (Mark, 2026-11-11 1:05 PM CT). The dedicated line and its exact-line test are still required. QVR-108's card text matches.
- B8. Tally membership is a literal per id. HIMSA01–HIMSA29 are `outsidePublishedTally: false`. HIMSA30–HIMSA58 are true. The 29 pin and `{ 100: 1, 200: 7, 500: 11, 502: 10 }` stay. The "all outside rows are format 500" assertion is replaced by the explicit formats above. There is no test that licensed rows reproduce the tally.

Parser defects found in Stage 2, including a reject, a throw, or an empty parse, are added later, by record id and field name. They are not fixed on this card.

## Mark's rulings (2026-11-12)

Both Stage 1 questions from plan R2 (`96471183`) are closed by Mark's rulings on 2026-11-12:

1. **Global ingest-guard cap (`271cfed4`, 2026-11-12 2:25 PM CT):** Mark ruled: "Raise the global ingest cap" ("Raise the global cap to 12 MiB."). `MAX_BYTES` in `ingest-guard.sh` becomes `12,582,912` bytes (covering both `limits.max_bytes` validation and R8), the `himsa13/licensed/` allowlist `max_bytes` becomes `10,061,887` (`All_Records.nhax`), and the single-path SHA-256 guard pin is removed (superseding F7 and F8).
2. **33 SharePoint-modified Office files (`3aec083c`, 2026-11-12 2:35 PM CT):** Mark ruled: "Keep the 33 SharePoint-modified Office files as they are." Those 32 `.docx` files and 1 `.doc` file stay at their `8181cc6d` bytes (`HIMSA_13_LICENSED_SHA256` unchanged from `8181cc6d`, SharePoint metadata delta documented in Blackhat `7a39c031`), while the other 95 pack files match `TestAudRecordsJuly9_2027.zip` (`HIMSA_13_SOURCE_ZIP_SHA256`) byte-for-byte. Because all 128 pack blobs equal tree `d141c84b` at `8181cc6d`, no fresh decoded Blackhat re-scan is needed.

He merges the fixture pull request, and he writes the AC6 date into the README after he re-checks visibility and collaborators. Mark, 2026-11-11 11:15 AM CT (`8d8321ce`): the fixture pull request waits until the `gitleaks` job is on master. That is why PR 109 is a gate.
