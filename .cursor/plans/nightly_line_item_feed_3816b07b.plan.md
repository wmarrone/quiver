---
name: ""
overview: ""
todos: []
isProject: false
---

---
name: Nightly line-item feed money and delivery
overview: Fix the nightly line-item feed so invoiced and delivered dollars exist at all: declarative per-kind column tables, exact headers, deliveredAt null-wipe, and a purge-and-reprocess job. Standalone prerequisite for the current-month performance dashboard.
todos:
  - id: feed-column-table
    content: "Add a declarative per-kind column table so header name, hash participation, and required-header validation derive from one entry per column (R3.5), split across two layers because R1.1 forbids packages importing from apps: packages/types holds header plus required plus the bulk-kind key (the splitter needs these via resolveSunoInboundKind) and nothing entity-shaped, e.g. { header: 'item_amount', required: true }, while the API layer holds the header-keyed mapping where field typed as keyof CdrLineItem, the value-parser tag, and hash participation are legal, e.g. { header: 'item_amount', field: 'totalAmountCents', value: 'money', hash: true }; add a test asserting every API-side mapping entry references a header the types-side table declares, so the split cannot become the same drift in a new shape; the generic driver does not subsume ehrUpdatedAt stamping, discardedAt, or importer FK resolution (appointment_id to visit_id, clinic_id to location_id) and those stay in the importers; keep required to identity columns plus item_amount so an ordinary vendor change does not park the file"
    status: pending
  - id: feed-exact-headers
    content: Remove case folding and space-to-underscore rewriting from cellAt, the per-row reader, keeping only BOM/CR/whitespace trimming; this is narrower than it looks because impliedBulkKind and the hearing_aid required-header set already declare Title Case headers verbatim, so do not rewrite kind detection, which already works
    status: pending
  - id: port-line-item
    content: Port line_item to the table with all currently dropped columns (item_amount, item_price, item_quantity, item_cpt_code, item_taxable, item_tax_amount, item_delivered_at, item_returned_at, item_exchanged_at, referral_source, sub_referral_source, sale_assigned_tags which the projection currently asks for as assigned_tags, both patient_product_*_date); no migration needed since every one of these already has a column on CdrLineItem; keep amount_adjusted and the API-only payer-split fields excluded; bump SUNO_LINE_ITEM_FEED_HASH_VERSION to 2 - NOT so history re-applies, since the purge deletes those captures and there is no history left to re-key, but because the version is part of the capture unique key and one version number must not mean two different hash algorithms, so captures written after the reprocess are v2 and a later delta whose only change is item_delivered_at produces a new capture instead of being skipped
    status: pending
  - id: port-remaining-kinds
    content: Port the remaining seven kinds to the table in one PR so the old lookup helper is deleted, each with its own verbatim-header test; patient, appointment, and sale are already correct and are mechanical; refund recovers payment_method and region, adjustment recovers payer_type, and payment drops its phantom region read, and each recovered field needs that kind's own hash-version bump since a newly mapped column outside the hash repeats the original defect; hearing_aid carries the cellAt regression risk and gets a test pinning its verbatim Title Case header set, but do NOT map its Status or Delivered At columns and do NOT bump SUNO_HEARING_AID_FEED_HASH_VERSION
    status: pending
  - id: unmapped-column-audit
    content: While porting, record every vendor column left unmapped as an explicit decision (the patient feed ships ~50 columns and its projection reads 14) without expanding scope by mapping new fields; explicitly record hearing_aid Status and Delivered At as deliberately unmapped, because CdrPatientDevice has no column for either (only serial_number and is_in_use) so mapping them would mean a migration, and nothing in Part B needs them since fit-but-not-delivered is answered by cdr_line_item.delivered_at
    status: pending
  - id: feed-tests
    content: "Add tests using inline synthetic fixtures only (nothing from _localdata or _sandbox): a no-phantom-header assertion that every declared header appears in that kind's pinned verbatim header set, which is the one assertion that would have caught this bug on day one and also catches region being declared on the wrong kind; derivation invariants that every hash-true entry reaches the generated hash keys and every required-true entry reaches the generated required headers; projection asserting totalAmountCents, unitAmountCents, quantity, cptCode, and deliveredAt populate from real vendor header names while amount_adjusted stays undefined; two rows differing only in item_delivered_at hashing differently; a file missing item_amount yielding headerError and importing zero rows rather than null money; and an invoice with two feed line items summing to expected cents"
    status: pending
  - id: delivered-at-null-wipe
    content: "Fix a live defect that would otherwise recover delivery dates and lose them again on the next harvest tick, and land it in Part A. Verified chain: deliveredAt is SHARED in ownershipMap.ts line 155 so it is subject to the timestamp comparison, unlike serialNumber which is CSV (line 134) and therefore never copied from the api channel by applyChannelOwned; compareInstants is a >= b so an equal or newer incoming stamp wins; copyKeys in if-present mode skips only an absent key or undefined, so a null IS copied; and the API projector sunoSaleItemProjections.ts, which CdrHarvestService calls on the api channel, sets deliveredAt = parseIsoDateTime(payload.delivered_at) where parseIsoDateTime returns Date or null, so the key is always present and a field Partner v1 does not return becomes an explicit null. Result: a CSV row setting delivery followed by a harvest at or after its stamp writes deliveredAt null, and the harvest runs every 30 minutes against a nightly feed so this is continuous in steady state. That file already states the rule it breaks - line 32 reads Omit serial/tier/referral because Partner v1 does not carry them and writing null would wipe, and those fields are correctly absent - so apply that same rule fifteen lines later to returnedAt, exchangedAt, and deliveredAt, which is three fields not one since returnedAt and exchangedAt are SHARED too (ownershipMap lines 153 and 154). Do NOT change sunoInvoiceProjections.ts, the attended Reports upload mapper on the ui_report channel, which mergeEqualTrust applies unconditionally by design and whose Line Items report genuinely carries delivery. Run order is NOT a mitigation - if the harvest lands first with a later stamp, the CSV shared fields are rejected and delivery never applies at all, so both orders can lose depending on stamps we do not control. Fix by distinguishing absent from null: emit no deliveredAt key when the API payload lacks the field, and null only when the API explicitly reports it cleared. Write the failing test first - CSV row with delivery set, then harvest row with a newer stamp and no delivered_at, assert the CSV date survives"
    status: pending
  - id: feed-architecture-doc-patch
    content: Patch docs/suno-file-feed-architecture.md in the SAME PR as the projection, because it is the live contract for this area and its header inventory is part of what let the defect persist; the post-launch replay ADR is a separate concern and does not cover this. The line_item.csv inventory currently lists only item_type, item_subtype, product_tier, serial_number, supplier_price, amount_paid, amount_adjusted, and warranty expirations, so a reader would reasonably conclude the feed carries no money or delivery at all - add item_amount, item_price, item_quantity, item_cpt_code, item_taxable, item_tax_amount, item_delivered_at, item_returned_at, item_exchanged_at, referral_source, sub_referral_source, and sale_assigned_tags. Keep the existing amount_adjusted rollup caveat and the payer-split API-owned note, both correct. Record the deliveredAt null-wipe fix in the ownership / equal-trust section, since each-column-is-csv-api-or-shared is where the next person will look to understand why a delivery date moved. The page is in the operator-docs manifest so run pnpm updocs in the same change
    status: pending
  - id: reprocess-aging-exemption
    content: Add a nullable reprocess_requested_at to cdr_inbound_file and have shouldAgeBillingWindowFromNightKey return false while it is set, following the documented shouldAgeHearingAidWindowFromNightKey precedent, so a multi-tick reprocess of files older than 14 days cannot age itself into gap; record the accepted cost that such a file stays importing rather than gap and must stay visible on the pipeline card; CLEAR the flag when the file reaches consumed (equivalently when imported_at is later than reprocess_requested_at) because otherwise the exemption is permanent and the gap detection we rely on afterward never returns
    status: pending
  - id: cdr-billing-reprocess-job
    content: "Add apps/api/src/jobs/cdr-billing-reprocess/run.ts modeled on jobs/precompute/run.ts, with --dry-run and a REQUIRED --org (unlike precompute, which may run all orgs; a destructive job with an optional selector is one missing argument from purging the platform); delete facts first because fact-to-capture FKs and cdr_line_item.invoice are RESTRICT: cdr_payment, cdr_adjustment, cdr_line_item, then cdr_invoice; then delete cdr_source_capture rows for every billing kind that could hash-skip, named explicitly - feed kinds invoice_feed, line_item_feed, payment_feed, refund_feed, adjustment_feed, plus bare line_item (written by CdrHarvestService) and bare invoice and payment (written only by the attended break-glass uploads CdrBillingCsvImportService and CdrPaymentsCsvImportService, since CdrHarvestService's HarvestKind union contains neither) - because any surviving capture with an unchanged payloadHash makes that row hash-skip and never rebuild; note deleting bare invoice and payment removes a blocker, not a source, as nothing replays those break-glass uploads; accepted per explicit decision that this also removes facts originating from attended operator CSV uploads, which have no re-drive path; do NOT delete patient_feed, visit_feed, hearing_aid_feed, or the patient, visit, patient_device, patient_measure, patient_policy, appointment_type harvest captures; then clear import_status, import_cursor_row, and per-file counters and set reprocess_requested_at, scoped by a practice join since cdr_inbound_file has NO org_id and is keyed by suno_practice_id, so resolve Org.ehrPracticeId and add a test seeding two practices asserting the untargeted one is untouched; purge and reset ship as one job so no run leaves an org with no billing data and no queued rebuild; dry-run prints per-table row counts without deleting; touch no IWMS table, no location_ehr_link, no cdr_patient, cdr_visit, cdr_patient_measure, or reference table; device invoice/line_item links null themselves via onDelete SET NULL"
    status: pending
  - id: reprocess-job-prod-runner
    content: Add scripts/cd/cdr-billing-reprocess-taskdef.template.json and scripts/cd/run-cdr-billing-reprocess-task.sh following run-migration-task.sh and run-precompute-task.sh, since prod Aurora is private with no Data API enabled, no bastion, no VPN, no SSM endpoints, and enable_execute_command false, making a one-off Fargate task the only path and hand-run SQL impossible; audit via the convention identity architecture section 8 already documents at line 722 - standalone jobs call appendAuditEvent with actor_user_id null, recordAuditEvent is the preferred entry point that falls back to it when there is neither request nor bound writer, ipAddress supplied explicitly as 0.0.0.0 matching the documented request-path fallback, actorOrgId and effectiveOrgId set to the purged org, per-table counts in details, no PHI in details - so do NOT invent a second convention; document the procedure in docs/cdr-ingest-and-clinical-review-operations.md alongside the existing one-off runners
    status: pending
  - id: reprocess-redrive
    content: "The CSV re-drive IS the rebuild - it is how sale/invoice, payment, refund, and adjustment all come back, and the practice folders under _localdata/temp2 are that rebuild. It needs no new mechanism: PATCH /api/orgs/:slug/ehr-connection/pending-file-import sets pending_file_import_at and is already wired to Import pending files now in FilePipelinePanel, and run-cdr-harvest-task.sh with CDR_HARVEST_ORG forces a wake rather than waiting for the 30-minute schedule; ordering is free since canConsumeWindow forces oldest-first; watch progress on the existing file pipeline panel rather than building a second progress view. An HTTP sync afterwards is OPTIONAL and is not how invoices or payments return: CdrHarvestService writes only line_item in billing (its HarvestKind union has no invoice and no payment), so POST /api/orgs/:slug/ehr-connection/sync is an extra dual-write pass for intra-day line-item freshness and payer-split hydration, which is API-owned and on no CSV. Run it only after the files reach consumed and only once the delivered-at-null-wipe fix is in, since that pass is precisely the one that would otherwise null out recovered delivery dates. Also verify the billing_ids_remapped_at dispatch gate still opens once billing facts are gone, per the existing test named does not dispatch billing kinds while the remap stamp is null and facts exist"
    status: pending
  - id: precompute-rebuild
    content: Rebuild rpt_org_planner_metric_snapshot after reprocessing and verify org 72 invoiced dollars are non-zero and delivered_at coverage rises from 57 rows
    status: pending
  - id: post-launch-replay-adr
    content: "Record the in-place replay gap as a short ADR plus a note in docs/suno-file-feed-architecture.md, covering the missing applyCsvOnlyFeedRow record-stamp guard and why purge-and-reprocess only works pre-launch; do not build the replay now. The ADR MUST state the apply-path split correctly - dual-written via applyFeedRow and mergeEqualTrust are patient, visit, and line_item; CSV-only via applyCsvOnlyFeedRow with a blind Object.assign and no stamp comparison are invoice/sale, payment, refund, and adjustment; hearing_aid is an overlay through applyHearingAidFeedRow - because the guard is missing ONLY on those four CSV-only kinds, and an ADR repeating the intuitive-but-wrong grouping would send someone to add a redundant guard to line_item while leaving the real gap open. The ADR MUST also name the hard-delete exception, since AGENTS.md permits hard-delete only where a named exception exists: pre-launch, one org at a time, billing facts plus the feed and harvest billing captures, explicitly not patients, visits, devices, measures, or any IWMS table; without that entry the job is a standing violation of the soft-delete hard line rather than an approved exception"
    status: pending
