---
name: CDR Suno billing CSV
overview: Activate cdr_invoice + cdr_line_item and import Suno line-items report CSV via batch_file (no partner billing API in v1).
todos:
  - id: schema-activation
    content: Move billing DDL from deferred migration to 1745645100012-CdrInvoiceAndLineItem.ts; activate entities
    status: completed
  - id: csv-parser
    content: Implement sunoLineItemsCsvParser + parseSunoCsvMoneyToCents with exact 42-column header validation
    status: completed
  - id: adapters
    content: Add sunoInvoiceCsvHashRecipe + sunoInvoice/LineItem projections with occurrence-based line ehr_id
    status: completed
  - id: import-service
    content: Build CdrBillingCsvImportService (batch_file run, grouped invoice captures, line deactivation on re-import)
    status: completed
  - id: api-ui
    content: POST import-billing-csv route, EhrConnectionPanel upload, InvoicesCard on patient detail
    status: completed
  - id: tests
    content: Parser/projection/import unit tests + integration + web (inline fixtures only, no _sandbox)
    status: completed
  - id: docs
    content: Update all related docs (architecture, operations, suno sync, deferred, README, deferred README) with CSV import, limitations, and API migration notes
    status: completed
isProject: false
---

# CDR phase 2c — Suno billing via line-items CSV import

## Context

Completed slices ingested clinical data via **`api_harvest`** ([`CdrHarvestService`](apps/api/src/services/cdr/CdrHarvestService.ts)): clinics → staff → appointment types → patients → policies → visits → devices (+ NOAH measures).

**Billing is different in v1:** the Suno partner doc you shared ([`_sandbox/Suno API Documentation _ Notion.mhtml`](_sandbox/Suno%20API%20Documentation%20_%20Notion.mhtml), v1.0 Dec 2025) lists **no** `/v1/sales/`, `/v1/invoices/`, or line-item endpoints. There is no documented partner billing API — the only confirmed billing source for this slice is the Suno UI **Line Items report** CSV export.

| Source | What it gives us |
|--------|------------------|
| Partner `/v1/*` doc | No billing endpoints |
| Suno UI export [`line_items_report_*.csv`](_sandbox/hub-suno-exports/line_items_report_05_11_2026_20_31_12_e15b.csv) | Invoice + line-item rows — **target for this slice** |

This slice activates the last deferred CDR fact tables and implements **`batch_file`** import — the first use of [`CDR_IMPORT_MECHANISMS.batch_file`](packages/types/src/cdrImportMechanisms.ts) in production code.

```mermaid
flowchart LR
  subgraph operator [Operator]
    Upload["Upload line-items CSV\nEhrConnectionPanel"]
  end
  subgraph api [API]
    Ctrl["orgEhrConnectionController\nimportBillingCsv"]
    Import["CdrBillingCsvImportService"]
    Parser["sunoLineItemsCsvParser"]
  end
  subgraph cdr [CDR]
    Run["cdr_ingestion_run\nmechanism=batch_file"]
    Cap["cdr_source_capture\nehr_record_kind=invoice"]
    Inv["cdr_invoice"]
    Li["cdr_line_item"]
  end
  Upload --> Ctrl --> Import
  Import --> Parser
  Import --> Run
  Import --> Cap
  Cap --> Inv
  Inv --> Li
```

**Explicitly out of scope:** live Suno API billing harvest (plan a follow-up when Suno ships partner `/v1/` sales/invoices or contracts Hub billing endpoints).

---

## Goals

- Activate [`cdr_invoice`](apps/api/src/entities/deferred/CdrInvoice.ts) + [`cdr_line_item`](apps/api/src/entities/deferred/CdrLineItem.ts) from the deferred migration.
- Parse Suno **line items report** CSV; group rows by **Invoice No.** into one invoice + N line items.
- Idempotent import via existing capture dedup (`cdr_source_capture` UNIQUE on `(org_id, ehr_system, ehr_record_kind, ehr_record_id, hash_version, payload_hash)`).
- Resolve `patient_id` from CSV **Patient ID** against existing `cdr_patient` rows (skip whole invoice when patient missing — same pattern as visit harvest).
- Extend **Clinical Data Review** patient detail with an invoices card.
- Operator-only CSV upload on the org **EHR connection** panel (no bearer token required for this path, but org must have `ehr_system` configured).

