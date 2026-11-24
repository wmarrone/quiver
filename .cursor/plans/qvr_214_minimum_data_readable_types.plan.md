---
name: QVR-214 clinician-readable panel for requested Noah types
overview: "Build plan only. Mark's direction is to keep requesting the full current Noah ES catalog, so a §3.1 Yes holds only if every requested patient field and data type is readable by a clinician. This plan re-verifies the first-pass inventory, then extends the QVR-210 records tree into a table-first panel: a Noah patient record card for the patient fields and a lazy, family-based readable table per action. Unknown or unparseable types fail closed to a 'Not displayed' row. No code in this pull request."
todos:
  - id: s0-evidence
    content: Slice 0. Names-only census on the QA tenant and Flo's name and shape list for the unnamed codes. No code, no values.
    status: pending
  - id: s1-registry
    content: Slice 1. A view-decision registry for every requested field and code, with a test that fails when the catalog and the registry disagree.
    status: pending
  - id: s2-patient-card
    content: Slice 2. Noah patient record card. Middle name through the existing DTO, the other chart fields through a key-restricted read of the current patient capture.
    status: pending
  - id: s3-readable-api
    content: Slice 3. Readable-view builder over the QVR-210 forest, the readable route, the audit entry, the client method and the schema. Every record starts as a Not displayed row.
    status: pending
  - id: s4-readable-web
    content: Slice 4. Table renderer, Not displayed row and the action-row toggle, with the QVR-210 outline kept under Record structure.
    status: pending
  - id: s5-families
    content: Slices 5 to 7. One family per slice, smallest schema first: impedance, speech and questionnaire, hearing instrument, journal and remote control.
    status: pending
  - id: s8-remaining-docs
    content: Slice 8. Remaining codes get a family or a trim-candidate entry, docs are updated and pnpm updocs is run.
    status: pending
isProject: false
---

# QVR-214: Clinician-readable panel for requested Noah types (build plan)

Plan only. The implementation pull request builds this file and does not edit it.

Base for every citation: `master` `4b9ab3dd` for the request, ingest, projection and existing display code, and the open draft pull request 167 (QVR-210, branch `feat/QVR-210`) at head `67120e7f` for the human-readable tree. QVR-210 is not merged. This plan treats it as the base the build sits on. There is no `docs/research/QVR-214.md`. The card description (v2) and Flo's comment on 2026-11-24 are the brief.

No PHI, identifiers, pack values, or licensed record values are in this file. Data types appear by code and category only. Test fixtures in the build are inline and synthetic.

## Why

Mark's direction, relayed through Thomas, is to keep requesting the full current catalog. Worksheet §3.1 asks whether the app requests only the minimum data it needs. Under the ruling Flo proposed on the card (Q2), a requested item counts as used only when a clinician can read it in a clinician-labeled surface. Raw JSON and a raw-key tree do not count. The worksheet is published with the certification listing, so the answer has to be true.

Flo's first-pass inventory says most requested patient fields and action types are not read today. This plan confirms that, and finds the gap is a little larger than the first pass said (see the corrections below). QVR-210 makes every stored action visible as a labeled outline, but its label list covers about twenty recorded element names, almost all audiogram and real-ear. Everything else would read "Unknown" next to the recorded tag name. That is a structured dump, not a clinician view.

Thomas wants the Clinical Data Review Noah records panel to become a table, or another form suited to clinicians, so the remaining types become readable. This plan designs that on top of QVR-210. It does not build a second display.

## Where we are now

### Request side (no change in this plan)

`NOAH_ES_PATIENT_FIELDS` is 33 names, the HIMSA patient fields without `Unknown` (`packages/types/src/noahEsGrantCatalog.ts:8-42`). `NOAH_ES_DATA_TYPES` is 59 codes, the QA catalog without 127 and 128 (`:44-48`). User account access is `Advanced` (`:73`) and patient management is `DoNotRequest` (`:80`). `buildNoahEsAppConnectionRequestBody` posts exactly those four values (`apps/api/src/services/noahEs/buildNoahEsAppConnectionRequestBody.ts:20-26`). `noahEsRequestedGrantOrder` lists fields, then codes, then `Advanced` (`noahEsGrantCatalog.ts:86-92`). Existing tests already pin `DoNotRequest` and the absence of 127 and 128 (`apps/api/src/__tests__/noahEs/noahEs.inc001.test.ts:213-222`). This plan changes none of it.

### Ingest and projection (what becomes a measure on the NOAH ES path)

