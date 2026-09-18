---
name: FEAT-53 Increment-001 Marketing Support Lists
overview: "Plan-only. Increment-001 builds config-driven marketing support lists (cohorts) for lists A (45-day post-fit) and B (completed appointment review): structured criteria, live match preview, shared column/token model, CSV download, and partner webhook. Flag marketing.support_lists default off. Apps api + web only. OTP and auto-watch stay later. Bob B1–B7 folded 2026-09-18. No application code in this PR — waiting for Blackhat review and Bob re-ack."
todos:
  - id: slice-0-flag
    content: "Catalog key marketing.support_lists (PHI, default off), nav section, deny-when-absent grants, empty API/UI mounts so flag-off means no UI / no export / no outbound POST. Docs stubs + persona planned row. No CDR field invention."
    status: pending
  - id: slice-1-matcher
    content: "Closed criteria JSON + Zod in @quiver/types. Split: loadCandidateGraphs (DB) vs pure evaluateMatch(graph, criteria, evaluationAt). Slice-1 unit tests call evaluateMatch only — no DB. Zod rejects unknown predicate/event; exhaustive switch default fails (R3.6). Constrained fit-signal OR for List A. Stream dedupe as list flag."
    status: pending
  - id: slice-2-preview-crud
    content: "List/run/membership tables + CRUD. Membership unique on (list_id, patient_id, trigger_key). Live match preview (count + sample) is read-only and does not write hits. Preview and run both call evaluateMatch. requireFeature + requirePhiAccess. Audit define/preview. Org scope via effectiveOrgId only."
    status: pending
  - id: slice-3-run-csv
    content: "Run now upserts hits (stream dedupe). Membership ledger + manual activate. Column picker API + server-built CSV from selected columns. Audit run/download/activate. Ships even if slice 4 is held. No webhook send."
    status: pending
  - id: slice-4-webhook
    content: "Allowlisted destination + template tokens from the same column picker. Hydrate + send (default one POST per match). Activate only on success. HMAC/auth/retries per Blackhat. Isolated slice — may be held; then slice 5 ships without send/destination UI."
    status: pending
  - id: slice-5-web
    content: "apps/web only — index + editor tabs. If slice 4 is held: no send/destination/template UI; column picker + CSV still ship. RequireFeatureLayout + RequirePhiAccess. api-client methods the UI imports. Loading/empty/error. Marketing query keys cleared via existing resetAllQueries on org switch/logout — do not hand-roll a third reset."
    status: pending
isProject: false
---

# FEAT-53 Increment-001 — implementation plan (plan-only)

**This PR is plan-only.** No application feature code, no production-enable migration, no unflag. **Crazy Uncle Bob** reviewed @ `6cb44826` as **changes-needed**. B1–B7 are folded below. Still waiting for **Blackhat** (security) review and **Bob re-ack** before any of the slices above are built.

### Bob send-backs folded (2026-09-18)

| ID | Ask | Where in this plan |
| -- | --- | ------------------ |
| **B1** | Split `loadCandidateGraphs` (DB) vs pure `evaluateMatch(graph, criteria, evaluationAt)`. Preview and run both call `evaluateMatch`. Slice-1 unit tests exercise `evaluateMatch` without DB. | §3.6, §5, §7.1, §13.1 |
| **B2** | Promote “one matcher for preview and run” to a numbered invariant. | §10 invariant 16 |
| **B3** | Slice-1 Done-when: Zod rejects unknown predicate/event; exhaustive switch default fails (R3.6). | §3.6 Done-when, §13.1 |
| **B4** | Name MySQL uniqueness strategy for nullable triggering visit/device (`trigger_key`). Do not leave to implementer inventiveness. | §3.2 |
| **B5** | If slice 4 is held: slice 5 ships **without** send/destination UI; CSV/columns still ship with slice 3. | §1, §7.3, §9 |
| **B6** | “Five sequential PRs” → **six** (slices 0–5). | §1 |
| **B7** | Web Done-when: marketing query keys cleared on org switch/logout via existing `resetAllQueries` — do not hand-roll a third reset. | §9, §13.7 |

**Work item:** Marketing Automation Support Lists ([FEAT-53 Requirements](../../../quiver-pm/FEAT-53/FEAT-53%20Requirements.md), [Increment-001](../../../quiver-pm/FEAT-53/FEAT-53%20Increment-001.md)).
**Apps:** `api` + `web`. Not `care`. Not `apex`.
**Flag:** `marketing.support_lists` — default **off**.
**PHI:** Yes. Preview sample, membership, CSV, and webhook payloads are PHI.
**Subject to:** [AGENTS.md](../../AGENTS.md), [engineering-standards.md](../../docs/dev/engineering-standards.md), [identity-and-auth-architecture.md](../../docs/identity-and-auth-architecture.md), [ADR-0004](../../docs/adr/0004-feature-catalog-authorization.md), [ADR-0005](../../docs/adr/0005-application-field-encryption.md).

## Locked product (do not reopen)

- Config criteria builder, **not** SQL.
- Stream dedupe; relative event + delay; not returned; no future appointment within N months; age / pediatric.
- Private pay and warranty / demo / loaner filters are **dropped**.
- Increment-001 = CSV + webhook + match preview + column/token model.
- **Out:** OTP web CSV (002), timed / event auto-watch (003), ESP sends, general OR-group UI.

## Sources scouted

- Product: FEAT-53 Requirements, Increment-001, STATUS, Mark sketch `examples-list-criteria-2026-09-18.png` (lists A and B).
- CDR / Suno: `docs/suno-cdr-patient-sync.md`, `docs/clinical-data-repository-architecture.md`, `docs/suno-file-feed-architecture.md`.
- Code: `CdrPatient`, `CdrVisit`, `CdrAppointmentType`, `CdrPatientDevice`, `CdrLineItem`, `CdrInvoice`; `QUIVER_APPOINTMENT_TYPES`; `APPOINTMENT_STATUSES`; `PRODUCT_TYPES`; `PHI_FEATURE_KEYS`; `cdr.ts` guards; Clinical Review UI; Sage export allowlist (outbound **S3**, not HTTP); `EncryptedFieldService` purposes; `isCustomerClinicalPath` / practice gate.