---

## Suno CSV contract (canonical sample)

**Reference export:** [`_sandbox/hub-suno-exports/line_items_report_05_11_2026_20_31_12_e15b.csv`](_sandbox/hub-suno-exports/line_items_report_05_11_2026_20_31_12_e15b.csv) — Suno UI **Reports → Line Items** download. Parser targets this shape exactly; reject uploads whose header row does not match (42 columns, names case-sensitive).

**Sample scale:** 2,102 rows → 829 invoices (1–13 lines each, avg 2.5). Every row in this sample has a **Patient ID**; production exports should too, but missing patient still skips the invoice group.

### Column list (42)

| # | Column | Role in v1 |
|---|--------|------------|
| 1 | `Invoice No.` | Group key → `cdr_invoice.ehr_id` |
| 2 | `Service Date` | `cdr_invoice.issued_at` |
| 3 | `Status` | `cdr_invoice.status` (mapped key) |
| 4 | `Clinic` | capture only |
| 5 | `Patient ID` | patient lookup (`cdr_patient.ehr_id`) |
| 6–7 | `Patient First Name`, `Patient Last Name` | **strip** from slim capture (PHI) |
| 8 | `Staff` | capture only |
| 9–10 | `Payment Source`, `Payment Source Name` | capture only |
| 11–12 | `Managed Care Plan`, `Insurance Policy` | capture only |
| 13 | `CPT Code` | line hash + capture |
| 14 | `Item` | `cdr_line_item.description` |
| 15–16 | `Type`, `Subtype` | line hash + capture |
| 17 | `Tier` | line hash (empty or integer, e.g. `1`) |
| 18–19 | `Unit Price`, `Unit Discount` | line hash; unit → cents |
| 20 | `Quantity` | `cdr_line_item.quantity` (integer or decimal string, e.g. `2`) |
| 21–23 | `Line Total Before Discount`, `Discount Amount (Total)`, `Line Total Before Tax` | line hash |
| 24–27 | `Taxable`, `Tax Rate (%)`, `Taxable Amount`, `Line Tax` | capture only |
| 28 | `Line Total` | `cdr_line_item.total_amount_cents` |
| 29–30 | `Repair Warranty`, `Loss and Damage Warranty` | line hash (date strings) |
| 31 | `Cost` | capture only |
| 32 | `Serial Number` | line hash (often empty on accessories) |
| 33–35 | `Line Amount Paid`, `Line Amount Adjusted`, `Line Returned Amount` | capture only |
| 36–38 | `Returned At`, `Exchanged At`, `Delivered At` | line hash / capture |
| 39–42 | `External Account`, `Referral Source`, `Sub-Referral Source`, `Tags` | capture only (exclude from hash) |

### Observed value sets (from sample)

**Status** (map to `cdr_invoice.status` varchar keys):

| CSV Status | Quiver key |
|------------|------------|
| Completed | `completed` |
| Ready To Bill | `ready_to_bill` |
| Draft | `draft` |
| In Billing | `in_billing` |
| Canceled | `canceled` |

**Type** (capture only in v1): `Accessory` (1059), `Hearing Aid` (406), `Service` (344), `Fee` (276), `Supply` (17).

### Parsing rules

- **Encoding:** accept UTF-8 with optional BOM (`utf-8-sig`).
- **Money:** most currency columns use `$1,500.00` (strip `$`, remove commas); payment/adjustment columns may be plain `0.00` without `$` — one shared `parseSunoCsvMoneyToCents()` handles both.
- **Dates:** `MM/DD/YYYY` on Service Date, Delivered At, warranty columns → `datetime(3)` (date-only semantics).
- **Booleans:** `Taxable` is `True` / `False` strings.
- **Grouping:** all rows sharing `Invoice No.` → one `SunoCsvInvoicePayload`; header fields must be consistent within group (Service Date, Status, Patient ID, Clinic); parser errors if they diverge.

---

## Schema activation

