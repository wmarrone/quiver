---
name: QVR-214 clinician-readable panel for requested Noah types
overview: "Build plan, R2. Mark's direction is to keep requesting the full current Noah ES catalog, so a §3.1 Yes holds only if every requested patient field and data type is readable by a clinician. This plan re-verifies the inventory against the official HIMSA type names, then extends the QVR-210 records tree into a table-first panel: a Noah patient record card for the patient fields and a lazy, family-based readable table per action. Unknown or unparseable types fail closed to a 'Not displayed' row. R2 folds in every plan R1 review item (Flo, Blackhat, Bob)."
todos:
  - id: s0-evidence
    content: Slice 0. Names-only census on the QA tenant and Flo's element names for the remaining families. No code, no values.
    status: pending
  - id: s1-registry
    content: Slice 1. Official type names, the typed view-decision registry, and the parity tests.
    status: pending
  - id: s2-patient-card
    content: Slice 2. Noah patient record card from the row columns and a key-restricted read of the current patient capture.
    status: pending
  - id: s3-readable-api
    content: Slice 3. Readable route, guard, audit, schema, client method and hook. Outcomes come from the registry only.
    status: pending
  - id: s3m-merge-210
    content: Merge feat/QVR-210 into feat/QVR-214 with a normal merge commit.
    status: pending
  - id: s4-readable-builder
    content: Slice 4. Readable builder over the QVR-210 forest, behind the same route.
    status: pending
  - id: s5-readable-web
    content: Slice 5. Table renderer, Not displayed row, action-row toggle, and the QVR-210 outline under Record structure.
    status: pending
  - id: s6-families
    content: Slices 6 onward. One family per commit, following the official code map. Questionnaire information is its own later commit.
    status: pending
  - id: s-docs
    content: Docs commit. Architecture and clinical-measures pages, then pnpm updocs.
    status: pending
isProject: false
---

# QVR-214: Clinician-readable panel for requested Noah types (build plan, R2)

The plan pull request merged this file. The implementation pull request is the same draft pull request 176, which now carries R2 and the slices as commits.

Base for every citation: `master` `4b9ab3dd` for the request, ingest, projection and existing display code, and the open draft pull request 167 (QVR-210, branch `feat/QVR-210`) at head `67120e7f` for the human-readable tree. QVR-210 is not merged. There is no `docs/research/QVR-214.md`. The card description (v3, ACs 10 to 17), Flo's plan R1 and spec update, Blackhat's plan R1, and Bob's plan R1 are the brief. Where the older card snapshot and the reviews differ, the reviews and this plan win.

No PHI, identifiers, pack values, or licensed record values are in this file. Data types appear by code and official name only. Test fixtures in the build are inline and synthetic.

## Why

Mark's direction, relayed through Thomas, is to keep requesting the full current catalog. Worksheet §3.1 asks whether the app requests only the minimum data it needs. Under the ruling Flo proposed on the card (Q2), a requested item counts as used only when a clinician can read it in a family table or an existing clinical surface. The QVR-210 outline, raw JSON and the raw-key tree do not count. The worksheet is published with the certification listing, so the answer has to be true.

Flo's first-pass inventory says most requested patient fields and action types are not read today. This plan confirms that. QVR-210 makes every stored action visible as a labeled outline, but its label list covers about twenty recorded element names, almost all audiogram and real-ear. Everything else would read "Unknown" next to the recorded tag name. That is a structured dump, not a clinician view.

Thomas wants the Clinical Data Review Noah records panel to become a table, or another form suited to clinicians, so the remaining types become readable. This plan designs that on top of QVR-210. It does not build a second display.

## Where we are now

### Request side (no change in this plan)

`NOAH_ES_PATIENT_FIELDS` is 33 names, the public `PatientField` enum without `Unknown`, same names and same order (`packages/types/src/noahEsGrantCatalog.ts:8-42`). `NOAH_ES_DATA_TYPES` is 59 codes, the QA catalog without 127 and 128 (`:44-48`). User account access is `Advanced` (`:73`) and patient management is `DoNotRequest` (`:80`). `buildNoahEsAppConnectionRequestBody` posts exactly those four values (`apps/api/src/services/noahEs/buildNoahEsAppConnectionRequestBody.ts:20-26`). `noahEsRequestedGrantOrder` lists fields, then codes, then `Advanced` (`noahEsGrantCatalog.ts:86-92`). Existing tests already pin `DoNotRequest` and the absence of 127 and 128 (`apps/api/src/__tests__/noahEs/noahEs.inc001.test.ts:213-222`). This plan changes none of those values.

### Ingest and projection (what becomes a measure on the NOAH ES path)

- Every granted action is captured whole on `cdr_source_capture`, and a locator row records patient, session and data type (`noahEsActionWrite.ts`, `docs/noah-es-architecture.md` §9).
- An action becomes a measure only when its decoded public XML has one of four root elements: the audiogram standard, the real-ear standard, the complete impedance measurement, and `QuickSIN` (`apps/api/src/cdr/adapters/noahEs/noahEsActionProject.ts:8-13`, `:57-58`). Anything else returns `capture_only` (`:29-44`, `noahEsActionWrite.ts:117`).
- Even for a recognized root, the data-type router must say "measure". It does for 1, 3, 4, 16, 125, 126 and 137, skips 256, 257 and 259, and sends 129 to 133 to "device" (`apps/api/src/cdr/adapters/suno/sunoNoahDataTypeMap.ts:11-23`, `:30-47`). Every other code is skipped.
- The ES path never writes a device row. `noahEsActionWrite.ts` reads device rows only to link a measure. Fitting and selection are capture-only on NOAH ES (`docs/noah-clinical-measures.md:100-102`, `:182-184`).
- The patient chart is the public `Patient` object from the patient read. The harvest stores the whole capped chart on the capture (`NoahEsHarvestService.ts:400-418`) and copies twelve columns onto the row: the three name parts, date of birth, email, one phone, and the address lines, city, state, country and postal code (`apps/api/src/services/noahEs/noahEsPatientDemographics.ts:21-98`). The ingest reads both camelCase and PascalCase key spellings (`noahEsPatientDemographics.ts:137-143`). Matching by patient number is switched off in harvest (`NoahEsHarvestService.ts:65`, `:432`).
- Patient categories are a separate Noah ES resource with their own assignment list. They are not a property of the public `Patient` object, which allows no extra properties. The API client calls no category endpoint (`NoahEsApiClient.ts:665`, `:671`).

### Display side on master

