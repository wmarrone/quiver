---
name: QVR-75 SPL-to-HL plan
overview: Write and commit the QVR-75 build plan, as a document only, at .cursor/plans/qvr_75_spl_to_hl_conversion.plan.md on feat/QVR-75. It is grounded on master a00a852f and the QVR-75 research brief read from commit 94f8fc16, uses only an invented stub table, and is conditional on QVR-88.
todos:
  - id: fetch
    content: git fetch and confirm master SHA a00a852f on feat/QVR-75
    status: pending
  - id: write
    content: Write .cursor/plans/qvr_75_spl_to_hl_conversion.plan.md per outline
    status: pending
  - id: commit
    content: "Commit only the plan file with QVR-75: prefix; report path, commit SHA, master SHA, unverified items"
    status: pending
isProject: false
---

# QVR-75 build plan (document only)

## Steps once approved
1. Run `git fetch`. Confirm that `origin/master` is still `a00a852f9fdda76278394741f0d32e871e3bb564` (already confirmed with `git ls-remote`). Base `feat/QVR-75` on it. The branch is at that SHA now, with a stray unstaged `AGENTS.md` turbo-block whitespace diff that will **not** be committed.
2. Write `.cursor/plans/qvr_75_spl_to_hl_conversion.plan.md`, using the same frontmatter and section style as `qvr_68_qvr_67_audiogram_display.plan.md`.
3. Commit only that file, with the message `QVR-75: build plan for SPL-to-HL conversion (plan only)`. No push, PR, Linear, or GitHub writes.

## Plan document contents

**Header.** Master SHA `a00a852f`. The brief `docs/research/QVR-75.md` is not on master; it was read from `94f8fc16` (merged into `feature/noah-cert-prep-2026` via `1e62f50b`). Conditional on QVR-88. No table values, no PHI, no pack values.

**What exists on master (every cite re-verified at a00a852f):**
- `levelUnit` and `hearingLevelDb`: [packages/types/src/audiogram/audgDataV1.ts](packages/types/src/audiogram/audgDataV1.ts) at `:70-95`, `:198-218`. The transducer enum is at `:9`. `isAcScoringEar` is at `:186-192`.
- Weighting read: `readStimulusDbWeighting` in `stimulusSignalOutput.ts:113-128`. The tone mapper is in `sunoNoahHimsaProjections.ts:189-272`. The private projection is in `sunoNoahPrivateAudiogramProjections.ts:54-119`, and the merge pairs ear and frequency at `:135-174`.
- One projection entry point covers Suno, NOAH ES, and the KB import: the AUDG case in `sunoPatientMeasureProjections.ts:94-117`.
- Readers:
  - Chart: `audg-data.ts:242-248` and `:404-465`; the axis label is in `audiogram-chart.tsx:282`.
  - Bullseye: `bullseyeMeasureExtract.ts:60-95`.
  - ASI: `asiMeasureExtract.ts:43-74`.
  - Bullseye preview: `bullseyeComputeLoad.ts:177`, `bullseyeController.ts:125-182`, `routes/bullseye.ts:22`.
  - SII offsets: `asiEngine.ts:158` and `siiEngine.ts:301`.
- Writers:
  - `upsertMeasureRow` is `noahClinicalUpsert.ts:206-390`, with the byte skip at `:277-283`.
  - The harvest dry-run count is `noahClinicalHarvest.ts:211-221`.
  - NOAH ES calls it at `noahEsActionWrite.ts:130`; the KB import at `CdrNoahKbExportImportService.ts:202`.
- Backfill:
  - `CdrHarvestService.ts:1137-1243`. Run status is set at `:1181-1187`. `fullPassCompletedAt` is merged at `:1189-1195` and written only when the run is not a dry run, at `:1215-1222`.
  - The gate is `clinicalMeasuresBackfillGate.ts:118-130`, with `uiConfirmed` at `:127`. The counts are at `:91-107`, and the accounting is in `audgBackfillAccounting.ts:123-161`.