There is **no** existing marketing-list, cohort-export, or staff-initiated outbound HTTP webhook. Sage publish is S3 to a named partner prefix. VCP `rpt_org_monthly_cohort_*` is a financial metric cache — do not reuse those tables.

---

## 1. Slice boundaries (Increment-001 only)

Build as **six** sequential PRs after this plan is approved (slices **0–5**). Each slice must be shippable behind the flag. Do not start slice N+1 until N’s done bar items that it owns are true.

| Slice | Ships | Must not |
| ----- | ----- | -------- |
| **0 — Flag + empty mounts** | Catalog key, PHI listing, nav section, grant posture (off), deny tests, persona **(planned)** row, architecture/operations stubs | Matcher, tables, UI screens, any PHI payload |
| **1 — Criteria + matcher** | Closed JSON + Zod; `loadCandidateGraphs` vs pure `evaluateMatch`; A/B fixtures on `evaluateMatch` **without DB**; Zod unknown-reject; exhaustive switch default fails | HTTP write, CSV, webhook, invented columns, DB-backed slice-1 unit tests |
| **2 — CRUD + live preview** | List entity CRUD; `trigger_key` unique; preview count + sample via `evaluateMatch`; audit define/preview; `requireFeature` + `requirePhiAccess` | Membership writes, CSV, webhook |
| **3 — Run + ledger + CSV** | Run confirm → upsert hits; membership + manual activate; **column picker API + server CSV**; audit run/download/activate | Outbound HTTP; webhook destination CRUD |
| **4 — Webhook** | Destination allowlist, template hydrate, send, activate-on-success, payload preview; ADR for egress | OTP, retries-as-a-queue, auto-watch |
| **5 — Web** | `/marketing/lists` in `apps/web` only; api-client methods the UI imports; loading/empty/error; column picker + CSV UI from slice 3 | Care/Apex; OTP UI; watch toggles; **if slice 4 is held: no send, destination, or template UI** |

**Slice 4 is isolated on purpose.** Blackhat can accept slices 0–3 and 5 and hold egress. If 4 is held, slice 5 still ships the list editor, preview, column picker, run, membership, and CSV download — it does **not** mount send/destination/template controls or import webhook client methods.

**Later increments (do not build):** OTP web CSV; cron / appointment listeners; OR-group UI; private-pay / warranty filters.

**Migration numbers:** HEAD on this branch is `1745645100097`. A parallel VCP plan already talks about `…0098`. Implementers take the **next unused** number at build time. Do not hard-code 0098 here.

---

## 2. What exists today (do not invent)

### 2.1 Patient (`cdr_patient`)

Usable for criteria or columns: `slug`, name parts, `date_of_birth`, `email`, `phone` / `secondary_phone` + types, address parts, `preferred_clinic_ehr_id`, `preferred_provider_ehr_id`, `preferred_communication_method`, `do_not_email`, `do_not_message`, referral display names, `crm_segment`, `ehr_id`, `deactivated_at`.

`crm_segment` is a **lifecycle** code (`prospect` / `not_converted` / `ha_user` / `end_of_warranty`) — not a marketing opt-in. `do_not_email` / `do_not_message` are harvested vendor flags; whether they gate hit vs activate is **open** (ledger D1).

### 2.2 Visit (`cdr_visit`) + type (`cdr_appointment_type`)

Usable: `slug`, `scheduled_at` / `scheduled_end_at` / `started_at` / `ended_at` / `visit_anchor_at`, `status` (`APPOINTMENT_STATUSES`, including `completed`), location / provider / type FKs, clinic type `name`, `quiver_appointment_type_key`.

Quiver type catalog is only four keys: `testing`, `fitting`, `test_and_fit`, `other`. There is **no** `haf` key and **no** `pediatric` key. Pediatric in v1 is **age from `date_of_birth`** unless Mark later adds a mapping key (ledger D3). “HAF completed” cannot be a first-class event until mapping or a documented name convention exists (ledger D2).

### 2.3 Device / sale (fit + not-returned candidates)

- `cdr_patient_device`: `type_code` (`HAID` = hearing aid), `observed_at`, `has_sale`, `is_in_use`, `is_active`, `discarded_at`, `deactivated_at` (**API `returned_at` only** — not CSV `Is Active`).
- `cdr_line_item`: `type_code`, `delivered_at`, `returned_at`, `exchanged_at`; invoice → `cdr_invoice.patient_id`.

“Not returned” is **not** a discrete boolean. Candidates (pick in D2, do not invent a column): device `deactivated_at IS NULL`; and/or `is_in_use = true`; and/or linked HA line `returned_at IS NULL`. Warranty / demo / loaner columns are not used — those filters were dropped.

### 2.4 Closest product patterns to copy (not tables)

| Need | Copy |
| ---- | ---- |
| Feature + PHI route | `requireFeature` / `requireAnyFeature` + `requirePhiAccess()` as on `/api/cdr/patients` ([`apps/api/src/routes/cdr.ts`](../../apps/api/src/routes/cdr.ts)). No `*OrOperator`. |
| Default-off key | Guest workflow: no `feature_default` enabled=1 rows. Absence = off. Post-freeze, do **not** backfill customer `org_feature_grant` enabled=1. |
| PHI nav hide | Add the key to `PHI_FEATURE_KEYS` so `canAccessPhi=false` sets `visible=false` **and** the API still 403s. |
| Patient table + OFFSET/COUNT | Clinical Review list (`parseOffsetListQuery`, max page 100). |
| Config admin UI | Appointment-type mapping: closed vocabulary, DataTable, TanStack Query keyed on org context. |
| Server file download | `fetchBinaryDownload` in `packages/api-client`. Do not assemble PHI CSV in the browser from preview rows. |
| Public ids | `generateSlug()` (24-char opaque). Never expose numeric PKs. |
| Org-scoped secret | New `EncryptedFieldService` purpose for webhook HMAC (ADR-0005; adding a purpose does not change the key policy). |
| Audit | `req.audit.log` — counts and slugs in `details`, never names / DOB / phones / emails / payloads. |