- The Noah patient page header shows the name from `displayFullName`, falling back to given plus family name (`apps/web/src/components/clinicalReview/NoahPatientDetail.tsx:36-38`). A patient row created from the NOAH ES chart has no `displayFullName` (`NoahEsHarvestService.ts:466-485`).
- The Demographics card shows date of birth, email, one phone, and one joined address line (`NoahPatientDetail.tsx:56-82`).
- The action rows print label, date and a raw-key tree, `PublicTree` (`:117-180`).
- The clinical chart's Demographics card, Measures card, Devices card, the audiogram chart and speech table, and Bullseye are the clinician surfaces.
- `View JSON` is on the chart cards only and sits behind `rawPayloadAccess`, which the API sets from `canAccessPhi` (`apps/api/src/controllers/cdrPatientController.ts:373`). The Noah tab has no View JSON.
- The Noah routes are `GET /api/cdr/noah/patients` and `GET /api/cdr/noah/patients/:slug`, each behind `requireFeature('cdr.clinical-review.read')` then `requirePhiAccess()` (`apps/api/src/routes/cdr.ts:33-34`, `:62-63`).

### What QVR-210 adds (head `67120e7f`, draft)

- `buildNoahRecordForest` classifies every public node as hidden identity, Encrypted, or public (`noahRecordTree.ts`). The hidden list is eight exact key names, including the national identifier and photo aliases. Encrypted nodes carry no recorded name and no value. The detail response carries a collapsed outline, and a lazy route `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/tree` expands it, behind the same guard pair, org-bound, audited as `cdr_noah_patient.read`.
- `NoahRecordTree.tsx` renders outline nodes with Expand and Show more. Limits are exported from `noahEsLimits.ts`. Units are shown as recorded, with "Unit missing" and "Unit unrecognized" labels and no conversion.
- Recorded element labels come from `noahRecordTreeLabels.ts`. A recorded name outside it renders as `Unknown` plus the recorded name.
- QVR-210 leaves the patient Demographics card alone and does not count toward the Visible rule.

### Corrections to the first-pass inventory

1. **Hearing-instrument types are not on the Devices card for NOAH ES practices.** On NOAH ES, codes 129 to 133 are capture-only, so no clinical surface shows them.
2. **Patient number is not read anywhere.** For a patient row created from the NOAH ES chart, the EHR id is the Noah patient identifier (`NoahEsHarvestService.ts:468`), not `PatientNo`. `PatientNo` is not stored on the row.
3. **Middle name is a web-only gap.** It is already on the row and in the Noah detail response (`noahClinicalReviewService.ts:236`). No component renders it.
4. **Type 137 has no row at all on NOAH ES.** Its official name is "Other fitting, right ear", not usage logging. Its root is not one of the four recognized roots, so the action is capture-only.
5. **The router skips 256, 257 and 259.** Their official names are Journal entry, Other information, and Questionnaire information.
6. **Mobile phone is partly read.** The Phone field shows home phone, and mobile phone only when home phone is empty (`noahEsPatientDemographics.ts:61-71`).
7. **Patient categories are never captured.** They are requested, and not received on the patient chart (see above).
8. **The repo nicknames for several codes are wrong.** 125 and 126 are other measurements, left and right, not speech and questionnaire. 15 and 16 are both admittance. The corrected map is in inventory B.

## Inventory

"Master" means `4b9ab3dd`. "After 210" means `67120e7f` on top of it. "Read" follows Q2: a family table or an existing clinical surface, behind the PHI gate.

### A. Requested patient fields (33)

Each field has one registry decision, a value kind, and its stored key spellings. Stored keys are camelCase on the public schema. The ingest also accepts PascalCase, so the registry lists both, camelCase first. The camelCase spelling is the field name with its first letter lowered (`PatientNo` is `patientNo`, `Ssnumber` is `ssnumber`).

| Field | Master | Decision | Source | Value kind | Closed by |
| --- | --- | --- | --- | --- | --- |
| PatientNo | Capture only | Shown | Chart | Text | Slice 2 |
| FirstName | Read | Shown | Row | Text | |
| LastName | Read | Shown | Row | Text | |
| MiddleName | Stored, not shown | Shown | Row | Text | Slice 2 |
| Gender | Capture only | Shown | Chart | Enum: Male, Female, Unknown | Slice 2 |
| BirthDate | Read | Shown | Row | Date | |
| Salutation | Capture only | Shown | Chart | Text | Slice 2 |
| Title | Capture only | Shown | Chart | Text | Slice 2 |
| Address1 | Read | Shown | Row | Text | |
| Address2 | Read | Shown | Row | Text | |
| Address3 | Capture only | Shown | Chart | Text | Slice 2 |
| Province | Read | Shown | Row | Text | |
| Zip | Read | Shown | Row | Text | |
| City | Read | Shown | Row | Text | |
| Country | Read | Shown | Row | Text | |
| HomePhone | Read (as Phone) | Shown | Chart | Text | |
| WorkPhone | Capture only | Shown | Chart | Text | Slice 2 |
| Ssnumber | Hidden | Excluded, Q5 | Not read | | Not built |
| EmailAddress | Read | Shown | Row | Text | |
| Insurance1 | Capture only | Shown | Chart | Text, capped, never logged | Slice 2 |
| Insurance2 | Capture only | Shown | Chart | Text, capped, never logged | Slice 2 |
| Referral | Capture only | Shown | Chart | Text | Slice 2 |
| Physician | Capture only | Shown | Chart | Text | Slice 2 |
| MobilePhone | Partly read | Shown | Chart | Text | Slice 2 |
| Other1 | Capture only | Shown | Chart | Text, capped, never logged | Slice 2 |
| Other2 | Capture only | Shown | Chart | Text, capped, never logged | Slice 2 |
| Active | Capture only | Shown | Chart | Boolean (Yes or No) | Slice 2 |
| Comment | Capture only | Shown | Chart | Text, capped, never logged | Slice 2 |
| Photo | Hidden | Excluded, Q5 | Not read | | Not built |
| PatientCategories | Not received | Requested, not received | Not read | | Stays a gap. A names-only read is a later card if Mark wants it (Q-M6). |
| PatientDate | Capture only | Shown | Chart | Date and time | Slice 2 |
| CreatorUserAccountId | Capture only | Trim candidate T1 | Not read | | Never reaches the response (BH214P-2) |
| Updated | Capture only | Shown | Chart | Date and time | Slice 2 |

Counts on master: 11 read, 1 partly read (MobilePhone), 1 stored and not shown (MiddleName), 17 capture only, 1 requested and not received (PatientCategories), and 2 identity fields excluded (Q5). That is 33.

Slice 2 closes 18 gaps at most: the 16 capture-only fields other than CreatorUserAccountId, plus MiddleName and MobilePhone. PatientCategories (not received) and CreatorUserAccountId (T1) stay open, and the two identity fields stay Q5. Gender and Active close only through their value kinds. The card and the Q1 risk text use 18, not 20.

Registry decision counts for patient fields, pinned by a test: 29 shown (11 from the row, 18 from the chart), 1 not received, 1 trim candidate, 2 excluded for Q5.

