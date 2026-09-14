---
name: Current month performance
overview: Fix the nightly line-item feed so invoiced and delivered dollars exist at all, then replace the placeholder practice/portfolio financial dashboards with a month-to-date view of invoiced, delivered, and collected revenue per location, plus forecast and triage worklists with Suno deep links.
todos:
  - id: feed-column-table
    content: Add a declarative per-kind column descriptor table in packages/types (header, target field, value-parser tag, required, hash) and a generic projection driver, so header name, hash participation, and required-header validation all derive from one entry per column (R3.5)
    status: pending
  - id: feed-exact-headers
    content: Remove case folding and space-to-underscore rewriting from the header lookup path, keeping only BOM/CR/whitespace trimming, and declare each kind's headers verbatim; move impliedBulkKind to exact headers
    status: pending
  - id: port-line-item
    content: Port line_item to the table with all currently dropped columns (item_amount, item_price, item_quantity, item_cpt_code, item_taxable, item_tax_amount, item_delivered_at, item_returned_at, item_exchanged_at, referral_source, sub_referral_source, both patient_product_*_date); no migration needed; keep amount_adjusted and the API-only payer-split fields excluded; bump SUNO_LINE_ITEM_FEED_HASH_VERSION to 2
    status: pending
  - id: port-remaining-kinds
    content: Port the remaining seven kinds to the table in one PR so the old lookup helper is deleted, each with its own verbatim-header test; patient and appointment are already correct and are mechanical; hearing_aid depends on case folding so its Title Case headers must be declared verbatim and its projection gains Status and Delivered At onto cdr_patient_device with a hash-version bump
    status: pending
  - id: unmapped-column-audit
    content: While porting, record every vendor column left unmapped as an explicit decision (the patient feed ships ~50 columns and its projection reads 14) without expanding scope by mapping new fields
    status: pending
  - id: feed-tests
    content: Add projection, hash, and invoice-total tests using inline synthetic fixtures (nothing from _localdata); assert a delivered-only row change yields a different hash hex
    status: pending
  - id: reprocess-aging-exemption
    content: Add a nullable reprocess_requested_at to cdr_inbound_file and have shouldAgeBillingWindowFromNightKey return false while it is set, following the documented shouldAgeHearingAidWindowFromNightKey precedent, so a multi-tick reprocess of files older than 14 days cannot age itself into gap; record the accepted cost that such a file stays importing rather than gap
    status: pending
  - id: cdr-billing-reprocess-job
    content: "Add apps/api/src/jobs/cdr-billing-reprocess/run.ts with --org and --dry-run, modeled on jobs/precompute/run.ts, that deletes cdr_payment, cdr_adjustment, cdr_line_item, then cdr_invoice plus their billing cdr_source_capture rows for one org, then clears import_status, import_cursor_row, and per-file counters on cdr_inbound_file for the six affected kinds and sets reprocess_requested_at; purge and reset must ship as one job so no run can leave an org with no billing data and no queued rebuild; dry-run prints per-table row counts without deleting; touch no IWMS table, no location_ehr_link, no cdr_patient, cdr_visit, cdr_patient_measure, or reference table; device invoice/line_item links null themselves via onDelete SET NULL"
    status: pending
  - id: reprocess-job-prod-runner
    content: "Add scripts/cd/cdr-billing-reprocess-taskdef.template.json and scripts/cd/run-cdr-billing-reprocess-task.sh following run-migration-task.sh and run-precompute-task.sh, since prod Aurora is private with no Data API, no bastion, and enable_execute_command false, making a one-off Fargate task the only path; decide the job-initiated appendAuditEvent convention for the null actor and required ipAddress field since no job writes audit rows today; document the procedure in docs/cdr-ingest-and-clinical-review-operations.md alongside the existing one-off runners"
    status: pending
  - id: reprocess-redrive
    content: "Re-drive the import using the existing pending_file_import_at mechanism (PATCH /api/orgs/:slug/ehr-connection/pending-file-import, already wired to Import pending files now in FilePipelinePanel), forcing a wake with run-cdr-harvest-task.sh and CDR_HARVEST_ORG rather than waiting for the 30-minute schedule; verify the billing_ids_remapped_at dispatch gate still opens once billing facts are gone, per the existing test named does not dispatch billing kinds while the remap stamp is null and facts exist"
    status: pending
  - id: precompute-rebuild
    content: Rebuild rpt_org_planner_metric_snapshot after reprocessing and verify org 72 invoiced dollars are non-zero and delivered_at coverage rises from 57 rows
    status: pending
  - id: post-launch-replay-adr
    content: Record the in-place replay gap as a short ADR plus a note in docs/suno-file-feed-architecture.md, covering the missing applyCsvOnlyFeedRow record-stamp guard and why purge-and-reprocess only works pre-launch; do not build the replay now
    status: pending
  - id: financial-types-and-service
    content: Add packages/types/src/api/financialDashboard.ts and a month-to-date service under apps/api/src/services/financial computing invoiced, delivered (with the per-type rule), and collected per location
    status: pending
  - id: financial-routes
    content: "Add /api/financial routes: month-to-date and forecast behind requireFeature; worklist behind requireFeature plus requirePhiAccess with req.audit.log"
    status: pending
  - id: rollup-reuse
    content: Reuse resolvePracticeOrgs and the unattributed sentinel so location, operating unit, practice, and network rollups match the VCP Planner axis, keeping Unattributed visible
    status: pending
  - id: suno-deep-links
    content: Add the non-secret suno.appBaseUrl platform setting and build patient and appointment deep links server-side from ehr_id, keeping slugs as the public handles
    status: pending
  - id: api-client-and-ui
    content: Add packages/api-client methods and replace the practice and portfolio dashboard placeholders with KPI cards, per-location table, forecast, and the three triage worklists, including loading, empty, and error states
    status: pending
  - id: docs-and-tests
    content: Write docs/financial-month-to-date-operations.md, add it to the operator-docs manifest, run pnpm updocs, and add denial, rollup, delivered-classification, time-zone, and query-reset tests
    status: pending