**Do not copy:** VCP monthly cohort tables; Sage S3 publish as the webhook; `requireOrgType`; guest cookie / `/guest`; Care / Apex.

---

## 3. Data model

All new tables are org-scoped, soft-deletable (`deactivated_at`), slug-addressed. Controllers do not read `X-Org-Context`; services take `principal.effectiveOrgId` (R3.2 / R3.3).

### 3.1 `marketing_support_list` (cohort)

| Column | Notes |
| ------ | ----- |
| `id`, `slug` (unique), `org_id` | Owner org = effective practice (D4). |
| `name`, `description` | Display only. |
| `status` | `draft` / `active` / `paused`. Run allowed from `active` (and draft if Mark wants dry-run — default: draft may preview, only `active` may run). |
| `stream_dedupe` | Boolean. Default **on** for review/experience-style lists (List B). |
| `criteria_json` | Closed predicate document (Zod). Not SQL. |
| `column_selection_json` | Ordered allowlist keys. Drives CSV headers **and** webhook tokens. |
| `webhook_destination_slug` | Nullable FK. **Slice 4 column** — omit from the slice-2 migration if 4 may be held. |
| `webhook_template` | Text/JSON body with `{{token}}` placeholders from the column picker only. **Slice 4 column.** |
| `plain_english_cache` | Optional derived summary string; recompute on save. |
| `deactivated_at`, timestamps, `created_by_user_id` | Soft-delete. |

### 3.2 `marketing_support_list_membership`

| Column | Notes |
| ------ | ----- |
| `id`, `slug`, `org_id`, `list_id` | |
| `patient_id` | Internal FK; API exposes `patient.slug`. |
| `triggering_visit_id` | Nullable FK to `cdr_visit` when the qualifier is an appointment. |
| `triggering_device_id` | Nullable; only when the qualifier is an HA-fit device row (List A device arm). |
| `trigger_key` | **NOT NULL** `varchar(40)`. Write-time value, not a MySQL generated column. See uniqueness below. |
| `hit_at` | Became eligible at this run. |
| `activated_at` | Handoff happened. **Hit ≠ activated.** |
| `activation_channel` | Closed: `csv_manual` \| `webhook` \| `manual`. No `otp` until 002. |
| `activation_destination_slug` | Partner / channel provenance, no payload. |
| `last_run_id` | |
| `deactivated_at` | Soft-delete only. |

**Uniqueness (locked — B4; do not invent a second scheme)**

MySQL `UNIQUE (a, b, nullable_c, nullable_d)` treats each `NULL` as distinct, so a unique on the two triggering FKs would allow duplicate “no visit / no device” rows. Do **not** use a partial unique index (MySQL has none) and do **not** store `0` in the FK columns (breaks `RESTRICT` / real FKs).

Lock:

- Exactly one triggering arm per row: visit **or** device, never both, never neither. Matcher prefer-visit rule means a dual match writes `triggering_visit_id` only (`triggering_device_id` stays null). Insert with both-null or both-set is a 422 (matcher bug, not a third arm).
- `trigger_key` is `visit:{id}` or `device:{id}` (decimal id, no spaces). Service sets it in the same write as the FKs.
- Unique index: `UNIQUE KEY UQ_mslm_list_patient_trigger (list_id, patient_id, trigger_key)` on **all** rows, including soft-deleted. Re-run **upserts** the existing row (refresh `hit_at` / `last_run_id`; never null `activated_at`). A deactivated membership still occupies the slot so a later run cannot insert a twin.
- Stream dedupe (application, not this unique key): when the list flag is on, skip if any live (`deactivated_at IS NULL`) membership exists for `(list_id, patient_id)` regardless of `trigger_key`.

### 3.3 `marketing_support_list_run`

`slug`, `org_id`, `list_id`, `started_at` / `finished_at`, `actor_user_id`, `evaluation_at` (the clock the matcher used), `match_count`, `new_hit_count`, `status` (`preview` is **not** a run — previews do not insert here), `error_code` (no PHI), `delivery_summary_json` (counts only: csv downloads, webhook attempted/succeeded/failed).

### 3.4 Destination (webhook allowlist)

`marketing_support_list_destination`: `slug`, `org_id` or platform-owned (D6), `label`, `https_url`, `hmac_secret_ciphertext` (`EncryptedFieldService`, purpose `marketing_support_list.webhook_hmac`, subject = destination slug), `deactivated_at`.

URL is not free-form at send time. Operator picks a destination row. Creating a destination is a separate audited write. **HTTPS only**; reject private/link-local/metadata hosts in the service (Blackhat D8).

Do not store partner secrets in `platform_setting` (plaintext). Do not use the central CMK or Secrets Manager per destination (ADR-0005).

### 3.5 Criteria JSON (closed)

Discriminated predicates, **single AND group** in v1, plus one **constrained OR** only for List A’s fit signal:

```ts
// packages/types — shape, not shipped code
type CriteriaDocument = {
  version: 1
  all: Predicate[]
  /** List A only: any one of these event/fit signals. Forbidden for general OR UI. */
  fitSignalAny?: FitSignal[]
}

type Predicate =
  | { type: 'event_delay'; event: EventKey; delayDays: number }
  | { type: 'appointment_status'; status: 'completed' }
  | { type: 'appointment_types'; mode: 'all' | 'include' | 'exclude'; quiverKeys: QuiverAppointmentTypeKey[] }
  | { type: 'age_min'; years: number }
  | { type: 'has_hearing_aid_fit' }
  | { type: 'not_returned' }
  | { type: 'no_future_appointment_within'; months: number }

type EventKey = 'fitting_completed' | 'haf_completed' | 'ha_fit' | 'appointment_completed'
```