isProject: false
---

# Nightly line-item feed: money and delivery

Standalone prerequisite PR for [Current-month performance dashboard (Part B)](current_month_performance_5c4a9d91.plan.md). None of that dashboard's headline numbers exist without this.

Subject to [AGENTS.md](AGENTS.md) and [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md).

## Part A (prerequisite PR): nightly line-item feed drops money and delivery fields

### The defect

**Root cause: the feed projection was written against the UI-report export's column names.** Two projection sets already exist, and that split is correct — keep it, do not add a third:

- **Upload / break-glass path** — [`sunoLineItemsCsvParser.ts`](apps/api/src/cdr/adapters/suno/sunoLineItemsCsvParser.ts) parses the Reports -> Sales -> Line Items export into a typed payload, then [`projectCdrLineItemFromSunoCsv`](apps/api/src/cdr/adapters/suno/sunoInvoiceProjections.ts) maps it. This path is **complete** (delivery dates, tax, referral source all mapped) and validates all 42 columns positionally and case-sensitively via `assertHeaderMatches`, so it throws on drift.
- **Nightly feed path** — [`projectBillingFeed.ts`](apps/api/src/services/cdr/sunoFeed/projectBillingFeed.ts) reads raw cells by header name through `cellAt`, which returns `''` for an unknown header, and `setIfPresent` then skips the empty value. Silent.