**Value kinds.** Text is a plain string, trimmed, under a length cap. Date is a calendar date read from the first ten characters. Date and time is a timestamp; a value without an offset is treated as UTC, the existing rule (`noahEsActionProject.ts:88-94`). Boolean is `true` or `false`, as a JSON boolean or the same word as a string, shown as Yes or No. Enum is Gender: the strings Male, Female and Unknown, or the numbers 0, 1 and 2 under Flo's map (0 Unknown, 1 Male, 2 Female). Any other value of any kind is "Not displayed", with no value. Comment, Other1, Other2, Insurance1 and Insurance2 have the larger free-text cap and a "shortened" notice, and are never logged or audited by value (BH214P-3).

### A2. Returned by the patient read, not requested (fail closed)

The public `Patient` object also returns `patientId`, `legacyPatientId`, `created` and `creatorUserInfo` (a nested user object). They are not in the `PatientField` enum, so the AppConnection cannot request or refuse them, and the worksheet text must not imply the grant controls them. The harvest stores them with the rest of the chart, and `patientId` becomes the row's EHR id.

The registered display list is the catalog minus the two identity fields and minus T1. Every other key on the stored chart, including these four, any identification tag, and any future or unknown key, is never loaded, never sent and never shown. The key-restricted read names only the registered stored keys, and the no-leak test covers these four extras alongside the identity markers (BH214P-1).

Not on the patient record or the catalog: employer, guardian and next of kin. Device serials are not patient-level.

### B. Requested data types (59 codes), by official HIMSA family

Official names are from Flo's plan R1 (public HIMSA constant definitions, names only). They replace the repo nicknames. HIMSA spells 259 "Questionaire"; the clinician label uses "Questionnaire".

| Family | Codes and official names | Master | Decision at R2 |
| --- | --- | --- | --- |
| Audiogram | 1 Audiogram | Audiogram chart and speech table | Existing surface |
| Real ear | 3 Real ear; 4 (real ear by repo routing, no public name yet) | Measures card and Bullseye | Existing surface |
| Admittance | 15 Admittance, left; 16 Admittance | 16 projects a one-word row; 15 skipped | Family once Slice 6 lands; partial until Flo names the tympanogram values (Q-F5) |
| Other measurements | 125 Other measurements, left; 126 Other measurements, right | QuickSIN average on the Measures card when the root is recognized | Not displayed, pending element names (Q-F5) |
| Hearing instrument selection | 129 Hearing instrument selection; 130 Hearing instrument selection, right ear | Capture only | Family once Slice 7 lands |
| Hearing instrument fitting | 131 Hearing instrument fitting; 132 Hearing instrument fitting, right ear | Capture only | Family once Slice 8 lands, with the Encrypted notice |
| Remote control selection | 133 Remote control selection | Capture only | Not displayed, pending element names (Q-F5) |
| Other hearing instrument information | 135 Other hearing instrument information, both ears | Capture only | Not displayed, pending element names (Q-F5) |
| Other fitting | 136 Other fitting, left; 137 Other fitting, right ear | Capture only | Not displayed or Encrypted until the census (Slice 0). 137 is trim candidate T2 if the body is envelope only (BH214P-4). |
| Journal entry | 256 Journal entry | Capture only, router skips | Not displayed, pending the entry element names (Q-F5) |
| Other information | 257 Other information | Capture only, router skips | Not displayed, pending element names (Q-F5) |
| Questionnaire information | 259 Questionnaire information | Capture only, router skips | Not displayed until the root is named (Q-F1). Its own later commit. |
| Diagnostic families, no route | 5 and 6 Hearing instrument tests; 7 and 8 Electric response audiometry; 9 and 10 Spontaneous otoacoustic emissions; 11 and 12 Transient evoked otoacoustic emissions; 13 and 14 Distortion product otoacoustic emissions; 17 and 18 Loudness scaling; 19 and 20 Most comfortable range; 21 and 22 NYS; 23 and 24 Video otoscopy; 25 and 26 Distortion product input-output curve; 27 and 28 OAE probe fitting; 29 and 30 OAE screening (left and right in each pair) | Capture only | Not displayed, pending element names (Q-F5) |
| Other named types, no route | 258 Order form; 260 File attachment; 261 and 262 Earscan, left and right; 263 Scan meta data; 264 and 265 Cochlear sound processor selection, left and right; 266 and 267 Cochlear sound processor programming, left and right; 268 Report comments; 269 Audiogram meta data; 270 Tinnitus; 271 Equipment information | Capture only | Not displayed, pending element names (Q-F5) |
| Dashboard notification | 303 Dashboard notification | Capture only | Not displayed or Encrypted until the census (BH214P-4) |
| Unnamed | 300, 301, 302 | Capture only | Not displayed, pending a name (Q-F1). Trim candidate T3 if none exists. |

Counts on master: 3 read (1, 3, 4) and 56 with a gap. After Slices 6 to 8 the pinned decision counts are 3 existing surface, 6 family (15, 16, 129, 130, 131, 132), and 50 not displayed, each naming the open question that blocks it. That is 59.

Only names Flo supplied are written. 4, 16, 129 and 131 keep the label the repo already has or stay numeric until Flo confirms the side (Q-F7). 300 to 302 stay numeric.

### C. Everything else the card asks about

- **Advanced user-account access.** Not a clinician-readable field. No method in `NoahEsApiClient` calls a user-account endpoint. It stays requested as an operational item for Mark and Flo to justify or trim (Q-M4).
- **Patient management.** `DoNotRequest`. Unchanged.
- **Data types 127 and 128.** Unrequested. Unchanged.

## Decisions