`stream_dedupe` is a **list column**, not a predicate. Zod is the only validator (R4.1). Unknown `type` / `event` / column key → 400. No JSON path, no SQL fragment, no free string field names.

`haf_completed` stays in the type union so List A’s vocabulary matches the spec, but the matcher **must not** treat clinic type **name** substring `"HAF"` as a lock. Until D2 is decided it either aliases `fitting_completed` (documented) or is rejected as `not_implemented` (loud — R0.4). Do not silently match on display name.

### 3.6 Matcher split (B1)

Two functions, two layers. Do not put TypeORM on `evaluateMatch`. Do not put predicate logic in the controller or in a second “run-only” copy.

```ts
// apps/api — shape, not shipped code
loadCandidateGraphs(orgId, criteria, evaluationAt): Promise<CandidateGraph[]>
evaluateMatch(graph: CandidateGraph, criteria: CriteriaDocument, evaluationAt: Date): MatchResult
```

| Function | May touch | Must not |
| -------- | --------- | -------- |
| `loadCandidateGraphs` | TypeORM / repositories (`orgId` required). Loads org-scoped patient + visits + devices + live memberships (for stream-dedupe input on the graph). May apply cheap structural filters (active org, not deactivated). | Apply business predicates (delay, age, not-returned, type include/exclude). Those live only in `evaluateMatch`. |
| `evaluateMatch` | The in-memory `CandidateGraph` + criteria + `evaluationAt`. Pure: no `DataSource`, no `getRepository`, no clock `new Date()`. | I/O. If it needs a fact, `loadCandidateGraphs` forgot to put it on the graph. |

**Callers**

- Preview: `graphs = loadCandidateGraphs(...)` then `results = graphs.map(g => evaluateMatch(g, criteria, evaluationAt))` → count + sample. No membership writes.
- Run: same pair, same `evaluationAt`, then upsert hits from `results` that match.

Count is `results.filter(r => r.matched).length`. Do not add a third SQL `COUNT(*)` that re-implements predicates (that is how preview and run diverge).

`CandidateGraph` is a plain type in the API layer (or `@quiver/types` if the fixture shape is shared with tests). Slice-1 fixtures construct it inline.

**Slice-1 Done-when (B1 + B3)**

1. Zod schema rejects unknown `type`, unknown `event`, unknown column key, and extra keys (`strict` / discriminated union). Test: `{ type: 'sql', sql: '…' }` and `{ type: 'event_delay', event: 'yesterday' }` fail parse.
2. `evaluateMatch` switches on `predicate.type` (and `event` where needed) with a `default` that `throws` on `never` / unexpected discriminant (R3.6). A test that widens the union without a case fails at compile or at that default — not by matching everyone.
3. A/B rule tests in §13.1 call **`evaluateMatch` only**. They do not create a `DataSource`, mock TypeORM, or import `loadCandidateGraphs`. `loadCandidateGraphs` is tested in slice 2+ (org scope, over-fetch, no predicate leakage).

---

## 4. Criteria → harvested fields (lists A and B)

Evaluation clock `T` is injected (`evaluationAt`) into **`evaluateMatch`**. Preview and run pass the same clock (invariant 16). Relative delay: precursor event time `E` qualifies iff `E + delayDays <= T` (civil-date vs instant is D7).

### List A — 45-day post-fit

| Spec chip | v1 predicate | Harvested meaning (proposed; D2 must confirm) |
| --------- | ------------ | --------------------------------------------- |
| Fit ≥1 HA **or** HAF/fitting completed | `fitSignalAny`: `has_hearing_aid_fit` **or** `event_delay{fitting_completed,45}` | Fit: live `cdr_patient_device.type_code = 'HAID'` (and not-returned rule). Fitting: `cdr_visit` + type `quiver_appointment_type_key IN ('fitting','test_and_fit')` + `status = 'completed'`. `haf_completed` **not** separately implemented until D2. |
| Delay 45 days | `delayDays: 45` on the event arm; device arm uses `observed_at` or linked line `delivered_at` (D2) | |
| Not returned | `not_returned` | See D2. Do not invent a column. |
| No future appt < 3 months | `no_future_appointment_within{months:3}` | No live `cdr_visit` for that patient with `scheduled_at` in `(T, T + 3 months)` and status not `canceled`. Discarded visits ignored. |
| ~~Private pay~~ / ~~warranty/demo/loaner~~ | **Do not implement** | `payer_channel` and warranty dates exist and must stay unused. |

Triggering row: the qualifying visit, or the qualifying device when only the device arm matches. If both match, prefer the visit (stable, appointment-shaped columns). Record that rule in the matcher.

### List B — completed appointment review

| Spec chip | v1 predicate | Harvested meaning |
| --------- | ------------ | ----------------- |
| Completed appointment | `appointment_status{completed}` + `event_delay{appointment_completed,5}` | `cdr_visit.status = 'completed'`; `E = ended_at ?? visit_anchor_at` (D7). |
| 5-day wait | `delayDays: 5` | |
| All types except pediatric | `appointment_types{mode:'all'}` + `age_min{18}` | Age from `date_of_birth`. No Pediatric quiver key today. Optional later: `exclude` once a pediatric mapping key exists (D3). |
| Stream dedupe | list `stream_dedupe = true` | Skip patient with any live membership on this list. Consultation already hit → later HAF in this stream is skipped. |

Plain-English summary is derived from the document (required on the editor). Example A: “Patients with a completed fitting (or a hearing-aid fit on file), wait 45 days, not returned, no visit in the next 3 months.” Example B: “Patients with a completed appointment, wait 5 days, age 18 or older; do not pull the same patient twice in this list.”

---

## 5. Live match preview