- Every granted action is captured whole on `cdr_source_capture`, and a locator row records patient, session and data type (`noahEsActionWrite.ts`, `docs/noah-es-architecture.md` §9).
- An action becomes a measure only when its decoded public XML has one of four root elements: the audiogram standard, the real-ear standard, the complete impedance measurement, and `QuickSIN` (`apps/api/src/cdr/adapters/noahEs/noahEsActionProject.ts:8-13`, `:57-58`). Anything else returns `capture_only` (`:29-44`, `noahEsActionWrite.ts:117`).
- Even for a recognized root, the data-type router must say "measure". It does for 1, 3, 4, 16, 125, 126 and 137, skips 256, 257 and 259, and sends 129 to 133 to "device" (`apps/api/src/cdr/adapters/suno/sunoNoahDataTypeMap.ts:11-23`, `:30-47`). Every other code is skipped.
- The ES path never writes a device row. `noahEsActionWrite.ts` reads device rows only to link a measure. The clinical-measures page says it in plain words: fitting and selection are capture-only on NOAH ES (`docs/noah-clinical-measures.md:100-102`, `:182-184`).
- The patient chart is copied to the patient row for twelve columns only: the three name parts, date of birth, email, one phone, and the address lines, city, state, country and postal code (`apps/api/src/services/noahEs/noahEsPatientDemographics.ts:21-98`). Everything else stays on the capture. Matching by patient number is switched off in harvest (`NoahEsHarvestService.ts:65`, `:432`).

### Display side on master

- The Noah patient page header shows the name from `displayFullName`, falling back to given plus family name (`apps/web/src/components/clinicalReview/NoahPatientDetail.tsx:36-38`). A patient row created from the NOAH ES chart has no `displayFullName` (`NoahEsHarvestService.ts:466-485`).
- The Demographics card shows date of birth, email, one phone, and one joined address line (`NoahPatientDetail.tsx:56-82`).
- The action rows print label, date and a raw-key tree, `PublicTree` (`:117-180`).
- The clinical chart's Demographics card (`PatientDetail/DemographicsCard.tsx:39-59`), Measures card (`MeasuresCard.tsx:43-91`), Devices card (`DevicesCard.tsx`), the audiogram chart and speech table, and Bullseye are the clinician surfaces. `MeasuresCard` gives impedance the single word "Tympanometry", a QuickSIN row an average, and usage logging a metadata line.
- `View JSON` is on the chart cards only and sits behind `rawPayloadAccess`, which the API sets from `canAccessPhi` (`apps/api/src/controllers/cdrPatientController.ts:373`; the modal states that PHI access is required, `PatientDetail/RawPayloadModal.tsx:56-58`). The Noah tab has no View JSON.
- The Noah routes are `GET /api/cdr/noah/patients` and `GET /api/cdr/noah/patients/:slug`, each behind `requireFeature('cdr.clinical-review.read')` then `requirePhiAccess()` (`apps/api/src/routes/cdr.ts:33-34`, `:62-63`).

### What QVR-210 adds (head `67120e7f`, draft)

- `buildNoahRecordTree` and a forest walker classify every public node as hidden identity, Encrypted, or public (`noahRecordTree.ts`). The hidden list is eight exact key names, including the national identifier and photo aliases. The detail response carries a collapsed outline, and a lazy route `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/tree` expands it, behind the same guard pair, org-bound, audited as `cdr_noah_patient.read`.
- `NoahRecordTree.tsx` renders outline nodes with Expand and Show more. Limits are exported from `noahEsLimits.ts` (500 leaves, 32,768 bytes, depth 8). Units are shown as recorded, with "Unit missing" and "Unit unrecognized" labels and no conversion.
- Labels come from `noahRecordTreeLabels.ts`, 23 recorded names. A recorded name outside it renders as `Unknown` plus the recorded name.
- QVR-210 leaves the patient Demographics card alone (its plan, Out of scope) and does not count toward the Visible rule.

### Corrections to the first-pass inventory

Re-verified against the files above. Flo's list is right on the main points. Six items need correcting, and none of them helps the Yes answer.

1. **Hearing-instrument types are not on the Devices card for NOAH ES practices.** The first pass says selection and fitting types project to a device. That is the Suno path. On NOAH ES, codes 129 to 133 are capture-only, so no clinical surface shows them.
2. **Patient number is not read anywhere.** The first pass says it appears as the EHR id on the chart card. For a patient row created from the NOAH ES chart, the EHR id is the Noah patient identifier (`NoahEsHarvestService.ts:468`), not the `PatientNo` field. `PatientNo` is not stored on the row.
3. **Middle name is a web-only gap.** It is already on the row and already in the Noah detail response (`noahClinicalReviewService.ts:236`). No component renders it, and the header falls back to given plus family name only.
4. **Usage logging (137) has no row at all on NOAH ES.** The weak "Logging" line the first pass saw exists on the Suno path. On NOAH ES the root is not one of the four recognized roots, so the action is capture-only.
5. **The router skips three codes, not one family.** 256 (journal), 257 (remote control) and 259 are all skipped. The questionnaire code 126 is routed as a speech measure with a heuristic and is capture-only on NOAH ES unless its root is a recognized one.
6. **Mobile phone is partly read.** The Phone field shows home phone, and mobile phone only when home phone is empty (`noahEsPatientDemographics.ts:61-71`).

## Inventory

"Master" means `4b9ab3dd`. "After 210" means `67120e7f` on top of it. "Read" follows Q2: a clinician-labeled surface, behind the PHI gate. A raw-key tree, an outline whose child labels are `Unknown`, and anything seen only through View JSON are not read.

