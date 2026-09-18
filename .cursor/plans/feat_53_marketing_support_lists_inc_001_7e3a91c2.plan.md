---
name: FEAT-53 Increment-001 Marketing Support Lists
overview: "Plan-only. Increment-001 builds config-driven marketing support lists (cohorts) for lists A (45-day post-fit) and B (completed appointment review): structured criteria, live match preview, shared column/token model, CSV download, and partner webhook. Flag marketing.support_lists default off. Apps api + web only. OTP and auto-watch stay later. Bob B1–B7 and Blackhat C1–C8 folded 2026-09-18. Slices 0–3+5 cleared for implement after this fold; slice 4 gated on D8 ADR + C1. No application code in this PR."
todos:
  - id: slice-0-flag
    content: "Catalog key marketing.support_lists (PHI, default off), nav section, deny-when-absent grants, empty API/UI mounts so flag-off means no UI / no export / no outbound POST. No platform_admin auto-grant (C4) — pilots via Feature Access only. Docs stubs + persona planned row. No CDR field invention."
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
    content: "GATED: do not merge until D8 ADR is written and Blackhat re-acks it. Org-scoped destinations only (C5). HMAC/idempotency/zero-retry/SSRF per C3. Fail-closed on do_not_email/do_not_message when email/phone outbound (C1). Hydrated preview UI-only, never persisted (C8). If held: slice 5 ships without send/destination UI."
    status: pending
  - id: slice-5-web
    content: "apps/web only — index + editor tabs. If slice 4 is held: no send/destination/template UI; column picker + CSV still ship. RequireFeatureLayout + RequirePhiAccess. api-client methods the UI imports. Loading/empty/error. Marketing query keys cleared via existing resetAllQueries on org switch/logout — do not hand-roll a third reset."
    status: pending
isProject: false
---

# FEAT-53 Increment-001 — implementation plan (plan-only)

**This PR is plan-only.** No application feature code, no production-enable migration, no unflag. **Crazy Uncle Bob** reviewed @ `6cb44826` as **changes-needed** — B1–B7 folded in `4d06388c`. **Blackhat** reviewed the same tip as **changes-needed** — C1–C8 folded in this revision.

**Gate:** slices **0–3 + 5** are cleared for implement once C1–C8 are in this plan. **Slice 4 is gated** until a written D8 ADR exists (C3 locks) **and** C1 is in the plan (it is) **and** Blackhat re-acks that ADR when slice 4 is built. Bob re-ack of B1–B7 still welcome; it does not block 0–3+5.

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

### Blackhat send-backs folded (2026-09-18)

| ID | Ask | Where in this plan |
| -- | --- | ------------------ |
| **C1** | Webhook fail-closed on `do_not_email` / `do_not_message` when outbound columns/template include email or phone. CSV may show those flags without auto-filter. Silent partner POST despite suppressions is not OK. | §7.3, §10 invariant 17, §12 D1, §13.5 |
| **C2** | Deny `ehr_id` and serials (and notes/raw) in Inc-001 allowlist. Minimal default: name / DOB / visit type+date / email / phone. Prefer `patient.slug`. Partner Suno id → Mark ask. | §6, §12 D5 |
| **C3** | D8 locks (HMAC headers, zero retries, SSRF, immutable host, `Cache-Control: no-store`, parallelism ≤5). Write ADR before webhook merge. | §7.2, §7.3, §12 D8 |
| **C4** | No `platform_admin` auto-grant. Pilots via Feature Access only. | §8, §12 D1 |
| **C5** | Org-scoped destinations only. No platform-owned until Mark asks. | §3.4, §12 D6 |
| **C6** | Do not add `/marketing` to `isCustomerClinicalPath` until Mark says networks may run lists. | §9, §12 D4 |
| **C7** | No `secondary_phone` in allowlist unless Mark asks; full street out of the default. | §6, §12 D5 |
| **C8** | Hydrated webhook preview is UI-only — never persist body to DB / logs / audit. | §7.3, §10 invariant 18, §13.5 |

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
| **4 — Webhook** | Destination allowlist, template hydrate, send, activate-on-success, **UI-only** payload preview. **Gated** on written D8 ADR + Blackhat re-ack of that ADR | OTP, auto-retries, auto-watch, persisted hydrate bodies, platform-owned destinations |
| **5 — Web** | `/marketing/lists` in `apps/web` only; api-client methods the UI imports; loading/empty/error; column picker + CSV UI from slice 3 | Care/Apex; OTP UI; watch toggles; **`isCustomerClinicalPath` change**; **if slice 4 is held: no send, destination, or template UI** |