1. **Display only.** No ingest, projection, device-row, migration or catalog change. A NOAH ES device or fitting projector is a separate card. This plan reads what is already captured.
2. **The QVR-210 forest is the only classifier.** The readable builder consumes the forest `buildNoahRecordForest` returns, so hidden identity, Encrypted and long-opaque rules apply once. The build exports the forest node type and has no key list of its own.
3. **Table first, tree underneath.** An action card shows its readable view behind a toggle. The QVR-210 outline stays in the same card under a collapsed "Record structure" control, unchanged. A type counts as read in the inventory only through a family table or an existing surface.
4. **Fail closed, by name.** A recorded element the family does not register is not shown and is counted ("3 recorded fields are not shown"), with no name and no value. A root with no family is a "Not displayed" row with a plain reason. Nothing falls back to a raw dump.
5. **Lazy, like QVR-210.** The detail response gains no action values and no family id. The readable view arrives from a new readable route, one action at a time, when the clinician opens it, with the same guards, org binding and audit as the QVR-210 expand route.
6. **The patient record is read from the row and from a key-restricted read of the current patient capture.** No new columns. The query names only the registered stored keys for chart-sourced fields, so identity values, T1 and the A2 extras are never loaded for this view. A refused chart shows every chart field as "Not displayed, chart not kept". A field the capture cap dropped (`omitted_paths_json`) is "Not displayed, too long", not "Not recorded".
7. **PHI gate does not widen.** Both reads sit behind the existing feature guard and `requirePhiAccess()`. View JSON stays on the chart cards behind `rawPayloadAccess` and is not added to the Noah tab.
8. **Existing clinical surfaces stay.** Audiogram, real-ear and Bullseye are not rebuilt. Those codes are a pointer to the clinical chart, not a second table.
9. **Units as QVR-210 shows them.** Recorded number, recorded token, "Unit missing" or "Unit unrecognized". No conversion and no reference-zero tables.
10. **Identity fields are excluded, not decided.** The national identifier and photo are not read, shown, labeled or counted as read. They stay an open item for Mark (Q5, Q-M2).
11. **Trim candidates are listed, not applied.** The catalog is untouched. T1 is locked as not shown. T2 to T4 wait for the census and Mark.
12. **One owner for type names.** `NOAH_ES_DATA_TYPE_LABELS` in `noahEsGrantCatalog.ts` holds the official HIMSA names. The action heading and the readable view title both read it through `noahEsDataTypeLabel`. Family descriptors carry no title of their own. The two calls differ on purpose: the action heading passes the action's Noah description, which wins when present, while the readable view title passes none, so it always shows the official type name. A heading may therefore read differently from the view title beneath it; the title is what tells a clinician which HIMSA type the view reads.
13. **One owner for recorded element labels.** `noahRecordTreeLabels.ts` (QVR-210) holds every element label. The outline and the readable tables both read it. A family descriptor names recorded elements only; it registers an element only when that element has a label there. A test fails otherwise.
14. **Build branch.** One implementation pull request, 176, with slices as commits. Slices that do not need QVR-210 land first on `feat/QVR-214`. Then `origin/feat/QVR-210` is merged into `feat/QVR-214` with a normal merge commit. Pushed history is never rebased or force-pushed. When pull request 167 merges, `master` is merged into `feat/QVR-214` the same way, resolving conflicts in favor of the merged QVR-210 code — with one explicit exception (AC 17): the three QVR-210 files modified on this branch (`noahEsActionDisplay.ts`, `noahRecordTree.ts`, and `noahRecordTreeLabels.ts`) must have their QVR-214 changes re-applied on merge rather than resolved in favor of QVR-210, or AC 18 (sentence-case reviewed tree labels, unmapped hint, outline-projection collapse) and the single decode are lost. The build never pushes to `feat/QVR-210` or changes pull request 167. If QVR-210 is closed rather than merged, stop and re-plan.
15. **Logs.** Quiver's audit details and builder logs carry slugs, the family id and the outcome kind only. No field values, document text, element names or usage payload.

## Out of Scope

- Identity fields: national identifier, photo, and their aliases. Open item only.
- Changing the requested catalog values, the request body, patient management, or data types 127 and 128.
- Reading patient categories from the separate category resource.
- Writing patient data (ADR-0017 stays out of this submission).
- Device, fitting or usage projection on the NOAH ES path.
- Decoding, decompressing or reading `privateBlob`, `PrivateFittingData` or any manufacturer envelope.
- The QVR-60 Visible rule. The new views do not count toward Visible.
- Rebuilding the audiogram chart, speech table, real-ear tables or Bullseye.
- The §3.1 Yes/No wording, the demo story, and running the Portal steps (QVR-218).
- Editing a record, export, clipboard, or any write control.
- CI, rulesets, required checks, and the ingest-guard allowlist.
- Comments on Linear.

## In-Scope

### Component structure

New files sit beside the QVR-210 ones. The build touches QVR-210 files only to export a type, to add element labels, and to mount the new components.

API, under `apps/api/src/cdr/adapters/noahEs/`:

- `noahReadableRegistry.ts`: the view decision for every code in `NOAH_ES_DATA_TYPES` and every name in `NOAH_ES_PATIENT_FIELDS`. The two maps are typed `Record<NoahEsDataType, …>` and `Record<NoahEsPatientField, …>` from the imported catalog arrays, so a missing code or field is a compile error.
- `noahPatientRecordView.ts`: the key-restricted select and `buildNoahPatientRecord(row, chart)` over the registry.
- `noahReadableFamilies.ts`: the family descriptors, one object per family.
- `noahReadableView.ts`: `buildNoahReadableView({ forest, dataType, privateSlot })`. Picks a family by root, walks the registered paths, and returns either a view or a not-displayed reason.

`NoahClinicalReviewService` gets a `readable(...)` method that mirrors `expand`, and `detail` gains the record read. The controller gets one handler and keeps to HTTP only. Route: `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/readable`, registered as `noahRead, phi` next to the tree route.

Types, in `packages/types/src/api/noahClinicalReview.ts` with strict Zod schemas in `schemas/cdrResponses.ts`. The API client gets `getNoahActionReadable`, and `useNoahActionReadable` sits beside the tree hook with the same enabling and query-key rules.

Web, under `apps/web/src/components/clinicalReview/`:

- `NoahPatientRecordCard.tsx`: replaces the Demographics card on the Noah patient page.
- `NoahActionReadable.tsx`: the toggle, loading, empty and error states, and the section switch.
- `NoahReadableTable.tsx`: renders a table section with the core-ui `Table` primitives.
- `NoahNotDisplayedRow.tsx`: the reason sentence, chosen by an exhaustive switch.
- `NoahRecordTree.tsx` (QVR-210): mounted under "Record structure" and otherwise unchanged.

### Registry

```ts
type PatientFieldDecision =
  | { kind: 'shown'; source: 'row'; label: string; valueKind: PatientValueKind }
  | { kind: 'shown'; source: 'chart'; label: string; valueKind: PatientValueKind; storedKeys: readonly [string, string]; freeText?: true }
  | { kind: 'not_received'; label: string }      // PatientCategories
  | { kind: 'trim_candidate'; trim: 'T1' }       // never in the response
  | { kind: 'excluded_q5' }                      // never read, never labeled

type DataTypeDecision =
  | { kind: 'existing_surface'; surface: 'audiogram' | 'real_ear' }
  | { kind: 'family'; family: NoahReadableFamilyId }
  | { kind: 'not_displayed'; pending: OpenQuestionId; trim?: 'T2' | 'T3' | 'T4' }
```

There is no placeholder decision. `none` does not exist in the type, so it cannot be handed off. Every `not_displayed` entry names the open question that blocks it, as the TODO. Decision counts are pinned in the test so a change shows in review.

### Data shape