### A. Requested patient fields (33)

| Field | Where a clinician reads it on master | After 210 | Gap | Closed by |
| --- | --- | --- | --- | --- |
| PatientNo | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| FirstName | Noah page header, chart "Given name" | Same | None | |
| LastName | Noah page header, chart "Family name" | Same | None | |
| MiddleName | Nowhere. On the row and in the response, not rendered. | Same | Stored, not shown | Slice 2 (web only) |
| Gender | Nowhere from NOAH ES. The chart "Gender" is filled by Suno only. | Same | Capture only | Slice 2, needs enum labels (Q-F2) |
| BirthDate | Noah Demographics, chart | Same | None | |
| Salutation | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Title | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Address1 | Noah Demographics (joined address), chart | Same | None | |
| Address2 | Noah Demographics (joined address) | Same | None | |
| Address3 | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Province | Noah Demographics (joined address, as state) | Same | None | |
| Zip | Noah Demographics (joined address) | Same | None | |
| City | Noah Demographics (joined address) | Same | None | |
| Country | Noah Demographics (joined address) | Same | None | |
| HomePhone | Noah Demographics "Phone" | Same | None | |
| WorkPhone | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Ssnumber | Hidden. Not read. | Omitted, no node, no label | Excluded, open item Q5 | Not built |
| EmailAddress | Noah Demographics, chart | Same | None | |
| Insurance1 | Nowhere. Capture only. | Same | Capture only | Slice 2, shape check (Q-F3) |
| Insurance2 | Nowhere. Capture only. | Same | Capture only | Slice 2, shape check (Q-F3) |
| Referral | Nowhere. Capture only. | Same | Capture only | Slice 2, shape check (Q-F3) |
| Physician | Nowhere. Capture only. | Same | Capture only | Slice 2, shape check (Q-F3) |
| MobilePhone | Noah "Phone" only when HomePhone is empty | Same | Partly read | Slice 2 |
| Other1 | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Other2 | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| Active | Nowhere. The list status badge is the Quiver row's deactivation, not this field. | Same | Capture only | Slice 2 |
| Comment | Nowhere. Capture only. Free text, PHI. | Same | Capture only | Slice 2, length cap |
| Photo | Hidden. Not read. | Omitted, no node, no label | Excluded, open item Q5 | Not built |
| PatientCategories | Nowhere. Capture only. | Same | Capture only | Slice 2, shape check (Q-F3) |
| PatientDate | Nowhere. Capture only. | Same | Capture only | Slice 2 |
| CreatorUserAccountId | Nowhere. Capture only. | Same | Capture only. Trim candidate (T1) | Slice 2 shows an id only if Q-F4 says that reads |
| Updated | Nowhere. The list "Updated" column is the Quiver row's own timestamp, not this field. | Same | Capture only | Slice 2 |

Counts: 11 read, 1 partly read, 1 stored and not shown, 18 capture only, 2 identity fields excluded (Q5). That is 33. QVR-210 changes none of these rows, because it does not touch the patient card.

### B. Requested data types (59 codes), by category

The repo names only codes 1, 3, 16, 125, 126, 129, 131 and 256 in `NOAH_ES_DATA_TYPE_LABELS` (`noahEsGrantCatalog.ts:51-60`) and a few more in the export map. The other names come from the public QA catalog, which is not in this repository. Slice 0 asks Flo for names (Q-F1). Until then, categories follow how Quiver routes the code.

| Cat | Codes | Master | After 210 | Gap |
| --- | --- | --- | --- | --- |
| T-A Audiogram, real ear | 1, 3, 4 | Projected when the root is recognized. Audiogram chart and speech table (the Visible surfaces), real-ear on the Measures card and Bullseye. | Same, plus a labeled outline | None, when the public XML has a recognized root |
| T-B Impedance and speech, weak summary | 16, 125 | Projected. One-word or one-number row on the Measures card, nothing else. Raw-key tree on the Noah tab. | Outline. Root labeled for impedance, children `Unknown`. QuickSIN root is not in the label list. | Weak read. Needs a table. |
| T-C Hearing-instrument selection and fitting | 129, 130, 131, 132, 133 | Capture only. Raw-key tree. Devices card is empty for NOAH ES practices. | Outline with a labeled root, `Unknown` children, and Encrypted for the manufacturer envelope | Not read. Needs a table. |
| T-D Usage logging | 137 | Router says measure, but capture only on NOAH ES. Raw-key tree. | `Unknown` children, or a stub when there is no public body | Not read. Likely encrypted-only (T2). |
| T-E Router skips | 256 journal, 257 remote control, 259 | Capture only. Raw-key tree. | Journal root labeled, children `Unknown`. 257 and 259 `Unknown`. | Not read. Needs a text or field view. |
| T-F Questionnaire | 126 | Routed as speech with a heuristic. Capture only unless the root is recognized. | `Unknown` children | Not read. Needs a table. |
| T-G No route, no name in repo | 5 to 15 (11), 17 to 30 (14), 135, 136, 258, 260 to 271 (12), 300 to 303 (4) | Capture only. Raw-key tree. | `Unknown` nodes, or a stub | Not read. Needs a name, a shape, and a view, or a trim decision. |