1. **Edit** [`apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`](apps/api/src/migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts): remove both `CREATE TABLE` blocks (billing-only file becomes empty → delete file or leave stub noting all tables activated).
2. **New migration** [`apps/api/src/migrations/1745645100012-CdrInvoiceAndLineItem.ts`](apps/api/src/migrations/1745645100012-CdrInvoiceAndLineItem.ts): move DDL verbatim from deferred file (invoice first, then line_item FK).
3. **Move entities** [`CdrInvoice.ts`](apps/api/src/entities/deferred/CdrInvoice.ts), [`CdrLineItem.ts`](apps/api/src/entities/deferred/CdrLineItem.ts) → `apps/api/src/entities/`; fix cross-imports; register in [`data-source.ts`](apps/api/src/db/data-source.ts) + [`entities/index.ts`](apps/api/src/entities/index.ts).
4. Update [`docs/cdr-deferred-clinical-entities.md`](docs/cdr-deferred-clinical-entities.md): phase 2c live; deferred list empty.

**No schema extensions in v1.** Extra CSV fields (CPT Code, Type, Subtype, Payment Source, Staff, Clinic, Cost, tax columns) stay in `cdr_source_capture.raw_payload` until a use case promotes them.

---

## Capture + projection model

### Record kind: `invoice`

One capture row per **grouped invoice** (not per CSV row). Payload shape stored in `raw_payload`:

```ts
type SunoCsvInvoicePayload = {
  id: string; // Invoice No.
  service_date: string; // ISO date from Service Date
  status: string; // raw CSV Status
  clinic: string | null;
  patient: { id: string }; // Patient ID only — strip name/phone from slim capture
  staff: string | null;
  payment_source: string | null;
  payment_source_name: string | null;
  lines: SunoCsvLinePayload[]; // one entry per CSV row in group
};
```

**Hash recipe** ([`sunoInvoiceCsvHashRecipe.ts`](apps/api/src/cdr/adapters/suno/sunoInvoiceCsvHashRecipe.ts)): allowlist canonical fields on header + each line (item, cpt, quantities, money cents, status, serial_number, delivered_at). Exclude noisy columns (Tags, Referral Source display strings) if they churn without financial meaning.

### Fact projection

| `cdr_invoice` column | Source                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `ehr_id`             | Invoice No.                                                                                                   |
| `patient_id`         | resolve `(org_id, ehr_system, Patient ID)`                                                                    |
| `issued_at`          | Service Date                                                                                                  |
| `total_amount_cents` | sum of line `line_total_cents` in group                                                                       |
| `status`             | map CSV Status via table above — raw label preserved in capture |
| `currency`           | `USD`                                                                                                         |