```ts
type NoahReadableCell =
  | { kind: 'text'; text: string }
  | { kind: 'level'; text: string; unit: NoahRecordTreeUnit }   // QVR-210 unit type
  | { kind: 'empty' }

type NoahReadableSection =
  | { kind: 'fields'; title: string; rows: { label: string; cell: NoahReadableCell }[] }
  | { kind: 'table'; title: string; columns: { id: string; label: string }[];
      rows: NoahReadableCell[][]; truncated?: { shown: number; total: number } }
  | { kind: 'pointer'; surface: 'audiogram' | 'real_ear' }
  | { kind: 'notice'; notice: 'encrypted_part' }               // fixed sentence, chosen by the web

type NoahReadableResponse = {
  captureSlug: string
  outcome:
    | { kind: 'view'; family: NoahReadableFamilyId | 'existing_surface'; title: string;
        sections: NoahReadableSection[]; notShown: { unregistered: number; unparsed: number } }
    | { kind: 'not_displayed'; reason: NoahNotDisplayedReason }
}

type NoahNotDisplayedReason =
  | 'no_view_for_record' | 'encrypted_only' | 'parse_rejected' | 'unparsed' | 'empty'
```

The schemas are strict. A notice and a pointer carry an enum, never server text. Encrypted nodes in the forest carry no recorded name, so a family can never match one by name. When the matched root holds an encrypted node, or the action has a private slot, the view gets one `encrypted_part` notice and no body. `title` is `noahEsDataTypeLabel(dataType, null)`, section titles and column labels come from `noahRecordTreeLabels.ts`.

The patient record on the detail response:

```ts
type NoahPatientRecordValue =
  | { kind: 'text'; text: string; shortened?: true }
  | { kind: 'date'; date: string }              // YYYY-MM-DD
  | { kind: 'datetime'; at: string }            // ISO 8601
  | { kind: 'boolean'; value: boolean }
  | { kind: 'enum'; text: 'Male' | 'Female' | 'Unknown' }
  | { kind: 'not_recorded' }
  | { kind: 'not_displayed'; reason: 'unsupported_shape' | 'too_long' | 'chart_not_kept' | 'not_received' }

type NoahPatientRecordField = { field: NoahEsPatientField; label: string; value: NoahPatientRecordValue }
```

`record` lists every shown field and the not-received field, in catalog order, and nothing else. The schema rejects a field name outside that list, so T1, the identity fields and the A2 extras have no slot.

A family descriptor is data, not code:

```ts
type FamilyDescriptor = {
  id: NoahReadableFamilyId
  roots: readonly string[]              // exact recorded root names
  sections: readonly (
    | { kind: 'fields'; at: string[]; fields: ElementSpec[] }
    | { kind: 'table'; at: string[]; rowName: string; columns: ElementSpec[]; maxRows: number }
  )[]
}
type ElementSpec = { id: string; names: readonly string[] }   // recorded name and its aliases
```

`at` is a path of recorded element names from the root, and it walks through repeated elements. The parser returns a single object where an element occurs once and an array where it repeats, and only some names are forced to arrays (`sunoNoahXmlDecode.ts:25-60`). A table's `rowName` therefore accepts either shape.

### How each family maps to rows and columns

Element names come from what the repo already reads (`sunoNoahHimsaProjections.ts`, `sunoNoahDeviceEnrichment.ts`) and `docs/noah-clinical-measures.md` §3. Fixtures are synthetic. The licensed pack is not opened. Flo reviews every label (Q-F5).

| Family | Roots | Sections |
| --- | --- | --- |
| Existing surface (1, 3, 4) | any | Pointer: "Shown on the audiogram chart and speech table" or "Shown on the real-ear views", next to the page's "Open clinical chart" link |
| Admittance (15, 16) | `AcousticImpedanceCompleteMeasurement`, and the two admittance aliases the projector reads | Table "Tympanogram test": ear side. Table "Reflex": frequency, level, present. The tympanogram measured values stay counted, not shown, until Flo names them (Q-F5). |
| Hearing instrument selection (129, 130) | `HearingInstrumentSelection` | Fields: instrument type, serial number. A serial number is an identifier and is PHI behind the gate, like the Devices card. |
| Hearing instrument fitting (131, 132) | `HearingInstrumentFitting` | Fields: product name, instrument type, side, validated by Noah, converted from data standard. `PrivateFittingData` is the Encrypted notice. Gains and targets wait for Flo's names (Q-F5). |
| Every other family | | Not displayed until Flo supplies element names. Each lands as its own commit. Questionnaire information lands last, once its root is named, as a question-and-answer list with capped free text (Q-F6). |

### Patient record card

The card lists the registry's shown fields in catalog order, with the not-received field as a "Not displayed" row. It replaces the Demographics card. The header and the link to the clinical chart stay. Middle name is a row. The card renders only what the response lists. A test renders a full synthetic chart, including identity markers, T1 and the A2 extras, and checks that every shown field appears and none of the others do.

### Fail closed, in one table

| Case | What the clinician sees | What is not sent |
| --- | --- | --- |
| Code has no family, or the root has none | "Not displayed" row: "This record type has no clinician view yet." | Any node, name or value |
| Over the display cap, over the review budget, or a stored parse rejection | "Not displayed. This record could not be read." | Payload, partial parse |
| Only a private slot or envelope, no public body | "Encrypted. The manufacturer stored this record in a private section Quiver does not read." | Length, prefix, any byte |
| Family matched, nothing registered present | "Not displayed, no fields Quiver can show." | Names of the unregistered elements |
| Registered element has the wrong shape or contains markup text | Skipped, and counted in `notShown` | The value |
| Table past its row cap | The first rows, then "Showing N of M rows" | The rest, with no cursor in v1 |

### PHI gating

- The readable route is `noahRead` then `phi`, like the tree route: 403 without the feature, 403 when `canAccessPhi` is false, 404 for a slug in another org, 400 for a bad capture slug, as problem documents with none of the fixture markers. It binds `principal.effectiveOrgId` and never reads `X-Org-Context`. It loads the capture only when that capture is the current one for a live locator on that patient.
- The patient record rides the detail route, which already has the same guards. The key-restricted read means identity values, the T1 value and the A2 extras are not read into the process for this view, and the response schema has no slot for them.
- Audit: `CDR_AUDIT_ACTIONS.noahPatient.read`, resource `cdr_patient`. Readable details are the patient slug, the capture slug, the family id and the outcome kind. The detail entry is unchanged. No node names, no values, no counts of hidden nodes.
- No `console.*` in the builders, no payload in error bodies, no export or clipboard control. The React Query key carries slugs and org context only and is cleared by the existing org-switch and logout reset.
- View JSON: the build does not touch `RawPayloadModal`, `RawPayloadTrigger` or `rawPayloadAccess`. A test pins that the Noah tab has no raw payload control and that the readable and detail DTOs have no raw payload key.

### Docs