Counts: 3 read (T-A), 56 with a gap (2 + 5 + 1 + 3 + 1 + 44). That is 59. After QVR-210 the 56 are visible as an outline, but none of them reads as a clinician view yet.

### C. Everything else the card asks about

- **Advanced user-account access.** Not a clinician-readable field. No method in `NoahEsApiClient` calls a user-account endpoint, so no repo code uses it. It stays requested as an operational item for Mark and Flo to justify or trim (Q-M4). It is not a display problem.
- **Patient management.** `DoNotRequest`. Unchanged.
- **Data types 127 and 128.** Unrequested. Unchanged.

## Decisions

1. **Display only.** No ingest, projection, device-row, migration or catalog change. A NOAH ES device or fitting projector is a separate card. This plan reads what is already captured.
2. **The QVR-210 forest is the only classifier.** The readable builder consumes the same forest `buildNoahRecordForest` returns, so hidden identity, Encrypted and long-opaque rules apply once, in one place. The build exports the forest node type and does not re-implement a key check.
3. **Table first, tree underneath.** An action card shows a table when its root has a registered family. The QVR-210 outline stays reachable in the same card under a collapsed "Record structure" control, unchanged. QVR-214 neither widens nor removes it. A type counts as read in the inventory only through a family table, never through the outline alone.
4. **Fail closed, by name.** A recorded element the family does not register is not shown and is counted ("3 recorded fields are not shown"), with no name and no value. A root with no family is a "Not displayed" row with a plain reason. Nothing falls back to a raw dump.
5. **Lazy, like QVR-210.** The detail response gains only a family id per action. Values arrive from a new readable route, one action at a time, with the same guards, org binding and audit as the QVR-210 expand route.
6. **The patient record is read from the current patient capture at request time, key-restricted.** No new columns. The query reads only the registered keys, so the national identifier and photo values are never loaded for this view. Middle name needs no API change.
7. **PHI gate does not widen.** Both new reads sit behind the existing feature guard and `requirePhiAccess()`. View JSON stays on the chart cards behind `rawPayloadAccess` and is not added to the Noah tab.
8. **Existing clinical surfaces stay.** Audiogram, real-ear and Bullseye are not rebuilt. The audiogram and real-ear families are a one-line pointer to the clinical chart, not a second table.
9. **Units as QVR-210 shows them.** Recorded number, recorded token, "Unit missing" or "Unit unrecognized". No conversion and no reference-zero tables.
10. **Identity fields are excluded, not decided.** The national identifier and photo are not read, shown, labeled or counted as read. They stay as an open item for Mark (Q5, Q-M2).
11. **Trim candidates are listed, not applied.** The catalog is untouched. If the inventory proves a type cannot be displayed, it goes on the list for Mark (T1 to T4 in Risks).
12. **Build branch.** The plan merges alone. The build starts from `feat/QVR-210` head while QVR-210 is open and rebases onto `master` once QVR-210 merges, resolving any conflict in favor of the merged QVR-210 code. The build never pushes to `feat/QVR-210` or changes pull request 167.

## Out of Scope

- Identity fields: national identifier, photo, and their aliases. Open item only.
- Changing the grant catalog, patient management, or data types 127 and 128.
- Writing patient data (ADR-0017 stays out of this submission).
- Device, fitting or usage-logging projection on the NOAH ES path.
- Decoding, decompressing or reading `privateBlob`, `PrivateFittingData` or any manufacturer envelope.
- The QVR-60 Visible rule. The new views do not count toward Visible.
- Rebuilding the audiogram chart, speech table, real-ear tables or Bullseye.
- The §3.1 Yes/No wording, the demo story, and running the Portal steps (QVR-218). This plan produces the evidence they use.
- Editing a record, export, clipboard, or any write control.
- CI, rulesets, required checks, and the ingest-guard allowlist.
- Comments on Linear.

## In-Scope

### Component structure

New files sit beside the QVR-210 ones. The build touches QVR-210 files only to export a type and to mount the new components.

API, under `apps/api/src/cdr/adapters/noahEs/`:

- `noahReadableView.ts`: `buildNoahReadableView({ forest, root, dataType, privateSlot })`. Picks a family by root, walks the registered paths, and returns either a view or a not-displayed reason.
- `noahReadableFamilies.ts`: the family descriptors, one object per family, split into one file per family if the file passes about 500 lines.
- `noahPatientRecordView.ts`: `buildNoahPatientRecordFields(chartKeys)` over the registered patient-field list.
- `noahReadableRegistry.ts`: the view decision for every code in `NOAH_ES_DATA_TYPES` and every name in `NOAH_ES_PATIENT_FIELDS` (shown, existing surface, excluded for Q5, or trim candidate).

`NoahClinicalReviewService` gets two methods in the existing style: `readable(...)` (mirrors `expand`) and a patient-capture read used by `detail`. The controller gets one handler and keeps to HTTP only. Route: `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/readable`, registered as `noahRead, phi` next to the tree route.