| `cdr_line_item` column | Source                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ehr_id`               | `{invoiceNo}:{lineOccurrenceKey}` — see below |
| `invoice_id`           | FK from upserted invoice                                                                                     |
| `description`          | Item                                                                                                         |
| `quantity`             | Quantity                                                                                                     |
| `unit_amount_cents`    | Unit Price                                                                                                   |
| `total_amount_cents`   | Line Total                                                                                                   |

### Line `ehr_id` — duplicate rows within an invoice

The sample export has **210 invoices** where multiple lines share the same `(Item, Type, Subtype, CPT Code, Serial Number, Unit Price, Quantity, Line Total)` — typical on bilateral HA dispenses (e.g. invoice `3389063` has two identical `Starkey Power Dome MED` accessory lines with no serial). A naive content hash collides.

**Strategy:** within each invoice group, assign a **1-based occurrence index** among lines sharing the same `lineBaseKey`:

```ts
lineBaseKey = canonicalJson({
  item, type, subtype, tier, cpt_code, serial_number,
  unit_price_cents, quantity, line_total_cents,
  delivered_at, repair_warranty, loss_damage_warranty,
})
lineOccurrenceKey = `${lineBaseKey}:${occurrence}`  // occurrence = 1, 2, … among duplicates
ehr_id = `${invoiceNo}:${lineOccurrenceKey}`
```

Lines are processed in **CSV file order** within the group so occurrence assignment is deterministic. The grouped capture payload preserves that order in `lines[]` so the hash reflects occurrence structure — reordering rows in a re-export changes the hash (acceptable; triggers re-project).

**Re-import line deactivation:** when an invoice group's line set changes, any existing `cdr_line_item` rows for that invoice whose `ehr_id` is absent from the new group get `deactivated_at = NOW(3)` (soft-delete stale lines).

**Patient missing:** increment `records_skipped`; do not write invoice/lines for that group.

---

## Import service

New [`CdrBillingCsvImportService.ts`](apps/api/src/services/cdr/CdrBillingCsvImportService.ts) — separate from `CdrHarvestService` (different mechanism, no SunoClient).

```ts
runBillingCsvImport({
  orgId,
  actorUserId,
  fileName,
  csvText,
}): Promise<{ runSlug }>
```

Flow:

1. `assertOrgEligibleForCdrWrite(orgId)`
2. Parse CSV → `GroupedInvoice[]` via [`sunoLineItemsCsvParser.ts`](apps/api/src/cdr/adapters/suno/sunoLineItemsCsvParser.ts)
3. Insert `cdr_ingestion_run` (`import_mechanism = batch_file`, `ehr_system` from org, `source_ref = fileName`, `status = running`)
4. For each grouped invoice (sequential, in-process — file sizes are modest):
   - Build slim payload + hash
   - `upsertCdrSourceCapture({ ehrRecordKind: 'invoice', ehrRecordId: invoiceNo, … })`
   - On `wasNew` **or** hash changed: re-project invoice + upsert all lines + deactivate removed lines
   - On duplicate hash: capture bump only (same as API harvest)
5. Finalize run counts: `records_seen` = CSV row count; `records_written` = new/changed invoice captures; `errors_summary.records_*_by_kind` includes `{ invoice, line_item }` written/skipped counts
6. Audit `cdr_ingestion_run.finish`

Chunking inside one transaction per invoice group (not whole file) to bound lock time.

### Idempotency across overlapping uploads

**Yes** — uploading multiple CSVs that cover the same date range does **not** duplicate fact rows when invoice content is unchanged.

| Scenario | Behavior |
|----------|----------|
| Same `Invoice No.`, identical grouped payload (hash match) | `cdr_source_capture` upsert bumps `last_seen_at` / `seen_count` only; **no new capture row**; fact rows (`cdr_invoice`, `cdr_line_item`) are **not** re-written. |
| Same invoice, content changed (status, amounts, line added/edited) | New hash → new capture row → invoice + lines **re-projected in place** via existing `(org_id, ehr_system, ehr_id)` upsert keys. |
| Same invoice in upload B but absent from upload A | Normal insert on first sighting. |
| Invoice in upload A, absent from narrower upload B | **No deactivation** — skipped invoices in a file are not interpreted as deleted (export scope is opaque). Only lines **removed from a re-uploaded invoice group** deactivate. |
| Two uploads, both contain invoice `3389063` with same data | One capture row, one invoice row, same line rows — deduped. |

Each upload still creates a **new** `cdr_ingestion_run` (`batch_file`); `records_written` counts only **new or changed** captures (`wasNew`), so overlapping re-uploads show low write counts.

**Caveat:** line occurrence assignment follows **CSV row order** within each invoice group. If Suno re-orders identical duplicate lines between exports (same content, different order), the hash may change spuriously and trigger a re-project even though business data is unchanged. Document in ops FAQ; acceptable for v1 — rare in practice if Suno export order is stable.

**Tests must cover:** (1) import file A then file B with overlapping identical invoices → capture count unchanged, `records_written` ≈ 0 for B; (2) B changes one invoice status → exactly one new capture, invoice fact updated, not duplicated.

---

## API + UI

### Upload route (operator-only)

Add to [`apps/api/src/routes/orgs.ts`](apps/api/src/routes/orgs.ts):

```
POST /api/orgs/:slug/ehr-connection/import-billing-csv
Content-Type: text/csv
Body: raw CSV bytes (limit ~10 MB via express.text middleware on this route only)
Optional header: X-Import-Filename (defaults to billing-import.csv)
→ 202 { runSlug }
```

Implement in [`orgEhrConnectionController.ts`](apps/api/src/controllers/orgEhrConnectionController.ts). No new npm dependency — use route-scoped `express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' })`.

Extend [`packages/types/src/api/orgEhrConnections.ts`](packages/types/src/api/orgEhrConnections.ts):