**Slice 4 is isolated and gated.** After this fold, Blackhat clears **0–3 + 5** for implement. Slice 4 does not start until the D8 ADR is written (C3 locks below) and does not merge until Blackhat re-acks that ADR. If 4 is held, slice 5 still ships the list editor, preview, column picker, run, membership, and CSV download — it does **not** mount send/destination/template controls or import webhook client methods.

**Later increments (do not build):** OTP web CSV; cron / appointment listeners; OR-group UI; private-pay / warranty filters.

**Migration numbers:** HEAD on this branch is `1745645100097`. A parallel VCP plan already talks about `…0098`. Implementers take the **next unused** number at build time. Do not hard-code 0098 here.

---

## 2. What exists today (do not invent)

### 2.1 Patient (`cdr_patient`)

Usable for criteria or columns: `slug`, name parts, `date_of_birth`, `email`, `phone` (not `secondary_phone` — C7), city / state / postal (not street lines in the default — C7), `preferred_communication_method`, `do_not_email`, `do_not_message`, referral display names, `crm_segment`, `deactivated_at`.

`crm_segment` is a **lifecycle** code (`prospect` / `not_converted` / `ha_user` / `end_of_warranty`) — not a marketing opt-in. `do_not_email` / `do_not_message` are harvested vendor flags. **C1 lock:** they do **not** auto-filter hits or CSV; they **do** fail-close webhook send when email/phone is outbound (invariant 17). `ehr_id` is harvested but **denied** on the Inc-001 allowlist (C2).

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

`marketing_support_list_destination`: `slug`, **`org_id` required** (C5 — org-scoped only in Inc-001; no platform-owned row until Mark asks), `label`, `https_url`, `host` (immutable after create — C3), `hmac_secret_ciphertext` (`EncryptedFieldService`, purpose `marketing_support_list.webhook_hmac`, subject = destination slug), `deactivated_at`.

URL is not free-form at send time. Operator picks a destination row owned by `effectiveOrgId`. Creating a destination is a separate audited write. SSRF checks run at **create, update, and send** (C3 / §7.3).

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

**Inc-001 allowlist (locked — C2 / C7; not “Mark + Blackhat later”):**

- Patient: `slug` (correlation handle — prefer this over any vendor id), `given_name`, `family_name`, `preferred_name`, `display_full_name`, `date_of_birth`, `email`, `phone`, `do_not_email`, `do_not_message`. Optional (not in the default): `city`, `state`, `postal_code`.
- Triggering appointment: `visit.slug`, `status`, `scheduled_at`, `ended_at`, `type_name`, `quiver_type_key`, `location_name`, `provider_name`.
- Triggering device (when present): `device.type_code`, `observed_at` only.

**Denied in Inc-001 (do not add to the type union):** `ehr_id`, any serial, visit `notes` / `outcome_notes` / `patient_feedback_text`, raw payloads, policy member ids, SSN (none exists), measure blobs, `secondary_phone`, `address_line1` / `address_line2`. Partner needs a Suno id → **Mark ask**, not a silent allowlist add. Correlation is `patient.slug`.

**Minimal default (locked — C2):** name (`given_name` + `family_name` or `display_full_name`), `date_of_birth`, visit type + date, `email`, `phone`. Do **not** default street, `ehr_id`, serial, or `secondary_phone`. Do not invent a “full dump” default. List A vs B may share this one default until Mark asks for two sets.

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
- Server builds CSV from selected columns only. `Content-Type: text/csv`, `Content-Disposition: attachment`, **`Cache-Control: no-store`** (C3).
- Client uses `fetchBinaryDownload`. The SPA must not concatenate preview rows into a file and call that a download.
- Audit `marketing_support_list.csv_download` with `listSlug`, `rowCount`, `columnKeys` — no cell values.
- CSV **may** include `do_not_email` / `do_not_message` as columns. CSV does **not** auto-drop rows for those flags (C1). Webhook send is the fail-closed surface.

### 7.3 Webhook (slice 4 — gated)

If this slice is **held**, do not merge destination CRUD, send, or hydrate-preview endpoints. Slice 3 CSV and slice 5 column/CSV UI still ship. List row may gain `webhook_*` columns in slice 4 — do not require them for slice 2/3/5.

**Do not start slice 4 until the D8 ADR is written. Do not merge slice 4 until Blackhat re-acks that ADR.** The ADR restates the locks below (C3). Next unused ADR number at write time; do not reuse 0010 if VCP takes it.