Types, in `packages/types/src/api/noahClinicalReview.ts` with a strict Zod response schema in `schemas/cdrResponses.ts`: the DTOs below, the family id union, and the not-displayed reason union. The API client gets `getNoahActionReadable` next to `getNoahActionTree`, and `useNoahActionReadable` sits beside `useNoahActionTree` and uses the same enabling and query-key rules.

Web, under `apps/web/src/components/clinicalReview/`:

- `NoahPatientRecordCard.tsx`: replaces the Demographics card on the Noah patient page.
- `NoahActionReadable.tsx`: the toggle, loading, empty and error states, and the section switch.
- `NoahReadableTable.tsx`: renders a table section with the core-ui `Table` primitives that `MeasuresCard` already uses.
- `NoahNotDisplayedRow.tsx`: the reason sentence, chosen by an exhaustive switch.
- `NoahRecordTree.tsx` (QVR-210): mounted under "Record structure" and otherwise unchanged.

### Data shape

```ts
type NoahReadableCell =
  | { kind: 'text'; text: string; format?: 'date' | 'datetime' }
  | { kind: 'level'; text: string; unit: NoahRecordTreeUnit }   // reuses the QVR-210 unit type
  | { kind: 'encrypted' }                                       // no text field at all

type NoahReadableSection =
  | { kind: 'fields'; title: string; rows: { label: string; cell: NoahReadableCell }[] }
  | { kind: 'table'; title: string; columns: { id: string; label: string }[];
      rows: NoahReadableCell[][]; truncated?: { shown: number; total: number } }
  | { kind: 'text'; title: string; text: string; truncated?: boolean }
  | { kind: 'pointer'; text: string }                           // "Shown on the audiogram chart"
  | { kind: 'notice'; text: string }                            // counts only, no names

type NoahReadableResponse = {
  captureSlug: string
  outcome:
    | { kind: 'view'; family: NoahReadableFamilyId; title: string;
        sections: NoahReadableSection[]; notShown: { unregistered: number; unparsed: number } }
    | { kind: 'not_displayed'; reason: NoahNotDisplayedReason }
}

type NoahNotDisplayedReason =
  | 'no_view_for_record' | 'encrypted_only' | 'parse_rejected' | 'unparsed' | 'empty'
```

The schema is strict. An `encrypted` cell rejects any other key, so a poisoned node cannot carry text. The detail response adds `readableFamily: NoahReadableFamilyId | null` per action and the patient `chartFields` (below). It adds no values for actions.

A family descriptor is data, not code:

```ts
type FamilyDescriptor = {
  id: NoahReadableFamilyId
  roots: readonly string[]              // exact recorded root names
  title: string
  sections: readonly (
    | { kind: 'fields'; title: string; at: string[]; fields: FieldSpec[] }
    | { kind: 'table'; title: string; at: string[]; rowName: string; columns: ColumnSpec[]; maxRows: number }
    | { kind: 'text'; title: string; at: string[]; name: string; maxChars: number }
    | { kind: 'pointer'; text: string }
  )[]
}
```

`at` is a path of recorded element names from the root. The parser returns a single object where an element occurs once and an array where it repeats, and only some names are forced to arrays (`sunoNoahXmlDecode.ts:25-60`). A table's `rowName` therefore accepts either shape.

### How each family maps to rows and columns

The column and field names for a family come from the public data-standard documentation and from `docs/noah-clinical-measures.md` §3. The build writes them from synthetic fixtures. It does not open the licensed pack. Where this page names a recorded field below, the repo already names it.

| Family | Roots | Sections | Rows and columns |
| --- | --- | --- | --- |
| Existing surface (T-A) | audiogram, real-ear | pointer | One line, "Shown on the audiogram chart and speech table" or "Shown on the real-ear views", plus the page's existing "Open clinical chart" link. No table. |
| Impedance (16) | complete impedance measurement | fields, table, table | Fields: ear side and the test conditions the standard records. Table one: one row per tympanogram test, columns for compliance, pressure, peak and ear side. Table two: one row per reflex, columns for frequency, and threshold or presence. |
| Speech (125) | `QuickSIN` plus the HIMSA speech sections | table | One row per list, columns for list, score and the SNR loss the measure already keeps. HIMSA speech sections beside an audiogram stay on the speech table. |
| Questionnaire (126) | the questionnaire root, once Flo names it | fields | Question text and recorded answer rows. Free text goes through the same length cap and render-as-text rule as journal. |
| Hearing instrument selection (129) | `HearingInstrumentSelection` | fields | One table row per instrument: ear side, instrument type, serial, battery, vent, category codes. A serial number is an identifier and is PHI behind the gate, like the Devices card. |
| Hearing instrument fitting (130 to 133) | `HearingInstrumentFitting` | fields, table, notice | Fields: validation and conversion flags. Table: gains and targets, one row per frequency and ear. The manufacturer envelope is one cell, "Encrypted". |
| Usage logging (137) | none yet | not displayed | Stays "Not displayed" unless the census (Slice 0) shows a public body. If the body is only in the envelope, the type is trim candidate T2. |
| Journal (256) | `HIMSAJournalStandard` | text | Date, author if recorded, and the entry text as one bounded paragraph, rendered as plain text. |
| Remote control (257) | `RemoteControlSelection` | fields | Selection rows. |
| Unnamed codes (T-G) | by Flo's list | by family | Each gets a family, or is reported as trim candidate T3. |