The UI-report headers are Title Case (`'Unit Price'`, `'Line Total'`, `'CPT Code'`, `'Quantity'`, `'Delivered At'`). Passed through `sunoHeaderLookupKey` (lowercase, spaces -> underscores) they become `unit_price`, `line_total`, `cpt_code`, `quantity` — exactly the names the feed projection asks for. The nightly feed uses `item_`-prefixed snake_case instead, so nothing matches.

### Verified gap report

Headers are byte-identical across all 89 sample files in both practices and every night, so the vendor header set is a stable contract worth pinning. Comparing each projection's header references against the actual files:

- **`line_item`** — 12 phantom reads. Silently lost: `item_amount`, `item_price`, `item_quantity`, `item_cpt_code`, `item_taxable`, `item_tax_amount`, `item_delivered_at`, `item_returned_at`, `item_exchanged_at`, both `patient_product_*_warranty_expiration_date`, `sale_assigned_tags` (read as `assigned_tags`), `referral_source`, `sub_referral_source`.
- **`refund`** — `payment_method` and `region` exist in the file and on `CdrPayment`, but the projection never reads them.
- **`adjustment`** — `payer_type` exists in the file and on the entity, never read.
- **`payment`** — reads `region`, which this kind does not send. Harmless today, but it is the same field the refund projection *should* read and doesn't. The field is wired to the wrong kind.
- **`sale`**, **`patient`**, **`appointment`**, **`hearing_aid`** — no phantom reads. Their unmapped columns are either resolved in the importer (`appointment_id`, `clinic_id`, `appointment_type`), deliberately excluded (`total` / `payments` / `balance` rollups, `hearing_test_conducted`), or API-owned (device identity fields).

Only `line_item` blocks this work, but the same class of defect is live in three other kinds, which is the argument for fixing the mechanism rather than the symptom.

[`csvRow.ts`](apps/api/src/services/cdr/sunoFeed/csvRow.ts) has no aliasing, so these `line_item` columns are silently discarded:

- `item_amount` (asked for `total`) -> `totalAmountCents`
- `item_price` (asked for `unit_price`) -> `unitAmountCents`
- `item_quantity` (asked for `quantity`) -> `quantity`
- `item_cpt_code` (asked for `cpt_code`) -> `cptCode`
- `item_taxable`, `item_tax_amount` -> `taxable`, `lineTaxCents`
- `item_delivered_at`, `item_returned_at`, `item_exchanged_at` -> never read
- `patient_product_manufacturer_warranty_expiration_date`, `patient_product_loss_damage_warranty_expiration_date` (asked for short names)
- `referral_source`, `sub_referral_source` -> line-level channel attribution, never read despite the columns being documented as coming from the Line Items CSV
- `sale_assigned_tags` (projection asks for `assigned_tags`) -> `assignedTags`

**No migration is required.** Every field above already has a column on [`CdrLineItem.ts`](apps/api/src/entities/CdrLineItem.ts) (`total_amount_cents`, `unit_amount_cents`, `quantity`, `cpt_code`, `taxable`, `line_tax_cents`, `delivered_at`, `returned_at`, `exchanged_at`, both warranty dates, `referral_source`, `sub_referral_source`). The schema is correct; only the projection is wrong. This is a one-line-per-field change plus the hash work below.

Two vendor columns have no column and need none: `item_discount` (derivable, since `item_amount` is already the net extended amount — `price x qty - discount`, plus tax on taxable items) and `external_account` / `item_created_by` (unused by any metric here).

Evidence: org 72 (Suno practice 4204) has 32,999 CSV-sourced line items, all with `total_amount_cents IS NULL`; [`recomputeInvoiceTotals.ts`](apps/api/src/services/cdr/sunoFeed/recomputeInvoiceTotals.ts) therefore stamps $0, and May/Jun/Jul 2026 each report $0.00 across ~500 invoices. Database-wide only 57 line items have `delivered_at`.