- Endpoint: `POST /api/marketing/support-lists/preview` (unsaved draft) and `POST /api/marketing/support-lists/:slug/preview` (saved). Body = current criteria + stream-dedupe flag. **No membership writes. No run row.**
- Response: `{ count, sample[], evaluationAt, stale? }` — sample is a small bounded page (default 10, max 25) of patient identity + triggering appointment/device summary. Same PHI redaction rules as Clinical Review list items.
- Debounce is a **UI** concern (300–500 ms) plus a manual Refresh. Server is stateless per request.
- Cost (R0): one `loadCandidateGraphs` for the candidate set; **every** include/exclude decision is `evaluateMatch` (invariant 16). Cap load with a hard timeout / max-scan; if exceeded return `countStatus: 'partial'` **loudly** — do not invent a quiet wrong count (R0.4). Do not add a parallel SQL count that re-encodes criteria.
- Indexes to add only after EXPLAIN on synthetic fixtures: likely `(org_id, status, ended_at)` / `(org_id, patient_id, scheduled_at)` on `cdr_visit`. Do not add unused indexes.

---

## 6. Column picker → CSV headers and webhook tokens

Closed allowlist in `@quiver/types` (`MARKETING_SUPPORT_LIST_COLUMNS`). Each entry: `key`, `token` (e.g. `patient.first_name`), `header`, `source` (`patient` \| `visit` \| `device` \| `location` \| `provider`), `phiClass`.

**Proposed v1 allowlist (subset of harvested fields — Mark + Blackhat cut, D5):**

- Patient: `slug`, `given_name`, `family_name`, `preferred_name`, `display_full_name`, `date_of_birth`, `email`, `phone`, `city`, `state`, `postal_code`, `do_not_email`, `do_not_message`, `ehr_id` (include `ehr_id` only if Blackhat allows).
- Triggering appointment: `visit.slug`, `status`, `scheduled_at`, `ended_at`, `type_name`, `quiver_type_key`, `location_name`, `provider_name`.
- Triggering device (when present): `device.type_code`, `observed_at` — **not** serial by default (D5).

**Forbidden unless Blackhat explicitly allows:** visit `notes` / `outcome_notes` / `patient_feedback_text`, raw payloads, policy member ids, SSN (none exists), serial numbers, measure blobs.

Default column **sets** for A vs B are **open** (D5). Implementer ships the allowlist and an empty-or-minimal default (name + DOB + triggering type/date). Do not invent a “full dump” default.

Same selection:

1. CSV header order + cells.
2. Tokens legal in the webhook template. Unknown `{{token}}` → 400 on save/send, never pass-through.

Template hydrate is a dumb replace with JSON-string escaping when the template is JSON. No Handlebars helpers, no expressions, no patient-field dotted paths outside the allowlist.

---

## 7. CSV download and webhook (OTP / auto-watch out)

### 7.1 Run now

1. `loadCandidateGraphs` + `evaluateMatch` with the same `evaluationAt` as the confirm preview (invariant 16).
2. Confirm in UI with count + sample from those results.
3. Insert `run`; upsert membership hits for new qualifiers; skip stream-deduped patients.
4. Optional: CSV download of **this run’s new hits** or of current membership (explicit query). Column picker + CSV **ship in this slice** even if slice 4 is held (B5).
5. Optional: webhook send for new (or selected) hits — **slice 4 only**. Slice 3 does not call outbound HTTP.

Draft lists preview only. Paused lists do not run.

### 7.2 CSV

- `GET /api/marketing/support-lists/:slug/membership.csv?runSlug=` (or POST if we need a body — prefer GET with query).
- Server builds CSV from selected columns only. `Content-Type: text/csv`, `Content-Disposition: attachment`.
- Client uses `fetchBinaryDownload`. The SPA must not concatenate preview rows into a file and call that a download.
- Audit `marketing_support_list.csv_download` with `listSlug`, `rowCount`, `columnKeys` — no cell values.

### 7.3 Webhook (slice 4)

If this slice is **held**, do not merge destination CRUD, send, or hydrate-preview endpoints. Slice 3 CSV and slice 5 column/CSV UI still ship. List row may gain `webhook_*` columns in slice 4 (nullable unused until then) — do not require them for slice 2/3/5.

- Default **one HTTPS POST per match** (D6). Batch array only if Mark locks it.
- Hydrate template from that row’s selected columns.
- Config payload preview: pick one **preview** sample row → show hydrated body (PHI UI, not written).
- Success (2xx): set `activated_at`, `activation_channel = webhook`. Non-2xx: no activate; store run error counts.
- Auth: HMAC header from `hmac_secret_ciphertext` (Blackhat names the header and canonical string). No secret in logs or audit `details`.
- Retries: **bounded in-process** (R0 / R7.3) — e.g. 0 or 1 retry, then surface failure. Do not add SQS for Increment-001. Record the tradeoff (R0.5) in the webhook ADR.
- SSRF: HTTPS, allowlisted host, deny RFC1918 / link-local / `169.254.169.254` / DNS rebinding (resolve and pin, or deny IP literals that are private).
- This is the **first** staff-initiated PHI HTTP egress in the API. It needs an ADR (next unused number at write time; do not reuse 0010 if VCP takes it).

### 7.4 Manual activate

`POST .../memberships/:memberSlug/activate` `{ channel: 'manual' | 'csv_manual' }`. Audited. Does not send.

---

## 8. Feature flag `marketing.support_lists`

| Step | What |
| ---- | ---- |
| Catalog | Add to `FEATURE_KEYS`, `FEATURES`, a new `FEATURE_SETS` entry `marketing`, `NavSectionKey` `marketing` under **operational** (business family — a marketing tool that reads PHI, not clinical tooling). Label: “Marketing support lists”. |
| PHI | Add to `PHI_FEATURE_KEYS`. `isPhiFeatureKey` then hides nav when `canAccessPhi=false`. |
| Defaults | `defaultFeatureEnabled` stays `false` (fall-through). **No** `feature_default` enabled=1. **No** customer `org_feature_grant` backfill. New orgs stay off. |
| Platform admin | **Open (D1).** Either skip backfill (nobody has the key until Feature Access) or insert Platform `platform_admin` enabled=1 so operators can grant pilots. Do not grant all existing orgs. |
| Guards | Every marketing route: `requireFeature(..., 'marketing.support_lists')` + `requirePhiAccess()`. Flag off → 403, no CSV bytes, no outbound POST. |
| UI | `RequireFeatureLayout` + `RequirePhiAccess` around `/marketing/lists`. `navRegistry` entry. `featureRouteGuards` test must see the path. |
| Investor / support_service | Clinical-default helper does not apply (business family). Still off unless granted. Investor `canAccessPhi` is already false → 403 on these routes. |