`docs/noah-es-architecture.md` §9 gets the table-first panel, the registry and the fail-closed rules. `docs/noah-clinical-measures.md` gets a short "Readable views" section listing the families and stating that fitting and selection are readable but still not projected on NOAH ES. That page is on the operator-docs manifest, so the docs commit runs `pnpm updocs`. The pages stay free of pack values and of links to repo-only paths.

## Related

- QVR-214 (this card). Flo owns the spec. Mark signs the Q1 to Q5 rulings and the worksheet wording.
- QVR-210 (records details panel, pull request 167, draft). The base.
- QVR-60 (support matrix and Visible rule). Unchanged.
- QVR-57 and QVR-218 (HIMSA §1.3 and §3.1 execution). They consume the inventory.
- ADR-0016 and `docs/noah-clinical-measures.md`. ADR-0017 (patient write) stays out.
- `docs/dev/engineering-standards.md` for layering, validation, logging and tests.

## Acceptance criteria

1. **Executable inventory.** Every code in `NOAH_ES_DATA_TYPES` and every name in `NOAH_ES_PATIENT_FIELDS` has exactly one registry decision. Data types: existing surface, family, or not displayed naming its open question. Patient fields: shown, not received, trim candidate, or excluded for Q5. The registry is typed from the imported catalog arrays, and the test iterates the same imports, so a missing entry fails to compile and an extra entry fails the test. Decision counts are pinned.
2. **Request values untouched.** The diff does not change `NOAH_ES_PATIENT_FIELDS`, `NOAH_ES_DATA_TYPES`, `NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL`, `NOAH_ES_CONTROL_PATIENT_MANAGEMENT`, `noahEsRequestedGrantOrder`, or `buildNoahEsAppConnectionRequestBody.ts`. `NOAH_ES_DATA_TYPE_LABELS` in the same file changes to the official names (decision 12). The existing pins still pass, and a new test pins 33 fields, no `Unknown`, 59 codes, `Advanced`, and `DoNotRequest` as separate trip wires.
3. **Patient record.** Every shown field is on the Noah patient page as a labeled value, "Not recorded", or "Not displayed" with a reason, and PatientCategories is "Not displayed". Middle name is visible. The key-restricted read, the response and the card carry none of the identity fields, CreatorUserAccountId, `patientId`, `legacyPatientId`, `created` or `creatorUserInfo`, even when the stored chart has them. Camel and Pascal spellings both read. Each value kind has a test.
4. **Readable action view.** Every family descriptor renders its sections for a synthetic action, with columns and units as specified. Every family decision names a descriptor, and every descriptor has a fixture test.
5. **Fail closed.** Each row in the fail-closed table has a test, and none returns a node name, a value, a length or a prefix it should not.
6. **One classifier, one tree.** The builder imports the forest and has no key list of its own. The web reuses `NoahRecordTree` under "Record structure". A scan test fails if a second tree component or classifier appears.
7. **PHI gate.** The readable route has denial tests for missing feature, `canAccessPhi=false`, other-org slug and bad capture slug. No new raw payload surface exists, and View JSON is unchanged.
8. **No leak.** Marker strings for hidden identity, T1, the A2 extras and Encrypted content are absent from the readable response, the detail response, rendered text, error bodies, logs, the query key and the audit details.
9. **Bounds.** Table rows, cell text and free text are capped by exported constants, and the cap is visible to the clinician. The QVR-210 limits are imported, not copied.
10. **Isolation.** The new components are not imported by the audiogram chart, speech table, display key, Bullseye views or `remMeasureSessions.ts`, and none of those files change.
11. **States and docs.** Loading, empty and error states exist for the record card and the readable view. The two docs pages are updated and `pnpm updocs` leaves no diff.
12. **Shown means rendered.** A test renders a full synthetic chart and checks that every shown patient field appears on the card and no trim candidate or excluded field does. A family decision is legal only when its descriptor has a fixture test.

## Slices

One implementation pull request, 176. Each slice is one commit that leaves lint, typecheck and the touched suites green. There is no stacked pull request and no second implementation pull request.

- **Slice 0, evidence, no code.** Thomas runs a names-only census on the QA tenant: counts by data type and root, split by public body present, private slot only, stub, or over cap. No values. Flo supplies element names for the remaining families (Q-F5) and the questionnaire root (Q-F1). Nothing from the census is copied onto the card. Slices 1 to 8 do not wait for it.
- **Slice 1, registry and parity tests.** Official names in `NOAH_ES_DATA_TYPE_LABELS`, `noahReadableRegistry.ts` typed from the catalog arrays, the request-value pins, and the decision-count pins. 1, 3 and 4 are existing surface; every other code is not displayed with its open question.
- **Slice 2, patient record card.** The key-restricted select, `record` on the detail response with its strict schema, `NoahPatientRecordCard`, and middle name. Tests for AC3, AC8 for the patient side, and AC12.
- **Slice 3, readable API.** Route, guard, audit, schema, client method and hook. Outcomes come from the registry: a pointer for existing surfaces and `not_displayed: no_view_for_record` for the rest. No payload is loaded. Denial tests for AC7.
- **Merge `origin/feat/QVR-210`.** A normal merge commit. Conflicts are resolved in favor of the QVR-210 code, keeping both route and client additions.
- **Slice 4, readable builder.** Export the forest node type, add `buildNoahReadableView`, and let the readable method parse the public body through the QVR-210 path. Fail-closed tests for AC5, the scan for AC6.
- **Slice 5, readable web.** `NoahActionReadable`, `NoahReadableTable`, `NoahNotDisplayedRow`, the action-row change, and "Record structure" around the QVR-210 outline. Tests for states, accessibility, AC6 and AC10.
- **Slice 6, admittance (15, 16).** First family. Proves the descriptor shape, units, tables and the row cap.
- **Slice 7, hearing instrument selection (129, 130).**
- **Slice 8, hearing instrument fitting (131, 132),** with the Encrypted notice.
- **Later slices, one family per commit,** each only after Flo names its elements: other measurements (125, 126), remote control selection (133), other hearing instrument information (135), other fitting (136, 137, after the census), journal entry (256), other information (257), the diagnostic families, and the other named types. Questionnaire information (259) is its own later commit once its root is named.
- **Docs commit.** Both docs pages and `pnpm updocs`, after the last family commit in the pull request.

## Test plan

New tests fail without the change. Fixtures are inline, synthetic and marked with obvious test strings. No test reads `_sandbox/` or `_localdata/`, opens the licensed pack, or copies a real response.

API unit (`apps/api/src/cdr/adapters/noahEs/__tests__/`):