Reconciliation check: `SUM(item_amount)` per sale equals the vendor's own `sale.total` for 106,694/106,769 sales (1663) and 15,883/16,043 (4204). That same `sale.total` is what the Sage relay republishes, so this fix makes the dashboard agree with accounting.

### Stay excluded (deliberate, do not "fix")

- `amount_adjusted` -> adjustment detail lives in `cdr_adjustment`; a test asserts `lineAmountAdjustedCents` stays undefined.
- `patient_responsibility`, `insurer_responsibility`, `billable` -> API-only fields.
- `sale.total` / `payments` / `adjustments` / `refunds` / `balance` -> prohibited as fact columns; invoice total stays a derived active-child sum.

### The real fix: one declarative column table per feed kind

Do not patch the three lists. **Replace name-guessing with an explicit descriptor table**, which is what R3.5 in [engineering-standards.md](docs/dev/engineering-standards.md) requires: behaviour keyed off a discriminant lives in one place per variant, "so adding a variant is one new entry, not an archaeology exercise."

Today one line-item field is spread across three hand-maintained lists that must agree and don't:

- the reader in [`projectBillingFeed.ts`](apps/api/src/services/cdr/sunoFeed/projectBillingFeed.ts) — which header to read and how to parse it
- `LINE_ITEM_FEED_HASH_KEYS` in [`feedHash.ts`](apps/api/src/services/cdr/sunoFeed/feedHash.ts) — which columns count as a change
- `SUNO_FEED_KIND_REQUIRED_HEADERS` in [`sunoFeed.ts`](packages/types/src/sunoFeed.ts) — which columns must exist

Their divergence produced both halves of this defect. Collapse them into one entry per column:

```ts
// packages/types/src/suno/feedColumns.ts — shared with the splitter, nothing entity-shaped
{ header: 'item_amount', required: true }

// apps/api/src/services/cdr/sunoFeed/lineItemColumnMap.ts — keyed on that header
{ header: 'item_amount', field: 'totalAmountCents', value: 'money', hash: true }
```

Derive all three behaviours from those two tables keyed on the same header:

- **projection** — a generic driver walks the table; `value` selects a parser from a small registry (`money`, `date`, `dateOnly`, `boolean`, `numericId`, `string`). Parser implementations stay in the adapter ([`sunoCsvValueParsers.ts`](apps/api/src/cdr/adapters/suno/sunoCsvValueParsers.ts)); the table carries only the tag, so `@quiver/types` stays free of API-only code.
- **hash keys** — the entries with `hash: true`. This structurally prevents the delivered-at regression: you cannot map a column and forget to hash it.
- **required headers** — the entries with `required: true`, feeding the existing `headerError` path in [`streamFeedFile.ts`](apps/api/src/services/cdr/sunoFeed/streamFeedFile.ts) so vendor drift parks the file instead of importing null money.

**The table splits across two layers, because one table cannot satisfy both R1.1 and the type safety goal.** R1.1 is absolute: `packages/` **MUST NOT** import from `apps/`, so `field: keyof CdrLineItem` cannot live in `@quiver/types` — `CdrLineItem` is an API entity. Attempting one table in one place fails either the layering rule or the compile-time check. So:

- **`@quiver/types`** holds what the splitter needs and nothing entity-shaped: `header`, `required`, and the bulk-kind key. [`sunoStreamSplit.ts`](apps/api/src/services/cdr/sunoSplit/sunoStreamSplit.ts) resolves file kind from headers via `resolveSunoInboundKind` before any importer runs, so header identity and required-header validation must be shared.
- **The API layer** holds the header-to-field mapping, keyed on the shared header constants, where `field: keyof CdrLineItem` and the parser registry are legal.

Both halves stay derived from the same header list, so a header can still only be declared once. A test asserts every API-side mapping entry references a header the types-side table declares — that is what keeps the split from becoming the same drift in a new shape.

**Scope the generic driver honestly.** It will not subsume `ehrUpdatedAt` stamping, `discardedAt` handling, or the FK resolution the importers do (`appointment_id` to `visit_id`, `clinic_id` to `location_id`), all of which need row context the table has no way to express. Those stay in the importers. Keep `required: true` to identity columns plus `item_amount`: marking every mapped column required converts an unremarkable vendor change into a parked file and a stalled feed.

**Headers match exactly.** Drop `sunoHeaderLookupKey`'s case folding and space-to-underscore rewriting from the lookup path. Keep only BOM, `\r`, and outer-whitespace trimming, which is transport hygiene rather than semantic guessing. Each kind then declares its headers verbatim — `'item_amount'` for `line_item`, `'Product Id'` for `hearing_aid`, which genuinely is Title Case.

**All eight kinds port in this PR**, so the lookup helper is deleted rather than left half-migrated. The change is narrower than it first looks: `impliedBulkKind` and the hearing-aid required-header set are **already exact** — the Title Case headers are declared as-is today. The only place the folding actually bites is `cellAt`, the per-row reader. Target that rather than rewriting kind detection, which already works.

Risk is unevenly distributed, which sets the order:

- `patient`, `appointment`, and `sale` are **already correct** — no phantom reads. Mechanical port, low risk.
- `line_item` is the broken one and goes first. `refund` (`payment_method`, `region`) and `adjustment` (`payer_type`) each recover a real field; `payment` drops its phantom `region` read. If those recovered fields stay in scope they need their **own** hash-version bumps — a newly mapped column that is not in the hash is the original defect repeated, and each kind versions independently.
- `hearing_aid` is the only kind that *depends* on the case folding (it declares `product_id` and reads `'Product Id'`), so it carries the real regression risk and needs its Title Case headers declared verbatim.

Porting also forces an audit that is worth having: the `patient` feed ships ~50 columns and its projection reads 14. Some of the remainder are resolved elsewhere in [`importPatientFile.ts`](apps/api/src/services/cdr/sunoFeed/importPatientFile.ts), but the table should make each unmapped column an explicit decision rather than an invisible omission. Do not expand scope by mapping new fields here — just record what is deliberately unmapped.

### Why the hash keys are load-bearing