- Add `invoice` / `line_item` to `countsByKind` shapes in run summaries
- `OrgEhrConnectionImportBillingCsvResponse = { runSlug }`

Extend [`packages/api-client/src/orgEhrConnections.ts`](packages/api-client/src/orgEhrConnections.ts) with `importBillingCsv(orgSlug, csvText, fileName?)`.

### Clinical Data Review

Extend [`packages/types/src/api/cdrPatients.ts`](packages/types/src/api/cdrPatients.ts):

```ts
type CdrPatientInvoiceItem = {
  slug: string;
  issuedAt: string | null;
  status: string | null;
  totalAmountCents: string | null;
  currency: string;
  lineItems: Array<{
    slug: string;
    description: string | null;
    quantity: string | null;
    unitAmountCents: string | null;
    totalAmountCents: string | null;
  }>;
  latestCapture: CdrSourceCaptureSummary | null; // PHI-gated rawPayload
};
```

Load in [`cdrPatientController.get`](apps/api/src/controllers/cdrPatientController.ts): query invoices for patient (cap 50, `ORDER BY issued_at DESC`), batch-load line items per invoice.

New [`InvoicesCard.tsx`](apps/web/src/components/clinicalReview/PatientDetail/InvoicesCard.tsx) — table of invoices with expandable line items; money formatted as dollars from cents.

### EHR connection panel

Add to [`EhrConnectionPanel.tsx`](apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx):

- File input accepting `.csv`
- **Import billing CSV** button → POST upload → poll runs table
- Helper text: export path in Suno UI (Reports → Line Items) + link to ops doc

---

## Tests

All fixtures **inline synthetic CSV** in test files — never read `_sandbox/` ([workspace rule](.cursor/rules/no-sandbox-in-tests.mdc)).

| Area                                   | Cases                                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `sunoLineItemsCsvParser.test.ts`       | Exact 42-column header; `$1,500.00` and plain `0.00` → cents; grouping; bilateral duplicate Item rows (no serial) → distinct occurrence keys; empty file error |
| `sunoInvoiceCsvHashRecipe.test.ts`     | Identical group re-hash stable; status change → different hash                                                                           |
| `sunoInvoiceProjections.test.ts`       | Status mapping; total = sum of lines                                                                                                     |
| `CdrBillingCsvImportService.test.ts`   | Happy path; patient missing → skipped; re-import same file → dedup (no new captures); re-import with line removed → `deactivated_at` set; **two uploads with overlapping identical invoices → no duplicate fact rows** |
| Integration `billingCsvImport.test.ts` | Operator-only; run row has invoice/line_item counts; patient detail returns invoices                                                     |
| Web `InvoicesCard.test.tsx`            | Renders invoice total + line count                                                                                                       |

---

## CSV v1 limitations (document explicitly)

These are intentional tradeoffs for the first billing slice. **Every doc update below must surface them** so operators and engineers do not assume parity with `api_harvest` clinical kinds.

| Limitation | Impact |
|------------|--------|
| **Manual operator workflow** | Someone must export from Suno UI (Reports → Line Items) and upload CSV — no "Run sync now" billing equivalent. |
| **No live Suno API** | Import does not use bearer token or `SunoClient`; stale data until the next upload. |
| **Patients must pre-exist** | Rows whose `Patient ID` is not in `cdr_patient` skip the whole invoice (no inline patient create from CSV names). Run clinical sync first. |
| **Synthetic line `ehr_id`** | Lines use `{invoiceNo}:{occurrenceKey}` because the CSV has no stable Suno line-item id. Bilateral dispenses need an occurrence index among duplicate rows (see sample: 210/829 invoices). |
| **Fragile header contract** | Parser rejects files whose header row ≠ exact 42-column names. A Suno export format change breaks import until adapter update. |
| **Export scope is opaque** | The CSV reflects whatever date/filter the operator chose in Suno UI — not necessarily full practice history. Overlapping re-exports dedupe at capture layer but still cost operator time. |
| **Invoice total derived** | `cdr_invoice.total_amount_cents` = sum of line `Line Total` values; there is no separate invoice-level total column in the export. |
| **Rich fields stay in capture** | CPT, payment source, staff, clinic, tax, cost, adjustments remain in `raw_payload` only — not queryable as discrete columns until promoted. |
| **No payment entity** | `Line Amount Paid` / `Line Amount Adjusted` are stored in capture JSON only; no `cdr_payment` table. |
| **Re-import soft-deletes lines** | Lines absent from a re-uploaded invoice group get `deactivated_at` set; rows are never hard-deleted (HIPAA retention). |
| **PHI in transit** | CSV contains patient names; treat uploads like any PHI-bearing file (HTTPS, access control, no logging of file body). Slim capture strips names before persisting to `cdr_source_capture`. |