- `noahReadableRegistry.test.ts`: iterates the imported catalog arrays; every code and field has one decision and the registry has no extra keys; 127 and 128 are absent; the two identity fields are `excluded_q5`; CreatorUserAccountId is `trim_candidate`; PatientCategories is `not_received`; every `not_displayed` names an open question; decision counts are pinned; every family decision names an existing descriptor; every registered element has a label in `noahRecordTreeLabels.ts`; the request values are pinned.
- `noahPatientRecordView.test.ts`: each value kind, Gender strings and numbers, an unsupported Gender, boolean words, camelCase and PascalCase charts, absent key (not recorded), a capped key (too long), over-length free text (shortened), refused chart, and a chart carrying identity markers, the T1 value and the A2 extras that never appear in the select or the output.
- `noahReadableView.test.ts`: one case per family descriptor (sections, columns, units), a single-object versus array row, `Unit missing` and `Unit unrecognized`, an unregistered element counted but not named, wrong-shape and markup values skipped, an encrypted part becoming the notice, row cap and cell cap, and an unknown root becoming `no_view_for_record`.
- A scan that the builder files contain no `console.` and no key list that duplicates the QVR-210 hidden set.

API route (`cdrNoahReview.routes.test.ts`, extended): readable route 403 without the feature, 403 when `canAccessPhi` is false, 404 other-org slug, 400 bad capture slug, 404 for a capture that is not current or not on that patient's locator, audit written with the allowed details only, and response and error bodies free of markers.

Web (`apps/web/src/__tests__/clinicalReview/`): `NoahPatientRecordCard.test.tsx` (every value kind, middle name present, shown means rendered), `NoahActionReadable.test.tsx` (collapsed first paint with no query, loading, error, table with caption and header scope, Not displayed row for each reason, Encrypted notice text only), an import scan for AC10, and a scan that the Noah tab renders no View JSON control.

Commands: `pnpm --filter @quiver/api exec vitest run src/cdr/adapters/noahEs src/__tests__/routes/cdrNoahReview.routes.test.ts src/__tests__/noahEs/noahEs.inc001.test.ts src/services/cdr/__tests__/noahClinicalReviewService.test.ts`, `pnpm --filter @quiver/web exec vitest run src/__tests__/clinicalReview`, then typecheck, lint, format check, and `pnpm updocs`.

## Risks

- **QVR-210 is not merged, and this builds on it.** The shared files are `noahRecordTree.ts` (a type export), `noahRecordTreeLabels.ts` (labels), `NoahPatientDetail.tsx`, `noahClinicalReviewService.ts`, the controller, `cdr.ts`, the response schemas, the client file, the hook file and the types barrel. Until pull request 167 merges, the implementation diff includes QVR-210. If QVR-210 changes in review, `origin/feat/QVR-210` is merged again. If it is closed, stop and re-plan.
- **Element names for most families are not in the repository.** Mislabeling is the main correctness risk. Families use only names the repo already reads, Flo reviews every label, and unregistered elements are counted, never guessed.
- **Some types cannot be displayed, and display will not fix them.** Trim candidates for Mark, none applied:
  - T1: `CreatorUserAccountId`. Locked as not shown. The creator user-info object is further identifiers and stays out too.
  - T2: data type 137 (other fitting, right ear), if the census shows the public body is empty and the content is only in the manufacturer envelope. Usage-style data may sit in 303 instead; both stay Not displayed or Encrypted until the census.
  - T3: 300 to 302 if no public name exists, and any named code whose body the census shows is empty or encrypted only.
  - T4: any of 129 to 133 where the public body is empty and only the envelope exists.
  - Not a type, but for the same decision: `Advanced` access has no repo use (Q-M4).
- **Patient categories are not received.** Every patient would otherwise read "Not recorded", which reads as "left blank". The card says "Not displayed" instead, and the inventory counts the field as a gap.
- **Timestamps have no offset.** The existing code treats a value with no offset as UTC. Patient dates and action dates inherit that assumption.
- **Free text is PHI.** Comment, Other1, Other2, Insurance1, Insurance2, and later journal and questionnaire text are rendered as plain text, capped, shown only behind the gate, and never logged or audited by value.
- **A second display could grow back.** The import scan, the single-classifier scan and the "Record structure" decision exist to stop it.
- **Registry drift.** The typed registry makes a catalog change fail to compile until someone writes a view decision.
- **The public worksheet.** Even with every type shown, a Yes is Mark's call. Types left as trim candidates, not received, or Q5 exceptions must be written into the answer truthfully.

## Open questions

For Mark:

- **Q-M1.** Confirm the relay (full catalog, clinicians read it through the QVR-210 record) in your own words on the card.
- **Q-M2.** Q5: keep requesting the national identifier and photo while they are not displayed, or trim them. Both are excluded from this build either way.
- **Q-M3.** Review trim candidates T1 to T4 after the census. Do you want any trimmed now, or only after the census?
- **Q-M4.** Is `Advanced` user-account access justified by a function Quiver uses, or does it join the trim list?
- **Q-M5.** Confirm that the QVR-210 outline staying under "Record structure" for types without a family is acceptable.
- **Q-M6.** PatientCategories is requested and not received. Trim it, or open a later card for a names-only category read?

For Flo:

- **Q-F1.** The questionnaire information root name (names only), and public names for 300, 301 and 302 if any exist.
- **Q-F5.** Element names and label wording for each remaining family, and for the admittance tympanogram values and the fitting gains and targets. Review the labels Slices 6 to 8 add.
- **Q-F6.** Answered: a question-and-answer list belongs in the questionnaire view, with capped free text. Kept here as the rule for that commit.
- **Q-F7.** Confirm the sides: 16 as Admittance, right ear; 129 as Hearing instrument selection, left ear; 131 as Hearing instrument fitting, left ear; and a public name for 4.

## Done bar for the implementation

Types and schema, route and guard, client method and hook, UI with loading, empty and error states, docs and `pnpm updocs`, the PHI audit entry, and the denial tests above are all true. The implementation pull request title ends with `(implementation)`. Only Mark merges.

## R2 changes

Where each plan R1 review item is addressed in this file.