Unflag in prod is a Mark decision, not a migration in Increment-001.

---

## 9. API and UI wiring (done bar)

Public handle is always `slug`.

| Method | Path | Guard | Audit action (proposed) |
| ------ | ---- | ----- | ----------------------- |
| GET | `/api/marketing/support-lists` | feature + PHI | `list` (count only) |
| POST | `/api/marketing/support-lists` | feature + PHI | `create` |
| GET/PATCH | `/api/marketing/support-lists/:slug` | feature + PHI | `read` / `update` |
| POST | `/api/marketing/support-lists/preview` | feature + PHI | `preview` (count, not samples) |
| POST | `/api/marketing/support-lists/:slug/run` | feature + PHI | `run` |
| GET | `/api/marketing/support-lists/:slug/memberships` | feature + PHI | `membership_list` |
| GET | `/api/marketing/support-lists/:slug/membership.csv` | feature + PHI | `csv_download` |
| POST | `/api/marketing/support-lists/:slug/memberships/:memberSlug/activate` | feature + PHI | `activate` |
| POST | `/api/marketing/support-lists/:slug/webhook/send` | feature + PHI | `webhook_send` (attempted/succeeded counts). **Slice 4 only** — omit from the router while 4 is held. |
| GET | `/api/marketing/support-lists/:slug/runs` | feature + PHI | `run_list` |
| Destination CRUD | `/api/marketing/support-list-destinations` | feature + PHI **or** `requireOperator` if destinations are platform-owned (D6) | `destination_*`. **Slice 4 only.** |

Layering (R3): `marketingSupportListController` (parse + audit + map) → `marketingSupportListService` (preview/run orchestration, callable without HTTP) → `loadCandidateGraphs` (repository / `orgId` required) + **`evaluateMatch` (pure)** → repositories that **require** `orgId`. The controller does not import TypeORM (R3.2). `evaluateMatch` does not import TypeORM (B1).

`packages/api-client`: `marketingSupportLists.ts` methods the UI imports; CSV via `fetchBinaryDownload`; responses through `parseResponse` (R4.9 — new module complies). While slice 4 is held, the client module **does not export** send/destination methods (or exports them only after 4 merges). Slice 5 must not import webhook methods that do not exist.

**Web (slice 5):** lists index (name, status, last run, member / hit / activated counts, delivery summary); editor tabs Basics · Criteria (+ preview) · Columns & delivery · Membership · Runs. Duplicate / pause. Run confirm reuses preview (`evaluateMatch` results). Not `apps/care`. Not `apps/apex`.

**Slice 5 if slice 4 is held (B5):** Columns & delivery shows the column picker and CSV download only. No destination picker, no template editor, no “send webhook”, no hydrated-payload preview. Do not ship a disabled tease that still collects a URL.

**Web Done-when (B7):** Marketing hooks use TanStack Query with org-scoped keys (same idea as [`apps/web/src/lib/financial/queryKeys.ts`](../../apps/web/src/lib/financial/queryKeys.ts)). Org switch and logout already call [`resetAllQueries`](../../apps/web/src/lib/resetAppState.ts) (`qc.cancelQueries()` + `qc.clear()`) from `useMyOrgs` and `ShellSelector`. **Reuse that.** Do not add `resetMarketingQueries`, a second QueryClient, or localStorage PHI. Test: seed a marketing query key, `await resetAllQueries(qc)`, key is gone — copy [`resetAppState.financial.test.ts`](../../apps/web/src/lib/resetAppState.financial.test.ts); keep the existing source assertion that switch/logout call `resetAllQueries`.

Portfolio / network: patients live on **practices**. If Mark allows network hats (D4), reuse `ClinicalPracticeGate` / `isCustomerClinicalPath` — **add `/marketing` to that allowlist** or the gate will not send `X-Org-Context` and lists will be empty. Do not invent a second practice picker.

---

## 10. Invariants

1. **No SQL box.** Criteria are the closed vocabulary. A string that looks like SQL in `criteria_json` is a defect.
2. **No invented CDR fields.** If a chip cannot be expressed from harvested columns, it is a product hole to Mark — not a new column on `cdr_*`.
3. **Preview does not write hits.** Tests must show membership count unchanged after preview.
4. **Hit ≠ activated.** Webhook failure leaves `activated_at` null. Re-run does not clear activation.
5. **Stream dedupe is per list.** List A does not suppress List B.
6. **Column allowlist is the only outbound schema.** CSV headers and webhook tokens are the same set.
7. **Flag off is total.** No nav, no 200 with empty PHI, no CSV, no POST to a partner.
8. **`canAccessPhi === false` → 403** on every marketing route (redact is not enough; these surfaces exist to emit PHI).
9. **`effectiveOrgId` only.** Never `req.headers['x-org-context']` in a controller.
10. **Soft-delete** lists, memberships, destinations, runs-adjacent rows.
11. **No PHI in logs or audit `details`.** Counts, slugs, column keys, destination slugs.
12. **Dropped filters stay dropped.** No `payer_channel`, no warranty dates in predicates.
13. **Guest / Care / Apex never see this.** Staff cookie, `/api` only.
14. **No impersonation start from this path.**
15. **Deactivated patients / discarded visits** are not members.
16. **One matcher for preview and run (B2).** Preview and run both call `evaluateMatch` on graphs from `loadCandidateGraphs`. No second predicate implementation in SQL, in the controller, or in a “run-only” helper. Same `criteria` + same `evaluationAt` ⇒ same match set. A test that runs both paths on one fixture fails if the sets differ.

---