Patient fields are one `fields` section on the record card. The response shape is:

```ts
type NoahPatientChartField = {
  key: string                       // the HIMSA field name
  label: string
  value: { kind: 'text'; text: string; format?: 'date' | 'datetime' } | { kind: 'not_recorded' } | { kind: 'not_displayed'; reason: 'unsupported_shape' | 'too_long' | 'chart_not_kept' }
}
```

Rules for those 31 non-identity fields: a plain string is shown trimmed under a length cap (the free-text comment has a larger visible cap and a "shortened" notice); an array of plain strings is shown joined, capped; an object, nested value or any other shape is "Not displayed". An absent key is "Not recorded". A chart that was refused or capped on capture (`omitted_paths`, `refused`) shows one "Not displayed, chart not kept" row. The Noah record card merges the row columns and these fields into one list, so there is no second demographics card. The page keeps its header and the link to the clinical chart.

### Fail closed, in one table

| Case | What the clinician sees | What is not sent |
| --- | --- | --- |
| Root has no family | "Not displayed" row: record label, date, "This record type has no clinician view yet." | Any node, name or value |
| Over the display cap, over the review budget, or a stored parse rejection | The same row with the existing "Parse rejected" line | Payload, partial parse |
| Only a private slot or envelope, no public body | "Encrypted. The manufacturer stored this record in a private section Quiver does not read." | Length, prefix, any byte |
| Family matched, nothing registered present | "Not displayed, no fields Quiver can show." | Names of the unregistered elements |
| Registered element has the wrong shape, contains markup text, or is long opaque text | Skipped, and counted in `notShown` (opaque text becomes an Encrypted cell, as in QVR-210) | The value |
| Table past its row cap | The first rows, then "Showing N of M rows" | The rest, with no cursor in v1 |

### PHI gating