| Review item | Addressed in |
| --- | --- |
| Flo: official type names, not repo nicknames (Q-F1, Q-F5) | Inventory B; decision 12; Slice 1 |
| Flo: corrected family-to-code map (125 and 126, 133, 137, 257, 259, 15 and 16, 129 to 132) | Inventory B; corrections 4, 5 and 8 |
| Flo: no stacked pull request, split the old Slice 8 | Slices (one pull request, one family per commit); decision 14 |
| Flo: T1 confirmed; T2 recast to 137 other fitting, with 303 | Inventory A (T1); Risks (T2) |
| Flo: Gender map Male, Female, Unknown and 0, 1, 2 (Q-F2) | Inventory A value kinds |
| Flo: referral, physician and insurance are strings; categories names only (Q-F3) | Inventory A |
| Flo: question-and-answer list, capped free text (Q-F6) | Family table; Q-F6 |
| BH214P-1: display list is catalog minus identity minus T1; other keys fail closed; extend no-leak test | Inventory A2; decision 6; AC3; AC8; test plan |
| BH214P-2: CreatorUserAccountId never shown; creator user-info out | Inventory A; registry `trim_candidate`; AC3; Risks T1 |
| BH214P-3: cap and never log Other1, Other2, Insurance1, Insurance2; categories names only | Inventory A value kinds; Risks (free text) |
| BH214P-4: 137 and 303 stay Not displayed or Encrypted until the census; logs carry slugs and outcome kinds only | Inventory B; decision 15; Risks T2 |
| Bob 1: PatientCategories requested, not received (17 capture only plus 1 not received) | Inventory A; registry `not_received`; correction 7 |
| Bob 1: value kinds for Active and Gender, with a test per kind | Inventory A value kinds; AC3; test plan |
| Bob 1: CreatorUserAccountId never reaches the response | Inventory A; data shape; AC3 |
| Bob 1: `patientId`, `legacyPatientId`, `created`, `creatorUserInfo` listed and excluded | Inventory A2 |
| Bob 1: camelCase and PascalCase stored keys | Inventory A; registry `storedKeys`; AC3 |
| Bob 1: Slice 2 closes at most 18 | Inventory A counts |
| Bob 1: 15 with 16, 125 and 126 other measurements, 137 with 136 | Inventory B |
| Bob 2: remove the stacked pull request option | Slices; decision 14 |
| Bob 2: one family per commit, questionnaire later, docs on their own | Slices |
| Bob 3: official code map before Slice 1 writes decisions | Inventory B; Slice 1 |
| Bob 3: one owner for type names, one for element labels; AC2 narrowed | Decisions 12 and 13; AC2; data shape (no descriptor title) |
| Bob 3: every family decision names a descriptor with a fixture test | AC4; AC12; test plan |
| Bob 4: registry typed from the imported catalog arrays | Component structure; registry; AC1 |
| Bob 4: no `none` at handoff; decision counts pinned | Registry; AC1; inventory counts |
| Bob 4: shown means rendered | Patient record card; AC12 |

Other R2 changes: the detail response gains no family id (decision 5); the build merges, never rebases (decision 14); a capped chart key reads "too long" rather than "Not recorded" (decision 6); notices and pointers carry an enum, not server text (data shape).

## Code R1 fold-ins

Code review R1 on the implementation pull request at `3832556b`: Blackhat YES, Flo approved with nits, Bob changes requested. Each item below is addressed in one commit per item group.

| Item | Change | Commit |
| --- | --- | --- |
| Bob 1 (blocking): partial families recorded as full reads | A family decision carries `coverage`; a partial one names its open question. 15, 16 and 129 to 132 are partial pending Q-F5. Pinned inventory: 3 existing surfaces, 6 families partial pending Q-F5, 50 not displayed. Whether partial counts as §3.1 use stays Flo's call. | `9d3dfe35` |
| Bob 2: integration test for the key-restricted chart select | MySQL integration test: identity keys, the four extra keys, both key casings, JSON null, missing path, object for text, omitted key, text-or-object driver return, refused chart. Fails if the select reads the whole payload. | `f009d90a` |
| Flo 3: official sided names | 3, 4, 15, 16, 129 and 131 from the public HIMSA Constant Definitions table, in sentence case; §4.1 lists admittance as 15 left ear, 16 right ear; `pnpm updocs`. | `f5f2b791` |
| Flo 4: admittance outline label | The three admittance roots read Admittance. | `f5f2b791` |
| Flo 5: §3.4 wording | "instrument type, side". | `f5f2b791` |
| Bob 6: heading versus view title | Decision 12 records that the heading passes the Noah description and the view title passes none. | `bb75183a` |
| Bob 7: double decode | One decode and parse per readable read, pinned by a spy test. | `bb75183a` |
| Bob 8: a fixture per family | Fixtures typed by the family id list; a loop renders each for every registry code of its family. | `bb75183a` |
| Bob 9: record card dates | The card test asserts the formatted date of birth and timestamp. | `bb75183a` |
| Flo code R2: remaining official sided names | Added `, left ear` / `, right ear` to remaining official sided data-type labels (`5`–`14`, `17`–`30`, `125`, `126`, `136`, `261`, `262`); kept `259`, `264`–`267`, and `300`–`302` unchanged. | `7cb74158` |
| AC 18 (card v3.2): record structure labels, §4.2, unmapped hint, collapse | Added the 8 reviewed tree labels, normalized all labels to sentence case, documented them in `docs/noah-clinical-measures.md` §4.2 (+ `pnpm updocs`), replaced "Unknown" with muted recorded name + "not labeled yet" hint, and collapsed repeated parent/child labels. | `34a03024` |

## Code R3 fold-ins

Code review R3 on PR 176 at `34a03024`: Flo R3 Approved with nits, Blackhat R3 OK with fold-ins, Bob R3 Changes requested. Each group below lands as its own commit.

| Item | Change | Commit |
| --- | --- | --- |
| 1. Blocking (Bob, Blackhat, Flo BH214C-1): documents-trail JSON files | Removed QVR-173 working outputs (`infra/ops/documents-trail/{baseline,live,narrowed}.json`) and added narrow `.gitignore` entries for those three paths only. | `4e4d2952` |
| 2. Should fix (Bob): label collapse in shared forest + depth bug | Moved same-label parent/child collapse out of `buildPublicNode` into the outline/expand projection (`projectForOutline`), recomputed projected `depth` and `path` so collapsed descendants reach `MAX_DEPTH` without cutting off early, and added a family-view parity test with and without a collapsible pair. | `e1d6e657` |
| 3. Should fix (Bob; Blackhat lane): fail-closed repeated-element test | Dropped object elements whose children are all hidden and added a repeated-element test covering a hidden identity item (absent), a label-only `Encrypted` item (no body/length/prefix), and cursor expansion into the third public item. | `65ae669b` |
| 4. Label provenance test (Bob, R2 carry-over) | Replaced the substring check with an exact bidirectional parse of `docs/noah-clinical-measures.md` §4.2 against `NOAH_RECORD_TREE_LABELS` plus a sentence-case assertion with an explicit acronym allowlist (`UCL`, `MCL`, `NOAH`). | `70c88a76` |
| 5. Plan file updates (Bob) | Added R1 rows for Flo code R2 and AC 18, added the decision 14 / AC 17 merge exception for `noahEsActionDisplay.ts`, `noahRecordTree.ts`, and `noahRecordTreeLabels.ts`, and added this Code R3 fold-ins table. | This commit |
| 6. Nits (Bob, carried over from R2) | Returned `{ action, forest }` directly from `displayAction`, fixed the QVR-214 comment in `integrationShardDurations.ts`, replaced the query-builder prototype spy with `NoahClinicalReviewService.queryPatientChartRow`, and tested DOB formatting across UTC-negative, UTC, and UTC-positive zones. | `32b68010` |