---

## Documentation updates

Each file gets concrete additions in this slice — not a passing mention.

### [`docs/cdr-deferred-clinical-entities.md`](docs/cdr-deferred-clinical-entities.md)

- Move `cdr_invoice` / `cdr_line_item` from "Still deferred" to **Phase 2c live**.
- Update phase diagram; note deferred migration file emptied or removed.
- Add row: billing ingest = **`batch_file`** (CSV), not `api_harvest`.
- Link to limitations + API migration sections in architecture and suno sync docs.

### [`docs/clinical-data-repository-architecture.md`](docs/clinical-data-repository-architecture.md)

- Flip phase table: **2c live** with migration `1745645100012`.
- New section **§ Billing import (CSV v1)** covering:
  - `import_mechanism = batch_file`; `ehr_record_kind = invoice` (grouped payload with embedded `lines[]`).
  - Grouped capture model vs per-row API captures (future).
  - Synthetic line `ehr_id` + occurrence index rationale.
  - Transaction boundary (one invoice group per transaction).
- New section **§ Billing CSV limitations** — table from [CSV v1 limitations](#csv-v1-limitations-document-explicitly) above.
- New section **§ Billing — path to API harvest** — summary + link to suno sync vendor checklist (see below).
- Update ingest pipeline diagram/list: billing is **not** in `CdrHarvestService` / `HARVEST_ORDER`.

### [`docs/clinical-data-repository-operations.md`](docs/clinical-data-repository-operations.md)

- Update **V1 scope** paragraph: billing live via CSV upload (not deferred).
- New FAQ entries:
  - "Why don't invoices appear after sync?" → need CSV import + patient must exist.
  - "Can I re-upload the same file?" → yes, dedup; changed rows re-project; removed lines deactivated.
  - "Can I upload overlapping date ranges?" → yes; unchanged invoices dedupe (no duplicate rows); each upload creates a new run; `records_written` reflects only new/changed captures.
  - "What's missing vs Suno?" → manual export, no automatic refresh.
- Glossary: add **batch_file** run (file upload import) distinct from **api_harvest**.

### [`docs/suno-cdr-patient-sync.md`](docs/suno-cdr-patient-sync.md)

- Scope: move billing from deferred to live (**CSV v1**).
- New section **§ Billing — Line Items CSV (v1)**:
  - Export path (Suno UI Reports → Line Items).
  - Full 42-column mapping table (from plan).
  - Status mapping (`Completed` → `completed`, etc.).
  - Grouped invoice capture shape + hash recipe notes.
  - Synthetic line `ehr_id` / occurrence rule.
- New section **§ Billing — limitations (CSV v1)** — operator-facing summary of manual workflow and pre-requisites.
- New section **§ Billing — future API harvest** — vendor ask checklist + migration considerations (see below).
- Remove or update "Still deferred: billing" line in scope header.

### [`docs/cdr-ingest-and-clinical-review-operations.md`](docs/cdr-ingest-and-clinical-review-operations.md)

- New section **Import billing CSV** (after clinical sync section):
  - Step-by-step: export from Suno → Platform admin → EHR connection → choose file → Import.
  - Prerequisites: patients synced; expect skipped count for unknown Patient IDs.
  - How to read run results (`invoice` / `line_item` counts in `errors_summary`).
  - Re-import behavior (dedup, deactivation).
  - Explicit note: **not** part of "Run sync now".
- Link to limitations in architecture doc.

### [`README.md`](README.md)

- Clinical data section: phase 2c billing live (CSV import); fix stale "phase-2b billing deferred" line if still present.

### [`apps/api/src/entities/deferred/README.md`](apps/api/src/entities/deferred/README.md)

- Remove `cdr_invoice` and `cdr_line_item` from deferred list once activated.

---

## Moving to API-based harvest (future — document now)

When Suno ships partner billing endpoints, a follow-up slice replaces or supplements CSV import. Document these considerations **in architecture + suno sync docs now** so the CSV adapter does not paint us into a corner.

### Vendor ask checklist (for Suno)

- [ ] Partner endpoints: `/v1/invoices/`, `/v1/sales/`, or `/v1/line-items/` — confirm canonical resource model (invoice header + nested lines vs flat line list).
- [ ] Stable **line-item id** per row (eliminates synthetic occurrence `ehr_id`).
- [ ] Pagination (`limit`/`offset` + `next`) and practice scoping (same as other v1 lists).
- [ ] Date-window filters (`from_moment` / `to_moment` or `service_date` range) for incremental backfill — expect same constraints as appointments.
- [ ] `updated_at` or equivalent for incremental sync without full re-export.
- [ ] Status enum documentation (confirm CSV values match API).
- [ ] OpenAPI / Swagger spec (doc already says "contact us").

### Engineering migration considerations

| Topic | CSV v1 today | API harvest target |
|-------|--------------|-------------------|
| **Import mechanism** | `batch_file` | `api_harvest` via `CdrHarvestService` (or parallel service sharing capture upsert) |
| **Record kinds** | One `invoice` capture with embedded `lines[]` | Likely `invoice` + `line_item` separate kinds **or** same grouped model if API returns nested sale — decide after spec review |
| **`ehr_id` on lines** | Synthetic `{invoiceNo}:{occurrenceKey}` | Native Suno line id → **one-time backfill or coexistence strategy** required; bump `hash_version` on adapter recipes |
| **Hash recipes** | `sunoInvoiceCsvHashRecipe` v1 | New `sunoInvoiceV1HashRecipe` / `sunoLineItemV1HashRecipe`; old CSV captures remain at v1 |
| **Harvest order** | N/A (file upload) | After `patient` (invoices reference patients); possibly after `visit` if API links service date → appointment |
| **Windowed pull** | N/A | Reuse `harvest_state` pattern from appointments (`forwardThroughMoment` / backfill) if API requires date windows |
| **Dedup** | Same `cdr_source_capture` key | Unchanged mechanism; recipe version bump starts new namespace |
| **Column promotion** | CPT, payment source, clinic, staff in JSON only | Project to discrete columns + `@quiver/types` vocabularies (`INVOICE_STATUSES`, `LINE_ITEM_TYPES`) once API shape confirmed |
| **Inline patient upsert** | Skip if missing | Same as visit harvest — optional embed upsert if API includes patient block |
| **UI** | Manual CSV upload remains valid fallback | Add billing to "Run sync now" counts; keep CSV upload for one-off backfill / vendor outage |
| **Tests** | Inline CSV fixtures | Synthetic JSON fixtures per API contract (never `_sandbox`) |

### Data coexistence during transition

- CSV-imported rows with synthetic line `ehr_id`s **remain valid** after API harvest ships; do not bulk-delete.
- When API provides native ids, options (decide in API slice): (a) upsert parallel rows and deactivate CSV-sourced duplicates matched by `(invoice ehr_id, line content)` heuristic, or (b) one-time migration script rewriting `ehr_id` where match confidence is high.
- Document chosen strategy in the API slice plan; CSV doc should warn that line slugs/`ehr_id` may change once API lands.

### Out of scope for both CSV v1 and initial API slice

- Payment / adjustment / refund entities (CSV has amounts; no normalized payment table).
- QuickBooks / ERA sync (Suno clinic settings reference QBO; not in export).
- Org-level financial rollups for investor/stakeholder shells (separate from Clinical Data Review patient embed).

---

## Future follow-up (not this slice)

- Implement API harvest once Suno partner billing endpoints are confirmed.
- Promote high-value fields (`cpt_code`, `payment_source`, `location_id`, `visit_id`) to discrete columns after API shape is known.
- `INVOICE_STATUSES` / line-type vocabularies in `@quiver/types`.
- Stakeholder-safe financial views without full PHI (acquisitions / portfolio shells).