**Design (adopts Bob and Blackhat's PR 45 decisions):**
- One pure function, `convertStimulusLevel(point, earContext, table)`, which returns either `{ value, source }` or `{ leftAsSpl, reason }`. It lives in a new API module outside `@quiver/types`, `apps/api/src/cdr/audiogram/splConversion/`. It is called once, in the AUDG projection case, after the private-blob merge.
- Order:
  1. A device value the parser actually reads (the reader stays absent until the element is named).
  2. Bone points stay SPL: `BC` or `bone`.
  3. AC on `headphone` or `insert` uses S3.6-2025.
  4. SF uses ISO 389-7:2019.
  5. Anything else stays SPL. No interpolation, no substitute.
- Stored on the point, beside raw `levelDb` and `levelUnit`, which stay untouched: the converted level plus provenance. Provenance is the source, the edition, the table id and version, and the lookup key (frequency and transducer, extensible to an earphone model). Optional schema keys go in `audgDataV1.ts`, and the plan names them.
- `hearingLevelDb` reads the stored converted value when `levelUnit` is `spl`. It never takes a table. The doc sentence at `noah-clinical-measures.md:116` changes to "reads the stored value".
- Table loader: strict Zod, which rejects unknown keys, editions, transducers, and frequencies. It verifies a pinned SHA-256 on the file. If the file is missing or the hash fails, conversion is off.
- `carryForwardStoredHearingLevel` runs before the byte skip in `upsertMeasureRow` and before `accountAudgPair` in the harvest, so the dry run and the write see the same bytes.
  - Ears pair by side, stimulus, transducer, and aided condition. Points pair by frequency.
  - A copy is made only when the raw `levelDb`, `levelUnit`, and the full stored lookup key all match.
  - If two points sit at one frequency on either side, that frequency is not carried forward; it is stored as SPL and counted.
- Backfill: only the existing gated writer, adding integer counts `audg_spl_converted`, `audg_spl_left_as_spl`, `audg_table_version_changed`, `audg_conversion_held`, and `audg_conversion_downgraded`. A table-version rewrite with `held > 0` sets run status `partial` and does not advance `fullPassCompletedAt`. Rows from before QVR-71, which have no unit, are never converted. A deploy changes nothing that is already stored.
- Docs:
  - `noah-clinical-measures.md` §6.1, `arrow-speech-index-clinical.md`, and `bullseye-clinical.md` say which source was used and when a value stays SPL, then run `pnpm updocs`.
  - The chart tooltip, the screen-reader table, and the ASI popover name the stored source.
- Release order: web image before API image (a release check).

**Acceptance criteria** (QVR-75-AC1…AC15, each with an id, a test entry point, and the change that makes it fail). They cover everything in your list:
- AC1–AC5, ordering and missing keys: in `convertStimulusLevel.test.ts`, plus the Bullseye and ASI extractor tests.
- AC6–AC7, raw level byte-identical and provenance stored: in both projection suites.
- AC8, chart and help text name the source: in `audg-data.test.ts` and `asi-audiogram-panel.test.tsx`.
- AC9, no table import in the UI packages: source-scan import boundary tests in `packages/core-ui` and `apps/web`.
- AC10, loader rejects unknown keys.
- AC11, integer backfill counts that fail on a wrong count: `audgBackfillAccounting.test.ts`.
- AC12, the unfinished outcome (run status and the full-pass marker): `clinicalMeasuresBackfill.test.ts`.
- AC13, the carry-forward key, ear and frequency pairing, and two points at one frequency: `noahClinicalUpsert.rank.test.ts`, `noahClinicalHarvest.test.ts`, `noahEsActionLocator.test.ts`.
- AC14, deploy order: a release check, not a test.
- AC15, golden tests: a later gate, blocked on licensing and SME review.

The stub table uses obviously invented offsets. Coverage floors are 90% per file on the new modules.

**Open questions / blockers (not resolved):**
- QVR-88: does real SPL arrive at all, does it name the earphone, and is Format 100 SPL? If no SPL arrives, the card may close.
- Where an earphone model key would come from; the enum is `headphone` or `insert` only.
- ISO 389-7 listening condition.
- Whether S3.6-2025 has its own sound-field table.
- Licensing for these exact editions, including ISO 7(b) agent ingestion.
- Whether the `uiConfirmed` path also needs Mark's go.
- HIMSA id numbering between QVR-61 and QVR-88 (QVR-88 maps HIMSA01–04 to licensed records and adds HIMSA32–58).
- The conflict between Mark's "real tables only, never synthetic" and QVR-88 rulings and this plan's stub-only rule.
- `SF` with a non-`sound_field` transducer.

**Out of scope:** real table values, opening the pack files, speech units, scoring formulas, a second writer, and `platform_setting`.