isProject: false
---

# Current-month performance dashboard

Two deliverables. **Part A is a standalone prerequisite PR** — none of the headline numbers exist without it. Part B is the dashboard.

Both are subject to [AGENTS.md](AGENTS.md) and [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md). Part B follows the attribution rules already documented in [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) so the two pages reconcile.

---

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
// packages/types/src/suno/feedColumns.ts
{ header: 'item_amount', field: 'totalAmountCents', value: 'money', required: true, hash: true }
```

Derive all three behaviours from that single table:

- **projection** — a generic driver walks the table; `value` selects a parser from a small registry (`money`, `date`, `dateOnly`, `boolean`, `numericId`, `string`). Parser implementations stay in the adapter ([`sunoCsvValueParsers.ts`](apps/api/src/cdr/adapters/suno/sunoCsvValueParsers.ts)); the table carries only the tag, so `@quiver/types` stays free of API-only code.
- **hash keys** — the entries with `hash: true`. This structurally prevents the delivered-at regression: you cannot map a column and forget to hash it.
- **required headers** — the entries with `required: true`, feeding the existing `headerError` path in [`streamFeedFile.ts`](apps/api/src/services/cdr/sunoFeed/streamFeedFile.ts) so vendor drift parks the file instead of importing null money.

`field` is typed as `keyof CdrLineItem`, so a typo fails compilation rather than silently producing nothing.

The table must live in `@quiver/types` because [`sunoStreamSplit.ts`](apps/api/src/services/cdr/sunoSplit/sunoStreamSplit.ts) resolves file kind from headers via `resolveSunoInboundKind` before any importer runs — the splitter and the importer need one source of truth, not two.

**Headers match exactly.** Drop `sunoHeaderLookupKey`'s case folding and space-to-underscore rewriting from the lookup path. Keep only BOM, `\r`, and outer-whitespace trimming, which is transport hygiene rather than semantic guessing. Each kind then declares its headers verbatim — `'item_amount'` for `line_item`, `'Product Id'` for `hearing_aid`, which genuinely is Title Case.

**All eight kinds port in this PR**, so the lookup helper is deleted rather than left half-migrated. `impliedBulkKind`, which compares normalized header sets for kind detection, moves to exact headers in the same pass.

Risk is unevenly distributed, which sets the order:

- `patient`, `appointment`, and `sale` are **already correct** — no phantom reads. Mechanical port, low risk.
- `line_item` is the broken one and goes first. `refund` (`payment_method`, `region`) and `adjustment` (`payer_type`) each recover a real field; `payment` drops its phantom `region` read.
- `hearing_aid` is the only kind that *depends* on the case folding (it declares `product_id` and reads `'Product Id'`), so it carries the real regression risk and needs its Title Case headers declared verbatim.

Porting also forces an audit that is worth having: the `patient` feed ships ~50 columns and its projection reads 14. Some of the remainder are resolved elsewhere in [`importPatientFile.ts`](apps/api/src/services/cdr/sunoFeed/importPatientFile.ts), but the table should make each unmapped column an explicit decision rather than an invisible omission. Do not expand scope by mapping new fields here — just record what is deliberately unmapped.

### Why the hash keys are load-bearing

`cdr_source_capture` is unique on `(orgId, ehrSystem, ehrRecordKind, ehrRecordId, hashVersion, payloadHash)` and [`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts) writes only when the capture is new. With no money or delivery columns in the hash, a row whose only change is "staff marked it delivered" hashes identically and is **never applied** — the root cause of the 57-row delivery count. Deriving hash keys from the table fixes this by construction. Still bump `SUNO_LINE_ITEM_FEED_HASH_VERSION` 1 -> 2 so existing captures are re-keyed and history re-applies.