`cdr_source_capture` is unique on `(orgId, ehrSystem, ehrRecordKind, ehrRecordId, hashVersion, payloadHash)`, and the apply paths write only when the capture is new. For line items that gate is in [`applyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyFeedRow.ts) — cite that, not `applyCsvOnlyFeedRow`, since line items are dual-written. The hash gate runs **before** `mergeEqualTrust`, so an unchanged hash short-circuits ahead of any stamp comparison. With no money or delivery columns in the hash, a row whose only change is "staff marked it delivered" hashes identically and is **never applied** — the root cause of the 57-row delivery count. Deriving hash keys from the table fixes this by construction.

Still bump `SUNO_LINE_ITEM_FEED_HASH_VERSION` 1 -> 2, but for the right reason. It is **not** so history re-applies — the purge deletes those captures, so there is no history left to re-key. The version is part of the capture unique key, and it is what stops one version number from meaning two different hash algorithms. Bump it so captures written after the reprocess are v2 and so a later delta whose only change is `item_delivered_at` produces a new capture instead of being skipped.

### The harvest can wipe `delivered_at`, and no run order prevents it

This is a live defect in its own right, not a sequencing question, and it ships in this PR alongside the projection. Without it the reprocess recovers delivery dates and then loses them again on the next harvest tick, which would look like the original bug returning. The chain is fully verified:

- `deliveredAt` is classified `SHARED` in [`ownershipMap.ts`](apps/api/src/services/cdr/ingestGraph/ownershipMap.ts) line 155, so it is subject to the timestamp comparison. `serialNumber` is `CSV` (line 134), which is why serial is structurally safe — `applyChannelOwned` never copies a CSV-owned column from the `api` channel. Delivery has no such protection.
- `compareInstants` is `a.getTime() >= b.getTime()`, so an equal **or** newer incoming stamp wins the shared comparison.
- `copyKeys` in `'if-present'` mode skips only an absent key or `undefined`. A **`null` is copied.**
- The API projector is [`sunoSaleItemProjections.ts`](apps/api/src/cdr/adapters/suno/sunoSaleItemProjections.ts), which `CdrHarvestService` calls on the `api` channel. It sets `deliveredAt: parseIsoDateTime(payload.delivered_at)`, and `parseIsoDateTime` returns `Date | null` — so the key is *always* present, and a field Partner v1 does not return becomes an explicit `null`.

So a CSV row that sets delivery, followed by a harvest with a stamp at or after it, writes `deliveredAt = null`. The harvest runs every 30 minutes against a nightly feed, so this is continuous in steady state. And reversing the order does not help: if the harvest lands first and stamps `sharedFieldsSourceUpdatedAt` with a later instant than the CSV's `item_updated_at`, the CSV's shared fields are rejected and delivery never applies at all. Both orders can lose, depending on stamps we do not control — which is why ordering is not the mitigation.

**That file already states the rule it then breaks**, which is the cheapest possible fix. Line 32 reads `// Omit serial/tier/referral — Partner v1 does not carry them; writing null would wipe`, and those fields are correctly absent from the returned object. Fifteen lines later it sets `returnedAt`, `exchangedAt`, and `deliveredAt` through `parseIsoDateTime` anyway. Apply the existing rule to those three.

**It is three fields, not one.** `returnedAt` and `exchangedAt` are `SHARED` too (ownershipMap lines 153 and 154), so all three carry identical exposure.

Do **not** change [`sunoInvoiceProjections.ts`](apps/api/src/cdr/adapters/suno/sunoInvoiceProjections.ts). That is the attended Reports upload mapper on the `ui_report` channel, which `mergeEqualTrust` applies unconditionally by design, and the Line Items report genuinely carries delivery. It is break-glass and attended, not steady state.

**Fix the projection to distinguish absent from null**, emitting no `deliveredAt` key when the API payload lacks the field and `null` only when the API explicitly reports it cleared. Then equal-trust semantics still work and a field the vendor does not send can no longer masquerade as a cleared value. Write the failing test first: apply a CSV row with delivery set, then a harvest row with a newer stamp and no `delivered_at`, and assert the CSV date survives.

### How existing data gets fixed after deploy

Deploying the projection alone fixes **nothing already in the database**. Two things block it, and they must be handled in order.

**Blocker 1 — consumed files are never re-read.** `listFeedImportCandidates` in [`feedCandidates.ts`](apps/api/src/services/cdr/sunoFeed/feedCandidates.ts) excludes `import_status IN ('consumed','gap')`. Every historical file is `consumed`, so the corrected projection will only ever see new arrivals.

**Blocker 2 — replaying an old file would corrupt newer data.** The two apply paths are asymmetric:

Verified against the call sites in [`importBillingFeedFile.ts`](apps/api/src/services/cdr/sunoFeed/importBillingFeedFile.ts), because the split is not the intuitive one:

- **Dual-written** (`applyFeedRow` -> [`applyDualWrittenFact.ts`](apps/api/src/services/cdr/ingestGraph/applyDualWrittenFact.ts) -> `mergeEqualTrust`, which compares `incomingT` from `ehrUpdatedAt` and can skip): `patient` (`importPatientFile.ts:98`), `visit` (`importAppointmentFile.ts:128`), and **`line_item`** (`importBillingFeedFile.ts:319`, `captureKind: 'line_item_feed'`). These are replay-order safe. Capture kinds: `SUNO_FEED_CAPTURE_KINDS = ['patient_feed', 'visit_feed', 'line_item_feed']`.
- **CSV-only** ([`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts), blind `Object.assign` whenever the capture is new, **no stamp comparison**): `invoice`/sale (line 267), `payment` and `refund` (line 350), `adjustment` (line 376). Capture kinds: `SUNO_CSV_ONLY_FEED_CAPTURE_KINDS = ['invoice_feed', 'payment_feed', 'refund_feed', 'adjustment_feed']`.
- **Hearing aid** is neither — it is an overlay through [`applyHearingAidFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyHearingAidFeedRow.ts) onto device rows the API owns, capture kind `hearing_aid_feed`.

So `line_item` — the table this whole change is about — **is** stamp-guarded, and the missing guard is on `invoice`, `payment`, `refund`, and `adjustment`. That inverts the naive reading and it is the single most important fact for the post-launch ADR to get right. Bumping the hash version makes every capture new, so replaying a stale file would overwrite current values with older ones **for those four kinds only**.

**There is no full snapshot to wait for.** The vendor sends deltas. Sep 4 was a one-off initial backfill we requested, and Sep 12 was large only because the Suno team fixed something upstream that touched many rows. We are not requesting more. Production is pre-launch with no consumers of this data, so the chosen approach is **purge the affected facts and re-drive the existing inbound files**.

**Blocker 3 — a naive reset gaps itself partway through.** `agePendingWindows` marks a pending window `gap` at 14 days past its night key (`PENDING_AGES_TO_GAP_MS` in [`fileWaits.ts`](apps/api/src/services/cdr/ingestGraph/fileWaits.ts)), and `eofImportPersist` maps `agedGap` to `import_status = 'gap'` with the cursor cleared, which removes the file from `listFeedImportCandidates` permanently.

The gap condition requires all three of: a billing kind; `billing_ids_remapped_at != null` **and** `import_status != null`; and `now - nightKey >= 14 days`. Clearing `import_status` to NULL therefore makes the **first** tick on each file safe at any age — only the second and later ticks are exposed.

That is not enough cover. The oldest night key is `2026-09-04`, so gap eligibility starts `2026-09-18`. `FEED_IMPORT_TICK_BUDGET_MS` is 20 minutes and drain mode gets `ORG_INGEST_LEASE_MS` (6h) minus a 10-minute reserve, with `FEED_IMPORT_CHUNK_SIZE` of 100. Practice 1663's `line_item` file alone is 469,643 rows at roughly three statements each, before ~107k `sale`, ~67k `payment`, the refund/adjustment files, and all of 4204. Multiple ticks are effectively certain, and a gap on the Sep 4 backfill would leave the bulk of rows permanently stale, since later files are small deltas. Do not race the date — take the exemption.

### Purge scope (IWMS and clinical data untouched)

The defect is billing-only: `patient` and `appointment` project correctly, so they are not repurged. `CdrPatientDevice.invoice` and `.lineItem` are `onDelete: 'SET NULL'`, so device links null themselves as invoices and line items are deleted — no pre-nulling pass needed.

**Delete, scoped by `org_id`**, facts first because the fact-to-capture FKs are `RESTRICT` and `cdr_line_item.invoice` is `RESTRICT`:

1. `cdr_payment`, `cdr_adjustment`, `cdr_line_item`, then `cdr_invoice`.
2. Then `cdr_source_capture` rows for the **billing kinds of both writing vectors**, named explicitly rather than pattern-matched:
 - feed: `invoice_feed`, `line_item_feed`, `payment_feed`, `refund_feed`, `adjustment_feed`
 - API harvest: `line_item`
 - attended break-glass uploads: `invoice`, `payment`

**Every capture kind that can hash-skip must go, but they are not all rebuild paths.** Be precise about which writer owns which kind, because conflating them makes the harvest look load-bearing when it is not:

- `CdrHarvestService` writes **`line_item`** and nothing else in billing. Its `HarvestKind` union is `clinic`, `ehr_user`, `appointment_type`, `tag`, `managed_care_plan`, `referral_source`, `patient`, `patient_policy`, `visit`, `device`, `line_item`, `noah_clinical` — there is **no `invoice`** and **no `payment`** in it.
- Bare `invoice` and `payment` captures come only from the attended break-glass uploads, `CdrBillingCsvImportService` and `CdrPaymentsCsvImportService`.

They still all get deleted, because any surviving capture with an unchanged `payloadHash` would make the corresponding row hash-skip and never rebuild. But deleting `invoice` and `payment` removes a *blocker*, not a source — nothing replays those break-glass uploads.

Accepted, per explicit decision: this also removes facts that originated from the attended operator CSV uploads. Those files are not in `cdr_inbound_file` and have no re-drive path, and the decision on record is that the feed plus the API harvest together carry everything needed. Do not quietly widen this later — it is the one deliberately lossy step in the plan.

**Do not delete** `patient_feed`, `visit_feed`, `hearing_aid_feed`, or the `patient`, `visit`, `patient_device`, `patient_measure`, `patient_policy`, and `appointment_type` harvest captures. Their facts survive, so removing their captures would only force pointless re-application.

**Leave completely alone:** all IWMS tables (`location`, `operating_unit`, equipment — people are entering this data now), `location_ehr_link` (operator-configured clinic-to-location mapping that CDR location resolution depends on), `cdr_patient`, `cdr_visit`, `cdr_patient_device` rows themselves, `cdr_patient_measure` (NOAH KB XML uploads that may not be re-runnable — and its `patient` relation is `onDelete: 'RESTRICT'`, so purging patients would be blocked anyway), and the reference tables (`cdr_ehr_user`, `cdr_appointment_type`, `cdr_tag`, `cdr_managed_care_plan`, `cdr_referral_source`, `cdr_patient_policy`).

Migrations are lint-banned from `TRUNCATE TABLE` (`scripts/migration-lint.ts`), and a data purge is not schema anyway. `seed:sample-data:purge` is no precedent — it refuses to run against production by design (`assertNotProductionDb` in [`guards.ts`](apps/api/src/db/sampleData/guards.ts) plus a `QUIVER_ENV` check).

### How this actually runs in production

Not as hand-run SQL, because there is no path for that. Prod Aurora is provisioned Aurora MySQL 8.0 in private subnets with `publicly_accessible = false`, `require_secure_transport = ON`, and port 3306 open **only to the ECS task security group** ([`infra/modules/aurora/network.tf`](infra/modules/aurora/network.tf)). `enable_http_endpoint` is not set anywhere, so the RDS Console Query Editor cannot reach it. There is no bastion, no VPN, no SSM VPC endpoints, and `enable_execute_command = false` in [`infra/envs/prod/ecs_service.tf`](infra/envs/prod/ecs_service.tf).

The established pattern is a **one-off ECS Fargate task** running the API image inside the VPC, which is exactly how migrations run on every release ([`scripts/cd/run-migration-task.sh`](scripts/cd/run-migration-task.sh) + [`migrate-taskdef.template.json`](scripts/cd/migrate-taskdef.template.json), invoked at step 8 of [`release-prod.yml`](.github/workflows/release-prod.yml)). Four sibling jobs already follow it: `precompute`, `cdr-harvest`, `suno-split`, `sage-publish`, each a `apps/api/src/jobs/<name>/run.ts` module with a `scripts/cd/run-<name>-task.sh` runner and a taskdef template.

So the deliverable is a job, and operating it is one shell command from a laptop with HIPAA-Prod SSO — the AWS CLI starts the container in the private subnets and credentials inject from `quiver/prod/db-credentials`. Model the entrypoint on [`apps/api/src/jobs/precompute/run.ts`](apps/api/src/jobs/precompute/run.ts), including its `--org` selector and `--dry-run` flag, and its habit of printing per-org result counts so CloudWatch is the progress view.

`--dry-run` is not optional here. It must report per-table row counts for the org without deleting, so the blast radius is read before it is taken.

`--org` is **required** here, unlike `precompute`, which may legitimately run every org. A destructive job with an optional org selector is one missing argument away from purging the platform.

Because this is a PHI-adjacent bulk write it needs an audit row, and **the convention already exists** — do not invent a second one. Identity architecture §8 (line 722) specifies that standalone jobs call `appendAuditEvent(dataSource, eventWithIp)` with `actor_user_id` null, naming the scheduled CDR harvest as the precedent, and `recordAuditEvent` is the recommended entry point that falls back to `appendAuditEvent` when there is neither request nor bound writer. Supply `ipAddress` explicitly as `'0.0.0.0'`, matching the documented request-path fallback. Set `actorOrgId` and `effectiveOrgId` to the purged org, put the per-table counts in `details`, and keep PHI out of `details`. That no job writes an audit row today is true but not a gap in the API.

### Sequenced remediation

1. **Aging exemption.** Add a nullable `reprocess_requested_at` to `cdr_inbound_file` and have `shouldAgeBillingWindowFromNightKey` return false while it is set. Precedent to follow: `shouldAgeHearingAidWindowFromNightKey` already returns `false` unconditionally with its accepted cost and revisit condition written into the doc comment. Record the same way — a reprocessed file that never resolves its FKs stays `importing` rather than `gap`, and must stay visible on the pipeline card rather than silent. `hearing_aid` is already exempt, so re-driving it is free.

 **Clear the flag when the file finishes**, on reaching `consumed` (equivalently when `imported_at > reprocess_requested_at`). Without that, the first reprocess disables night-key aging on those files permanently and the gap detection we rely on afterward never comes back. The exemption is for the duration of one reprocess, not for the life of the row.
2. **Purge and reset in one job**, `apps/api/src/jobs/cdr-billing-reprocess/run.ts`, with `--org` and `--dry-run`, scoped to one org and the tables above. Keep purge and reset together: a purge without the reset leaves the org with no billing data and no queued path to rebuild it, which is the one intermediate state worth engineering away.
3. The same job then clears `import_status`, `import_cursor_row`, and the per-file counters on `cdr_inbound_file` for `sale`, `line_item`, `payment`, `refund`, `adjustment`, and `hearing_aid`, setting `reprocess_requested_at`. No reset path for `import_status` exists today — production code only ever advances it forward — so this is new code rather than a call into something existing.

 **The file reset needs a practice join, not an org filter.** `cdr_inbound_file` has **no `org_id`**; it is keyed by `suno_practice_id` (varchar 64), indexed as `IX_cdr_inbound_file_practice_kind` on `(sunoPracticeId, kind)`. So `--org` must resolve `Org.ehrPracticeId` (varchar 255, unique with `ehrSystem`) and reset only files matching that practice id. A kind-wide reset would re-queue practice 1663 while you purged 4204 — facts deleted for one org, files re-driven for another. Cover this with a test that seeds two practices and asserts the untargeted one is untouched.
4. **Re-drive with the mechanism that already exists.** Nothing new is needed to start the import. `PATCH /api/orgs/:slug/ehr-connection/pending-file-import` sets `pending_file_import_at`, the scheduled harvest drains feed candidates and clears the flag when done, and the operator UI already exposes it as "Import pending files now" in [`FilePipelinePanel.tsx`](apps/web/src/components/admin/orgs/FilePipelinePanel.tsx). To skip the 30-minute schedule, force a wake with `scripts/cd/run-cdr-harvest-task.sh prod <image-uri>` and `CDR_HARVEST_ORG=<slug>`. Ordering is free: `canConsumeWindow` blocks a later window while any earlier one for the same kind is still pending, so the walker is already forced oldest-first. Watch progress on the existing file pipeline panel rather than building a second progress view.
5. **Optional follow-on: an HTTP line-item pass.** Step 4 is the rebuild — the CSV re-drive is how `sale`/invoice, `payment`, `refund`, and `adjustment` all come back, and the practice folders under `_localdata/temp2` are that rebuild. The HTTP harvest is **not** required for any of them; it touches only `line_item`, which is dual-written, so `POST /api/orgs/:slug/ehr-connection/sync` after the files finish is an extra pass for intra-day freshness and payer-split hydration (`patient_responsibility_cents`, `insurer_responsibility_cents`, `billable` are API-owned and no CSV carries them). Run it after the files are `consumed`, and only once the null-wipe fix from "The harvest can wipe `delivered_at`" above has shipped, since that pass is exactly the one that would otherwise null out recovered delivery dates.
6. Verify the `billing_ids_remapped_at` interaction during implementation. With billing facts deleted, confirm whether `remapBillingIdsForOrg` re-stamps immediately and whether the walker's billing dispatch gate still opens — the existing test `does not dispatch billing kinds while the remap stamp is null and facts exist` is the relevant behaviour.
7. `recomputeInvoiceTotals` runs automatically against `touchedInvoices` per flushed chunk and at EOF, so invoice totals heal with no extra pass.
8. **Rebuild `rpt_org_planner_metric_snapshot`** via [`precomputeVcpPlanner.ts`](apps/api/src/services/vcp/precomputeVcpPlanner.ts). VCP revenue actuals move from $0 to real dollars, so stale snapshots must not survive.

**Scale and cost (R0).** Order 1M rows across the two practices. Existing `import_cursor_row` resume and budget ticks already support this across multiple ECS runs, so no new import path — but it is a multi-hour operation whose progress must be observable, and because the purge removes the old captures first, this does **not** leave ~1M superseded `cdr_source_capture` rows behind. That is a real advantage of purging over replaying in place.

### Post-launch gap (ADR)

Once real users depend on this data, purge-and-reprocess stops being acceptable and a genuine in-place replay will be needed. That requires the record-stamp guard on [`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts) so an older row cannot overwrite a newer one, closing the asymmetry with the dual-written `mergeEqualTrust` path. Do not build it now. Record it as a short ADR plus a note in [`docs/suno-file-feed-architecture.md`](docs/suno-file-feed-architecture.md).

The ADR must state the apply-path split correctly — dual-written `patient` / `visit` / `line_item`, CSV-only `invoice` / `payment` / `refund` / `adjustment`, hearing aid as an overlay — because the guard is only missing on those four CSV-only kinds. An ADR that repeats the intuitive-but-wrong grouping would send someone to add a redundant guard to `line_item` while leaving the real gap open.

**The ADR also carries the hard-delete exception.** AGENTS.md permits hard-delete only where a named exception already exists, so name this one: pre-launch, one org at a time, billing facts plus the feed and harvest billing captures, explicitly not patients, visits, devices, measures, or any IWMS table. Without that entry in the ADR, the job is a standing violation of the soft-delete hard line rather than an approved exception.

**Verification before Part B starts:** org 72's May-Jul 2026 invoiced dollars are non-zero, and `delivered_at` coverage rises from 57 rows database-wide to roughly 80-90% of recent device lines.

### Hearing-aid feed

[`projectHearingAidFeed.ts`](apps/api/src/services/cdr/sunoFeed/projectHearingAidFeed.ts) reads only `has_sale` / `is_in_use` / `is_active` / `discarded_at`. The feed also carries `Status` (`Delivered`, `Exchanged`, `Canceled`, `Returned`, `Checked In`, `Repair Requested`, `On Loan`) and `Delivered At`.

**Do not map them in this PR.** [`CdrPatientDevice.ts`](apps/api/src/entities/CdrPatientDevice.ts) has no column for either — its only related fields are `serial_number` and `is_in_use` — so mapping them means a migration and two new columns, which is exactly the scope expansion the unmapped-column audit is supposed to prevent. Record both as deliberately unmapped and move on. Do **not** bump `SUNO_HEARING_AID_FEED_HASH_VERSION`: with nothing new being stored, a bump invalidates every hearing-aid capture and forces a full re-apply for no gain.

Nothing in Part B needs them. "Fit but not delivered" is answered by `cdr_line_item.delivered_at`, which Part A recovers, and the device row contributes the serial number. Hearing-aid files still get reset in the reprocess, but for a different reason: the purge nulls `cdr_patient_device.invoice_id` and `line_item_id` via `SET NULL`, and re-driving the overlay is what relinks devices to their rebuilt line items.

Note this feed is the one that currently works, precisely because its Title Case headers survive case folding. Porting it is where the exact-header change carries regression risk, so it gets its own test pinning the verbatim header set.

### Tests (must fail without the change)

- **Column table is the contract:** per kind, a test pins the verbatim vendor header set — hand-written as a committed constant, the way [`SUNO_LINE_ITEMS_CSV_COLUMNS`](apps/api/src/cdr/adapters/suno/sunoLineItemsCsvParser.ts) already does for the upload path. Transcribe the header names from the samples under `_localdata/temp2/cdr/suno/split/4204` (verified stable: 51 patient, 31 appointment, 25 sale, 41 line_item, 23 payment, 25 refund, 22 adjustment, 27 hearing_aid columns), but **never read those files from a test** — reference material only, per [`no-sandbox-in-tests.mdc`](.cursor/rules/no-sandbox-in-tests.mdc).
- **No phantom headers:** every `header` in the table appears in that kind's pinned header set. This single assertion is what would have caught the original bug on day one, and it also catches `region` being declared on the wrong kind.
- **Derivation invariants:** every entry with `hash: true` appears in the generated hash keys, and every `required: true` entry appears in the generated required headers. These are the assertions that make the drift unrepeatable.
- **Projection:** a `line_item` row using the real vendor header names asserts `totalAmountCents`, `unitAmountCents`, `quantity`, `cptCode`, and `deliveredAt` are populated. Extend the existing `line_item projects type/warranty/tags` case in [`billingFeedImporters.test.ts`](apps/api/src/services/cdr/sunoFeed/__tests__/billingFeedImporters.test.ts), keeping its `amount_adjusted` exclusion assertions.
- **Hash:** two rows differing **only** in `item_delivered_at` produce different hex. This is the regression that caused the 57-row count.
- **Header drift:** a file missing `item_amount` yields a `headerError` and imports zero rows, rather than importing clean rows with null money.
- **Invoice total:** an invoice with two feed line items sums to the expected cents.

Inline synthetic fixtures only. Nothing from `_localdata` or `_sandbox` per [`no-sandbox-in-tests.mdc`](.cursor/rules/no-sandbox-in-tests.mdc).

### Patch the feed architecture page in this PR

[`docs/suno-file-feed-architecture.md`](docs/suno-file-feed-architecture.md) is the live contract for this area, and its header inventory is part of what let the defect persist. The ADR note about post-launch replay is a separate concern and does not cover this. Fix it in the same PR as the projection, not later:

- The `line_item.csv` inventory currently reads `item_type`, `item_subtype`, `product_tier`, `serial_number`, `supplier_price`, `amount_paid`, `amount_adjusted`, warranty expirations. It omits every column this change recovers. Add `item_amount`, `item_price`, `item_quantity`, `item_cpt_code`, `item_taxable`, `item_tax_amount`, `item_delivered_at`, `item_returned_at`, `item_exchanged_at`, `referral_source`, `sub_referral_source`, and `sale_assigned_tags`. A reader consulting that list today would reasonably conclude the feed does not carry money or delivery at all.
- Keep the existing `amount_adjusted` rollup caveat and the payer-split API-owned note — both are correct and stay.
- Record the `deliveredAt` null-wipe fix in the ownership / equal-trust section, since "each column is `csv`, `api`, or `shared`" is exactly where the next person will look to understand why a delivery date moved.

This page is in the operator-docs manifest, so run `pnpm updocs` in the same change.

---

## Sequencing

This ships and deploys first, then the purge and reprocess run and the VCP precompute is rebuilt. Verify org 72's May-Jul 2026 invoiced dollars are non-zero and `delivered_at` coverage jumps from 57 rows to roughly 80-90% of recent device lines before starting [Part B](current_month_performance_5c4a9d91.plan.md). Building the dashboard against $0 invoices would make every number untestable.