- Default **one HTTPS POST per match** (D6). Batch array only if Mark locks it later.
- Destinations are **org-scoped** (`org_id` = `effectiveOrgId`) (C5). Host is **immutable after create**; path/query may be updated only if SSRF re-runs and the host is unchanged (C3).
- Hydrate template from that row’s selected columns. Unknown token → 400.
- **C1 fail-closed (not optional):** before each POST, if the selected columns **or** the template tokens include `email` and `do_not_email` is true → **do not POST**, do not set `activated_at`, count as `suppressed`. Same for `phone` / `do_not_message`. A silent partner POST despite those flags is a defect. Hits and CSV are unchanged (operators can still see the flags as columns).
- **C8:** Config payload preview is **UI-only**. Pick one preview sample → hydrate in memory → return to the editor. Never write the body to DB, logs, or audit `details`. Audit `webhook_preview` may record `listSlug` + `tokenKeys` only.
- Success (2xx): set `activated_at`, `activation_channel = webhook`. Timeout or non-2xx: `activated_at` stays null; operator **re-sends** (no automatic retry).
- **C3 HMAC (locked):**
  - `X-Quiver-Timestamp` = unix seconds (or RFC3339 — pick one in the ADR and pin it).
  - `X-Quiver-Signature: v1=<hmac_sha256(secret, timestamp + "." + rawBody)>`.
  - Partner (and our verify tests) reject skew **> 300 seconds**.
  - `Idempotency-Key` = membership `slug`.
- **C3 retries:** **zero** automatic retries. No SQS. Record “operator re-send” as the R0.5 tradeoff in the ADR.
- **C3 SSRF** at destination **create, update, and send**: HTTPS only; **no IP literals**; resolve DNS then deny private / link-local / ULA / metadata (`169.254.169.254`, IPv6 equivalents); **no redirects**, or same-host-only redirects after the same deny list. Re-resolve at send so a DNS change cannot bypass create-time checks.
- **C3 parallelism:** cap concurrent outbound POSTs at **≤ 5** per send action. Track in-flight (R7.3); no bare `void fetch`.
- Ciphertext / HMAC secret never in DTOs, logs, or audit.

### 7.4 Manual activate

`POST .../memberships/:memberSlug/activate` `{ channel: 'manual' | 'csv_manual' }`. Audited. Does not send.

---

## 8. Feature flag `marketing.support_lists`

| Step | What |
| ---- | ---- |
| Catalog | Add to `FEATURE_KEYS`, `FEATURES`, a new `FEATURE_SETS` entry `marketing`, `NavSectionKey` `marketing` under **operational** (business family — a marketing tool that reads PHI, not clinical tooling). Label: “Marketing support lists”. |
| PHI | Add to `PHI_FEATURE_KEYS`. `isPhiFeatureKey` then hides nav when `canAccessPhi=false`. |
| Defaults | `defaultFeatureEnabled` stays `false` (fall-through). **No** `feature_default` enabled=1. **No** customer `org_feature_grant` backfill. New orgs stay off. |
| Platform admin | **C4 lock: no auto-grant.** Do **not** backfill `org_feature_grant` enabled=1 for this key on any org, including Platform. Carve `marketing.support_lists` out of `buildPlatformAdminGrantRows` / `platformAdminAllFeatures` so a new Platform org does not inherit it. Pilots are granted only via Feature Access. |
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
| Destination CRUD | `/api/marketing/support-list-destinations` | feature + PHI; **org-scoped only (C5)** — not `requireOperator` platform-global | `destination_*`. **Slice 4 only.** |

Layering (R3): `marketingSupportListController` (parse + audit + map) → `marketingSupportListService` (preview/run orchestration, callable without HTTP) → `loadCandidateGraphs` (repository / `orgId` required) + **`evaluateMatch` (pure)** → repositories that **require** `orgId`. The controller does not import TypeORM (R3.2). `evaluateMatch` does not import TypeORM (B1).

`packages/api-client`: `marketingSupportLists.ts` methods the UI imports; CSV via `fetchBinaryDownload`; responses through `parseResponse` (R4.9 — new module complies). While slice 4 is held, the client module **does not export** send/destination methods (or exports them only after 4 merges). Slice 5 must not import webhook methods that do not exist.

**Web (slice 5):** lists index (name, status, last run, member / hit / activated counts, delivery summary); editor tabs Basics · Criteria (+ preview) · Columns & delivery · Membership · Runs. Duplicate / pause. Run confirm reuses preview (`evaluateMatch` results). Not `apps/care`. Not `apps/apex`.