### How existing data gets fixed after deploy

Deploying the projection alone fixes **nothing already in the database**. Two things block it, and they must be handled in order.

**Blocker 1 — consumed files are never re-read.** `listFeedImportCandidates` in [`feedCandidates.ts`](apps/api/src/services/cdr/sunoFeed/feedCandidates.ts) excludes `import_status IN ('consumed','gap')`. Every historical file is `consumed`, so the corrected projection will only ever see new arrivals.

**Blocker 2 — replaying an old file would corrupt newer data.** The two apply paths are asymmetric:

- Dual-written kinds (`patient`, `appointment`, `hearing_aid`) go through [`applyDualWrittenFact.ts`](apps/api/src/services/cdr/ingestGraph/applyDualWrittenFact.ts) -> `mergeEqualTrust`, which compares `incomingT` from `ehrUpdatedAt` and can skip. Replay-order safe.
- CSV-only billing kinds (`sale`, `line_item`, `payment`, `refund`, `adjustment`) go through [`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts), which does a blind `Object.assign` whenever the capture is new. **No stamp comparison.** Bumping the hash version makes every capture new, so replaying a stale file would overwrite current values with older ones.

**There is no full snapshot to wait for.** The vendor sends deltas. Sep 4 was a one-off initial backfill we requested, and Sep 12 was large only because the Suno team fixed something upstream that touched many rows. We are not requesting more. Production is pre-launch with no consumers of this data, so the chosen approach is **purge the affected facts and re-drive the existing inbound files**.

**Blocker 3 — a naive reset gaps itself partway through.** `agePendingWindows` marks a pending window `gap` at 14 days past its night key (`PENDING_AGES_TO_GAP_MS` in [`fileWaits.ts`](apps/api/src/services/cdr/ingestGraph/fileWaits.ts)), and `eofImportPersist` maps `agedGap` to `import_status = 'gap'` with the cursor cleared, which removes the file from `listFeedImportCandidates` permanently.

The gap condition requires all three of: a billing kind; `billing_ids_remapped_at != null` **and** `import_status != null`; and `now - nightKey >= 14 days`. Clearing `import_status` to NULL therefore makes the **first** tick on each file safe at any age — only the second and later ticks are exposed.

That is not enough cover. The oldest night key is `2026-09-04`, so gap eligibility starts `2026-09-18`. `FEED_IMPORT_TICK_BUDGET_MS` is 20 minutes and drain mode gets `ORG_INGEST_LEASE_MS` (6h) minus a 10-minute reserve, with `FEED_IMPORT_CHUNK_SIZE` of 100. Practice 1663's `line_item` file alone is 469,643 rows at roughly three statements each, before ~107k `sale`, ~67k `payment`, the refund/adjustment files, and all of 4204. Multiple ticks are effectively certain, and a gap on the Sep 4 backfill would leave the bulk of rows permanently stale, since later files are small deltas. Do not race the date — take the exemption.

### Purge scope (IWMS and clinical data untouched)

The defect is billing-only: `patient` and `appointment` project correctly, so they are not repurged. `CdrPatientDevice.invoice` and `.lineItem` are `onDelete: 'SET NULL'`, so device links null themselves as invoices and line items are deleted — no pre-nulling pass needed.

**Delete, scoped by `org_id`** (children first, since `cdr_line_item.invoice` is `onDelete: 'RESTRICT'`): `cdr_payment`, `cdr_adjustment`, `cdr_line_item`, then `cdr_invoice`, plus the `cdr_source_capture` rows whose `ehr_record_kind` is one of the billing capture kinds.

**Leave completely alone:** all IWMS tables (`location`, `operating_unit`, equipment — people are entering this data now), `location_ehr_link` (operator-configured clinic-to-location mapping that CDR location resolution depends on), `cdr_patient`, `cdr_visit`, `cdr_patient_device` rows themselves, `cdr_patient_measure` (NOAH KB XML uploads that may not be re-runnable — and its `patient` relation is `onDelete: 'RESTRICT'`, so purging patients would be blocked anyway), and the reference tables (`cdr_ehr_user`, `cdr_appointment_type`, `cdr_tag`, `cdr_managed_care_plan`, `cdr_referral_source`, `cdr_patient_policy`).

Migrations are lint-banned from `TRUNCATE TABLE` (`scripts/migration-lint.ts`), and a data purge is not schema anyway. `seed:sample-data:purge` is no precedent — it refuses to run against production by design (`assertNotProductionDb` in [`guards.ts`](apps/api/src/db/sampleData/guards.ts) plus a `QUIVER_ENV` check).

### How this actually runs in production

Not as hand-run SQL, because there is no path for that. Prod Aurora is provisioned Aurora MySQL 8.0 in private subnets with `publicly_accessible = false`, `require_secure_transport = ON`, and port 3306 open **only to the ECS task security group** ([`infra/modules/aurora/network.tf`](infra/modules/aurora/network.tf)). `enable_http_endpoint` is not set anywhere, so the RDS Console Query Editor cannot reach it. There is no bastion, no VPN, no SSM VPC endpoints, and `enable_execute_command = false` in [`infra/envs/prod/ecs_service.tf`](infra/envs/prod/ecs_service.tf).

The established pattern is a **one-off ECS Fargate task** running the API image inside the VPC, which is exactly how migrations run on every release ([`scripts/cd/run-migration-task.sh`](scripts/cd/run-migration-task.sh) + [`migrate-taskdef.template.json`](scripts/cd/migrate-taskdef.template.json), invoked at step 8 of [`release-prod.yml`](.github/workflows/release-prod.yml)). Four sibling jobs already follow it: `precompute`, `cdr-harvest`, `suno-split`, `sage-publish`, each a `apps/api/src/jobs/<name>/run.ts` module with a `scripts/cd/run-<name>-task.sh` runner and a taskdef template.

So the deliverable is a job, and operating it is one shell command from a laptop with HIPAA-Prod SSO — the AWS CLI starts the container in the private subnets and credentials inject from `quiver/prod/db-credentials`. Model the entrypoint on [`apps/api/src/jobs/precompute/run.ts`](apps/api/src/jobs/precompute/run.ts), including its `--org` selector and `--dry-run` flag, and its habit of printing per-org result counts so CloudWatch is the progress view.

`--dry-run` is not optional here. It must report per-table row counts for the org without deleting, so the blast radius is read before it is taken.

Because this is a PHI-adjacent bulk write, it also needs an audit row. No job calls `appendAuditEvent` today, so this is a small extension rather than a copy: [`AuditLogWriter.ts`](apps/api/src/services/audit/AuditLogWriter.ts) already accepts `actorUserId: number | null`, so a job-initiated event needs a decided convention for the null actor and the required `ipAddress` field rather than an invented one per call site.

### Sequenced remediation

1. **Aging exemption.** Add a nullable `reprocess_requested_at` to `cdr_inbound_file` and have `shouldAgeBillingWindowFromNightKey` return false while it is set. Precedent to follow: `shouldAgeHearingAidWindowFromNightKey` already returns `false` unconditionally with its accepted cost and revisit condition written into the doc comment. Record the same way — a reprocessed file that never resolves its FKs stays `importing` rather than `gap`, and must stay visible on the pipeline card rather than silent. `hearing_aid` is already exempt, so re-driving it to pick up `Status` and `Delivered At` is free.
2. **Purge and reset in one job**, `apps/api/src/jobs/cdr-billing-reprocess/run.ts`, with `--org` and `--dry-run`, scoped to one org and the tables above. Keep purge and reset together: a purge without the reset leaves the org with no billing data and no queued path to rebuild it, which is the one intermediate state worth engineering away.
3. The same job then clears `import_status`, `import_cursor_row`, and the per-file counters on `cdr_inbound_file` for `sale`, `line_item`, `payment`, `refund`, `adjustment`, and `hearing_aid`, setting `reprocess_requested_at`. No reset path for `import_status` exists today — production code only ever advances it forward — so this is new code rather than a call into something existing.
4. **Re-drive with the mechanism that already exists.** Nothing new is needed to start the import. `PATCH /api/orgs/:slug/ehr-connection/pending-file-import` sets `pending_file_import_at`, the scheduled harvest drains feed candidates and clears the flag when done, and the operator UI already exposes it as "Import pending files now" in [`FilePipelinePanel.tsx`](apps/web/src/components/admin/orgs/FilePipelinePanel.tsx). To skip the 30-minute schedule, force a wake with `scripts/cd/run-cdr-harvest-task.sh prod <image-uri>` and `CDR_HARVEST_ORG=<slug>`. Ordering is free: `canConsumeWindow` blocks a later window while any earlier one for the same kind is still pending, so the walker is already forced oldest-first. Watch progress on the existing file pipeline panel rather than building a second progress view.
5. Verify the `billing_ids_remapped_at` interaction during implementation. With billing facts deleted, confirm whether `remapBillingIdsForOrg` re-stamps immediately and whether the walker's billing dispatch gate still opens — the existing test `does not dispatch billing kinds while the remap stamp is null and facts exist` is the relevant behaviour.
6. `recomputeInvoiceTotals` runs automatically against `touchedInvoices` per flushed chunk and at EOF, so invoice totals heal with no extra pass.
7. **Rebuild `rpt_org_planner_metric_snapshot`** via [`precomputeVcpPlanner.ts`](apps/api/src/services/vcp/precomputeVcpPlanner.ts). VCP revenue actuals move from $0 to real dollars, so stale snapshots must not survive.

**Scale and cost (R0).** Order 1M rows across the two practices. Existing `import_cursor_row` resume and budget ticks already support this across multiple ECS runs, so no new import path — but it is a multi-hour operation whose progress must be observable, and because the purge removes the old captures first, this does **not** leave ~1M superseded `cdr_source_capture` rows behind. That is a real advantage of purging over replaying in place.

### Post-launch gap (ADR)

Once real users depend on this data, purge-and-reprocess stops being acceptable and a genuine in-place replay will be needed — which requires the record-stamp guard on [`applyCsvOnlyFeedRow.ts`](apps/api/src/services/cdr/sunoFeed/applyCsvOnlyFeedRow.ts) so an older row cannot overwrite a newer one, closing the asymmetry with the dual-written `mergeEqualTrust` path. Do not build it now. Record it as a short ADR plus a note in [`docs/suno-file-feed-architecture.md`](docs/suno-file-feed-architecture.md) so the next person hitting a projection defect finds the analysis instead of redoing it.

**Verification before Part B starts:** org 72's May-Jul 2026 invoiced dollars are non-zero, and `delivered_at` coverage rises from 57 rows database-wide to roughly 80-90% of recent device lines.

### Hearing-aid feed

[`projectHearingAidFeed.ts`](apps/api/src/services/cdr/sunoFeed/projectHearingAidFeed.ts) reads only `has_sale` / `is_in_use` / `is_active` / `discarded_at`. The feed also carries `Status` (`Delivered`, `Exchanged`, `Canceled`, `Returned`, `Checked In`, `Repair Requested`, `On Loan`) and `Delivered At`. Add both to its column table so the device record can cross-check line-item delivery, and bump `SUNO_HEARING_AID_FEED_HASH_VERSION`.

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

---

## Part B: the dashboard

### Home

Replace the placeholders behind existing routes and feature keys — no new feature key.

- `/financial/practice` -> [`PracticeFinancialDashboard.tsx`](apps/web/src/components/financial/PracticeFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.practice')`
- `/financial/portfolio` -> [`PortfolioFinancialDashboard.tsx`](apps/web/src/components/financial/PortfolioFinancialDashboard.tsx), guard `requireFeature('financial.dashboard.portfolio')`

The three `*Placeholder.tsx` files under `components/financial/practice/` are replaced.

### Metric definitions

Scoped to the in-progress calendar month in the location's own time zone, excluding invoice `status` in (`draft`, `canceled`) and any row with `deactivated_at`.

- **Invoiced** — `SUM(cdr_line_item.total_amount_cents)` where the parent invoice's `issued_at` falls in the month.
- **Collected** — `cdr_payment.amount_cents` signed through the existing `billingTransactionSignedCents()` helper by `paid_at`, with `cdr_adjustment` reported as a separate line rather than folded into cash.
- **Delivered** — per line item, by type:

```mermaid
flowchart TD
  Line[Line item in month] --> IsDevice{"Hearing Aid, Accessory, or Supply?"}
  IsDevice -->|Yes| Del{"delivered_at set?"}
  Del -->|Yes| Recognize[Delivered]
  Del -->|No| Fit["Not delivered: triage row"]
  IsDevice -->|No| Visit{"Invoice linked to a visit?"}
  Visit -->|"Yes, completed"| Recognize
  Visit -->|"Yes, not completed"| Stuck["Not delivered: triage row"]
  Visit -->|No| Passed{"Service date passed?"}
  Passed -->|Yes| Unverified["Delivered, unverified"]
  Passed -->|No| Pending[Not yet delivered]
```

The unverified bucket is small and benign — September was 14 lines / $1,868 at 1663 (warranty repairs, shipping fees) and 2 lines / $500 at 4204 — so it is surfaced as its own subtotal beneath Delivered, not hidden.

### Rollup axis

Reuse the ladder in [`vcpOrgRollupService.ts`](apps/api/src/services/vcp/vcpOrgRollupService.ts) and the unattributed sentinel in [`vcpAttributedLocation.ts`](apps/api/src/services/vcp/vcpAttributedLocation.ts): location (plus `location_id = 0` Unattributed) -> leaf operating unit -> practice -> network. Same mutually-exclusive scope params as `GET /api/vcp/planner/actuals` (`locationId`, `operatingUnitSlug`, `tagSlug`). Money is additive so rollups are plain sums; keep patient-distinct counts pooled, never averaged.

Note `cdr_invoice.location_id` is NULL for 1,000 of org 8's invoices, so Unattributed must be a real visible bucket, not dropped.

### API

New `apps/api/src/routes/financialDashboard.ts` mounted at `/api/financial`, with a service under `apps/api/src/services/financial/`. Live CDR queries against the current partial month — do **not** extend the T3/T12 snapshot, which is defined over completed months only in [`vcpTrailingWindow.ts`](apps/api/src/services/vcp/vcpTrailingWindow.ts).

- `GET /api/financial/month-to-date` — aggregates per location plus rollups. Money only, no patient rows, so no `requirePhiAccess()`.
- `GET /api/financial/month-to-date/forecast` — scheduled remaining-month opportunities and open invoices that could still convert before month end.
- `GET /api/financial/month-to-date/worklist?kind=...` — patient-level triage rows. Adds `requirePhiAccess()` and `req.audit.log` (actor home user, effective org, resource, action, timestamp; no PHI in `details`).

Types in `packages/types/src/api/financialDashboard.ts`; client methods in `packages/api-client/src/financialDashboard.ts`, imported by the two views.

### Triage worklists

1. **Devices fit but not delivered** — device or accessory line item invoiced this month with `delivered_at IS NULL`. September: $19,950 across 24 lines at 4204, $13,377 across 75 at 1663.
2. **Appointments that should have completed** — `cdr_visit.scheduled_at` in the past with `status` in (`confirmed`, `unconfirmed`, `arrived`, `ready`), evaluated against end-of-day in the location time zone. Rank by invoiced dollars already attached to the visit: 4204 had $5,505 on `Rescheduled` and $3,800 on `Unconfirmed` visits.
3. **Delivered without a serial number** — delivered hearing-aid line item with blank `serial_number`. Runs 2.8-4% of delivered hearing-aid lines. Where the linked `cdr_patient_device` row does carry a serial, show it so the manager can just copy it across; device records are clean in recent months, so this is nearly always a sale-line omission.

### Suno deep links

Add a non-secret `suno.appBaseUrl` tunable (default `https://app.suno.tech`) to [`platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts) next to `suno.apiBaseUrl`, matching the `env.ts` fallback as the catalog requires. Per [`aws-hipaa-cloud.mdc`](.cursor/rules/aws-hipaa-cloud.mdc) a non-secret global tunable belongs in `platform_setting`, not Secrets Manager.

Build absolute URLs server-side from `cdr_patient.ehr_id` and `cdr_visit.ehr_id` (`/patients/{patientEhrId}/` and `/patients/{patientEhrId}/appointments/{visitEhrId}`) and return them as a display field. The public handle on every worklist row stays the opaque slug, so done-bar item 1 holds.

### Freshness

Surface last CDR ingest time per practice from `cdr_ingestion_run` / `org_ehr_connection`. A month-to-date number read at 9am reflects last night's feed, and managers must see that.

### Docs

New `docs/financial-month-to-date-operations.md` defining each metric in plain language for operators, cross-linked from [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md) so the two attribution models are visibly the same one. Add to the operator-docs manifest and run `pnpm updocs`. No links to repo-only paths from manifest pages.

### Tests

- Denial: missing `financial.dashboard.practice` returns 403; `canAccessPhi = false` gets no patient rows from the worklist route (redact or 403, not just a hidden nav item).
- Rollup: location subtotals sum to the practice total, with an Unattributed slice present.
- Delivered classification: one case per branch of the diagram, including a device with `delivered_at IS NULL` landing in triage and not in Delivered.
- Month boundary in a non-UTC location time zone.
- Org switch and logout reset React Query (`resetAllQueries`) — stale financials across orgs are a PHI display bug.

---

## Sequencing

Part A ships and deploys first, then the purge and reprocess run and the VCP precompute is rebuilt. Verify org 72's May-Jul 2026 invoiced dollars are non-zero and `delivered_at` coverage jumps from 57 rows to roughly 80-90% of recent device lines before starting Part B. Building Part B against $0 invoices would make every number untestable.
