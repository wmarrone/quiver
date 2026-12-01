# Questionnaire Platform — Technical Reference

> Last reviewed against code: 2026-06-28
>
> Audience: business analysts, product owners, engineers, and compliance reviewers who need a faithful description of the questionnaire core platform (FEAT-26).
>
> Related: [Guest Workflow Platform — Operator Constants](guest-workflow-platform.md), [INFRA-40 Requirements](../Quiver%20Platform%20Dev%20-%20Requirements/INFRA-40/INFRA-40%20Requirements.md), [FEAT-26 Quiver-Questionnaires](../Quiver%20Platform%20Dev%20-%20Requirements/FEAT-26/Quiver-Questionnaires.md)

This document describes the **questionnaire catalog, schema, versioning, scoring, response storage, and generic renderer** as implemented in the Quiver monorepo. If the code disagrees with the prose, the code wins.

---

## Table of contents

1. [Overview](#1-overview)
2. [Core concepts](#2-core-concepts)
3. [Question types & validation](#3-question-types--validation)
4. [Conditional display](#4-conditional-display)
5. [Versioning & lifecycle](#5-versioning--lifecycle)
6. [Scoring](#6-scoring)
7. [Responses & test mode](#7-responses--test-mode)
8. [API surfaces](#8-api-surfaces)
9. [Renderer contract](#9-renderer-contract)
10. [Security & compliance](#10-security--compliance)
11. [Relationship to guest workflows (INFRA-40)](#11-relationship-to-guest-workflows-infra-40)

---

## 1. Overview

The questionnaire platform provides **one schema standard** for defining questions and answers, independent of delivery surface. It is consumed by:

- **Platform catalog / QA** (`apps/web` admin — platform operators only in v1)
- **Guest delivery** via INFRA-40 (`/guest/*`) and delivery apps **Arrow Care** (`apps/care`) and **Arrow Apex** (`apps/apex`)
- Future clinical/operator surfaces (out of first slice)

**Access control:** Platform operators only (`requireOperator()` on catalog routes). Questionnaire core is **not feature-flagged** — it is core platform infrastructure (like auth). Future product features that consume questionnaires may carry their own feature flags.

**Proof questionnaire:** `test-all-types` — exercises the launch question types, conditional logic, and declarative scoring.

---

## 2. Core concepts

| Concept                   | Description                                                                      | Storage                                       |
| ------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| **Questionnaire**         | Catalog entry with stable `slug`, title, PHI classification (`is_phi`), metadata | `workflow_definition` row(s)                  |
| **Questionnaire version** | Immutable published snapshot of schema + scoring                                 | `workflow_definition.version` + `schema` JSON |
| **Question**              | Typed field with id, prompt, validation, section, order                          | Inside `schema.questions[]`                   |
| **Section**               | Grouping for pagination / multi-step UX                                          | `schema.sections[]`                           |
| **Scoring definition**    | Named algorithm (declarative config or pluggable module)                         | `schema.scoring[]`                            |
| **Attribution**           | Optional copyright/licensing notice (short + optional full text)                 | `schema.attribution`                          |
| **Response**              | Answers + derived scores, pinned to definition version                           | `workflow_response` via assignment item       |
| **Assignment item**       | Pins `definition_version` at assign time                                         | `workflow_assignment_item`                    |

Definitions and responses reuse INFRA-40 **workflow** tables — FEAT-26 replaces the placeholder schema `{ version, fields: [] }` with the real **QuestionnaireSchema** (Zod-validated in `@quiver/types`).

---

## 3. Question types & validation

Launch types (FR-2):

| Type            | Answer shape         | Key constraints                                                                                                   |
| --------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `single_select` | string (option code) | `options[]` with stable `code`                                                                                    |
| `multi_select`  | string[]             | min/max selections                                                                                                |
| `free_text`     | string               | optional `maxLength`, `multiline`                                                                                 |
| `numeric`       | number               | min, max, step, `integerOnly`                                                                                     |
| `scale`         | integer              | min, max, step, optional endpoint labels or one label per point                                                   |
| `date`          | `YYYY-MM-DD`         | optional minDate, maxDate                                                                                         |
| `boolean`       | boolean              | customizable true/false labels                                                                                    |
| `composite`     | flat `qid.sub` keys  | two to twenty sub-fields; a sub-field cannot itself be a composite                                                |
| `scale_grid`    | integer at `qid.row` | 1–40 rows, each named to a `scaleDefinitions` entry                                                               |
| `row_grid`      | `qid.row.col`        | 1–40 rows and 1–8 shared scalar columns                                                                           |
| `consent`       | `agree` or `decline` | Points at a consent document key. The served version is pinned when the response opens.                           |
| `signature`     | `{ accepted: true }` | Typed name and proxy stay on the attestation. The name is prefilled from an earlier text answer in the same form. |

A composite groups typed sub-fields under one prompt. Each sub-field id is one segment of at most 64 characters, and the stored answer key is `qid.sub`. There is no value at `qid`. A single-select or multi-select option may set `allowOther`. At most one option on a select does. The select answer stays the author's option code, and the specify text is stored at `qid.other`. Inside a composite, a select sub-field cannot set `allowOther`. The same "please specify" behavior is a free-text sibling shown when that select sub-field equals the author's other code.

A questionnaire may name up to 20 `scaleDefinitions`. Each definition has an id, integer `min` and `max` with `max` greater than `min`, a positive integer `step`, and a label for every point. A plain `scale` may set those same `pointLabels`. With labels, the control is one radio per point. Without labels, it stays a slider.

A `scale_grid` stores one integer at `qid.row`. There is no value at `qid`. Each row names a scale definition, so rows in one grid may use different label sets. A grid's `required` defaults to true. On a scale grid that makes every visible row required, even when the row sets `required` to false. Those rows are optional only when the grid itself sets `required` to false. A score term for a scale grid uses `qid.row`. A `row_grid` stores values at `qid.row.col` only, and a score term uses that cell path because there is no value at `qid.row`. Its columns are the seven scalar types, not a composite, and a column cannot set `allowOther`. One column is allowed. A column rule is written as `qid.col`, naming an earlier column in that grid. The runner shows one row at a time on every device, including phone and iPad, with the point labels in a column and no horizontal scroll. Either grid may set `skip`. Skip stays off unless `enabled` is true, and then the prompt is required. When the person checks it, the answer is the boolean at `qid.skip`, the row keys are omitted, and a required grid is waived. Staff see the skip prompt and that value.

Validation runs on **submit** (guest and test paths). Draft saves are lenient. Required questions that are **hidden** by conditional logic are not validated. **Hidden answers are omitted** on submit because one walk judges each rule against the answers already accepted as visible. An answer key that is not an addressable path is rejected with one error, `Unknown answer key`, plus a count. The message does not include the key or the value. A multi-select rejects a repeated option code. Free text with no `maxLength`, including specify text, is limited to 4,000 characters. The JSON body cap is 100kb. A guest validation failure leaves the submitted raw body on the in-progress row. The first questionnaire CSV export runs each answer cell through `questionnaireCsvCell` after NFKC normalization. The on-screen answer is the text the person typed.

Each launch type is one module in the item-type registry: its definition, answer check, required-empty check, and staff display text. The generic runner looks up a control from that same type. The staff response view uses the registry display text when the question is on the loaded schema, and a generic formatter when the answer key is not.

Schema source: [`packages/types/src/schemas/questionnaires.ts`](../packages/types/src/schemas/questionnaires.ts)

---

## 4. Conditional display

There is one schema, `schemaVersion` 1. Answers are addressed by dot paths (`qid`, `qid.sub`, `qid.row`, `qid.row.col`). The launch types each address their question id. A composite addresses each sub-field as `qid.sub`. A scale grid addresses each row as `qid.row`. A row grid addresses each cell as `qid.row.col`. A top-level select with `allowOther` also addresses `qid.other`.

A sub-field `showIf` uses the same rule and stores an absolute path. That path is rebased onto the row prefix when the composite validator runs for a later grid. A question-level rule on a composite or a grid cannot target that question's own stored paths. A row-grid column rule names `qid.col` and is checked against earlier columns in that grid. A hidden column is dropped. A hidden row contributes no keys, and a later row that reads it stays hidden.

`showIf` rules name a `path` and may only reference an earlier path:

- `equals` — a single-select answer is that value (`===`). On a multi-select, the option code is in the array.
- `not_equals` — a single-select answer is not that value. On a multi-select, the option code is absent.
- `in` — the prior answer matches one of the listed values (array overlap for a multi-select)
- `answered` — the prior path has a non-empty answer

Score terms use `path`. Subscales use `termPaths`. A valid document with no questions shows "This questionnaire has no questions yet (placeholder or empty definition)." A raw `{ version, fields }` blob, an unknown `schemaVersion`, or any other parse failure shows "This form needs an update — please refresh" and does not show the empty-shell sentence. Publishing a newer definition version leaves an open assignment item pinned to the version it was opened on.

---

## 5. Versioning & lifecycle

```
draft → published → retired (deprecated)
```

- **Published versions are immutable.** Changes require a new draft → publish cycle (new `version` number).
- **Draft versions** are operator-only: platform users can exercise them via the admin test runner and guest test links (responses flagged `is_test` and segregated). Drafts are **not** listed in the clinic definition picker and **cannot** be attached to real patient workflow packets.
- **Retired versions remain readable** in the catalog for historical reference; they cannot be assigned to new packets or exercised in test mode.
- **Responses are pinned** to the `definition_version` on the assignment item. Re-publishing or retiring a questionnaire never alters prior responses or scores.
- **Responses are immutable after submit.**

Catalog admin API (platform operators): `GET/POST /api/questionnaires`, publish, deprecate.

---

## 6. Scoring

Hybrid model (FR-7):

1. **Declarative (default):** weighted sums, subscale rollups, cutoff banding — config in `schema.scoring[]`, SME-tunable without deploy.
   - **Select/multi-select terms** require `optionWeights` mapping option codes to numeric weights (supports negative values).
   - **Multi-select** scores sum the weights of all selected option codes.
   - **Cutoff bands** use inclusive `[min, max]` bounds; overlapping ranges are rejected at schema validation time.
2. **Pluggable modules:** complex instruments reference `moduleName` + `moduleVersion`; registered in API via `registerScorerModule()`.

On submit, the platform computes each named score and stores:

- `workflow_response.scores` — labeled values (+ optional band, subscales)
- `workflow_response.scoring_provenance` — `{ kind, algorithmName/configHash }` or `{ kind, moduleName, moduleVersion }` for audit/reproducibility

Implementation: [`apps/api/src/services/questionnaires/scoring.ts`](../apps/api/src/services/questionnaires/scoring.ts)

---

## 7. Responses & test mode

| Flag            | Column                        | Meaning                                           |
| --------------- | ----------------------------- | ------------------------------------------------- |
| Test assignment | `workflow_assignment.is_test` | Whole packet is synthetic QA                      |
| Test response   | `workflow_response.is_test`   | Response excluded from default real-data listings |

**Test paths** (platform operators only via `requireOperator()`):

- **Admin test runner** — `POST /api/questionnaires/:slug/:version/test-response` (inline in `apps/web`, no guest session). Works for **draft** and **published** definitions; retired definitions are rejected.
- **Guest test assignment** — `POST /api/questionnaires/test-assignment` with optional `surface: 'care' | 'apex'` → magic link routed to the chosen delivery app. Same draft/published eligibility as the test runner.

Real workflow assignments (`POST /api/workflows/assignments`) require **published** definitions only.

Each assignment stores **`delivery_app`** (`care` | `apex`) determining which guest origin receives magic links — independent of whether a patient subject is attached.

Test responses use the same validation and scoring as production responses. Guest test assignments (`is_test`) are auto-verified on claim so platform operators can open PHI questionnaires (e.g. DHI) without running the production identity-verification flow.

---

## 8. API surfaces

### Platform catalog (operators only)

| Method | Path                                               | Purpose                                                                        |
| ------ | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| GET    | `/api/questionnaires`                              | List all versions                                                              |
| GET    | `/api/questionnaires/:slug/:version`               | Detail + schema                                                                |
| POST   | `/api/questionnaires`                              | Create draft                                                                   |
| POST   | `/api/questionnaires/:slug/publish`                | Publish draft                                                                  |
| POST   | `/api/questionnaires/:slug/:version/deprecate`     | Retire version                                                                 |
| GET    | `/api/questionnaires/:slug/responses`              | List responses across all versions (`?orgSlug=` required; `?includeTest=true`) |
| GET    | `/api/questionnaires/responses/:id`                | Response detail (answers + scores); `?orgSlug=` required                       |
| DELETE | `/api/questionnaires/responses/:id`                | Delete a test response; `?orgSlug=` required                                   |
| POST   | `/api/questionnaires/:slug/:version/test-response` | Submit test response                                                           |
| POST   | `/api/questionnaires/test-assignment`              | Create guest test packet + token (`surface` optional)                          |

### Guest delivery (INFRA-40, unchanged routes)

Guest apps load `definition.schema` from `GET /guest/items/:itemId` and save/submit via existing endpoints. Submit validates answers, optionally accepts `answers` in the submit body (atomic save+submit), and stores scores.

---

## 9. Renderer contract

Generic renderer: **`QuestionnaireRunner`** in `@quiver/core-ui/components/questionnaire`.

Contract (`QuestionnaireRunnerProps`):

- **Inputs:** `schema`, `answers`, optional `title`, `mode` (`fill` | `test` | `preview`)
- **Callbacks:** `onChange`, optional `onSave`, `onSubmit`
- **Behavior:** section pagination, conditional visibility, client-side pre-validation before submit
- **Attribution:** when `schema.attribution` is set, **`QuestionnaireAttribution`** renders a persistent footer on every section (and on welcome/empty states in custom renderers). `shortText` is always visible; `fullText` opens in a dialog via **Full attribution & licensing**. Custom renderers should compose the same component.

Optional `schema.attribution` shape:

```typescript
{
  shortText: string       // max 500 chars — shown in footer
  fullText?: string       // max 8000 chars — dialog body
  modalTitle?: string     // defaults to "Attribution & licensing"
}
```

Licensed clinical instruments (THI, DHI, SWEMWBS, COSI, Mini-Cog, etc.) populate this at content-authoring time once compliance clears them. The `test-all-types` fixture includes sample attribution for QA.

### Launch drill-down questionnaires (FEAT-26)

Three Care Report drill-down instruments are seeded as **draft + PHI** via migration `1745645100035-LaunchDrillDownQuestionnaires.ts`:

| Slug       | Fixture                                               | Renderer                      | Publish gate                                                                                  |
| ---------- | ----------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------- |
| `thi`      | `packages/types/src/fixtures/thiQuestionnaire.ts`     | Generic `QuestionnaireRunner` | Starkey / Newman et al. licensing clearance                                                   |
| `dhi`      | `packages/types/src/fixtures/dhiQuestionnaire.ts`     | Generic `QuestionnaireRunner` | Jacobson & Newman (1990) licensing clearance                                                  |
| `mini-cog` | `packages/types/src/fixtures/miniCogQuestionnaire.ts` | Custom `MiniCogRenderer`      | Borson commercial SaaS embedding permission; SME to confirm positive-screen cutoff (≤2 vs ≤3) |

**Do not publish** these catalog versions to production until compliance confirms licensing. While draft, platform operators can test rendering, validation, and scoring via the admin test runner and guest test assignments (`is_test` segregated); publish is required before real patient workflow assignment.

Custom screens may replace or wrap the runner while using the same schema and API — the schema/storage layer is presentation-agnostic (FR-9/FR-10).

---

## 10. Security & compliance

- **PHI classification** is declared per questionnaire on `workflow_definition.is_phi`. Derived scores inherit input classification.
- **Definitions are not PHI**; responses may be PHI.
- **Platform catalog access** is restricted to platform operators (`requireOperator()`).
- **PHI response reads** require `canAccessPhi` on the staff principal. A staff read of an `is_phi` response without that grant is rejected with `/problems/phi-restricted-context` and does not return answers or scores.
- **Audit actions:** definition lifecycle, test response save/delete, response scored — see `workflowAuditActions.ts` (`QUESTIONNAIRE_*` actions).
- **Immutability + version pinning** provide traceability for HITRUST evidence.
- **Attribution/licensing** for standardized instruments is declared in `schema.attribution` and displayed to respondents via the shared footer component; licensing clearance remains a pre-publish compliance gate.
- A `consent` item stores the decision against the published version that was shown. The version row keeps the normalized text, the document key, and the consent type. Consent documents are authored and published directly by organization admins (for their own org) or platform operators (platform or org scope); consent copy download and withdrawal require `guest-workflow-access` and PHI access. Acknowledgment types (`npp_receipt`, `marketing`, `photo_video`, `informational`) can be a checkbox. Signature types (`treatment`, `financial_agreement`, `roi_hipaa`, `assignment_of_benefits`) are placed through a `signature` item on a PHI questionnaire. A consent item still cannot point at them. The respondent downloads a plain-text copy in the session. The copy is never emailed. The database account `quiver_consent_purge` must never exist in a deployed environment. Creating it is a security event. The release migration task refuses to run when that account or an anonymous MySQL account is present.
- A `signature` item records a typed name and an unchecked attestation checkbox atomically when the guest submits the form (`POST /guest/items/:itemId/submit`). The name starts from an earlier answer in the same form. Proxy name, relationship, and authority text are stored only on the append-only `questionnaire_attestation` row. Restricted documents (`roi_hipaa`, `financial_agreement`) signed by a caregiver without legal authority are omitted from `consent_versions`, recorded in `excluded_document_keys`, and shown to staff as "Obtain at visit". When a linked patient has a known date of birth under 18 (UTC today), a parent or legal guardian proxy is required; an unlinked or null date of birth does not block adult self-signing. Staff response detail shows a read-only signature view (including an `Unverified` badge when `verificationMethod` is `none` or `unverified`) when the caller has PHI access.

---

## 11. Relationship to guest workflows (INFRA-40)

```mermaid
flowchart LR
  subgraph feat26 [FEAT-26 Questionnaire Core]
    Schema[QuestionnaireSchema]
    Score[Validation + Scoring]
    Render[QuestionnaireRunner]
  end
  subgraph infra40 [INFRA-40 Guest Platform]
    Assign[workflow_assignment]
    Grant[workflow_access_grant]
    GuestAPI["/guest/*"]
  end
  Schema --> Assign
  GuestAPI --> Score
  Render --> GuestAPI
  Assign --> Grant
```

INFRA-40 owns **assignment, grants, guest sessions, verification, and audit**. FEAT-26 owns **what the form is** (schema), **how answers are validated/scored**, and **how any surface renders it**.

`stub-consulting` and `stub-patient-intake` are stored as that schema with one section and no questions. A guest consulting submit succeeds only when the body has no unknown answer keys. Any unknown key is rejected. The staff Workflows default remains `stub-consulting`. The staff assignment picker excludes `stub-patient-intake` (both from the definitions list and from stub fallbacks) while Suno is the sole v1 intake capture path; the database row and assignable guest tests remain untouched. The release note for this change says that old intake stub answer keys are rejected and that consulting submits carrying stray answer keys are now rejected.

### Render-only (`is_assignable = false`) definitions

A `workflow_definition` row carries `is_assignable` (`tinyint(1) NOT NULL DEFAULT 1`). Definitions marked `is_assignable = 0` — and reserved render-only slugs such as `arrow-patient-intake` — act strictly as version-pinned read-only render templates for imported clinical forms (for example, Suno patient intake snapshots).

- **Server-side enforcement (all paths):** staff assignment creation, item addition, grant issuance, kiosk handoff, operator test-assignment / test-response routes, and guest packet / item / draft-save / submit routes all reject non-assignable definitions with `409 Conflict` (and `/guest/claim` returns the standard opaque `400` link-invalid response without incrementing grant uses). Assignment creation validates every item definition before writing any `workflow_assignment` or `workflow_assignment_item` row.
- **Version inheritance:** creating a new draft version of a reserved render-only slug or of any slug whose latest version has `is_assignable = false` automatically preserves `is_assignable = false`, so publishing v2+ never re-opens guest or kiosk assignment.
- **Admin UI:** non-assignable definitions display a **Render-only (not assignable)** badge and hide the guest test link and test runner controls.
- **Separation from Care consent/response tables:** imported intake snapshots never write to `workflow_assignment`, `workflow_response`, `workflow_access_grant`, or `consent_decision`. Section V consents stay imported Suno records badged **Imported from Suno** in the read-only staff view.

---

## Key files

| Area                           | Path                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| Zod schema + answer validation | `packages/types/src/schemas/questionnaires.ts`                                                      |
| Intake contract & concepts     | `packages/types/src/intake/`                                                                        |
| Item-type registry             | `packages/types/src/schemas/questionnaires/itemTypes/`                                              |
| Question control map           | `packages/core-ui/src/components/questionnaire/questionControls.tsx`                                |
| All-types fixture              | `packages/types/src/fixtures/testAllTypesQuestionnaire.ts`                                          |
| THI / DHI / Mini-Cog fixtures  | `packages/types/src/fixtures/thiQuestionnaire.ts`, `dhiQuestionnaire.ts`, `miniCogQuestionnaire.ts` |
| Mini-Cog custom renderer       | `packages/core-ui/src/components/questionnaire/custom/miniCog/`                                     |
| Scoring service                | `apps/api/src/services/questionnaires/`                                                             |
| Non-assignable guard           | `apps/api/src/services/workflows/assignableDefinitionGuard.ts`                                      |
| Catalog API                    | `apps/api/src/routes/questionnaires.ts`                                                             |
| Generic renderer               | `packages/core-ui/src/components/questionnaire/`                                                    |
| Attribution footer component   | `packages/core-ui/src/components/questionnaire/QuestionnaireAttribution.tsx`                        |
| Shared staff answer walk       | `apps/web/src/lib/questionnaires/staffAnswerRows.ts`                                                |
| Staff picker filter            | `apps/web/src/lib/workflows/staffPickerDefinitions.ts`                                              |
| Admin UI                       | `apps/web/src/routes/admin/questionnaires/`                                                         |
| Arrow Care / Apex              | `apps/care`, `apps/apex`                                                                            |
| Migration + seed               | `apps/api/src/migrations/1745645100033-QuestionnaireCoreAndTestQuestionnaire.ts`                    |
| Launch drill-down seed         | `apps/api/src/migrations/1745645100035-LaunchDrillDownQuestionnaires.ts`                            |
| Non-assignable column          | `apps/api/src/migrations/1745645100145-WorkflowDefinitionAssignable.ts`                             |