**Slice 5 if slice 4 is held (B5):** Columns & delivery shows the column picker and CSV download only. No destination picker, no template editor, no “send webhook”, no hydrated-payload preview. Do not ship a disabled tease that still collects a URL.

**Web Done-when (B7):** Marketing hooks use TanStack Query with org-scoped keys (same idea as [`apps/web/src/lib/financial/queryKeys.ts`](../../apps/web/src/lib/financial/queryKeys.ts)). Org switch and logout already call [`resetAllQueries`](../../apps/web/src/lib/resetAppState.ts) (`qc.cancelQueries()` + `qc.clear()`) from `useMyOrgs` and `ShellSelector`. **Reuse that.** Do not add `resetMarketingQueries`, a second QueryClient, or localStorage PHI. Test: seed a marketing query key, `await resetAllQueries(qc)`, key is gone — copy [`resetAppState.financial.test.ts`](../../apps/web/src/lib/resetAppState.financial.test.ts); keep the existing source assertion that switch/logout call `resetAllQueries`.

Portfolio / network: patients live on **practices**. **C6 lock:** do **not** add `/marketing` to `isCustomerClinicalPath` in Increment-001. Practice-hat uses home `effectiveOrgId`. Network-hat sees empty lists plus copy that this surface is practice-scoped until Mark says networks may run lists. Do not invent a second practice picker. Do not “helpfully” wire the clinical gate.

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
17. **Webhook fail-closed on harvested suppressions (C1).** If selected columns or template tokens include `email` and `do_not_email` is true, do not POST and do not activate. Same for `phone` / `do_not_message`. Hits and CSV are not auto-filtered. A partner POST despite those flags is a defect.
18. **Hydrated webhook body is UI-only (C8).** Never persist the body to DB, logs, or audit `details`.

---

## 11. Attack surface (Blackhat)

| Surface | Risk | Increment-001 control |
| ------- | ---- | --------------------- |
| Criteria JSON | Injection / unexpected field read | Zod closed enum; matcher switch exhaustive (R3.6); no query builder from user strings |
| Match preview | PHI enumeration | Feature + PHI; sample cap; audit count not names; same org scope as CDR |
| CSV | Bulk PHI exfil | Server columns only; attachment; `Cache-Control: no-store`; audit; flag off; no browser-side PHI file; no `ehr_id` / serial |
| Webhook URL | SSRF, open proxy, metadata | Org-scoped allowlist; HTTPS; no IP literals; resolve + deny private/link-local/ULA/metadata at create **and** send; no (or same-host) redirects; host immutable |
| Webhook body | PHI to wrong party; template injection; suppression bypass | Tokens from allowlist; JSON escape; C1 fail-closed; C8 never persist hydrate; destination HMAC |
| HMAC secret | Secret leak | `EncryptedFieldService`; no reveal in v1 unless Mark asks; never in audit |
| Destination create | Operator plants `http://169.254...` | SSRF at write and send (C3) |
| Suppression flags | Silent POST despite `do_not_email` / `do_not_message` | C1 fail-closed on webhook when email/phone outbound |
| Cross-org | List A org reads list B org patients | `org_id` on every query from `effectiveOrgId` |
| Stakeholder hat | `canAccessPhi=false` | `requirePhiAccess` 403 |
| Missing feature | Guess URL | `requireFeature` 403; UI Access denied |
| Run vs preview | Preview used as stealth export | Preview sample ≤ 25; CSV only after run / membership |
| Retries | Duplicate partner sends | Idempotency key per membership slug (header); partner-side dedupe documented |
| Template size | Huge payload | Cap template bytes in Zod |

OTP (002) adds a time-limited public fetch — **out of scope**, but do not design membership URLs that would make OTP a guessable slug later (already opaque).

---

## 12. Decision ledger (least-confident first)

Open items stay open. **C1–C8 locked D1 / D4 / D5 / D6 / D8** — implementers must not re-open them as “until Mark/Blackhat decide.” D2 / D3 / D7 remain Mark/harvest questions.