## 11. Attack surface (Blackhat)

| Surface | Risk | Increment-001 control |
| ------- | ---- | --------------------- |
| Criteria JSON | Injection / unexpected field read | Zod closed enum; matcher switch exhaustive (R3.6); no query builder from user strings |
| Match preview | PHI enumeration | Feature + PHI; sample cap; audit count not names; same org scope as CDR |
| CSV | Bulk PHI exfil | Server columns only; attachment; audit; flag off; no browser-side PHI file |
| Webhook URL | SSRF, open proxy, metadata | Allowlist rows; HTTPS; deny private IPs; no user-supplied URL at send |
| Webhook body | PHI to wrong party; template injection | Tokens from allowlist; JSON escape; destination HMAC; ciphertext never in DTO |
| HMAC secret | Secret leak | `EncryptedFieldService`; no reveal in v1 unless Mark asks; never in audit |
| Destination create | Operator plants `http://169.254...` | Validate at write, not only at send |
| Cross-org | List A org reads list B org patients | `org_id` on every query from `effectiveOrgId` |
| Stakeholder hat | `canAccessPhi=false` | `requirePhiAccess` 403 |
| Missing feature | Guess URL | `requireFeature` 403; UI Access denied |
| Run vs preview | Preview used as stealth export | Preview sample ≤ 25; CSV only after run / membership |
| Retries | Duplicate partner sends | Idempotency key per membership slug (header); partner-side dedupe documented |
| Template size | Huge payload | Cap template bytes in Zod |

OTP (002) adds a time-limited public fetch — **out of scope**, but do not design membership URLs that would make OTP a guessable slug later (already opaque).

---

## 12. Decision ledger (least-confident first)

These are **not** product locks. Implementers must not fill them in as if Mark/Blackhat already decided.

| ID | Confidence | Question | What the code may do until answered |
| -- | ---------- | -------- | ----------------------------------- |
| **D2** | Lowest | Exact Suno/CDR fields for **not returned**, **HA fit vs HAF completed**, and the device-arm event timestamp (`observed_at` vs line `delivered_at`). | Ship predicates as names; matcher uses the **documented candidate** in §4 and fails loud if `haf_completed` is selected before a mapping exists. Do not parse clinic type names. |
| **D3** | Low | Pediatric: age &lt; 18 vs appointment type. | **AgeMin 18** is the v1 path (DOB exists). Type exclude waits for a quiver key or a Mark-approved clinic-type list. |
| **D6** | Low | Webhook: one POST vs batch; first partner; who owns destination rows (org vs platform). | Code the one-POST path and org-scoped destinations. Batch is a later toggle, not a second template language. |
| **D8** | Low | Webhook HMAC header, retry count, IP deny-list completeness, whether platform_admin auto-gets the feature. | Slice 4 does not merge without Blackhat written answers. HMAC purpose name is proposed; header name is not. |
| **D5** | Medium | Default column sets for A/B; whether `ehr_id` / serial / address are allowed. | Ship a **minimal** default (name, DOB, visit type, visit date, email, phone). Full allowlist is in types for Mark to tick. |
| **D1** | Medium | Who may create/run (role); consent / `do_not_*` on hit vs activate. | Feature key only (ADR-0004). Do **not** also require `cdr.clinical-review.read`. Do not auto-filter `do_not_email` until Mark says; surface the flags as columns so operators can see them. |
| **D4** | Medium | Practice vs network scope. | Persist `org_id` = `effectiveOrgId`. Practice-hat works. Network-hat requires adding `/marketing` to `isCustomerClinicalPath` **only after** Mark says networks may run lists. Until then, empty + copy: select a practice. |
| **D7** | Medium | Civil date vs instant for delay and “future appointment.” | Use `ended_at ?? visit_anchor_at` for completed events and `scheduled_at` for lookahead. If VCP’s `visit_anchor_date` lands first, prefer that DATE for delay math — do not fork a third clock. |

---

## 13. How we will verify (seams, not “read the diff”)

R10.1 / done-bar item 7: every slice ships a test that **fails if the change is missing**. Negative cases required (R10.5). Inline synthetic fixtures only (R9.9) — no `_sandbox/`, no `_localdata/`, no production Hub payloads.

### 13.1 Requirement tests (matcher — slice 1)

**Harness (B1):** every test in this subsection imports `evaluateMatch` and builds an in-memory `CandidateGraph`. No `DataSource`, no TypeORM mock, no `loadCandidateGraphs` import. Clock is the `evaluationAt` argument. No wall clock (R10.7).

**Zod + switch (B3) — Done-when, must fail if missing:**

- Parse rejects `{ type: 'sql', sql: 'select 1' }`, `{ type: 'event_delay', event: 'yesterday', delayDays: 5 }`, and unknown extra keys.
- `evaluateMatch` exhaustive `switch` on `predicate.type`: add a fake discriminant in a test double or rely on `satisfies never` in `default`. Shipping a `default: return true` is a defect.

**Rule-named cases** (same fixtures as before; they call `evaluateMatch` only):

- List A: fitting completed 45 days ago, HA still not-returned, no upcoming visit → **one** match; triggering visit is the fitting.
- List A: fitting yesterday → **no** match (delay).
- List A: returned device (whichever D2 signal) → **no** match.
- List A: upcoming visit in 2 months → **no** match; in 4 months → match.
- List A: private-pay / warranty fields populated → **still matches** (dropped filters unused).
- List B: completed consult 5+ days ago, age 18+ → match.
- List B: age 17 → **no** match.
- List B: stream dedupe on + existing hit on the graph → second completed HAF **no** match; other list still matches.

**Invariant 16 (slice 2+, not slice 1):** one fixture + one `evaluationAt` through the preview service path and the run service path → identical match slugs. That test may use a fake `loadCandidateGraphs`. It must not re-code predicates in the fake.

### 13.2 Authz / PHI (slices 0, 2–4)