- The readable route is `noahRead` then `phi`, exactly like the tree route: 403 without the feature, 403 when `canAccessPhi` is false, 404 for a slug in another org, 400 for a bad capture slug, all as problem documents with none of the fixture markers. It binds `principal.effectiveOrgId` and never reads `X-Org-Context`. It loads the capture only when that capture is the current one for a live locator on that patient.
- The patient fields ride the detail route, which already has the same guards. The key-restricted read means identity values are not read into the process for this view, and the response schema has no field for them.
- Audit: `CDR_AUDIT_ACTIONS.noahPatient.read`, resource `cdr_patient`, details are the patient slug, the capture slug, the family id and the outcome kind. No node names, no values, no counts of hidden nodes.
- No `console.*` in the builder (the repo's logging rule), no payload in error bodies, no export or clipboard control. The React Query key carries slugs and org context only and is cleared by the existing org-switch and logout reset.
- View JSON: the build does not touch `RawPayloadModal`, `RawPayloadTrigger` or `rawPayloadAccess`. A test pins that the Noah tab has no raw payload control and that the readable and detail DTOs have no raw payload key.

### Docs

`docs/noah-es-architecture.md` §9 gets the table-first panel, the registry and the fail-closed rules. `docs/noah-clinical-measures.md` gets a short "Readable views" section listing the families and stating that fitting and selection are readable but still not projected on NOAH ES. That page is on the operator-docs manifest, so Slice 8 runs `pnpm updocs`. The pages stay free of pack values and of links to repo-only paths.

## Related

- QVR-214 (this card). Flo owns the spec. Mark signs the Q1 to Q5 rulings and the worksheet wording.
- QVR-210 (records details panel, pull request 167, draft). The base. Its tree, route pattern, limits, unit rules and hidden-identity list are reused.
- QVR-60 (support matrix and Visible rule). Unchanged. Nothing here counts toward Visible.
- QVR-57 and QVR-218 (HIMSA §1.3 and §3.1 execution). They consume the inventory.
- ADR-0016 and `docs/noah-clinical-measures.md` (which NOAH source feeds which view). ADR-0017 (patient write) stays out.
- `docs/dev/engineering-standards.md` for layering, validation, logging and tests (R3, R4, R7, R10).

## Acceptance criteria

1. **Executable inventory.** Every code in `NOAH_ES_DATA_TYPES` and every name in `NOAH_ES_PATIENT_FIELDS` has exactly one registry decision: shown through a family, existing surface, excluded for Q5, or trim candidate. A test fails when a code or field is added to the catalog without a decision, and when a registry entry names something the catalog does not request.
2. **Catalog untouched.** The diff does not change `noahEsGrantCatalog.ts` or `buildNoahEsAppConnectionRequestBody.ts`. The existing pins (`DoNotRequest`, no 127, no 128) still pass, and a new test pins 33 fields, no `Unknown`, 59 codes, and `Advanced`.
3. **Patient record.** Every non-identity field is on the Noah patient page as a labeled value, "Not recorded", or "Not displayed" with a reason. Middle name is visible. The key-restricted read and the response carry none of the identity fields, even when the stored chart has them.
4. **Readable action view.** Every family in the table above renders its sections for a synthetic action, with columns and units as specified. Units are shown as recorded.
5. **Fail closed.** Each row in the fail-closed table has a test, and none returns a node name, a value, a length or a prefix it should not.
6. **One classifier, one tree.** The builder imports the forest and has no key list of its own. The web side reuses `NoahRecordTree` under "Record structure". A scan test fails if a second tree component or classifier appears.
7. **PHI gate.** The readable route has denial tests for missing feature, `canAccessPhi=false`, other-org slug and bad capture slug. The detail route's existing denials still pass. No new raw payload surface exists, and View JSON is unchanged.
8. **No leak.** Marker strings for hidden identity and Encrypted content are absent from the readable response, the detail response, rendered text and accessible names, error bodies, logs, the query key, and the audit details.
9. **Bounds.** Table rows, cell text, and response size are capped by exported constants, and the cap is visible to the clinician. The QVR-210 limits are imported, not copied.
10. **Isolation.** The new components are not imported by the audiogram chart, speech table, display key, Bullseye views or `remMeasureSessions.ts`, and none of those files change.
11. **States and docs.** Loading, empty and error states exist for the record card and the readable view. The two docs pages are updated and `pnpm updocs` leaves no diff.

## Slices

Each slice is one commit (or one stacked pull request, if Ford prefers) that leaves the suite green. Slices 1 to 4 build the mechanism. Slices 5 to 8 add content.

- **Slice 0, evidence, no code.** Thomas runs a names-only census on the QA tenant: counts by data type and root, split by public body present, private slot only, stub, or over cap. No values. Flo supplies names and structure for the unnamed codes (Q-F1). Output goes in the Slice 1 commit message as counts. Nothing from the census is copied onto the card.
- **Slice 1, registry and coverage test.** `noahReadableRegistry.ts`, the family id union, and the tests for AC1 and AC2. Every code starts as `none`, with T-A as `existing_surface`. This is the first reviewable evidence of the inventory.
- **Slice 2, patient record card.** The key-restricted patient capture read, `chartFields` on the detail response with the schema, `NoahPatientRecordCard`, and middle name. Tests for AC3 and its no-leak case.
- **Slice 3, readable API.** Export the forest node type, add `buildNoahReadableView`, the `readable` service method, the route, audit entry, schema, client method and hook. Every action returns `not_displayed: no_view_for_record` except the T-A pointer. Tests for the guards, the audit and the fail-closed rows.
- **Slice 4, readable web.** `NoahActionReadable`, `NoahReadableTable`, `NoahNotDisplayedRow`, the `NoahPatientDetail` action-row change, and "Record structure" around the QVR-210 outline. Tests for states, accessibility, and AC6 and AC10.
- **Slice 5, impedance.** First family, because the repo already describes its fields. It proves the descriptor shape, units, tables and the row cap.
- **Slice 6, speech and questionnaire.** QuickSIN lists, and the questionnaire root once named.
- **Slice 7, hearing instrument selection and fitting, journal, remote control.** Includes the Encrypted cell for the manufacturer envelope and the bounded text section.
- **Slice 8, remaining codes and docs.** Each remaining code gets a family from Flo's list or a trim-candidate entry. Update both docs pages and run `pnpm updocs`. Re-run the AC1 test and hand Flo the registry as the inventory evidence.

## Test plan

New tests are written first where the repo style allows, and each one fails without the change. Fixtures are inline, synthetic and marked with obvious test strings. No test reads `_sandbox/` or `_localdata/`, opens the licensed pack, or copies a real response.

API unit (`apps/api/src/cdr/adapters/noahEs/__tests__/`):

- `noahReadableRegistry.test.ts`: every catalog code and field has one decision; 127 and 128 are absent; the two identity fields are `excluded_q5`; the registry names nothing outside the catalog.
- `noahReadableView.test.ts`: one case per family (sections, columns, units), a single-object versus array row, `Unit missing` and `Unit unrecognized`, an unregistered element counted but not named, wrong-shape and markup values skipped, a long opaque value becoming an Encrypted cell, row cap and cell cap, and an unknown root becoming `no_view_for_record`.
- `noahPatientRecordView.test.ts`: string, array-of-strings, object (not displayed), absent key (not recorded), over-length, refused chart, and a chart carrying identity markers that never appear in the output.
- A guard test that the builder file contains no `console.` and no key list that duplicates the QVR-210 hidden set.

API route (`cdrNoahReview.routes.test.ts`, extended): readable route 403 without the feature, 403 when `canAccessPhi` is false, 404 other-org slug, 400 bad capture slug, 404 for a capture that is not current or not on that patient's locator, audit written with the allowed details only, response and error bodies free of markers, and an over-budget action that is under the display cap still reads.

Web (`apps/web/src/__tests__/clinicalReview/`): `NoahPatientRecordCard.test.tsx` (every state, middle name present), `NoahActionReadable.test.tsx` (collapsed first paint with no query, loading, error, empty, table with caption and header scope, Not displayed row for each reason, Encrypted cell text only), `NoahRecordTree.test.tsx` (QVR-210's, extended: the outline sits under "Record structure"), an import scan for AC10 modeled on QVR-210's, and a scan that the Noah tab renders no View JSON control.

Commands, once built: `pnpm --filter @quiver/api exec vitest run src/cdr/adapters/noahEs src/__tests__/routes/cdrNoahReview.routes.test.ts src/__tests__/noahEs/noahEs.inc001.test.ts`, `pnpm --filter @quiver/web exec vitest run src/__tests__/clinicalReview`, then typecheck, lint, format check, and `pnpm updocs`.

## Risks

- **QVR-210 is not merged, and this builds on it.** The shared files are `noahRecordTree.ts` (a type export), `NoahPatientDetail.tsx`, `noahClinicalReviewService.ts`, `cdr.ts`, the response schemas, the client file, the hook file and the types barrel. New work goes in new files, and the edits to shared files stay small. If QVR-210 changes shape in review, the build rebases onto it, and onto `master` once it merges. If QVR-210 is closed, this plan must be re-based on whatever replaces it before any code.
- **Field names for the families are not in the repository.** The repo names a few (impedance tests and reflexes, the selection fields, the fitting flags). Mislabeling is the main correctness risk. Mitigations: synthetic fixtures from the public documentation, Flo reviews every label list, and unregistered elements are counted, never guessed.
- **Some types cannot be displayed, and display will not fix them.** Trim candidates for Mark, none applied:
  - T1: `CreatorUserAccountId`. A raw account identifier with no readable meaning unless users are resolved, and no code reads user accounts.
  - T2: data type 137 (usage logging), if the census shows the public body is empty and the usage data is only in the manufacturer envelope.
  - T3: any of the 44 unnamed codes where Flo cannot give a name and structure, or the census shows an empty or encrypted-only body.
  - T4: any of 129 to 133 where the public body is empty and only the envelope exists.
  - Not a type, but for the same decision: `Advanced` access has no repo use (Q-M4).
- **Referral, physician, insurance and category shapes are unknown.** If they are objects, the first build shows "Not displayed" for them, and they stay gaps until Flo confirms the shape (Q-F3).
- **Gender is numeric on the capture.** Showing the number is not clinician-readable. The field stays "Not displayed" until the enum labels are confirmed (Q-F2), and it becomes a trim candidate if the labels cannot be confirmed.
- **Timestamps have no offset.** The existing code treats a value with no offset as UTC until compared with the Noah client (`noahEsActionProject.ts:88-94`). Patient dates and action dates inherit that assumption, and the build does not change it.
- **Free text is PHI.** Journal, questionnaire and the patient comment are rendered as plain text, capped, shown only behind the gate, and never logged or audited by value.
- **A second display could grow back.** The import scan, the single-classifier scan and the "Record structure" decision exist to stop it.
- **Registry drift.** The AC1 test makes a catalog change fail until someone writes a view decision.
- **The public worksheet.** Even with every type shown, a Yes is Mark's call. Types left as trim candidates or Q5 exceptions must be written into the answer truthfully.

## Open questions

For Mark:

- **Q-M1.** Confirm the relay (full catalog, clinicians read it through the QVR-210 record) in your own words on the card.
- **Q-M2.** Q5: keep requesting the national identifier and photo while they are not displayed, or trim them. Both are excluded from this build either way.
- **Q-M3.** Review trim candidates T1 to T4 after Slice 0 and Slice 8. Do you want any trimmed now, or only after the census?
- **Q-M4.** Is `Advanced` user-account access justified by a function Quiver uses, or does it join the trim list? No repo code calls a user-account endpoint.
- **Q-M5.** Confirm that the QVR-210 outline staying under "Record structure" for types without a family is acceptable. The alternative is to hide the outline for those types, which is stricter and removes QVR-210 behavior.

For Flo:

- **Q-F1.** Names and structure (names only, no values) for the 44 unnamed codes, and for 130, 132, 133, 257 and 259. Also the root name for questionnaire records.
- **Q-F2.** The public enum labels for the gender field, or a ruling that it is a trim candidate.
- **Q-F3.** The shape of the referral, physician, insurance and patient category fields in the public Noah patient model.
- **Q-F4.** Is a raw creator account identifier ever clinician-readable? If not, confirm T1.
- **Q-F5.** The label wording for each family's tables and fields, reviewed before Slice 5.
- **Q-F6.** Does a question-and-answer list belong in the questionnaire view, or only the form title and date? This sets how much free text Quiver shows.

## Done bar for the implementation

Types and schema, route and guard, client method and hook, UI with loading, empty and error states, docs and `pnpm updocs`, the PHI audit entry, and the denial tests above are all true. The implementation pull request title ends with `(implementation)`. Only Mark merges.