| ID | Status | Question | What the code may do |
| -- | ------ | -------- | -------------------- |
| **D2** | **Open** (lowest) | Exact Suno/CDR fields for **not returned**, **HA fit vs HAF completed**, and the device-arm event timestamp (`observed_at` vs line `delivered_at`). | Ship predicates as names; matcher uses the **documented candidate** in §4 and fails loud if `haf_completed` is selected before a mapping exists. Do not parse clinic type names. |
| **D3** | **Open** (low) | Pediatric: age &lt; 18 vs appointment type. | **AgeMin 18** is the v1 path (DOB exists). Type exclude waits for a quiver key or a Mark-approved clinic-type list. |
| **D8** | **Locked (C3)** — ADR still required before slice 4 merge | Webhook HMAC, retries, SSRF, host immutability, CSV cache, outbound parallelism. | **Do not invent.** Write the D8 ADR restating §7.3: `X-Quiver-Timestamp` + `X-Quiver-Signature: v1=<hmac_sha256(secret, timestamp+"."+rawBody)>`; reject skew &gt;300s; `Idempotency-Key` = membership slug; **zero** automatic retries; SSRF at create/update/send (HTTPS, no IP literals, resolve+deny private/link-local/ULA/metadata, no or same-host redirects); host immutable after create; CSV `Cache-Control: no-store`; parallelism ≤5. Slice 4 does not start until that ADR exists and does not merge until Blackhat re-acks it. `platform_admin` auto-grant moved to D1/C4 — not an HMAC question. |
| **D6** | **Locked (C5)** on ownership; one-POST remains the default | First partner; batch vs one POST. | Destinations are **org-scoped only** in Inc-001. No platform-owned row until Mark asks. Code the one-POST path. Batch is a later toggle, not a second template language. First partner is still a Mark ask. |
| **D5** | **Locked (C2 / C7)** | Default columns; `ehr_id` / serial / address / `secondary_phone`. | **Deny** `ehr_id`, serials, notes/raw, `secondary_phone` on the Inc-001 allowlist (not even optional ticks). Street lines out of the default and out of the allowlist unless Mark asks. Minimal default = name / DOB / visit type+date / email / phone. Correlation = `patient.slug`. Partner needs Suno id → Mark ask. |
| **D1** | **Locked (C1 / C4)** on grant + webhook suppressions | Extra role gates beyond the feature key. | Feature key only (ADR-0004). Do **not** also require `cdr.clinical-review.read`. **No `platform_admin` auto-grant** — carve the key out of `buildPlatformAdminGrantRows` / `platformAdminAllFeatures`; pilots via Feature Access only. CSV may surface `do_not_email` / `do_not_message` without auto-filter. **Webhook fail-closed** when outbound columns/template include email or phone and the matching flag is true (invariant 17). |
| **D4** | **Locked (C6)** for Inc-001 | Practice vs network scope. | Persist `org_id` = `effectiveOrgId`. Practice-hat works. **Do not add `/marketing` to `isCustomerClinicalPath`** until Mark says networks may run lists. Network-hat: empty + copy. Do not invent a second practice picker. |
| **D7** | **Open** (medium) | Civil date vs instant for delay and “future appointment.” | Use `ended_at ?? visit_anchor_at` for completed events and `scheduled_at` for lookahead. If VCP’s `visit_anchor_date` lands first, prefer that DATE for delay math — do not fork a third clock. |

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
- **C4:** `buildPlatformAdminGrantRows` / `platformAdminAllFeatures` do **not** include `marketing.support_lists`. A new Platform org + `platform_admin` membership still 403s until Feature Access grants the key. Do not “fix” a blocked operator by adding an auto-grant.
- **C6:** `isCustomerClinicalPath` source does **not** list `/marketing`.
- Web: `/marketing/lists` is inside `RequireFeatureLayout` + `RequirePhiAccess`.
- api-client module exports the methods the UI imports (grep/import test).

### 13.3 Preview does not write (slice 2)

DB-backed or repository-fake: N preview posts → membership table still 0; run → N hits.

### 13.4 CSV (slice 3)

- Selected columns only; header order = picker order; `Cache-Control: no-store` (C3).
- **C2 / C7 deny:** `ehr_id`, serial, `secondary_phone`, street lines, notes/raw absent from the allowlist type union **and** from CSV even if present on the entity. A test that would fail if those keys were added to `MARKETING_SUPPORT_LIST_COLUMNS`.
- `do_not_email` / `do_not_message` **may** appear as columns; rows are **not** auto-dropped (C1).
- Audit details have `rowCount` + `columnKeys` and no name/email/cell values.

### 13.5 Webhook (slice 4 — gated; write these tests when 4 is built)

Mock `fetch` at the system boundary. These must fail if C1 / C3 / C8 are missing:

- Template `{{patient.given_name}}` hydrates; `{{patient.notes}}`, `{{patient.ehr_id}}`, or unknown token → 400 (C2).
- **C1 fail-closed:** columns or tokens include `email` and `do_not_email=true` → mock fetch call count 0, `activated_at` null, counted `suppressed`. Same for `phone` / `do_not_message`. CSV/hit of the same row still exists.
- **C1 negative:** neither email nor phone outbound → flags do **not** block the POST (operator-chosen columns without contact fields).
- **C3 HMAC:** outgoing request has `X-Quiver-Timestamp` and `X-Quiver-Signature: v1=<hex>`; signature is `hmac_sha256(secret, timestamp+"."+rawBody)`; a verify helper rejects skew &gt;300s.
- **C3 idempotency:** `Idempotency-Key` = membership slug.
- **C3 zero retries:** partner 500 or timeout → exactly **one** fetch; `activated_at` still null; no SQS / no automatic second POST. 2xx → set `activated_at`.
- **C3 SSRF:** IP literal, `http://`, private/link-local/ULA/metadata host → rejected at destination **create**, **update**, and **send**. Redirect to another host → reject (or same-host only after re-check). Re-resolve at send: create-time public host that now resolves private → send denied.
- **C3 host immutable:** PATCH that changes host → 422; path/query change re-runs SSRF and keeps host.
- **C3 parallelism:** a send of &gt;5 hits never has more than 5 in-flight POSTs.
- **C8:** hydrate-preview response returns a body; no DB row, log line, or audit `details` contains that body (assert audit has `listSlug` + `tokenKeys` only).
- **C5:** destination without `org_id` / cross-org destination slug → 404; no platform-owned create path.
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

C1–C8 from the `6cb44826` review are folded (table at the top). **Slices 0–3 + 5 are cleared for implement.** **Slice 4 stays gated** until the D8 ADR is written (C3 locks in §7.3) and you re-ack that ADR when 4 is built. Please **re-ack this fold** (or say what is still missing). When reviewing later code:

- **C1:** webhook fail-closed on `do_not_email` / `do_not_message` when email/phone is outbound — not a silent POST; CSV may still show the flags.
- **C2 / C7:** `ehr_id`, serials, notes/raw, `secondary_phone` denied; street out of default; `patient.slug` for correlation.
- **C3:** HMAC headers, zero retries, SSRF at create+update+send, immutable host, `Cache-Control: no-store`, parallelism ≤5 — all in the D8 ADR before merge.
- **C4:** no `platform_admin` auto-grant (carve-out, not just skipped backfill).
- **C5:** org-scoped destinations only.
- **C6:** `/marketing` stays off `isCustomerClinicalPath`.
- **C8:** hydrated preview never persisted.
- Preview as an enumeration API (caps, audit, 403 vs empty).
- Destination secret storage (ADR-0005 purpose).

**Crazy Uncle Bob**

B1–B7 from the `6cb44826` review are folded (table at the top). Please **re-ack**. Re-ack does **not** block 0–3+5. Still look at:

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
| PR against `master` | #12 — Bob B1–B7 + Blackhat C1–C8 folded; slice 4 gated |
| Application feature code | **None** |
| Migrations / unflag | **None** |
| Implementation slices | **0–3 + 5 cleared** for implement after this fold. **Slice 4 gated** on written D8 ADR + Blackhat re-ack of that ADR. Not started. |

**Plan changelog**

- **Bob fold (`4d06388c`):** B1 matcher split + slice-1 no-DB tests; B2 invariant 16; B3 Zod/exhaustive Done-when; B4 `trigger_key` uniqueness locked; B5 held-webhook UI rule; B6 six PRs; B7 `resetAllQueries` Done-when.
- **Blackhat fold (this revision):** C1 webhook fail-closed on harvested suppressions (CSV may show flags); C2 deny `ehr_id`/serials/notes + locked minimal default + `patient.slug`; C3 D8 locks (HMAC, zero retries, SSRF, immutable host, `Cache-Control: no-store`, parallelism ≤5) + slice 4 gated on written ADR; C4 no `platform_admin` auto-grant (carve-out); C5 org-scoped destinations only; C6 do not add `/marketing` to `isCustomerClinicalPath`; C7 no `secondary_phone` / street out of default; C8 hydrate preview UI-only (never persist). Ledger D1/D4/D5/D6/D8 locked to those; D2/D3/D7 stay open.

After approval, implement from this plan and the FEAT-53 spec docs — not from `docs/dev/audit.md` or chat archaeology.