Mirror [`cdrGuards.test.ts`](../../apps/api/src/routes/__tests__/cdrGuards.test.ts) + [`financialDashboard.denial.test.ts`](../../apps/api/src/__tests__/routes/financialDashboard.denial.test.ts) + [`featureRouteGuards.test.ts`](../../apps/web/src/__tests__/routes/featureRouteGuards.test.ts):

- Route source contains `requireFeature(..., 'marketing.support_lists')` and `requirePhiAccess()` on **every** marketing path including CSV and webhook.
- Missing feature → 403, zero CSV bytes, zero HTTP client calls (mock outbound).
- `canAccessPhi=false` → 403 (not an empty 200).
- Wrong `effectiveOrgId` → 404/empty, never another org’s patient.
- Web: `/marketing/lists` is inside `RequireFeatureLayout` + `RequirePhiAccess`.
- api-client module exports the methods the UI imports (grep/import test).

### 13.3 Preview does not write (slice 2)

DB-backed or repository-fake: N preview posts → membership table still 0; run → N hits.

### 13.4 CSV (slice 3)

Selected columns only; forbidden field absent even if present on the entity; header order = picker order; audit details have `rowCount` and no name/email.

### 13.5 Webhook (slice 4)

Mock `fetch` at the system boundary:

- Template `{{patient.given_name}}` hydrates; `{{patient.notes}}` or unknown token → 400.
- Private URL → rejected at destination save **and** at send.
- 500 from partner → `activated_at` still null; 200 → set.
- Flag off → mock fetch call count 0.
- Ciphertext / HMAC secret absent from JSON responses.

### 13.6 Flag-off whole product

With no grant: UI Access denied; every API 403; no destination POST.

### 13.7 Web query reset (slice 5 — B7)

- Marketing list/preview/membership hooks live in TanStack Query with org-scoped keys.
- A test modeled on [`resetAppState.financial.test.ts`](../../apps/web/src/lib/resetAppState.financial.test.ts) seeds a marketing key, calls `resetAllQueries`, and asserts the key is gone.
- Source test (already exists) keeps asserting `useMyOrgs` and `ShellSelector` call `resetAllQueries`. Do **not** add `resetMarketingQueries`.
- If slice 4 is held: grep the slice-5 UI for webhook/destination/send strings — those files must not exist or must not be imported.

### 13.8 What we will not call verification

- “I read the diff.”
- Snapshot of the criteria JSON that mirrors the matcher.
- A helper unit test that only checks function names.
- A single screenshot of the editor.

UI slice: exercise create → criteria → preview loading/empty/error → columns → run confirm → CSV download in the browser when tools exist; otherwise Playwright/component tests plus the route-guard source test. Say what could not be clicked. If slice 4 is held, that walk **stops at CSV** (no send).

### 13.9 Docs

New `docs/marketing-support-lists-architecture.md` + operations page (no links to `AGENTS.md` or `planning/*`). Add to `OPERATOR_DOCS_MANIFEST`. `pnpm updocs`. Update `docs/features-roles-and-shells.md` and a **(planned)** row in `docs/persona-capabilities.md` until unflagged, then flip to Shipped. `AGENTS.md` pointer table: add a marketing row if the pages exist.

---

## 14. Engineering standards this build must satisfy

Cite in review rather than restating: **R1.1–R1.2** (types own the vocabulary), **R3.2–R3.6** (no TypeORM in controllers; exhaustive predicate switch), **R4.1 / R4.5 / R4.9 / R4.10** (Zod in `packages/types/src/schemas`, `parseResponse` on the new client), **R6.1 / R6.7** (no new `process.env`; webhook secret is app-fields ciphertext), **R7.2** (no PHI in logs), **R7.3** (in-process send is tracked; no bare `void fetch`), **R8 / ADR-0005** (app-fields CMK, never central CMK for HMAC), **R9.9–R9.10**, **R10.1 / R10.2 / R10.5 / R10.7**, **R0.4–R0.5** (partial preview count is loud; webhook-without-queue is a recorded tradeoff).

Identity: guard tree §6.1; audit §8; hard lines on `X-Org-Context`, PHI, guest, soft-delete.

---

## 15. What reviewers should focus on

**Blackhat**

- Webhook SSRF + allowlist + HMAC + retry/idempotency.
- CSV as a PHI bulk export (column minimums / forbidden fields, especially `ehr_id`, serial, notes).
- Preview as an enumeration API (caps, audit, 403 vs empty).
- Destination secret storage (ADR-0005 purpose).
- Whether `platform_admin` auto-grant punches a hole while the customer flag is “off.”
- Consent (`do_not_email`) **not** implemented as a silent gate — confirm that is acceptable.

**Crazy Uncle Bob**

B1–B7 from the `6cb44826` review are folded (table at the top). Please **re-ack**. Still look at:

- Split is real: `evaluateMatch` has no DB; slice-1 tests prove it.
- Invariant 16 is numbered and tested.
- `trigger_key` is the uniqueness strategy — not “implementer chooses.”
- Six PRs; held webhook does not leak send UI into slice 5.
- Query reset reuses `resetAllQueries`, not a third helper.
- Closed Zod vocabulary; R10 rule-named tests; no VCP cohort tables; no Care/Apex; no invented CDR columns (D2/D3 stay open).
- SSRF/HMAC stay Blackhat’s lane.

---

## 16. This run’s done bar

| Item | Status |
| ---- | ------ |
| Plan under `/.cursor/plans/` | This file |
| PR against `master` | #12 — Bob B1–B7 folded; still waiting Blackhat + Bob re-ack |
| Application feature code | **None** |
| Migrations / unflag | **None** |
| Implementation slices | Listed above; not started |

**Plan changelog (this revision):** B1 matcher split + slice-1 no-DB tests; B2 invariant 16; B3 Zod/exhaustive Done-when; B4 `trigger_key` uniqueness locked; B5 held-webhook UI rule; B6 six PRs; B7 `resetAllQueries` Done-when.

After approval, implement from this plan and the FEAT-53 spec docs — not from `docs/dev/audit.md` or chat archaeology.
