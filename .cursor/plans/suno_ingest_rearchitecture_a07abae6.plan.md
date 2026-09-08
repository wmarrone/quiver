---
name: Suno ingest rearchitecture
overview: "Design-only deliverable: a phased roadmap, two short ADRs, an architecture page, the vendor ask, and delta notes on the live contract - describing a nightly SFTP CSV feed as the bulk ingest path (initial plus nightly), watermarked API harvest staying on the scheduled tick for gap-fill and intra-day freshness, unwatermarked full-history walks demoted to break-glass, two precedence regimes (timestamp for dual-written entities, source rank for clinical measures), a declared ingest dependency graph with per-row deferral, and per-practice non-blocking execution. Operator runbooks are written by the implementation phases, not by this drop."
todos:
  - id: phases-roadmap
    content: Phase 0-8 roadmap as a prose section with per-phase goal, assumptions, deliverables, out of scope, risks, and invalidators (plan section 11).
    status: completed
  - id: p0-vendor-ask
    content: "Phase 0 remaining vendor asks. Identity equality and record-stamp timestamps CONFIRMED 2026-08-31. hearing_aid headers CONFIRMED. CSV UTC CONFIRMED. Zero-row ASSUMED OMIT 2026-09-07 (Phase 2c) — a type with no new/changed rows produces no file; do not re-ask as blocking; a vendor disproof is a successor note not a wait-for-five. Still open, not blocking: (1) echo the from-timestamp; (2) id column formatting; (3) upload-completion signal; (4) patient_is_active versus patient_discarded_at; (5) insurers reference endpoint; (6) shared API keys; (7) numeric rate limits / sale-items bucket; (8) limit=0 count probe; (9) payer split columns on line_item.csv (high-leverage). DO NOT ask whether the dump is scoped to our BA."
    status: pending
  - id: p1-adr-0008-execution
    content: "Phase 1 SHIPPED. Historical prompt kept for the trail. ADR-0008 Context still says cadence is the deferral retry loop, not a freshness requirement — that is context, not the execution decision. Tick purpose (freshness + deferral + API-only kinds) is ADR-0007; do not rewrite 0008's decision body. Original ask: Write ADR-0008: per-practice parallel ingest execution. Dispatcher tick that launches one task per due practice and exits, per-org lease replacing SCHEDULED_HARVEST_LOCK_ID, per-org run mutex as the real guarantee. Specify the two concurrency governors separately (plan section 6.1): cross-practice is bounded by Aurora writer CPU and IO headroom on the single db.r6g.large writer shared with live traffic, NOT by connection count and NOT by Suno, whose limit is per API key and therefore per practice; within-practice is bounded by that token's bucket and is a recorded non-goal with revisit triggers. Record the accepted tradeoff that the due-check stays time-only: reuse isOrgDueForScheduledHarvest as the dispatcher predicate unchanged, so files can wait up to one interval, mitigated by Import pending files now, with revisit triggers being routine use of that button or visibly slow deferral resolution on a long per-org interval. It passes the no-quiet-loss boundary because the manifest row persists. Also record why the tick survives at all (policies, devices, NOAH have no CSV file) and why its cadence stays frequent. ACTUALLY COMPARE both execution shapes against writer headroom rather than against the global lock, and do not let Phase 1 pre-pick one as a deliverable while the ADR is asked to compare: one Fargate task per due practice (textbook, but 48 ticks/day of 1-minute minima for three practices doing short or empty work) versus one task processing due orgs concurrently behind a semaphore (allowed by R0.1, one task regardless of practice count, which is where R0.1 currently leans). Phase 1's deliverable is the OUTCOME - parallel per-practice ingest - not a mechanism. The concurrency cap must cover CSV IMPORT TASKS too, not only HTTP harvest, and the FIRST-NIGHT cap is separate from the steady-state cap: serialize full backfills (cap 1) because several practices' Day-0 patient.csv could land the same night. Note the harvest task is 1024 CPU / 2048 MB, so streaming is a correctness requirement in both splitter and importer, not tuning. Be precise that the per-org lease is a SCHEMA CHANGE, not a reuse - CdrScheduledHarvestLock has a tinyint PK documented as always 1 and cannot hold per-org rows without altering the PK or adding a table - and that assertNoRunningIngestForOrg is already the real mutex, which is what makes dual triggers safe. ADR-0008 SUPERSEDES TWO ADR-0001 CLAUSES rather than amending them (docs/adr/README.md L38 forbids editing an accepted ADR into a different decision): (1) sequential orgs, and (2) 'CSV imports remain attended-only' plus attended-ingest-stays-in-process at ADR-0001 L13, because bulk file import is unattended Fargate EVEN WHEN AN OPERATOR CLICKED THE BUTTON. Record the boundary in that clause: DataFileImportPanel UI-report uploads and Hydrate metadata stay in-process because they are operator-sized; practice-sized file imports do not. Also record that 'Import pending files now' reaches the Fargate task by setting a DUE-NOW FLAG (a sibling of pending_full_resync_at), NOT by calling ecs:RunTask from the API - the API task role lacks that permission today and waiting up to one tick next to a 200k import is noise; immediate RunTask stays an optional later upgrade with the IAM change called out. This does not contradict the time-only due-check tradeoff, which is about not auto-waking on S3 arrival."
    status: completed
  - id: adr-0007-core
    content: "SHIPPED 2026-08-31 (4f430bb). ADR-0007 and docs/suno-file-feed-architecture.md. Do not rewrite from this parent. Historical prompt: Write ADR-0007 as a SHORT decision record — nightly SFTP feed is bulk; two precedence regimes; full/unwatermarked harvest is break-glass, watermarked incremental stays. Mechanics live on the architecture page."
    status: completed
  - id: p2-pipeline-design
    content: SHIPPED 2026-08-31 (4f430bb). Architecture-page landing zone (three prefixes, splitter, manifest, gap warning). Implementation of the splitter is Phase 2 code, not this design todo. Do not rewrite from this parent.
    status: completed
  - id: p2c-sage-republish
    content: "Phase 2c code is built in the child plan phase_2c_sage_inbox_cc0c42e7.plan.md (allowlist, per-kind omit, inbox listing, noDrop-only warning). This parent todo stays pending until security review and prod Terraform apply — that is when operators may treat Sage pickup as Live. Do not implement from this parent."
    status: pending
  - id: p3-metadata-design
    content: "Phase 3 SHIPPED — implementation plans phase_3_metadata_harvest_5d4b1a16.plan.md, Phase 3b with it, ehr_lists_browse_3a0fa41f.plan.md. Architecture page (ADR-0007 drop) points at live Hydrate metadata / EHR lists; do not rewrite as if unshipped. Original ask: Architecture doc content for the practice metadata harvest: clinics, staff, appointment types plus the three uncalled endpoints (tags, managed-care-plans, referral-sources), three new reference tables, the attended Hydrate metadata action on connection setup, scheduled refresh before each sync, and its role resolving CSV name strings (provider_full_name, referral_source, managed_care_plan, insurer, tags) to ids."
    status: completed
  - id: p4-graph-and-precedence-design
    content: SHIPPED 2026-08-31 (4f430bb). Architecture-page graph, gate, two-regime precedence, merge-helper sequencing. Implementation is Phase 4 code, not this design todo. Identity equality and record-stamp timestamps are confirmed — Phase 4 is not blocked on a spike. Do not rewrite from this parent.
    status: completed
  - id: p5-p6-importer-design
    content: SHIPPED 2026-08-31 (4f430bb). Locked importer rules on the architecture page. Per-kind column maps stay with Phase 5–6 implementation. Do not rewrite from this parent.
    status: completed
  - id: p7-api-residual-design
    content: SHIPPED 2026-08-31 (4f430bb). Architecture-page residual API (watermarked dual-write stays; full walk is break-glass). Implementation is Phase 7 code, not this design todo. Do not rewrite from this parent.
    status: completed
  - id: p1b-noah-source-rank
    content: "Phase 1b SHIPPED — implementation plan phase_1b_noah_rank_f4493afb.plan.md. cdr_patient_measure.noah_source (varchar, not a tinyint) plus rank map noah_es_api > noah_kb_export > suno_api; mergeNoahMeasureByRank in noahClinicalUpsert (clinical and FITG). Lower rank fills missing top-level data keys and null visit/device FKs only; higher rank full-applies; same-rank applies iff capture wasNew (not observedAt). Write-path test: a thinner suno_api write through upsertMeasureRow cannot clear populated KB ears. Repair script dry-run lists overwrite candidates; restore is operator KB re-import. Rank docs on fidelity, KB, and CDR architecture; ES member reserved; R0.5 top-level-fill row."
    status: completed
  - id: p8-operator-surface-and-docs
    content: SHIPPED 2026-08-31 (4f430bb). Operator surface specified on the architecture page (Bring current removed in Phase 8, not renamed). Runbooks are written by implementation phases. Do not rewrite from this parent.
    status: completed
  - id: update-live-contract
    content: SHIPPED 2026-08-31 (4f430bb). Current-versus-target delta notes on the live contract pages; architecture page in operator-docs manifest. Do not rewrite from this parent.
    status: completed
isProject: false
---

# Suno ingest re-architecture (design deliverable)

Scope confirmed: **documents only**. No code, no migrations. The output is the phased roadmap in §11, two ADRs, one new architecture page, and updates to the live ingest contract and operator runbook. Each phase becomes its own implementation plan after review.

**Design transcription vehicle.** ADR-0007, `docs/suno-file-feed-architecture.md`, and the live-contract delta notes shipped in `4f430bb`. Do not re-execute `adr-0007-core`, `p2-pipeline-design`, `p4-graph-and-precedence-design`, `p7-api-residual-design`, `p8-operator-surface-and-docs`, or `update-live-contract` from this parent. Per-kind column maps stay with Phase 5–6 implementation. Phase 0 remaining vendor asks stay their own todo. Phases 1, 1b, and 3 already shipped in code.

**Amendment 2026-08-31 (identity).** CSV ids are the same database ids the API returns. Row timestamps are the record’s own created/updated values, not export-job stamps. No mapping layer. Timestamp precedence stands. Remaining residual is **rendering**, not provenance. Do not re-ask these as vendor questions or reopen them as a Phase 0 spike.

**Amendment 2026-08-31 (billing).** The billing go/no-go (declared window or always-sent empties, else billing stays off the feed) is **withdrawn**. Billing moves to the feed. Residual file-gap risk is accepted: missing-report-type warning after a named grace window, three-count integrity (may alarm), row counts plus observed min/max stored as vendor-debug evidence (never a density alarm), Suno auto-backfill, re-export on request, and human observation. Warning and counts prove delivery, not coverage. Declared-window continuity and the API count probe are named not-built options. Phase 0 no longer blocks Phase 2. Vendor naming is `<report_type>_report_MM_DD_YYYY_HH_MM_SS.csv` (UTC job-start; not a covered day). Discards arrive as a `discarded_at` row in the next report. A `hearing_aid_report` is confirmed in naming and headers (`Practice Id` / `Clinic Id` landed 2026-09-04). It is an eighth **split** kind; facts stay out until Phase 5b. The design drop carries a matching amendment; do not re-transcribe the old go/no-go from it.

**Amendment 2026-09-07 (Sage republish).** Sage/Wipfli need a nightly **merged** set of the feed, and the set is **not** “every child of Arrow.” Suno will send more practices than Sage should see (BA clients, plus Arrow-owned practices that are not on Sage’s books). That is Phase **2c**, a sibling of the splitter: read `cdr/suno/split/`, keep practices on an operator-managed **Sage-export allowlist**, concatenate per kind, Put `partners/sage/outbound/`. The locked line “outbound — never touched” meant the **splitter** must never write there (EventBridge anti-loop). 2c is a different task and the one allowed writer of that prefix. Identification is **the list**, fail closed — not a portfolio walk, not “claimed,” not org type, not presence in the dump. Does not block Phase 4. Vehicle: this parent §0 / §11 Phase 2c; implementation child `phase_2c_sage_inbox_cc0c42e7.plan.md`.

**Amendment 2026-09-07 (omit if no new rows).** A report type with no new/changed rows **produces no file**. No file ≠ late file. Do not invent header-only files. Sibling kinds do **not** gate each other — not Sage publish, not Phase 5 apply. The 15-minute tick is debounce, not wait-for-five. Missing-type **warning after grace is `noDrop` only** (nothing arrived); a half-set of kinds is normal omit. Object-stability (90s + clean EOF) still waits for **this** upload to finish. Zero-row is **assumed omit**, not a blocking vendor ask; a later disproof is a successor note. Phase 2c also raises the split-log list to **90 days** (lifecycle, not the old 32-day page filter) and specifies the live inbox listing leftover.

## 0. Locked decisions

Settled. Component plans inherit these and must not re-derive or contradict them.

- **Two different CSV paths exist, and they are not the same thing.** This work is the **nightly SFTP export** (`patient`, `appointment`, `sale`, `line_item`, `payment`, `refund`, `adjustment` — the seven **bulk** kinds — plus `hearing_aid`, an eighth **split** kind). Headers and `Practice Id` have landed; do not treat HA as unnamed. Phase 5/6 walk `SUNO_BULK_FEED_KINDS` only. The operator uploads in `DataFileImportPanel` are **Reports → Line Items / Payments exported from the Suno UI**, a different format with different column names — compare `Invoice No.` / `Type` / `Line Amount Paid` against the feed's `sale_id` / `item_type` / `amount_paid`. They need separate parsers. The manual path **stays** as break-glass and is **not** superseded. [suno-billing-csv-vs-api.md](docs/dev/suno-billing-csv-vs-api.md) continues to describe the UI report exports accurately and is not marked superseded; the feed gets its own page.
- **Billing file-gap risk is accepted; do not re-derive the go/no-go.** Billing (`sale` / `payment` / `refund` / `adjustment`) moves to the feed without a declared-window ledger or a guaranteed empty file. **Assumed omit (2026-09-07):** a type with no new/changed rows produces no file. The missing-report-type warning after grace is **`noDrop` only** (no feed kind arrived) — not “refund.csv was absent.” Store per-practice-per-kind `row_count` plus nullable `min_source_updated_at` / `max_source_updated_at` as vendor-debug evidence; they never raise an automated density alarm and do not prove coverage. The three-count integrity check (rows received / rows split / rows applied plus deferred) may alarm. Compensating controls also include Suno's auto-backfill, re-export on request, and human observation. Declared-window continuity and the API `limit=0` count probe stay named not-built options.
- **Four prefixes, and our writes must not live under the drop.** Suno writes to `partners/suno/inbound/`; Sage/Wipfli collect from `partners/sage/outbound/` (locked 8/26). The EventBridge rule is prefix-scoped to `partners/suno/inbound/` so it can never fire on the accountant pickup folder — **and equally so it can never fire on our own split or archive writes.** Writing `<id>/…` or an archive Copy back under the drop prefix would make every write a new `Object Created` event and re-enter the splitter: the Sage-folder bug turned on ourselves, and an infinite one. Idempotency on source key plus version id does not save you from a loop; it only makes each iteration cheap. Fix it in the layout, not in the handler:
  - **drop** — `partners/suno/inbound/` (the only rule source; inbox is work not yet `ok`)
  - **split** — **`cdr/suno/split/`** — locked, not an example. Must not sit under the drop or under `partners/sage/outbound/`. Two component plans must not fork this.
  - **archive** — **`cdr/suno/archive/`** — locked like split. Our write after an `ok` drop. **Not** a rule source. Must not sit under the drop or under Sage outbound. **Not** the Sage feed — it is the full vendor object, all practices including BA.
  - **outbound** — `partners/sage/outbound/`. Sage/Wipfli SFTP pickup. **The splitter never writes here.** Phase 2c is the only application writer of this prefix. EventBridge stays inbound-only, so a Put here does not re-enter the splitter.

  A test that the split prefix does not start the splitter belongs beside the test that the Sage prefix does not, and beside the same assertion for archive.
- **A window is not consumed until the object is stable.** SFTPGo streams an upload to S3, so `Object Created` can fire on a partial PUT. Vendor question 5 asks for a completion signal (`.done` sentinel, checksum, or manifest); the design must state what happens when the answer is "none," because a truncated first pass that advances the continuity ledger converts a delivery problem into silent data loss — the ledger says the window is covered and the missing rows never return under a delta feed. Rule: **process on stability, not on arrival** — a vendor completion signal if one exists, else size-stable debounce plus a row-count sanity check, and never mark the window consumed from a pass that did not reach a clean EOF. A same-window replacement carrying a new version id is a **repair, not a continuity violation**, and the ledger must model it as such.
- **Unclaimed practices are onboarding lag, not unauthorized PHI — and they still need a policy.** Suno sends only practices Arrow owns or that participate in a BAA with Arrow as service provider, so the dump is in-bounds by construction. This is **closed and is not a vendor question**: do not ask whether the export is scoped to our BA. What remains is ordinary lifecycle. An unclaimed `practice_id` means "present in the dump, no `org_id` claimed in Quiver yet," which is usually a practice mid-onboarding and sometimes one that will never be onboarded even though it is in-bounds. Record: a retention clock on unclaimed splits, retain-versus-drop for the never-onboarded case, and who may list the split log. The listing is filenames, practice ids, counts, paths, and optional org names — not CSV cells — so specify it concretely: platform as the effective org, `requireOperator` only (no `requirePhiAccess()`), and audit carrying the practice id rather than patient names. A test that an unclaimed `practice_id` never surfaces in another org's UI belongs with the claiming logic, because tenancy is the risk here even when authorization is not. **Sage is a stricter cut of the same dump:** in-bounds for Arrow as service provider is not in-bounds for the accountant, and Arrow-owned is not automatically Sage’s. Unclaimed ids are excluded from outbound (fail closed), even though they remain legitimate split log rows.
- **Sage nightly republish is a sibling job, not the splitter (Phase 2c).** After split files exist, a dedicated publisher concatenates **allowlisted** practice slices per kind into one vendor-shaped CSV and Puts it under `partners/sage/outbound/` for the Sage SFTP user. Do **not** copy `cdr/suno/archive/` (all practices). Do **not** give the splitter task outbound Put. Publisher role: Get on `cdr/suno/split/` only, Put on `partners/sage/outbound/` only. Sage’s SFTP `key_prefix` stays outbound — it must not read split or archive. **Per-kind + omit:** publish each billing kind that has an `ok` drop; a missing kind is skip, not a wait and not a header-only file. Do **not** wait for sibling kinds or for missing-type grace. The 15-minute publisher tick is the debounce (kinds land minutes apart). Naming Sage already understands (`<report>_report_MM_DD_YYYY_HH_MM_SS.csv`); 2c uses a canonical night+kind key so a late file overwrites. Same bucket-wide 90-day lifecycle. Does **not** block Phase 4. Does not import into CDR. Child: `phase_2c_sage_inbox_cc0c42e7.plan.md`.
- **Sage inclusion is a dedicated allowlist, fail closed — not a graph walk of Arrow children.** An Arrow portfolio child must **not** go to Sage unless it is on the list. BA clients in the dump must not go to Sage unless they are on the list (and they should not be, by default). Include a split file iff all of these hold: the `practice_id` is bound on `org.ehr_practice_id` (Suno) to exactly one org; that org’s **opaque slug** is on the Sage-export allowlist; the list is non-empty only by operator action (empty list publishes nothing — do not fall back to “all Arrow”). Org type is not a permission ([ADR-0004](docs/adr/0004-feature-catalog-authorization.md)) and is not this discriminator. `is_hipaa_ce` is not this discriminator. **Claimed is ingest tenancy, not Sage inclusion.** Exclude: not on the list (including Arrow-owned), unclaimed ids, orgs with no Suno `ehr_practice_id`, duplicate `ehr_practice_id` claims (unique constraint is Phase 5; until then duplicates fail closed). The public handle on the list is the org slug, never the numeric Suno id. **The picker must not hint from the portfolio graph** — typeahead from org list only (2c child). Store and operator UI are the Phase 2c child plan; this parent locks the list as the predicate and forbids deriving membership from the portfolio tree.
- **Sage kinds default to the billing five.** `sale`, `line_item`, `payment`, `refund`, `adjustment`. `patient`, `appointment`, and `hearing_aid` (names, serials) stay out until an owner decides minimum necessary. A component plan must not add them as a side effect of the concat.
- **Apply is not consume, and the retry is a re-read.** Three rules that have to hold together, because the obvious pairings of them contradict each other:
  1. **Apply good rows immediately.** A file's successful rows land on first pass. Nothing waits for its neighbours.
  2. **Do not mark the window `consumed` while hard-edge pending remains.** Consumed is the continuity claim, and claiming coverage for a window whose orphans never landed is how the ledger starts lying.
  3. **Retry by re-reading the split S3 object.** We still hold the bytes, capture-hash dedupe makes the already-applied rows no-ops, and re-scanning a local CSV is cheap. This is why (1) and (2) do not fight: applied rows are durable, the window stays open, and the next attempt is a full re-read rather than a resumption.

  **A pending-row table is optional, not required** (R0.1 — prefer not building it). If one is kept for operator visibility, it is PHI and inherits retention, audit, ids-only views, and an explicit rule for whether `consumed`-plus-pending may block the next window. The default needs no such rule, because a window with pending rows is simply not consumed yet.

  What ages out matters as much: **remaining pending must age to `gap` (file, continuity) or row error (row fate)** so a permanently missing parent cannot hold a kind's window chain open forever. Do not invent a file state named `error` next to `failed`.

  File-level waiting remains correct in two narrow places: the **patient gate** (a whole-kind precondition), and same-night **"the parent file for this window is not yet consumed, so wait"** — which is ordering, not the rejected "apply nothing until every row can apply."

  **File vs row states — do not conflate.** File states: `received` → `importing` → `consumed`, plus `failed` and `gap`. `deferred` as a **file** state is only those two file-level waits. Row-level hard-edge pending is **not** a file `deferred`: the file stays `importing` (not consumed) if there is no pending-row table. The stability rule may consume only from a pass that reached clean EOF.
- **A delta feed must never deactivate rows merely absent from tonight's file.** This is the sharpest live-contract clash in the design, and it is inherited rather than invented: the UI-report re-import path sets `deactivated_at` on line items removed from the invoice group ([clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) L406, L443). That is correct for a **full** export, where absence is meaningful, and catastrophic for a **delta**, where absence is the normal case for every row that did not change today. Copying `CdrBillingCsvImportService`'s stale-line sweep into the feed importer would tombstone essentially the entire billing history on the first night and report success. The feed **upserts, and takes tombstones only from `*_discarded_at`**. Note the asymmetry that makes this easy to get wrong: the payments path is already upsert-only with no deactivation of absent rows (L462), so a developer reading that half of the contract would draw the right conclusion and one reading the line-item half would not. The manual UI-report path keeps its v1 behavior; it is a full export of its group.
- **The scheduled API harvest leaves the bulk path; watermarked incremental stays.** CSV is initial backfill and nightly delta for the seven files. Do not pull a practice’s full history over HTTP on the happy path. The incremental tick keeps running for the dual-written three (`cdr_patient`, `cdr_visit`, `cdr_line_item`) **and** API-only kinds. Two jobs: hydrate fields the files do not carry, and apply intra-day updates. Dual-write is the **steady state**, not a Phase 5 bake. Three things this bullet is carrying, so no component plan has to reconstruct them:
  - **Why it survives at all.** Insurance policies, devices, and NOAH have **no CSV file**. A plan that reads "CSV-first" and retires the tick would drop those entities — loss by omission. The dual-written three stay because operators need intra-day freshness and api-owned columns (payer split, emergency contact, visit notes, staff id). `/v1/sale-items/` stays for line-item freshness **and** payer-split hydration; putting those three columns on `line_item.csv` (vendor question 7) drops the gap-fill reason only, not the call.
  - **Why the cadence stays frequent — freshness is a first-class reason.** Cadence exists for (1) intra-day API updates on the dual-written three and API-only kinds, (2) the **deferral retry loop** (§5), and (3) kinds with no CSV file. Delete any reading that “nobody needs policies fresher than the nightly patients they attach to.” The interval is **per-org with a platform default** (`autoSyncIntervalMinutes` in [autoSyncSchedule.ts](apps/api/src/services/cdr/autoSyncSchedule.ts)); hourly during business hours is an allowed operating range, not a Terraform change here. Overnight-off is a later revisit (files would wait until morning unless an operator imports pending files). ADR-0008’s Context said the cadence is “the deferral retry loop, not a freshness requirement”; that sentence is **context, not the execution decision**. ADR-0007 owns tick *purpose* (freshness + deferral + API-only kinds). Do not rewrite 0008’s decision body (Shape B, leases, caps, time-only due-check).
  - **This is a glide path only for NOAH.** NOAH leaves the payload in September with Phase H (§11.1). Do not treat the Suno-NOAH walk as settled architecture. Watermarked dual-write **is** settled.
- **Empty watermark must not mean “walk the practice.”** When the patient gate opens after the first successful `patient.csv`, initialize dual-written API watermarks to “now” (or the consumed file’s `window_to`) so the next tick is incremental. A null watermark on those kinds is a break-glass full walk, not scheduled incremental. Sale, payment, refund, and adjustment have no intra-day API; they wait for tonight’s file.
- **Accepted tradeoff: the due-check stays time-only, so files can wait up to one interval.** [`isOrgDueForScheduledHarvest`](apps/api/src/services/cdr/autoSyncSchedule.ts) decides due purely on elapsed time since `lastScheduledSuccessAt`; it has no concept of files pending. A practice whose nightly export landed ten minutes ago is therefore not due until its interval elapses, and a practice with nothing pending is still woken to do nothing. We are **not** adding a files-pending disjunct, an event-driven enqueue, or a second schedule in this work — the cheapest option that meets the requirement wins (R0), and **Import pending files now** (§10.1) is the operator escape hatch that makes the latency tolerable. This passes the one hard boundary: nothing is lost, because the file and its manifest row persist and the next tick consumes them — it is latency, not quiet loss. **Revisit if** operators reach for the manual button routinely, or if a practice's configured interval makes deferral resolution visibly slow.
- **Day 0 for a new practice** is: configure the connection, test it, run the **attended metadata hydrate**, and **enable the scheduled tick immediately**. Four steps, all on Day 0, no deferred human action. The tick no-ops harmlessly while no files exist and the gate stays closed until the first `patient.csv` lands; it then opens by itself. The rejected alternative was "wait for the first nightly file, then come back and enable scheduled sync" — a manual step, hours or a day after the operator has moved on, whose only failure mode is silent (a practice configured and simply never syncing). The gate already encodes that precondition correctly, so making a human re-assert it adds a way to forget without adding safety. **Import pending files now** is the impatient path for anyone who does not want to wait for the next tick. There is no same-day bulk hydrate: the old **"Bring current"** meaning — patient roster plus 180 days of appointments over HTTP — is gone from the happy path and the button is removed (§10.1).
- **The gate is patient-dependency, not "CSV-covered kinds."** Metadata harvest may run immediately against an empty CDR. Everything that resolves to a patient row — insurance policies, devices, NOAH sessions, sale-items — must wait for the first successful **patient** CSV import. These are API-only kinds, so a "skip CSV-covered kinds" rule would let them run early, and they would silently skip every record for want of a `cdr_patient` to attach to.
- **NOAH has three sources, they are not equal, and precedence between them is by source rank — not by timestamp.** Suno's pass-through is the *worst* of the three, not merely the slowest: [noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md) measures 663 actions in the KB export against 103 from the API for one patient, and **334 against 103 inside the API's own date window** — a 3.2x shortfall that retention and pagination do not explain away. Ranked best to worst: **HIMSA NOAH ES direct** (funded, September build, [noah-es-api-integration.md](docs/noah-es-api-integration.md)) > **NOAH KB file upload** (best data available today, awful human workflow, retained for practices with no connection and for backfilling thin Suno data) > **Suno pass-through** (bridge only). This makes the Suno NOAH walk a **stopgap on a source we know is incomplete**, so Phase 7 spends the minimum to stop it hurting and no more. Do not optimize it. See §3.2 for why ranked precedence needs a different mechanism than the CSV/API timestamp rule, and §11 for the parallel HIMSA track.
- **Do not project vendor rollups as fact columns. This covers three families, not one.** They are formatted or pre-aggregated values whose inputs we also store, so projecting them creates two numbers that can disagree with no rule for which is right:
  - **`patient.csv` `*_display` fields** — `patient_last_audio`, `patient_last_ha_purchase`, `hearing_loss_left_display`, the hearing-aid purchase dates. Formatted strings, not values.
  - **`sale.csv` money rollups** — `total`, `payments`, `adjustments`, `refunds`, `balance`. Same class, and more dangerous, because they look like real amounts and would land naturally on `cdr_invoice` columns that are *also* summed from children. That is a double-count waiting to happen and a reconciliation argument with no tiebreaker. If a snapshot is ever wanted, store it as an explicitly named vendor snapshot with a note that it can disagree with the detail files — never as the invoice's amount.
  - **`line_item.amount_adjusted`** versus the `adjustment.csv` rows that explain it — the same decision in miniature, and it must be decided the same way rather than per-importer.
- **`hearing_test_conducted` is an open product question, parked here with an owner, and not projected until decided.** It is the one rollup worth evaluating, but it is a **product choice** rather than a mapping, so it does not belong inside Phase 5 importer work where it will be settled by whoever writes the column map. Nothing consumes such a column today: [vcpHearingTestEvents.ts](apps/api/src/services/vcp/vcpHearingTestEvents.ts) derives hearing-test events as a SQL `UNION` of visits carrying an `AUDG` measure and visits whose appointment type maps to a Quiver hearing-test key. Adopting Suno's flag means preferring the vendor's rollup to our derived clinical signal, and **the two can disagree** — a visit with an AUDG measure and no flag, or a flag with no measure, are both plausible. Default until an owner decides: **do not project it.**
- **Chart notes on-demand is a candidate, not a decision.** It is unimplemented today and stays out of scope; the ADR records it as an option, not a commitment.
- **"Bring current" is removed, not renamed.** It is replaced by three intent-named actions — Hydrate metadata, Import pending files now, Refresh API data — plus a pipeline status panel. A button that cannot bring a practice current must not claim to (§10.1).
- **Unwatermarked / full-history API harvest is break-glass; watermarked incremental is not demoted.** Patient list with no `updated_at` bound, 180-day appointment pull, and sale-items window sweep after a watermark reset stay behind confirmation — symmetric with keeping the manual Reports upload. Deleting the harvest kinds would make the nightly feed a single point of failure with no recovery that does not involve the vendor. “Sync appointments from date” and clinical-measures backfill stay explicit historical tools. Do not read “leave the API as the *bulk* source” as “leave the scheduled tick.”
- **Order and dependencies are declared as a graph and derived**, never hand-maintained as a list. Unmet hard dependencies **defer**; they do not silently skip (§5).
- **The API harvest moves onto the shared merge helper *before* the first CSV row is applied.** Sequencing, not scope — and the ordering is load-bearing. Dual-write is the steady state, so a helper that CSV uses while [`CdrHarvestService`](apps/api/src/services/cdr/CdrHarvestService.ts) still resolves collisions with a blind `Object.assign` would clear CSV-owned fields on every tick **forever**. Phase 5 still runs both channels to validate rendering and ownership; that check is worthless if it measures the unmigrated writer rather than the rule. So Phase 4 (or an explicit 4b) switches the existing patient, visit, and line-item harvest onto the helper. "Out of scope: any actual importer" must not be read as "leave the API path on last-writer-wins."
- **"Import pending files now" sets a due-now flag; it does not call `RunTask` from the API.** The mechanism already exists — `pending_full_resync_at` is how an operator makes an org due-now for the scheduled task — so the file-import equivalent is a sibling flag (`pending_file_import_at` or similar) that the dispatcher already knows how to honor. This is deliberately the cheap option (R0.1): the API task role cannot `ecs:RunTask` today, only the scheduler role can, so an immediate launch means new IAM for a latency win that does not matter. Waiting up to one tick next to a 200k-row import is noise. Immediate `RunTask` stays available later as an optional upgrade with the IAM change called out. Note this does **not** contradict the time-only due-check tradeoff below: that tradeoff is about not auto-waking on S3 arrival, and an operator-set flag is the same pattern as queued full resync rather than a files-pending disjunct.
- **CSV ids and API ids are the same database ids. No mapping layer, and no component plan should build one.** Both channels are projections of the same Suno database, and the exported columns are its primary and foreign keys — every one of the seven files carries `patient_id`, `clinic_id`, and `practice_id`, and each carries its own entity's key (`sale_id`, `sale_item_id`, `payment_id`, `refund_id`, `adjustment_id`, `appointment_id`) in fully denormalized form. Identity is direct equality, so `line_item.csv.sale_item_id` matches `/v1/sale-items/` `id` and the synthetic `{invoiceNo}:{occurrenceKey}` scheme retires cleanly (§1). **Confirmed 2026-08-31.** Do not ask Suno whether the ids match, and do not treat this as an open spike. If identity equality is later disproven, that is a successor ADR, not a mapping layer.

- **Row timestamps are the database record's own, not the export job's.** `*_created_at` and `*_updated_at` come from the record, the same column the API serializes — so they are a valid precedence discriminator and the §3.1 rule is sound. **Confirmed 2026-08-31.** An export-time stamp would have given every row in a file a near-identical value and collapsed the comparison into "CSV always wins" or "CSV always loses"; that is not the case. The one residual is **rendering, not provenance** — the same instant may serialize as UTC `Z` on one channel and clinic-local on the other, so normalize on read (§9).

  **Normalization has one home: [`sunoEhrTimestamps.ts`](apps/api/src/cdr/adapters/suno/sunoEhrTimestamps.ts)**, or the CSV edge feeding that same helper. Both channels parse to absolute instants there and comparison happens on instants only — never on strings. The specific trap is mundane and silent: the harvest task runs on Fargate in UTC, so `new Date(naiveLocalString)` interprets a clinic-local CSV timestamp **as** UTC, shifting it by the offset. Precedence then favors one channel permanently, in the same direction every night, with nothing failing. [noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md) §5.4 already records this vendor rendering the same action as `13:18:12` and `19:18:12Z`.

## 1. What actually changes

Today every patient-scale entity arrives over HTTP, which is why a 200k-patient full walk runs 6+ hours and starves the other practices. The nightly feed inverts that: bulk history arrives as files. The API stays on the scheduled tick as watermarked incremental — gap-fill and intra-day freshness — not as a way to harvest a practice’s full history.

Three findings drive the design:

- **`sale.csv` is the invoices endpoint Suno never had.** It removes the "line items can attach but cannot create" limitation in [docs/dev/suno-billing-csv-vs-api.md](docs/dev/suno-billing-csv-vs-api.md) and the orphan-drop completeness gap in `harvestSaleItemKind` ([apps/api/src/services/cdr/CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) L1424).
- **Stable ids arrive everywhere** (`sale_item_id`, `payment_id`, `refund_id`, `adjustment_id`), and they are the same database ids the API returns (§0). That retires the synthetic `{invoiceNo}:{occurrenceKey}` identity in [sunoLineItemsCsvParser.ts](apps/api/src/cdr/adapters/suno/sunoLineItemsCsvParser.ts) L399 — the root cause of CSV/API duplicate lines — with direct equality rather than a reconciliation heuristic. `payment.csv` also carries `sale_item_id` directly, retiring the ambiguous type/subtype/description match in [sunoPaymentLineItemResolve.ts](apps/api/src/cdr/adapters/suno/sunoPaymentLineItemResolve.ts) that leaves `cdr_payment.line_item_id` null.
- **Every file carries `*_discarded_at`.** That gives real tombstones, which the current payments CSV path lacks (it upserts only, never soft-deletes).

## 2. Source ownership map

**Dual-written (CSV and API both carry the entity) — only three:**

- `cdr_patient` from `patient.csv` and `GET /v1/patients/`
- `cdr_visit` from `appointment.csv` and `GET /v1/appointments/`
- `cdr_line_item` from `line_item.csv` and `GET /v1/sale-items/`

**CSV-only (no API endpoint exists):**

- `cdr_invoice` from `sale.csv`
- `cdr_payment` from `payment.csv`
- refunds from `refund.csv`
- adjustments from `adjustment.csv` — **no Quiver table exists today; they get their own, `cdr_adjustment`.** The named consumer is the billing UI, surfacing adjustments on invoice detail, which is what justifies the entity at all — a table with no reader would be inventory rather than a requirement. Shape it on `cdr_payment` rather than inventing a new one: the same FKs (`invoice_id`, `line_item_id`, `patient_id`, `location_id`), **`adjustment_type` in place of `payment_method`**, and **no `charge_id`** — an adjustment is a ledger correction, not a card transaction, so there is nothing to reconcile against a processor. Note the asymmetry with refunds and why it is not inconsistent: a refund is money moving in the same dimension as a payment, so it shares the table and the direction rule (§8); an adjustment is a different kind of fact and would spend most of a `cdr_payment` row on nulls. The billing UI is **not greenfield**, so this extends `InvoiceDetailView` and the existing `cdr.clinical-review.read` plus `requirePhiAccess()` rather than standing up a new PHI screen. The done bar still applies to the new fields and any new route — opaque slug, audit on read, denial test — but describe it as an extension, because "new PHI screen" would invite a parallel authorization path where one already exists.

**API-only:**

- `cdr_patient_policy` from `GET /v1/insurance-policies/`
- `cdr_patient_device` from `GET /v1/devices/`
- `cdr_patient_measure` — **three sources, ranked, not one.** Suno NOAH sessions (`api_harvest`), the operator KB XML upload (`batch_file`), and from September the HIMSA NOAH ES direct connection (`webhook_push` plus backfill). No CSV channel exists or is expected. Ranked precedence, not timestamp — §0 and §3.2.
- Reference data: clinics, staff, appointment types, plus three we never call — `GET /v1/tags/`, `GET /v1/managed-care-plans/`, `GET /v1/referral-sources/`
- Chart notes (`GET /v1/chart-notes/`, types 1 and 4) — not implemented

**Notable API-only fields inside dual-written entities:**

- `cdr_line_item`: `patient_responsibility`, `insurer_responsibility`, `billable`. The payer split exists on no CSV column and is the main reason to keep sale-items harvest running at all. It needs three new columns.
- `cdr_patient`: `emergency_contact_*`, `external_id`, NOAH linkage.
- `cdr_visit`: `notes`, `title`, and the staff **id** — CSV gives only `provider_full_name`.

**Notable CSV-only fields worth projecting:**

- `appointment.csv`: `hearing_test_conducted`, `outcome`, `outcome_reason`, `is_opportunity`, companion and feedback fields. `hearing_test_conducted` is a **candidate** signal for [vcpHearingTestEvents.ts](apps/api/src/services/vcp/vcpHearingTestEvents.ts), not a column it reads today — see §0 for why adopting it is a product decision rather than a mapping.
- `line_item.csv`: `item_type`, `item_subtype`, `product_tier`, `serial_number`, `supplier_price`, `amount_paid`, `amount_adjusted`, warranty expirations.
- `patient.csv`: the `*_display` rollups (`patient_last_audio`, `patient_last_ha_purchase`, hearing-loss and hearing-aid purchase displays, `patient_last_outcome`) are **not** projected as fact columns — see §0. They are formatted strings, not values, and they duplicate state we already derive. They remain available in the stored capture if a later question needs them.

## 3. Multi-source precedence

There are **two** conflict regimes here, and collapsing them into one rule produces a data-quality defect. Both start from the same base: a field only one source carries may only be written by that source. They differ on what happens to a field several sources carry.

- **§3.1 Equal trust — timestamp decides.** CSV and API for `cdr_patient`, `cdr_visit`, `cdr_line_item`. Neither channel is more accurate; they merely disagree on freshness.
- **§3.2 Ranked trust — source rank decides.** The three NOAH sources for `cdr_patient_measure`. One channel is measurably less complete than the others, so "newer" is the wrong question.

### 3.1 Equal trust: the dual-written three

The rule: a field both carry is written by whichever source's **row timestamp** is newer — not whichever wrote last.

This matters because arrival order and data freshness disagree by design: the nightly CSV is always roughly a day stale relative to incremental API harvest, and that incremental tick is the **steady state** (it may run ~hourly). Timestamp precedence is more load-bearing, not less.

Mechanism the ADR should specify:

- A **declarative ownership map** per fact table, one module, each column marked `csv` / `api` / `shared`. Not scattered through projection functions, so it can be unit-tested against the CSV header lists and the API field lists.
- A shared merge helper used by both channels, rather than each importer hand-rolling the comparison.
- **Three new columns** on each of the three dual-written tables:
  - `csv_source_updated_at` and `api_source_updated_at` — per-source last-applied row timestamp, giving provenance and per-source idempotency.
  - `shared_fields_source_updated_at` — the timestamp of the write that last set the shared columns. A shared write applies only when the incoming row timestamp is greater than or equal to this.
- The third column is not redundant. Taking `max()` of the two per-source watermarks breaks when a source writes only its owned columns after losing the shared comparison: the max advances even though the shared columns were not touched, and a legitimately newer write from the other source is then wrongly rejected. With out-of-order arrival being the normal case here, that anomaly is routine rather than rare.
- **Capture separation:** CSV and API payloads for the same entity hash differently. Give each channel its own `ehr_record_kind` so `UQ_cdr_source_capture_dedup` dedupes per channel and neither causes churn in the other.
- **Comparability holds; normalize the rendering anyway.** Both channels serialize the same database column (§0). **Confirmed 2026-08-31.** What is not guaranteed is the wire format: the API doc states `created_at`/`updated_at` are UTC `Z` while business datetimes are clinic-local. Parse both channels into an absolute instant at the edge and compare instants — never compare the strings, and never assume a bare datetime is UTC. A fixed offset error here does not fail loudly; it just makes one channel permanently win (§9).
- **Replay must be a no-op.** Re-importing a window already consumed must change nothing. This holds by construction: capture dedupe is content-hash keyed, and the precedence comparison is on source row timestamps, so identical rows re-applied produce no writes. Record it as an explicit invariant rather than leaving it implicit — it is what makes Suno's export cursor semantics irrelevant (§9), and a future optimization that skips the hash check to save a round-trip would silently break it.
- **Replay-is-a-no-op is about identical bytes, and must not be read as "later windows can be skipped."** The two are easy to conflate and the conflation loses deletes: a later window carrying the same row with `*_discarded_at` now set is *not* a replay, and it must apply. State plainly that **`discarded_at` is an ordinary field under the timestamp rule, not a side channel** — it is compared, owned, and overwritten like any other. The only special handling deletes need is ordering, which §5 answers.

### 3.2 Ranked trust: clinical measures

Timestamp precedence is actively wrong for `cdr_patient_measure`. Suno's pass-through is thinner than the other two sources by a measured 3.2x within its own window (§0), so a *newer* Suno action carrying a degraded projection must not overwrite an *older* KB-export or NOAH-ES record. Freshness and completeness point in opposite directions, which is exactly the case the §3.1 rule cannot express.

**Shipped in Phase 1b** ([phase_1b_noah_rank_f4493afb.plan.md](./phase_1b_noah_rank_f4493afb.plan.md)). Until that phase, [noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) resolved every collision with `Object.assign` (clinical and a duplicated FITG block). A scheduled Suno harvest after a KB upload could replace a richer `data` blob and report success. That write path is now `mergeNoahMeasureByRank`. Practices that already took a harvest-after-KB thinning are restored by **operator KB re-import**, not by re-projecting slim captures. A dry-run of `scripts/cdr/repair-noah-measure-source-rank.ts --org-id 8` against local/dev listed **0 overwrite candidates**; that query finds overwrites only (a later KB capture on the same `ehr_id`), not historical “export not richer → skip” rows, so a clean run is not “no re-import needed.”

Locked mechanism (Phase 1b amended the intra-rank and fill bullets below — do not re-derive the original “timestamp as tiebreak” / nested-field fill):

- **A source key on the measure row, rank in code.** `cdr_patient_measure.noah_source` is `varchar(32) NOT NULL` (`suno_api` / `noah_kb_export` / reserved `noah_es_api`). Rank is `NOAH_CLINICAL_SOURCE_RANK` in [noahMeasureSourceRank.ts](apps/api/src/services/cdr/noahMeasureSourceRank.ts): **`noah_es_api` (3) > `noah_kb_export` (2) > `suno_api` (1)**. Persist the key, not a magic tinyint. The union stays on `NoahClinicalActionSource` — not a second copy in `@quiver/types`.
- **Lower rank may fill, never downgrade — top-level `data` keys only.** Copy keys that are `null`/`undefined` on the existing object; never overwrite a populated key; do not recurse into `ears` / tone trees. If existing `data` is null or `{}`, take the incoming object. Nested audiogram merge is rejected (R0.1); recorded as an R0.5 tradeoff. Fill-null scalars are `visitId` and `deviceId` only — not timestamps, not `deactivatedAt`.
- **Higher rank replaces `data` as a blob** and stamps `noah_source` / `source_capture_id`. A later KB import can replace Suno `privateBlob`-only keys on an overlapping action; that residual is accepted and documented. Do not restore the old “export not richer → skip” gate as a second precedence rule.
- **Provenance follows the winning write.** `noah_source` and `source_capture_id` update only on higher rank or same-rank new capture hash. A lower-rank fill must not retarget the fact row at the thin capture. A no-op fill is `applied: 'skip'` so the caller does not save.
- **Intra-rank revision is capture hash (`wasNew`), not `observedAt`.** NOAH `ActionDate` is the test date and is stable across harvests of the same action. Equal-timestamp-as-no-op would block decoder / `privateBlob` upgrades. Same-rank apply iff `upsertCdrSourceCapture` returned `wasNew`; otherwise skip the fact write. Capture upsert still runs first. Same-rank equal-trust does not arise, so do not build the §3.1 triplet here.
- **KB content-dedup is identity, then rank.** ±60s unique-window row (or hash match) may adopt a Suno UUID; same-hash is a replay skip. Once identity is resolved, rank merge decides.
- **Unknown stored `noah_source` fails loud** (R0.4).
- **Do not reuse the §3.1 three-column mechanism.** With three-going-on-four channels, per-channel timestamp columns proliferate without answering the question, because the question is not "when" but "from where."
- **Fix ordering was Phase 1b, beside Phase 1, not inside Phase 7.** Shipped. Phase 7 must not rebuild it.

**The same last-writer-wins pattern is not confined to measures.** `Object.assign(existing, row)` is the house style for CDR upserts: [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts), [CdrBillingCsvImportService.ts](apps/api/src/services/cdr/CdrBillingCsvImportService.ts), and [CdrPaymentsCsvImportService.ts](apps/api/src/services/cdr/CdrPaymentsCsvImportService.ts) all resolve collisions the same way. Today that is merely unprincipled; once the nightly feed makes patient, visit, and line_item genuinely dual-written, it becomes the mechanism by which a stale channel erases a fresh one. So §3.1 is not an additive feature — **the shared merge helper has to replace that pattern on the three dual-written tables**, not sit alongside it. A component plan that adds precedence columns while leaving the blind assign in place would produce a schema that records provenance and ignores it.

The payments UI-report importer is the same last-writer-wins **habit**, not the same **regime**. Payments are CSV-only (feed vs UI-report, not CSV vs API). Phase 4 still must stop that importer from blind-assigning over feed-owned payment fields; it does **not** put `cdr_payment` on the timestamp triplet. Line-items in the UI-report importer **are** one of the dual-written three and go through the helper; they keep the stale-line sweep (full export) and a distinct capture kind.

**And the API side has to migrate first, before any CSV row is applied** (§0). Dual-write is the end state. If CSV writes go through the helper while harvest still blind-assigns, the API nulls CSV-owned fields on every tick **forever**. Phase 5 still runs both channels to validate rendering and ownership; that check is worthless if it measures the unmigrated writer rather than the rule. The scheduled `GET /v1/sale-items/` stays for intra-day line-item freshness **and** three `api`-owned payer-split columns; a blind assign there would clear the CSV-owned line-item fields on every tick forever. **A CSV-only test suite goes green through all of this**, which is why §12 requires a test that the *API* path cannot clear a CSV-owned populated field.

## 4. Pipeline

```mermaid
flowchart TB
  subgraph inbound [Nightly file path]
    Suno["Suno nightly export"] --> SFTPGo["SFTPGo relay"]
    SFTPGo --> Raw["S3 partners/suno/inbound/"]
    Raw -->|"EventBridge Object Created"| Split["Preprocessor task"]
    Split --> Sorted["S3 cdr/suno/split/ID/kind/window"]
    Split -->|"ok only"| Archive["S3 cdr/suno/archive/"]
    Split --> Manifest["cdr_inbound_file rows"]
    Raw -.->|"failed / incomplete stay"| Raw
  end
  subgraph perPractice [Per-practice pipeline task]
    Meta["1. Metadata refresh, never gated"] --> Csv["2. CSV import"]
    Csv --> Gate{"Patients present for this practice?"}
    Gate -->|no| Stop["Policies, devices, NOAH, sale-items deferred"]
    Gate -->|yes| Api["3. Patient-dependent API harvest by watermark"]
  end
  Manifest --> Csv
```

**Preprocessor.** Runs on `Object Created` **scoped to the `partners/suno/inbound/` prefix** — EventBridge notifications are already enabled on that bucket and [docs/sftp-relay-operations.md](docs/sftp-relay-operations.md) names this as the intended future hook. The same bucket holds the Sage/Wipfli pickup prefix `partners/sage/outbound/` (locked 8/26); the rule must never fire on it, and must never fire on `cdr/suno/archive/`. It splits rows by the `practice_id` column into `<encodeURIComponent(id)>/<kind>/<deliveryId>_<versionId>.csv` **under `cdr/suno/split/`** (§0 — writing outputs back under the drop would re-trigger the splitter on its own writes, forever). After the drop commits `ok`, the processed inbound version is Copied to `cdr/suno/archive/` and removed from the inbox (delete marker when current still matches; version-delete of the processed version only when a newer current won). Failed and incomplete objects stay inbound. **The vendor filename declares the kind**; headers verify that kind’s required-column subset and that the most-specific bulk entity key matches. Real vendor files carry foreign keys of other kinds, so “exactly one subset match” mislabels six of seven bulk reports as unknown. Extra (non-key) columns must not break recognition. It works for practices not yet configured in Quiver. Naming by **declared** covered window rather than receipt time makes the layout self-describing: a human listing a prefix can see a hole. If Suno cannot stamp the window (§9), fall back to **receipt time plus a delivery sequence** — not to `min`/`max` of the rows' `*_updated_at`. Deriving a name from observed data bounds would be actively worse than a clock reading, because it renders as a window while describing only activity: a file named `09:14_17:52` invites a human to conclude that is what it covers, when the clinic simply opened at nine and closed at six. Receipt time is at least honestly a delivery fact. One mechanical detail that will otherwise be found in production: the sample files are **CRLF**, so the final header and every final field carry a trailing `\r` that must be stripped before required-subset / bulk-key verify or the last column silently fails to bind. Which column that is varies by file, so do not build the rule around a specific one — `*_updated_at` is last on `patient`, `appointment`, and `sale`, while the four billing files (`line_item`, `payment`, `refund`, `adjustment`) end with `*_created_by` and carry `*_updated_at` second-to-last. Strip unconditionally. It must stream rather than parse into memory: the first export for a 200k practice will be large. That argues for a Fargate one-off task over Lambda, reusing the [ecs_scheduled_precompute](infra/modules/ecs_scheduled_precompute/) and [run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh) patterns.

Three operational details for the splitter that are cheap now and expensive later:

- **Debounce the event burst.** Seven files landing at once means seven `Object Created` events and, naively, seven concurrent splitter tasks. Cheap relative to ingest, but coalesce or debounce so a nightly drop does not stampede the cluster.
- **Row-level errors log ids only.** A malformed row logged with `patient_full_name` puts PHI in CloudWatch. Same rule as the harvest path, and the splitter is the easiest place to forget it because it is handling raw vendor text rather than entities.
- **KMS stays narrow.** Outputs land in the same central-CMK relay bucket, which is correct: S3 does the encrypting, so the task role needs `kms:Encrypt` only via `kms:ViaService`. The role needs S3 Get on the drop prefix, Put on the split prefix, Put on the archive prefix, and inbound `DeleteObject` / `DeleteObjectVersion` (marker vs processed-version cleanup), and **must not** grow a no-ViaService Encrypt statement to make a permissions error go away.
- **`s3:GetObjectVersion`, not just `s3:GetObject`.** Idempotency is keyed on source key **plus version id**, and overwrite-as-repair means reading a specific version rather than whatever is current. `s3:GetObject` alone cannot do that, so the repair path fails with an access error at exactly the moment someone is fixing a bad file. Include it in the Phase 2 IAM.

Two facts about the drop that the SFTPGo user config settles, and that a component plan would otherwise guess at ([loaddata.example.json](infra/containers/sftp-relay/loaddata.example.json)): the `suno` user holds `create_dirs`, so objects can arrive nested under the prefix rather than flat — the rule still matches on prefix, but the splitter must not assume depth or parse meaning out of intermediate path segments. And the user holds `overwrite` while the bucket is versioned with 90-day retention, so **the same key can legitimately receive a new version** — the obvious case being Suno re-uploading a corrected file. That makes `Object Created` fire again for a key already in the manifest. **Idempotency is therefore on source key plus version id**, not key alone, and the manifest needs the version dimension too: "which file did we consume for this window" has to distinguish version 2 from version 1 of the same key, or a correction is either skipped as a duplicate or double-counted as a new file. Row-level correctness is still covered by the §3 replay invariant; this is about the ledger telling the truth.

**Manifest.** A new `cdr_inbound_file` table is the coupling between the org-agnostic preprocessor and the org-scoped importer: practice id, kind, received-at, S3 key **and version id**, row count, nullable `min_source_updated_at` / `max_source_updated_at` (observed activity bounds from the same streaming pass), status, and a nullable `org_id` that gets claimed when an operator configures a connection for that Suno practice id. Nullable `window_from` / `window_to` stay on the row and stay **unpopulated** (do not build the continuity ledger). The delivery identifier is the vendor filename’s UTC job-start stamp. Per-file import state is also what makes any post-landing failure recoverable without vendor involvement — we still hold the bytes and can re-run against them.

**Gap detection — accepted risk (amended 2026-08-31).** The data cannot detect its own gaps: absence of rows for a period is *normal*. Clinics close evenings, weekends, and holidays. There is no threshold on observed activity that separates a closed clinic from a lost file. Billing moves to the feed without a declared-window ledger or a guaranteed empty file. A file that is generated but lost, or that arrives complete while the vendor diff dropped rows, is undetected; under a delta that loss is permanent for billing rows that never change again.

What we build:

- **Missing-report-type warning** after a named lateness grace window. Kind and night key come from the vendor filename (`<report_type>_report_MM_DD_YYYY_HH_MM_SS.csv`, UTC job-start). Not a page — `refund` / `adjustment` can legitimately be empty until the zero-row question is answered.
- **Delivery evidence.** Per-practice-per-kind `row_count` plus observed min/max `*_updated_at` on the inbound-file row. Displayed to a human and shared with the vendor. **Never an automated density alarm.** Do not chain continuity across observed bounds. `max` is a valid CSV-channel watermark, not evidence of coverage.
- **Three-count integrity** — rows for a practice in the drop file, rows written to its split object, rows applied plus deferred. These must agree. A mismatch is our defect and **may alarm**. It cannot detect Suno's loss.
- **Vendor-debug rollup** — practice × kind × count × bounds for a night, a query over inbound-file rows, not a new table. Wide bounds on a file stamped 08/31 can be auto-backfill covering several nights.

Compensating controls also include Suno's auto-backfill from the last successful run date, re-export of any window on request, and human observation (practice staff notice a missing day).

**Non-claim.** The warning and the row counts prove delivery, not coverage.

**Not-built options (not deleted).** Declared-window continuity — revive if Suno echoes the from-timestamp they already use for the diff. API `limit=0` count probe — revive if a coverage question arises on the dual-written three; covers nothing for sale, payment, refund, or adjustment.

On a detected gap, the runbook is to request a re-export for that window; the resulting file flows through the normal path, and the §3 replay invariant makes any overlap harmless.

**Metadata harvest.** A new fast harvest profile — clinics, staff, appointment types, plus tags, managed-care-plans, and referral-sources. It runs attended and in real time when a connection is configured (small enough to stay in-process under ADR-0001), and again before each scheduled sync. Its job is resolution: the CSVs carry `provider_full_name`, `referral_source`, `managed_care_plan`, `insurer`, and tag **names**, not ids.

**Import order** is derived from the declared dependency graph in §5, not hand-maintained here.

**The gate.** Metadata harvest runs immediately and unconditionally — it needs no patients. Everything **patient-dependent** waits for the first successful `patient.csv` import for that practice: insurance policies, devices, NOAH sessions, and sale-items all resolve to a `cdr_patient` row and would otherwise skip every record while reporting success. Recorded as a column on `org_ehr_connection` and evaluated per kind, not per channel (§0).

**Day 0 sequence** for a new practice, which the operator runbook must state verbatim: configure the bearer token, test the connection, run the attended metadata hydrate, **enable scheduled sync now**. All four on Day 0. The operator does not come back the next morning to flip anything — the tick idles until files arrive and the gate opens on the first `patient.csv` (§0). No step walks the patient roster over HTTP, which is why "Bring current" is replaced rather than reworded (§10.1).

## 5. Ingest dependency graph

Order and dependencies are **declared and derived**, not written down as a list someone maintains by hand.

Two things in the current code argue for this. [`HARVEST_ORDER`](apps/api/src/services/cdr/CdrHarvestService.ts) L134 is a flat array whose test at L203 asserts one array literal equals another — it catches an accidental reorder but encodes no reason, so adding a kind tells you nothing about where it belongs. And every unmet dependency in that file is `counts[kind].skipped++; continue` (devices L951, the generic path L1025, policies L1091, appointment types L1168, sale-items on a missing invoice), which **drops** the row. Under a delta feed a dropped row only returns if it changes again, and sales, payments, refunds, and adjustments are exactly the records that never change again. Skip-versus-defer is therefore an R0.4 question, not a tuning preference.

Five things are conflated under one phrase and need separating — four orderings plus a granularity axis:

- **Within a nightly batch** — foreign-key order among the seven files.
- **Cross-channel** — metadata before CSV (name resolution), patients before patient-dependent API kinds.
- **Cross-night — answered, not deferred.** **Pending windows apply in `window_from` order per kind, and a newer window must not be consumed until every older pending window for that kind is either consumed or explicitly marked as a gap.** Shared-field precedence is timestamp-based and therefore genuinely order-independent, which is what makes it tempting to conclude order does not matter — but tombstones and any deactivate-removed-rows sweep are *not* timestamp-arbitrated, so applying Wednesday before Tuesday can resurrect a row Tuesday deleted. Left blank, an implementer picks arrival order because it is what the S3 event gives them, and undeletes are the result. The "or marked as a gap" clause matters as much as the ordering: without it, one missing night blocks every subsequent night for that kind forever, converting a detection signal into a full stop.
- **Per-edge failure semantics** — hard edges **defer**; soft edges **write null and backfill**. `line_item → sale` is hard. `provider_full_name → staff id` is soft, or one unknown provider blocks an entire practice's import.
- **Deferral granularity, which is a second axis and the one that bites.** Hard-versus-soft says *whether* to wait. Per-row-versus-per-file says *how much* waits, and getting it wrong at 200k rows is the difference between a self-healing pipeline and a stalled practice.

**Hard edges defer the row, not the file — and "defer" is about `consumed`, not about `apply`.** Separating those two verbs is what makes this coherent, because the intuitive readings contradict each other. If deferral held back the whole file, one orphaned `sale_id` would block tens of thousands of good rows in a 200k-row import, and under a delta feed those rows never return on their own because they will not change again — the `skipped++` quiet loss with a longer fuse. But if a file with pending orphans were marked **consumed**, the continuity ledger would claim coverage for a window whose rows never landed, and §5's cross-night rule would let Wednesday run ahead of Tuesday's still-deferred `discarded_at` and resurrect a deleted row.

Both are avoided by the same three rules, locked in §0:

1. **Apply good rows immediately.** They are durable from the first pass.
2. **Do not mark the window `consumed` while hard-edge pending remains.** Coverage is only claimed when it is true.
3. **Retry by re-reading the split S3 object.** We hold the bytes, capture-hash dedupe makes applied rows no-ops, and re-scanning a local CSV is cheap.

Rule 3 is what dissolves the apparent conflict: because the retry is a full re-read rather than a resumption, there is nothing to resume from and therefore **no pending-row table is required**. That table is **optional** (R0.1 prefers not building it) and exists only to show operators what is blocked. If it is built, it holds PHI and inherits retention, audit, ids-only views, and an explicit rule about whether `consumed`-plus-pending may block the next window — a rule the default does not need, because such a window is simply not consumed.

**Remaining pending must age to `gap` or `error`.** A parent that never arrives would otherwise hold that kind's window chain open forever, converting a self-healing mechanism into a stall. Without an age threshold, "deferred" is a landfill.

**File-level waiting stays correct in two narrow places**, and both are ordering rather than all-or-nothing: the **patient gate** as a whole-kind precondition ("no patients yet, so do not run policies/devices/NOAH/sale-items"), and same-night **"the parent file for this window is not yet consumed, so wait"**. Neither is the rejected "apply nothing until every row can apply."

**What the operator sees:** deferred counts plus the blocking edge, per §10.1 — ids only, never patient names (§4).

**`clinic → patient` is soft too, and for the same reason `staff → appointment` is.** Making it hard reproduces exactly the blast radius the graph correctly refuses for providers: one new `clinic_id` appearing in `patient.csv` before the next metadata refresh would defer the **entire roster**, which keeps the patient gate closed, which starves policies, devices, NOAH, and sale-items behind it. A single unrecognized clinic would idle the whole practice.

It is also not the FK it looks like. Clinics project to `location` and `location_ehr_link`, not to a `cdr_clinic` table, so an unresolved `clinic_id` means "leave `location_id` null and backfill on the next refresh" — the same treatment as an unknown provider. When several Locations share an `ehr_id`, CSV/API resolution uses the **primary** link. Unresolved still means null + backfill. Do not make `clinic → patient` hard. If there is a genuine hard precondition here it is the much weaker **"metadata harvest has run at least once for this practice,"** which is a per-kind gate like the patient gate. Write that if that is what is meant. Do not write "every `clinic_id` on the row must already resolve."

**Edges the files carry that the diagram is missing.** Worth adding before a component plan infers the graph is complete:

- `appointment_type → appointment` — `appointment.csv` carries the type as a **name**, so this is soft resolution, identical in shape to `provider_full_name`.
- `clinic → appointment`, `clinic → sale`, `clinic → payment` — every one of the seven files carries `clinic_id`, not just `patient.csv`. All soft.
- **More staff edges than one.** Staff arrives as a name on four different files under four different column names: `provider_full_name` (patient, appointment, sale, line_item, payment), `patient_preferred_provider` (patient), `refunded_by` (refund), and plain `staff` (adjustment). All soft, all resolving to the same `cdr_ehr_user`. Worth enumerating because a column map written per-file will miss that these are one edge wearing four labels.
- **`patient_primary_insurer → insurer`** in addition to insurer on the three billing files. `patient.csv` also carries `patient_managed_care_plan`, which resolves against the Phase 3 managed-care-plan reference.
- **The insurer reference source is a Phase 0/3 blocker, and it needs a named degrade.** All of `payment.csv`, `refund.csv`, `adjustment.csv`, and `patient.csv` carry insurer as a **name string**, but the Phase 3 metadata profile harvests tags, managed-care-plans, and referral-sources — **not insurers**. If no API endpoint exists, this edge is permanently unsatisfiable, which is worse than a soft edge because it never backfills. So record the fallback rather than discovering it: soft-resolve against the carrier names already present in `cdr_patient_policy.carrier_name` and treat unresolved names as null-with-backfill. Decide in Phase 0/3, not in the Phase 6 importer.

**`appointment → sale` is soft, and a component plan must not harden it.** It is the edge most likely to look like a bug and get "fixed." A hearing-aid sale with no linked appointment is ordinary clinical reality — walk-in accessory purchases, warranty replacements, orders placed by phone, sales entered against a patient with no visit that day. Hardening this edge would defer those sales indefinitely waiting for an appointment that is never coming, and because the deferral is silent-by-design the revenue would simply be missing. The sale imports with a null visit link and picks one up later if an appointment turns out to match.

What the ADR should specify:

- One declarative module carrying kinds, edges, and edge strength. Execution order is a topological sort of that graph.
- **The gate is an edge, not a special case.** "sale_item depends on patient" reads identically on day one and day one thousand; the first-import gate is just the graph evaluated against an empty CDR. This removes the rule-plus-exception shape from §4 and leaves one mechanism.
- A test that asserts the graph is acyclic and that the derived order satisfies every declared edge. That fails when someone adds an entity and forgets its dependency, which the current literal-equals-literal test cannot do.
- Independent branches (payment, refund, adjustment after line_item) may run concurrently later. Not worth building now, but a graph leaves the door open where a flat list does not.
- **The graph must tolerate a third trigger shape, and satisfaction strategy may vary by trigger.** Today's kinds arrive on a schedule; the nightly files arrive as a batch; the September HIMSA track (§11.1) adds a single-patient webhook fetch. The **edge** means the same thing everywhere — "measure depends on patient" is one declaration. What may differ is **how an unmet edge gets satisfied**, and separating those two ideas is what keeps the graph honest without making it useless:
  - **Batch trigger → defer.** Fetching a missing patient mid-import, per row, is how you rebuild the 200k walk by accident.
  - **Webhook trigger → fetch on demand, then proceed.** One patient over HTTP is cheap, bounded, and the exact opposite of the walk this program exists to escape. Deferring instead would leave a real clinical measure invisible until the next nightly file happens to carry that patient.

  So: one edge, two satisfaction strategies, declared per trigger rather than per edge. Designing the graph as batch-only is the choice here that would be expensive to undo in a month.

Solid arrows are hard edges (defer until satisfied); dotted are soft (write null, backfill later).

```mermaid
flowchart LR
  subgraph meta [Metadata, never gated]
    Staff[staff]
    Ref[referral_source]
    Plan[managed_care_plan]
    Tag[tag]
    Clinic[clinic]
    ApptType[appointment_type]
    Insurer["insurer (source TBD)"]
  end
  Patient[patient CSV]
  Appt[appointment CSV]
  Sale[sale CSV]
  Line[line_item CSV]
  Payment[payment CSV]
  Refund[refund CSV]
  Adj[adjustment CSV]
  Policy[policy API]
  Device[device API]
  Noah[noah API]
  SaleItem[sale_item API]

  Clinic -.-> Patient
  Clinic -.-> Appt
  Clinic -.-> Sale
  Clinic -.-> Payment
  ApptType -.-> Appt
  Insurer -.-> Payment
  Insurer -.-> Refund
  Insurer -.-> Adj
  Patient --> Appt
  Patient --> Sale
  Patient --> Policy
  Patient --> Device
  Patient --> Noah
  Patient --> SaleItem
  Sale --> Line
  Sale --> Payment
  Sale --> Refund
  Sale --> Adj
  Sale --> SaleItem
  Appt -.-> Sale
  Line -.-> Payment
  Line -.-> Refund
  Line -.-> Adj
  Staff -.-> Appt
  Staff -.-> Sale
  Staff -.-> Patient
  Staff -.-> Line
  Staff -.-> Payment
  Staff -.-> Refund
  Staff -.-> Adj
  Insurer -.-> Patient
  Ref -.-> Patient
  Ref -.-> Appt
  Plan -.-> Patient
  Tag -.-> Patient
```

Staff appears on nearly every file, under four different column names (`provider_full_name`, `patient_preferred_provider`, `refunded_by`, `staff`) — one edge, four labels.

## 6. Execution model

**Shipped (Phase 1).** ADR-0008 picked Shape B — one EventBridge task per fire, overlapping ticks allowed, cluster-wide per-org leases (`incremental` | `full` | `attended`) plus a millisecond acquire latch. `cdr_scheduled_harvest_lock` is gone. Caps, lost-lease abort, attended-outside-cap, `--org` honoring caps, unique per-process API holders, and attended lease renew: see [ADR-0008](../../docs/adr/0008-per-practice-parallel-ingest-execution.md) and the [Phase 1 plan](./phase_1_parallel_harvest_092ff477.plan.md). **Do not re-derive the execution shape in later phases.** ADR-0008 Context said the tick cadence is “the deferral retry loop, not a freshness requirement”; that is **context, not the execution decision**. Tick *purpose* (freshness + deferral + API-only kinds) is ADR-0007. Do not rewrite 0008’s decision body. The rest of this section is the design prompt that led to that pick.

The blocker that this phase removed was the app-level global lock: `SCHEDULED_HARVEST_LOCK_ID = 1` in [scheduledHarvestJob.ts](apps/api/src/services/cdr/scheduledHarvestJob.ts), with orgs run sequentially under `awaitCompletion: true`. A second harvest task that could not take the lock exited immediately.

What the ADR had to specify (now decided):

- Two execution shapes compared against **writer headroom**, not against the lock they both delete. Shape A: dispatcher `RunTask` one pipeline task per due practice. Shape B (shipped): one EventBridge task per fire, concurrent orgs behind a cluster-wide semaphore, overlapping ticks allowed.
- Replace the single-row global lease with a **per-org lease**, and be precise that this is a **schema change, not a reuse**. [`CdrScheduledHarvestLock`](apps/api/src/entities/CdrScheduledHarvestLock.ts) was a single-row table by construction — `id` is a `tinyint` primary key that the entity's own comment documented as "always 1" — so it cannot hold per-org rows without altering the primary key or adding a table.
- **`assertNoRunningIngestForOrg` stays as defense in depth; the `org_id` PK is the mutex.** Keep [ingestRunRegistry.ts](apps/api/src/services/cdr/ingestRunRegistry.ts) as the guarantee that one org never has two concurrent ingests. Keep the existing heartbeat and stale sweeper, which already measure liveness rather than age.

This is the ADR-0001 revisit trigger "parallel org harvest" firing. [ADR-0001](docs/adr/0001-in-process-cdr-ingest-execution.md) is **superseded by ADR-0008 on two clauses — sequential orgs and attended-CSV-in-process — not amended** (§13). The second matters as much as the first: ADR-0001 L13 says "CSV imports remain attended-only," so moving bulk file import to the Fargate task contradicts it outright rather than extending it.

On today's numbers R0.1 leans toward **one task plus a semaphore**: three practices at a 30-minute tick is 48 ticks a day of Fargate one-minute minima for work that, once the feed carries the bulk, is usually short and sometimes empty. Per-task-per-practice buys isolation we do not yet need at a cost that scales with tick frequency rather than with work. Revisit toward Shape A if a single 1024 CPU / 2048 MB task OOMs under concurrent work, overlapping ticks become operationally confusing, or CSV first-nights need process isolation the heavy cap cannot give.

### 6.1 Two governors, on two different axes

Concurrency has **two independent limits with different shapes**, and one number cannot serve both. The ADR should name them separately, because sizing either against the wrong resource gets it wrong in both directions.

- **Across practices — governed by the database writer.** The API doc states rate limiting is **"Per API key"** (L152), and a key is issued per practice, so practice A's traffic cannot throttle practice B. Suno imposes no cross-practice ceiling and should not be modeled as if it does. What *is* shared is the Aurora writer: 2 vCPU on `db.r6g.large`, carrying bulk ingest and live interactive queries at once. Connections are not the scarce resource (mysql2 default 10 per task against a ~1000 ceiling); **writer CPU and IO are**. So the cross-practice cap is a database-headroom decision, and the metric to watch is writer utilization and interactive query latency, not a connection gauge. There is a reader, which is worth remembering when the tick reads to decide what is due, but ingest writes go to the writer regardless.
- **Within one practice — governed by that practice's token bucket.** This is where Suno's limit actually binds, and today we leave the whole bucket almost untouched: harvest walks sequentially with a fixed `pageDelayMs` between pages ([SunoClient.ts](apps/api/src/cdr/adapters/suno/SunoClient.ts) L444). The client already parses `Retry-After` and backs off on 429 (L491), so the foundation for an adaptive per-token limiter is present rather than net-new. `/v1/sale-items/` "may have a separate limit" per the same doc line, which means per-endpoint buckets, not one per key — a limiter must be keyed on token plus endpoint class or it will trip on the narrowest one.

**The cross-practice cap must cover CSV import tasks, not only HTTP harvest — and CSV is the heavier of the two on the writer.** Sizing the cap against today's API harvest understates the load it will actually meter: an HTTP walk is largely latency-bound and writes in a trickle, while the first nights of Phases 5 and 6 are bulk `INSERT`/`UPDATE` over 200k patients plus the whole billing chain, potentially for several practices at once. Two scheduling facts follow:

- **The nightly delivery window has to be placed relative to VCP precompute**, which runs `cron(0 2 * * ? *)` in `America/Chicago` ([vcp_precompute.tf](infra/envs/prod/vcp_precompute.tf) L50-51). A bulk import landing on top of that cron puts two heavy writers on the same 2 vCPU at the quietest-looking hour of the day.
- **Phase 5 needs chunked transactions and the existing heartbeat.** A single transaction spanning 200k patient rows will not survive, and a long-running one starves the writer it shares.
- **The first-night cap is not the steady-state cap. Serialize full backfills.** Steady state is small nightly deltas, where modest concurrency across practices is fine. Day 0 is the opposite: an initial `patient.csv` is the practice's entire roster, and onboarding several practices in one week means several of those could land the same night. Cap concurrent **first-load** imports at 1 (or serialize them explicitly), independently of the steady-state cap, and place the delivery window away from VCP precompute.
- **Task sizing is a correctness constraint here, not tuning.** The harvest task is **1024 CPU / 2048 MB** ([cdr_harvest.tf](infra/envs/prod/cdr_harvest.tf) L28-29). A splitter or importer pass that buffers a 200k-row file rather than streaming it will OOM at that size, and the failure arrives as a killed task rather than a clear error. Streaming is required in both the splitter (Phase 2) and the importer (Phase 5); revisit sizing in those phases with the streaming design in hand.

**Deliberate non-goal: do not build within-practice request concurrency in this work.** It is a real lever and it is tempting, so record why it is declined. After Phases 5 and 6 the residual API surface is three paginated bulk lists plus NOAH's per-patient walk. Concurrency barely helps the bulk lists, which means **essentially all of the payoff is concentrated in NOAH** — the one source we have decided not to invest in because it is being replaced (§0, §11.1). Building it would be optimizing the throughput of a feed we intend to retire.

Revisit if either trigger fires: the HIMSA September track slips materially, or break-glass full API harvests stop being exceptional. In both cases the payoff moves off NOAH and onto a path we actually depend on.

## 7. What the API is still needed for

The scheduled tick keeps running. Its payload is **not** smaller because patient, appointment, and line-item left — watermarked incremental of those three stays. Cadence exists for intra-day freshness, deferral retry, and kinds with no CSV file (§0). NOAH still has a shelf life — it leaves in September with Phase H (§11.1).

This is the payload:

- **Watermarked incremental of the dual-written three.** Patient, appointment, and line-item harvest stay on the tick after the gate opens. When the gate opens, initialize those watermarks to “now” (or the consumed file’s `window_to`). A null watermark is a break-glass full walk, not scheduled incremental.
- **Disable the embedded patient create on the policy path first, or the gate is bypassed.** Policy harvest currently hydrates a missing patient from the payload's embedded `patient` block — two sites in [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) (around L1659-1675 and L1725-1741) call `projectCdrPatientFromSunoV1(embedded)` and insert the patient when the local lookup misses. That is a sensible fallback when the API is the roster source and a hole once CSV is: re-enabling the practice-wide list with that path intact would create patients over HTTP behind the gate's back, which is precisely the 200k walk the gate exists to prevent, arriving sideways. Turn it off as part of this phase. The nested `?patient=` policy fetch **after** a patient exists is fine and stays. The one remaining on-demand patient fetch is the HIMSA webhook exception in §5, which is bounded to one patient and deliberate.
- **Re-enable the practice-wide policy list.** `USE_PRACTICE_WIDE_INSURANCE_POLICY_LIST` at [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts) L119 is `false` because the endpoint timed out; it is fixed. Carry forward the trap already recorded in [the per-patient policy plan](.cursor/plans/per-patient_policy_harvest_0f6a6a54.plan.md): the patient walk has been advancing `patient_policy.updatedThrough`, so re-enabling requires a full resync or resetting that watermark to null first. This keeps the `hasInsurancePolicy` Clinical Review filter backed by real data and deletes the per-patient nested fetch, which is the single largest contributor to full-walk wall time.
- **NOAH via Suno is a bridge on a source we know is incomplete. Spend the minimum.** `has_noah_data=true` on `GET /v1/patients/` narrows the org-wide pass in [noahClinicalHarvest.ts](apps/api/src/services/cdr/noahClinicalHarvest.ts) from every local `cdr_patient` to those that actually have sessions, and capping `errors_summary.patient_measure_patients[]` removes an OOM risk at 200k. Both are cheap and both stay. Neither changes the shape — one HTTP call per patient, sequential, no bulk endpoint, no file equivalent — and **no amount of tuning fixes the 3.2x completeness gap** (§0), so anything beyond those two is effort spent making a known-degraded source arrive faster. The replacement is a funded parallel track, not a hope: HIMSA NOAH ES direct, September ([noah-es-api-integration.md](docs/noah-es-api-integration.md)). **The §3.2 ranked-precedence fix is already shipped in Phase 1b** — this phase must not rebuild it.
- **Devices** stay a practice-wide incremental list.
- **Sale-items** stay as watermarked incremental for intra-day line-item freshness **and** payer-split hydration. A full sweep after a watermark reset is break-glass. Vendor question 7 (those three columns on `line_item.csv`) drops the gap-fill reason only.
- **Chart notes** are unimplemented and stay out of scope. On-demand hydration on a detail view is recorded as a candidate, not a commitment.
- **503 means narrow the window**, per the API doc; today [SunoClient.ts](apps/api/src/cdr/adapters/suno/SunoClient.ts) `requestJson` retries the same request.

## 8. Schema impact to record in the ADR

Not migrations yet, just the inventory the design commits to:

- New tables: `cdr_inbound_file` (nullable `window_from` / `window_to`, unpopulated; delivery identifier from the vendor job-start stamp; `row_count` plus nullable `min_source_updated_at` / `max_source_updated_at`), **`cdr_adjustment`** (§2 — payment's FKs, `adjustment_type` rather than `payment_method`, no `charge_id`), a pending-row store for per-row deferral (§5) — optional, not required — and reference tables for tags, managed-care-plans, referral-sources.
- New columns: precedence triplet on the three dual-written tables; **source rank on `cdr_patient_measure` — shipped in Phase 1b** (`noah_source` varchar + rank map, §3.2); payer split on `cdr_line_item`; visit outcome and hearing-test fields; refund-only nullable columns on `cdr_payment` (below); the CSV-import gate on `org_ehr_connection`.
- **No new refund table.** Refunds stay on `cdr_payment` — see the four rules below.
- **No new `suno_practice_id` column.** [`org.ehr_practice_id`](apps/api/src/entities/Org.ts) L36 already binds Suno practice to org, and a second column holding the same value is a divergence waiting to happen — the interesting question is not where to store it but which row wins when a file arrives. So: **claim `cdr_inbound_file.org_id` through the existing column, and add the unique constraint before the first file lands.** Two orgs claiming one `practice_id` must be impossible at the database level rather than caught in review, because the failure mode is one practice's PHI attributed to another tenant.

  **The constraint is on `(ehr_system, ehr_practice_id)`, not on the string alone.** [Org](apps/api/src/entities/Org.ts) L32-37 carries both columns and **neither is unique today**, nor is there a composite index. A practice id is only unique within its vendor, so a bare unique on `ehr_practice_id` would be wrong the day a second EHR appears. Multiple NULLs stay allowed, which MySQL permits in a unique index and which matters because unconnected org stubs are normal. One migration caveat: **check for existing duplicate pairs before promising the constraint** — the column has been nullable and unconstrained, so the data may not already satisfy it.

**Refunds stay on `cdr_payment` with `transaction_type = 'refund'`, which is already the live path.** This is not a new design, it is a decision to keep the existing one and make its rules explicit. [`sunoPaymentProjections.ts`](apps/api/src/cdr/adapters/suno/sunoPaymentProjections.ts) L5-14 already maps Suno's `Refund` to `'refund'` alongside `'payment'` and `'credit_payment'`, and `payer_type`, `payment_method`, and `sale_returns_total_cents` already exist on the row.

A separate `cdr_refund` table would mean **any future consumer that sums payments compiles fine and overstates revenue**, because it would not know to subtract a table that did not exist when it was written. There is no compiler error and no failing test for "you forgot to subtract refunds"; there is just a number that is too high. Same quiet-loss shape as `skipped++`, pointed at money.

Four rules the ADR must state, because each one is a way this goes wrong silently:

- **Refund-only fields are nullable columns on the same table.** `refund_reason` is genuinely new. `refunded_by` resolves to staff like any other actor field, `refunded_to` maps onto the existing payer dimension, and `region` is common across files. Confirm against the real `refund.csv`.
- **Namespace `ehr_id` as `payment:{id}` and `refund:{id}`.** The unique index is `UQ_cdr_payment_org_ehr` on `['orgId', 'ehrSystem', 'ehrId']` ([CdrPayment.ts](apps/api/src/entities/CdrPayment.ts) L29), and the feed brings `payment_id` and `refund_id` as **two independent sequences from the same database**. Un-namespaced, payment 500 and refund 500 collide on that index — one row silently overwrites the other, or the import fails, depending on the merge path. Today's [`paymentEhrIdForCsvRow`](apps/api/src/cdr/adapters/suno/sunoPaymentsCsvParser.ts) L221 has no namespace because it derives from `charge_id` or `{invoice_number}:{occurrence_key}`, so this is a change to make **when the stable ids arrive**, not after the first collision.
- **One sign rule, decided once: store the CSV amount as given and let `transaction_type` determine direction.** That is the current path — `amountCents: centsOrNull(payload.amount_cents)` with no sign flip. The alternative, negating refunds on write, is rejected because it puts the convention in the importer where every future reader has to rediscover it, and a second importer that forgets to negate produces refunds that increase revenue.
- **A refund row must not look like a second payment.** This is the cost of the shared table and it has to be paid deliberately: because amounts are stored unsigned, **every aggregate must branch on `transaction_type`**, and a naive `SUM(amount_cents)` counts refunds as additional revenue. Put the direction in **one shared helper** that aggregates are required to use, rather than in each query. The timing is favorable — no payment-summing aggregate exists in the tree yet, so the rule can be established before the first consumer instead of retrofitted across several.
- **The helper must cover `credit_payment`, not just payment versus refund.** It is already a live `transaction_type` value ([sunoPaymentProjections.ts](apps/api/src/cdr/adapters/suno/sunoPaymentProjections.ts) L5-9), so a two-case direction rule silently assigns it a default — and the plausible defaults differ: a credit applied to a balance is not new money, but it is not a refund either. Enumerate all three explicitly and make an unknown `transaction_type` fail loudly rather than fall into a branch, because Suno can add a fourth without telling us.

**Not decided here, on purpose:**

- **No patient `*_display` rollup columns.** §0 forbids projecting them and this inventory previously listed them as optional, which is the same as re-opening the question. They stay in the stored capture; no column, not even nullable.
- **Per-kind column maps belong to Phases 5 and 6.** The overview names which files carry which entities (§2); mapping all seven headers column by column is importer work and will drift if written before the importers.

## 9. Vendor questions and spikes

**Recovery is settled.** Suno can re-export an arbitrary historical window on request and has done so before. That removes the worst branch of this design. Three consequences follow, and the ADR should state them:

- No standing full-rehydration fallback is needed. A detected gap is repaired by re-requesting that window, not by the 6+ hour API walk this work exists to escape.
- The 90-day relay lifecycle is an inconvenience, not a data-loss risk. A raw file aging out before anyone notices a problem is recoverable.
- Their export cursor semantics are irrelevant. Whether it advances on generation or on acknowledgment only determines whether a re-sent window overlaps one already consumed, which the §3 replay invariant covers.

**Scope is settled and is not a question here.** Suno sends only practices Arrow owns or that participate in a BAA with Arrow as service provider. Do not ask whether the dump is scoped to our business associate relationship; unclaimed prefixes are onboarding lag (§0).

**Identity equality and record-stamp timestamps are confirmed (2026-08-31).** Both channels project the same Suno database: the id columns are its keys, and the row timestamps are the record's own `created_at` / `updated_at`, not stamps applied by the export job. Do not re-ask these. Do not build a mapping layer. If either is later disproven, that is a successor ADR for the discriminator, not a silent mapping layer.

- **No id mapping layer**, in any importer. Direct equality.
- **`*_updated_at` is a real record timestamp**, so it is a valid precedence discriminator. Had the export stamped rows at write time, every row in a file would share a near-identical value, the §3.1 comparison would degrade to "CSV always wins" or "CSV always loses," and precedence would have needed a different discriminator entirely.

**The billing either/or is withdrawn (amended 2026-08-31).** Billing moves to the feed. The residual risk — a file generated but lost, or a complete file whose vendor diff dropped rows — is accepted. Compensating controls: missing-report-type warning after a named grace window; per-practice-per-kind row counts and observed min/max stored as vendor-debug evidence (never a density alarm); three-count integrity (may alarm); Suno's auto-backfill from last successful run; re-export on request; human observation. **Non-claim:** warning and counts prove delivery, not coverage.

The cheap remaining ask is to echo the from-timestamp they already use for the diff, next to the job-start stamp already in the filename. That is no longer blocking. The sharpened remaining delivery ask: one file per type per night across all practices — does a type with zero rows still produce a file?

**There is no data-derived substitute, and the tempting one is a trap.** `min`/`max` of `*_updated_at` across a file describes *observed activity*, not coverage: a clinic that opens at nine and closes at six produces a file whose bounds are 09:00-18:00 no matter how wide the true window was. Chaining continuity across those bounds would flag every Monday morning, since Friday's `max` and Monday's `min` are legitimately ~62 hours apart. It is worse than nothing, because it looks like a window. Store the bounds as evidence; do not alarm on them.

Declared-window continuity and the API `limit=0` count probe stay named not-built options. Confirm `limit=0` in Phase 0 as a residual (inferred from the pagination contract); it is not a Phase 2 detector.

Remaining residuals, narrower than before:

- **Serialization, not semantics: how is the timestamp rendered on each channel?** The value is the same DB column; the wire format may not be. The API doc says `created_at` / `updated_at` are UTC `Z`, while business datetimes are clinic-local. If the CSV renders that same column as local time with no offset, a naive comparison carries a fixed multi-hour skew and precedence systematically favors one channel — silently, and in the same direction every night. This is not hypothetical for this vendor: [noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md) §5.4 already records a NOAH export at `13:18:12` against the API's `19:18:12Z` for the same action. Confirm the format, and normalize on read rather than trusting either channel's default.
- **Type coercion on the id columns.** Same ids, but confirm the CSV emits them bare rather than quoted, zero-padded, or float-formatted by a spreadsheet round-trip. Mechanical, but it belongs in the parser rather than being discovered in production.
- Delta semantics: **answered 2026-08-31** — a discard arrives as a row with `*_discarded_at` set in the next scheduled report. Remaining nuance: ongoing inclusion vs one-shot, and whether hard deletes exist.
- **Is there any upload-completion signal — a `.done` sentinel, a checksum, a trailer row, or a manifest?** This is the input to the stability rule in §0. If the answer is none, we fall back to size-stable debounce plus a row-count sanity check, and no window may be marked consumed from a pass that did not reach clean EOF. Ask, because a sentinel file is cheap for them and removes a whole class of truncation guesswork for us.
- **`patient_is_active` versus `patient_discarded_at` — which one governs?** `patient.csv` carries two inactivation signals and they can disagree. Quiver has one `deactivated_at`, so the ADR must say which maps to it and what the other means: a discarded record and an inactive-but-retained patient are different clinical states, and collapsing them either hides real patients or resurrects deleted ones.
- **Does a report type with zero rows across all practices still produce a file?** **Assumed omit 2026-09-07.** No new/changed rows → no file. Missing kind is skip, not a warning, not a wait. Do not invent header-only files. Vendor disproof is a successor note. Object-stability still waits for an upload that *did* start.
- **What is `hearing_aid_report`?** Answered. Device instances; `Practice Id` / `Clinic Id` landed 2026-09-04. Eighth **split** kind; not an import candidate until Phase 5b.
- **Is there a reference endpoint for insurers?** Four files carry insurer as a name string and the Phase 3 metadata profile has nothing to resolve them against (§5). This is a blocker in the sense that its absence changes the design rather than delaying it: no endpoint means the edge falls back to soft-resolving against `cdr_patient_policy.carrier_name`, which needs to be a recorded decision rather than an improvisation in the Phase 6 importer.
- **Is one API key ever shared across more than one practice?** Cheap to ask and load-bearing for §6.1: the cross-practice concurrency model assumes one token per practice, so two Quiver orgs behind a shared key would contend on a bucket the design assumes is private. `OrgEhrConnection` stores one token per org, and the doc's "outside the API key's practice" 400 (L1093) implies per-practice scoping, but confirm rather than infer.
- **What are the actual numeric rate limits, and is `/v1/sale-items/` genuinely a separate bucket?** The doc says "Per API key" and "may have a separate limit" without numbers (L150-152). Not needed to build Phase 1, but it is what tells us whether the fixed `pageDelayMs` is leaving most of the budget unused — which sets the real duration of a break-glass full harvest, our recovery path.

## 10. Operator surface and documentation

### 10.1 The panel changes, and "Bring current" goes away

"Bring current" today means "run every kind over HTTP with watermarks." After this change it cannot do what its name claims: the bulk data arrives by file, and no button makes tonight's export land early. An operator clicking it because data looks stale would get a green success and still-missing patients. Renaming is not enough — the single action maps to three different operator intents, two of which have no button today.

Replace it with intent-named actions on [EhrConnectionPanel.tsx](apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx):

- **Hydrate metadata** — attended, real time, no gate. The Day 0 step and the way to pick up new clinics, staff, referral sources, tags, or plans.
- **Import pending files now** — process anything in `cdr_inbound_file` not yet consumed for this practice, instead of waiting for the tick. Wanted constantly during onboarding and after every gap repair. **It runs on the harvest Fargate task, and it gets there by setting a due-now flag** — a sibling of `pending_full_resync_at`, not an `ecs:RunTask` call from the API (§0). ADR-0001 keeps attended ingest in-process because attended work was small; the first `patient.csv` for a 200k practice is the same class of work as the 6-hour HTTP walk, and ADR-0001's own revisit trigger about request-latency contention is what fires here. Note that ADR-0001 does not merely *permit* in-process here — L13 states "CSV imports remain attended-only," so this needs an explicit superseding clause rather than a reinterpretation (§13). **Hydrate metadata** stays in-process, bounded and small, and the manual `DataFileImportPanel` UI-report uploads may stay in-process too — they are operator-sized files, not practice-sized ones.
- **Pipeline status panel** — arguably worth more than any of the buttons, because "where is my data" is answered by state rather than an action. Show last file received per practice per kind with its row count and observed min/max updated timestamps, rows deferred behind an unsatisfied hard edge and which edge, whether the gate is open, and the next scheduled run. The nightly vendor-debug rollup (practice × kind × count × bounds) is a query over those rows. **A minimal readout ships with Phase 2, not Phase 8.** Once files can wait up to a full tick and windows can sit unconsumed behind pending rows, "did tonight's file arrive and what is it waiting on" becomes the first question asked, and leaving it until the last phase means several phases of operators guessing or asking an engineer to query the manifest.

**The two remaining HTTP actions must be named so they cannot be mistaken for each other.** They differ by roughly two orders of magnitude in runtime, and the panel today has a third label — "queue full resync" — that means the slow one while sounding routine. Leaving that label in place recreates the exact problem "Bring current" caused: an operator reaches for it when data looks stale and unknowingly starts a multi-hour walk. Rename it in the same change.

- **Refresh API data** — watermarked incremental of the dual-written three **plus** API-only kinds (policies, devices, NOAH, metadata). Minutes, safe to click. Disabled with a visible reason while the patient gate is closed.
- **Break-glass full harvest** — the **unwatermarked full walk**, hours at 200k. Never on the happy path. Behind a confirmation that names the practice and states plainly this is recovery, not refresh. It stays for the same reason the manual Reports upload stays: without it the nightly feed is a single point of failure with no recovery that does not involve the vendor.

**"Full resync" is redefined, not just relabeled.** If `pending_full_resync_at` keeps meaning "walk every HTTP kind with no watermark," a routine-sounding action still starts the multi-hour history pull. After Phase 7:

- **Full resync** = metadata plus **watermarked** residual (dual-written three and API-only kinds). Minutes. This is what `pending_full_resync_at` triggers.
- **Unwatermarked / full-history walks** are reachable only through the separately confirmed break-glass path above.
- **In-flight flags: redefine in place** (new meaning = metadata + watermarked residual). Honor-once-as-old-scope restarts the 6-hour walk; clear drops operator-queued work with no signal.

Existing actions that keep their meaning: sync appointments from date, clinical measures backfill, and the three file uploads in `DataFileImportPanel`. **`pending_full_resync_at` is explicitly not on that list** — its scope narrows in the same change that demotes full walks.

**`partial` needs a definition before an operator can read it.** A run now spans nightly files and API kinds, so "partial" could mean any of: some kinds succeeded, some files consumed and others deferred, or rows within a consumed file left pending behind a hard edge. Those want different operator responses — wait, repair, or escalate — and one word covering all three tells nobody anything. Same for `cdr_inbound_file`: file states are `received` → `importing` → `consumed`, plus `failed` and `gap`. `deferred` as a **file** state is only the two file-level waits in §0 (patient gate; same-night parent not yet consumed). Row-level hard-edge pending is **not** a file `deferred` — the file stays `importing` (not consumed) if there is no pending-row table. Remaining pending ages to `gap` (file) or row error (row fate); do not invent a file state named `error` next to `failed`. Name which states the stability rule in §0 permits a window to be consumed from: only a pass that reached clean EOF.

**Every user-visible slice still owes the [done bar](AGENTS.md), and two items on it are easy to miss here.** This is platform ingest, so routes are `requireOperator`; anything that returns or writes PHI also needs `requirePhiAccess()`; PHI writes emit `req.audit.log` with **no PHI in `details`**; and each slice needs a denial test. The two specific to this work:

- **The pipeline status panel is the likeliest PHI leak in the whole design.** A deferred-rows list is exactly where a patient name reaches an operator screen, a log line, or an error payload. Ids only, in the panel and in the splitter (§4).
- **`cdr_inbound_file` needs an opaque slug in `@quiver/types`** if the UI addresses a file at all — which the status panel and any per-file repair action imply. Never the numeric id as the client handle.

### 10.2 Operator documentation requirements

**These pages are written by the implementation phases, not by this design drop.** Operator docs are the plan-versus-implementation checksum: shipping destination-state runbooks now would make `/admin/docs` describe a pipeline that does not exist, which is the same failure as the "Bring current" copy that currently lies — just pointed the other way. What this design drop owes instead is ADRs, the architecture page, the vendor questions, and **delta notes on the live contract** marking current versus target. The list below is the requirement each phase satisfies for what it actually shipped, and §10.2 is the consolidation at the end.

These pages are read by platform operators in `/admin/docs` and by engineers in the repo — one set of pages, per the dual-purpose rule. Manifest-listed pages must not link to ADRs, `.cursor/`, `planning/`, or `docs/dev/`, so the architecture page carries the explanation and the ADRs stay repo-only.

Cover, in operator language rather than schema language:

- **Onboarding runbook** — the Day 0 sequence step by step, what success looks like at each step, and the expected wait for the first nightly file. This is the page that currently lies about "Bring current."
- **"Where is my data?" troubleshooting** — the most likely support question. Walk it: is the practice configured and claimed, did tonight's file arrive, did the preprocessor split it, is the row deferred behind a hard edge, has the gate opened.
- **Deferral and gate visibility** — what deferred means, why it is not an error, and when it becomes one.
- **Precedence in plain language** — "why did this address change back?" is the question the timestamp rule will generate. Explain which channel owns which field and why an older CSV row does not overwrite a newer API value, without requiring the reader to understand the three-column mechanism.
- **Gap detection and re-export runbook** — what the alert means, how to request the window from Suno, and what to expect when the replacement file lands.
- **Break-glass guidance** — when to use the manual Reports upload or the full API harvest instead of waiting, and the warning that the Reports export columns differ from the feed.
- **Reading runs** — how a per-practice pipeline run appears in Recent sync runs and what `partial` means now that a run spans files and API kinds.

Diagrams, where they carry more than prose would:

- End-to-end flow from SFTP through the per-practice pipeline (the §4 diagram, reworded for operators).
- The Day 0 onboarding sequence.
- The dependency graph from §5 — directly useful when explaining why something is deferred.
- A "where is my data" decision tree.

## 11. Phases

These are **implementation** phases. This plan's deliverable is the design that describes them; each phase becomes its own plan after review.

**Phases 1, 1b, and 3 (hydrate) have shipped.** Phase 3b (location attach/merge) also shipped with the Phase 3 implementation plan — extra versus the original gist. **Phase 3c (operator EHR lists)** also shipped — extra versus the original gist **and** versus the Phase 3 implementation plan, which listed list/mapping UI as out of scope. **Phase 2c (Sage republish) is specified** in `phase_2c_sage_inbox_cc0c42e7.plan.md` — sibling of Phase 2, parallel with Phase 4, not in the 5→8 importer chain. That child also takes the inbox-listing leftover and the 90-day split-log list. Phases 5 onward are a chain. **Phase 5 inherits omit:** apply kinds that arrived; do not wait for sibling files.

Operator documentation is **not** deferred to the end, and it is also **not written by this design drop**. Each implementation phase updates the operator pages for what it actually shipped; §10.2 is the consolidation, not the first write. What this drop produces is ADRs, the architecture page, the vendor ask, and delta notes marking current versus target on the live contract pages.

### Phase 0 — Remaining vendor asks

- **Goal.** Close the residuals that are still open. Identity equality and record-stamp timestamps are **confirmed** (§0). Naming, discards, replay, `hearing_aid` headers, and CSV UTC are confirmed. **Zero-row is assumed omit** (2026-09-07) — not blocking. Remaining: id-column formatting, echo-the-cursor, upload-completion signal, and the other residuals in the p0 todo.
- **Assumes.** Suno is responsive; re-export on demand is already confirmed.
- **Delivers.** Rendering is confirmed UTC (normalize on read anyway). Id column formatting, residual re-export request mechanics. Zero-row is assumed omit in §0 — this phase does not wait on a vendor email. Does **not** deliver a billing go/no-go. Does **not** re-open identity or provenance.
- **Out of scope.** All code. Identity match and export-job-stamp questions.
- **Invalidators.** None remaining that block a later phase. A later disproof of identity equality or record-stamp provenance needs a successor ADR for the discriminator, not a mapping layer. A timestamp rendering mismatch means normalizing on read, not rethinking precedence.
- **Note.** The billing either/or is withdrawn. Billing moves to the feed. Residual gap risk is accepted (warning + delivery evidence + vendor auto-backfill + re-export + human observation). Do not escalate on “neither.”
- **Blocks.** Phase 0 does not block Phase 2 or Phase 4.

### Phase 1 — Non-blocking execution

- **Goal.** One practice's long run stops starving the other two.
- **Assumes.** Nothing beyond today's infrastructure, and no dependency on the feed. One assumption worth stating because the concurrency model rests on it: each practice has its own Suno API key, so rate limits do not couple practices (§9 spike).
- **Delivers.** Parallel per-practice ingest in **whichever shape ADR-0008's writer-headroom comparison selects** — one task per due practice, or one task with a semaphore over due orgs (§6 leans to the latter on today's numbers). The deliverable is the *outcome*, not a pre-chosen mechanism. Plus: per-org lease replacing `SCHEDULED_HARVEST_LOCK_ID` (a PK change or new table, not a reuse of the single-row lock); bounded cluster-wide concurrency that covers CSV import tasks as well as HTTP harvest; ADR-0001 superseded on its sequential-orgs clause **and** on its attended-CSV-in-process clause (§13). Observable outcome: two practices harvest concurrently, and a multi-hour run for A does not delay B's scheduled sync.
- **Out of scope.** Files, importers, precedence, any CSV work. **Also deliberately out: changing how "due" is decided.** `isOrgDueForScheduledHarvest` stays time-only — no files-pending disjunct, no event-driven enqueue, no second schedule. That is an accepted tradeoff recorded in §0, not an oversight: files can wait up to one interval, `Import pending files now` covers the impatient case, and nothing is lost because the manifest row persists. Reuse the existing predicate as the dispatcher's due-check rather than rewriting it; it already enforces enabled, not-paused, and connection-test-success, which is the Day 0 precondition holding on its own.
- **Risks.** Not the two I first wrote. Suno's limit is **per API key**, and each practice has its own token, so cross-practice parallelism does not contend for it at all — that is an argument for this design, not a risk in it (§6.1). The genuine shared constraint is the Aurora **writer**, and it is not connection count: the writer is one `db.r6g.large` (2 vCPU) with a single reader ([aurora.tf](infra/envs/prod/aurora.tf) L23-25), and since [data-source.ts](apps/api/src/db/data-source.ts) L177 sets no pool options each task takes the mysql2 default of 10 connections — nowhere near Aurora MySQL's ~1000 ceiling at any realistic concurrency. So the cap exists to protect **writer CPU and IO against live interactive queries**, and must be sized against that rather than against a connection budget. Part of this phase, not a follow-up.
- **Note.** The only phase that helps the three current practices **today**, before any feed work exists. Strong candidate to go first on that basis alone.

**Shipped.** Shape B landed: one EventBridge task per fire, overlapping ticks allowed, cluster-wide per-org leases (`incremental` | `full` | `attended`) plus a millisecond acquire latch; `cdr_scheduled_harvest_lock` dropped. Caps: `suno.scheduledHarvestMaxConcurrent` default 2, `suno.scheduledHarvestMaxConcurrentHeavy` default 1 (acquire counts unexpired `full` leases against that setting); caps count scheduled leases only; incrementals acquire before fulls; a live full does not block incrementals. Lost-lease abort on heartbeat renew `affected = 0` (not a pause-after-3 failure). Attended paths take `class = attended` (409-if-busy unchanged, outside the cap), mint a unique per-process holder, and renew the lease while work runs; takeover of an expired lease does not interrupt a still-heartbeating run. Due clock unchanged; `--org` honors caps; `Import pending files now` / `pending_file_import_at` still not built. Pointer: [ADR-0008](../../docs/adr/0008-per-practice-parallel-ingest-execution.md), [Phase 1 plan](./phase_1_parallel_harvest_092ff477.plan.md), and the ops scheduled-sync section.

### Phase 1b — NOAH source rank (shipped)

- **Goal.** Stop the thin source overwriting the rich one.
- **Assumes.** Nothing. No dependency on the feed, the graph, the gate, or Phase 1 — different files, no shared surface, so the two can run concurrently.
- **Why it is not inside Phase 7.** It is a **live defect today**, not a consequence of this rework. Until this phase, [noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) resolved collisions with a blind `Object.assign`, so a scheduled Suno harvest could overwrite an operator's KB-uploaded measure with a thinner projection and report success. Nothing about that waits for the feed, and **the blast radius grows monotonically**: every KB backfill an operator performs between now and Phase 7 adds rows that a later harvest can quietly degrade. Sequencing it behind five phases of file work means choosing to let it keep happening. Ship it while the affected set is still small.
- **Delivers.** The §3.2 rank column and comparison — **`noah_es_api` > `noah_kb_export` > `suno_api`**, lower rank may fill missing **top-level** `data` keys and null visit/device FKs but never downgrade a populated key, same-rank apply iff capture `wasNew` (not `observedAt`). Plus a write-path test that a lower-ranked write through `upsertMeasureRow` cannot clear a populated field, which is the assertion that actually encodes the requirement.
- **Out of scope.** Everything else NOAH. Not the walk, not `has_noah_data`, not the HIMSA connection. Device enrichment last-writer-wins stays. No `--apply` restore from slim captures.
- **Risks.** A one-time repair pass may be needed where a harvest has already overwritten KB-uploaded measures. `cdr_source_capture` retains the captures, so scope it from history rather than assuming the set is empty — and note the finding either way, because "we checked and it was clean" is worth writing down.

**Shipped.** Pointer: [Phase 1b plan](./phase_1b_noah_rank_f4493afb.plan.md). `noah_source` on `cdr_patient_measure` (migration `1745645100082`); `mergeNoahMeasureByRank`; FITG routed through `upsertMeasureRow` with the outer manager; `'noah_es_api'` reserved at top rank (no ES write path). KB content-dedup is identity then rank (dropped “export not richer → skip”). `measuresWritten` counts fact saves, not capture-only rank skips. Repair script is dry-run / ids only; restore is operator KB re-import. Local dry-run `scripts/cdr/repair-noah-measure-source-rank.ts --org-id 8`: **0 overwrite candidates** (overwrites only — re-import still covers historical richness-skips). Rank documented on fidelity, KB, and CDR architecture; R0.5 top-level-fill row in the charter. §12 assertion lives in `noahClinicalUpsert.rank.test.ts`.

### Phase 2 — Landing zone, preprocessor, manifest

- **Goal.** Nightly files land split by practice, and a missing night is visible.
- **Assumes.** Suno is delivering to `partners/suno/inbound/`. Does **not** assume Phase 0's either/or — that go/no-go is withdrawn.
- **Delivers.** Prefix-scoped EventBridge rule; streaming Fargate splitter keyed on `practice_id`; per-practice/kind outputs; `cdr_inbound_file` with row count, observed min/max, and delivery identifier from the vendor job-start stamp; correct behavior for practices not yet configured in Quiver, with `org_id` claimed on connection setup. Plus the missing-report-type warning after a named grace window, three-count integrity reconciliation, and the vendor-debug rollup query. Observable outcome: a night's files appear under each practice prefix, and a withheld report type raises a **warning** after the grace window.
- **Out of scope.** Writing any row into a `cdr_*` fact table; the full operator panel (a minimal status readout only); a declared-window ledger; an automated density alarm; alerting polish.
- **Risks.** First export for a 200k practice is large — streaming is a correctness requirement, not an optimization. The subtler risk is building a detector that quietly does not work: anything keyed on data density passes its Tuesday test and fails every holiday, in both directions.
- **Security review gate.** This is the phase to send for external review, not this overview. It is where the new attack surface actually appears: an inbound vendor drop, an EventBridge rule one prefix away from the accountant pickup folder, and PHI-bearing files split into new S3 paths by a task that runs before any org is configured. Reviewing the overview would be reviewing prose; reviewing Phase 2 reviews the bucket policy, the prefix scoping, the CMK usage on derived objects, and what the preprocessor does with rows whose `practice_id` matches nothing.
- **Note.** Worth landing before Suno starts sending. Unprocessed files are recoverable, but organized ones are cheaper than a pile.

**Shipped (implementation).** Do **not** re-derive the splitter in Phase 5. What landed: EventBridge `Object Created` on `partners/suno/inbound/` only + 15-minute catch-up (the reliable drain); dedicated task role; streaming raw-line copies; archive after `ok`; split log; HA **split** by `Practice Id` (no fact apply); **per-kind missing-type warning as of this gist** (today + yesterday; 2c **narrows that to `noDrop` only** under assumed omit). Platform `/admin/suno-inbound` split log only — **inbox listing and 90-day list are Phase 2c slice A.** **Security review is still a gate before prod Terraform apply.** The splitter still does **not** write `partners/sage/outbound/` — that is Phase 2c. Phase 5/6 import only when the parent drop is `ok` and the file row is `ok`; walk **`SUNO_BULK_FEED_KINDS` only**; decode the practice-id path segment. File slugs change on retry. Historical `parked` HA drops stay terminal until deleted.

### Phase 2c — Sage nightly allowlist republish (specified)

- **Goal.** Sage/Wipfli pick up one merged file per kind per night that contains **only the practices on the Sage-export allowlist**, even after Suno’s dump includes BA clients and Arrow-owned practices that Sage does not book.
- **Assumes.** Phase 2 split files exist (`cdr/suno/split/`). Claiming via `org.ehr_practice_id` exists (unique constraint is Phase 5 — duplicates fail closed). Does **not** assume Phase 4, 5, or any CDR fact apply. **Assumed omit** — a missing billing kind is skip, not a wait. Does **not** assume a vendor zero-row email.
- **Delivers.** See child `phase_2c_sage_inbox_cc0c42e7.plan.md`: allowlist store/UI; dedicated publisher, per-kind concat into `partners/sage/outbound/`; 90-day lookback; live inbox listing; split-log list 90 days; missing-type warning = `noDrop` only. Architecture-page status **Target** until that child ships.
- **Out of scope.** Splitting; archive listing; CDR import; Sage read on split/archive; outbound Put on the splitter; EventBridge on outbound; patient / appointment / hearing-aid in Sage; deriving the set from a portfolio walk.
- **Risks.** Tenancy: sending a practice because it was claimed, an Arrow child, or in the dump. Empty list must not fall back to the graph. Mid-drop: kinds land minutes apart — per-kind publish, not wait-for-five. First-enable 90-day backfill can be a long Fargate run.
- **Note.** Parallel with Phase 4. **Do not implement from this parent.**

### Phase 3 — Practice metadata harvest

- **Goal.** Day 0 step one works, and name-to-id resolution exists for later importers.
- **Assumes.** API access only. Independent of Phases 1 and 2; can run in parallel with either.
- **Delivers.** Metadata harvest profile (clinics, staff, appointment types, plus tags, managed-care-plans, referral-sources); three new reference tables; the attended **Hydrate metadata** action; scheduled refresh ahead of each sync.
- **Out of scope.** Patient-scale kinds, the gate, any CSV import.
- **Risks.** Low. Small payloads, no PHI-scale volume.

**Shipped.** Pointer: [Phase 3 plan](./phase_3_metadata_harvest_5d4b1a16.plan.md). Metadata profile (`clinic`, `ehr_user`, `appointment_type`, `tag`, `managed_care_plan`, `referral_source`); tables `cdr_tag` / `cdr_managed_care_plan` / `cdr_referral_source`; attended **Hydrate metadata** (`requireOperator`, no PHI); scheduled / Bring current still walk those kinds first. Hydrate does **not** write `lastSync*`. `metadata_hydrated_at` is set from **prefix-completed**, including `partial`. Include-inactive on clinics/tags (plans/referrals two-pass union until probed). First insert of an already-inactive clinic creates a **deactivated** Location. Hashes follow staff `is_active`. Insurer is the named `carrier_name` degrade (no fourth table). Staff resolver keys from `suffix` / `full_name` strip. `paginate()` fails loud if `results` is not an array. Bring current **stays** (Phase 8 removes it). Original “scheduled refresh before each sync” is the metadata **prefix** of `HARVEST_ORDER`, not a separate job.

**Phase 3 extra / 3b (not in the original gist).** Unique `(org, ehr_system, ehr_id, location_id)`; `is_cdr_primary` + STORED `IF(is_cdr_primary, ehr_id, NULL)` unique `(org_id, ehr_system, that_column)`; `findCdrPrimaryLocationLink`; `location_merge` ingest mechanism (excluded from `listRuns`); operator-only attach / set-primary / attended merge; IWMS §1a rewritten; harvest does not create a second Location when any link exists. Do not rewrite history as if the parent always delivered 1 clinic → N Locations.

**Phase 3 extra / 3c (not in the original gist, and listed as out of scope on the Phase 3 implementation plan).** Pointer: [EHR lists browse](./ehr_lists_browse_3a0fa41f.plan.md). `GET /api/cdr/ehr-lists` (`requireOperator`) plus Clinical data nav **EHR lists** — read-only browse of `cdr_tag` / `cdr_managed_care_plan` / `cdr_referral_source` (inactive included; referral parent-then-child). Did **not** land: mapping, customer/org-admin access, FKs off denormalized strings, clinics/staff/appointment-types on this page.

### Phase 4 — Dependency graph, gate, and precedence framework

- **Goal.** Build the framework importers plug into, before anything is written against it — **and migrate the existing API writers onto it in the same phase.**
- **Assumes.** Identity equality and record-stamp timestamps are confirmed (§0). Specify timestamp **rendering** (normalize on read in `sunoEhrTimestamps.ts`); do not wait on a vendor email. This phase is **not** blocked on Phase 0.
- **Delivers.** Declarative graph module with hard and soft edges; topological order replacing `HARVEST_ORDER`; apply-versus-consume and per-row deferral semantics (§5); the gate expressed as an edge; the cross-night window ordering rule; the field ownership map; the three precedence columns on the three dual-written tables; one shared merge helper; **patient, visit, and line-item harvest in [`CdrHarvestService`](apps/api/src/services/cdr/CdrHarvestService.ts) switched off `Object.assign` and onto that helper**; tests for acyclicity, edge satisfaction, replay-is-a-no-op, and the API path not clearing CSV-owned fields.
- **Out of scope.** Any actual **CSV** importer. This is explicitly **not** "leave the API path on last-writer-wins" — see §0 and §3.1 for why that ordering is load-bearing rather than tidy. Split into 4a (framework) and 4b (harvest migration) if the diff is easier to review that way, but 4b lands before the first `patient.csv` apply.
- **Why it is separate.** Retrofitting precedence onto importers already written is how you end up with five slightly different merge implementations and no single place to reason about conflicts.

### Phase 5 — Patient and appointment importers

- **Goal.** The 200k patient load stops being an HTTP problem.
- **Assumes.** Phases 2, 3, and 4 — including 4b, the harvest migration onto the merge helper, without which this phase's bake measures the wrong thing (§3.1).
- **Delivers.** `patient.csv` and `appointment.csv` importers built on the graph and precedence framework; per-channel capture kinds; tombstones from `*_discarded_at` **only** — never from absence (§0); the visit outcome columns; chunked transactions plus the existing heartbeat; the gate opens on first successful patient import. **Inherit omit:** apply kinds that have an `ok` drop; do not wait for sibling files or for grace. A missing `appointment.csv` is skip, not a hole to fill. Same-night parent **hard edges** still defer *rows* (line item needs invoice); a permanently missing parent ages to gap — that is not wait-for-five.
- **`cdr_visit.scheduled_at` needs a compose rule and an owner.** `appointment.csv` carries `appointment_date`, `appointment_start_time`, and `appointment_end_time` as three separate columns — not a single instant. The API supplies one. So this is a dual-written field where the two channels do not even have the same shape: composing date plus local time into an instant requires the clinic's zone, and getting it wrong shifts every appointment by hours while looking plausible. Specify the compose rule and which channel owns the field; do not leave it to a column map.
- **Not delivered: `hearing_test_conducted`.** It is parked as an open product question in §0 with the default of not projecting. This phase must not settle it as a side effect of writing the column map.
- **Out of scope.** Billing files. Hearing-aid apply (Phase 5b). Incremental API harvest of these kinds is **not** demoted here or later — dual-write is the end state. Walk **`SUNO_BULK_FEED_KINDS` only** — an `ok` `hearing_aid` drop is not an import candidate.
- **Note.** Running both channels is the steady state. This phase is the first place to validate the merge helper and timestamp rendering against real data; the cost of being wrong is a wrong column value rather than missing records.
- **Bake criteria, for the merge helper, not for turning incremental off.** Define before the phase starts: a minimum duration covering at least one full weekend and one month boundary, a per-field disagreement rate below an agreed threshold with the field list named, and zero unexplained disagreements on the fields whose ownership is contested. A disagreement that turns out to be the rendering skew in §9 is a bug to fix, not a reason to extend the bake. Phase 7 does **not** take these kinds off the tick.

### Phase 5b — Hearing-aid unique columns (specify; not this numbered bake)

- **Goal.** Apply the HA CSV facts we cannot get from `/v1/devices/` or `line_item.csv`.
- **Assumes.** Phase 2 HA split (`ok` drops with `cdr_inbound_file` rows) and Phase 5 patient gate. May run in parallel with Phase 6.
- **Delivers.** Importer for `kind=hearing_aid` only. New columns on `cdr_patient_device`: sale / sale-item FKs, `has_sale`, device `discarded_at`, `is_in_use`. Identity is `Product Id` = devices API `id`. Do not dual-write serial/model/ear. Decide `is_active` vs API/`deactivated_at` here.
- **Out of scope.** Phase 5 patient/appointment. Blind-assign from API harvest over those CSV-owned fields.

### Phase 6 — Billing chain importers

- **Goal.** Invoices, payments, refunds, and adjustments arrive nightly instead of by hand.
- **Assumes.** Phase 5 — every billing row resolves to a patient.
- **Delivers.** `sale`, `line_item`, `payment`, `refund`, and `adjustment` importers; refunds on `cdr_payment` with `transaction_type = 'refund'`, nullable refund-only columns, namespaced `ehr_id`, and the single direction helper (all decided in §8, not re-litigated here); the new `cdr_adjustment` entity plus its billing-UI read path and done bar; stable-id identity retiring the synthetic `{invoiceNo}:{occurrenceKey}` scheme; direct payment-to-line linkage.
- **Hard prohibition: no stale-row sweep.** This phase must not copy `CdrBillingCsvImportService`'s deactivate-absent-lines behavior (§0). Under a delta feed it would tombstone the billing history it just imported.
- **Two capture dialects, two `ehr_record_kind` values.** `UQ_cdr_source_capture_dedup` is unique on `['orgId', 'ehrSystem', 'ehrRecordKind', 'ehrRecordId', 'hashVersion', 'payloadHash']` ([CdrSourceCapture.ts](apps/api/src/entities/CdrSourceCapture.ts) L27-31), and the two channels describe an invoice differently: the UI report produces **one capture per invoice with `lines[]` embedded** (folded into the hash by [sunoInvoiceCsvHashRecipe.ts](apps/api/src/cdr/adapters/suno/sunoInvoiceCsvHashRecipe.ts)), while the feed splits `sale.csv` and `line_item.csv`. Reusing one kind for both means the same `ehrRecordId` carries two legitimately different payload hashes, so the channels churn capture rows against each other and the fact row's `source_capture_id` becomes ambiguous. Give each dialect its own kind.
- **Out of scope.** Retiring the manual Reports upload (stays break-glass); the payer split columns (Phase 7); hearing-aid apply (Phase 5b). Walk `SUNO_BULK_FEED_KINDS` only.

**Phase 6a — identity remap.** Its own slice, not a bullet under delivers, because it is a data migration over live billing rows with a visible failure mode. Three schemes exist today and the feed introduces a fourth: API line items already carry a numeric `ehr_id`, UI-CSV rows carry `{invoiceNo}:{occurrenceKey}`, the feed's `sale_item_id` matches the API's, and payments span `Charge ID` or the synthetic key against the feed's namespaced `payment:{id}` / `refund:{id}` (§8). The slice must choose and specify **in-place `ehr_id` rewrite versus merge-then-deactivate**, and prove that Clinical Review does not show doubled lines or doubled payments at any point during the transition. Scope it from `cdr_source_capture` history rather than assuming which practices are affected.
- **Risks.** **A one-time reconciliation is required and should be treated as its own work item — and it is wider than line items.** Identity in the billing chain is currently three-way, not two-way:
  - **Line item** — API numeric `id` *and* the synthetic `{invoiceNo}:{occurrenceKey}`; feed brings `sale_item_id`.
  - **Payment** — `Charge ID` *or* `{invoiceNo}:{occurrenceKey}`; feed brings `payment_id`, a **third** scheme. And because refunds share this table, the feed's `refund_id` is a **fourth**, on an independent sequence, which is why `ehr_id` gets namespaced as `payment:{id}` / `refund:{id}` before the first feed row lands (§8).
  - **Invoice** — the live contract is UI-CSV `Invoice No.` = API `sale` integer; feed brings `sale_id`, which Phase 0 must confirm is the same integer.

  So payment reconciliation is not a smaller version of the line-item problem, it is the same problem on a table this phase does not currently mention, and it will produce the same doubled-row failure mode if it is left implicit.

  **The invoice change is a capture-model change, not just a new importer.** Today an invoice is **one capture with its lines embedded** — [sunoInvoiceProjections.ts](apps/api/src/cdr/adapters/suno/sunoInvoiceProjections.ts) reduces `payload.lines` for totals and [sunoInvoiceCsvHashRecipe.ts](apps/api/src/cdr/adapters/suno/sunoInvoiceCsvHashRecipe.ts) folds those lines into the content hash. The feed splits that into `sale.csv` and `line_item.csv`, which means the capture shape, the hash recipe, and therefore dedupe behavior all change — and it must coexist with the embedded-lines model for as long as `DataFileImportPanel` stays break-glass. Two capture shapes for one entity is the thing to design deliberately rather than discover.

### Phase 7 — Full-walk hygiene (not kind removal)

- **Goal.** Unwatermarked / full-history API walks leave the happy path. Watermarked incremental of patient, appointment, and line-item **stays**.
- **Assumes.** Phase 5 — the patient gate is open.
- **Delivers.** Watermark-init-on-gate-open for the dual-written three (null watermark ≠ scheduled incremental); unwatermarked full walk behind confirmation; `pending_full_resync_at` redefined in place to metadata plus watermarked residual; practice-wide policy list re-enabled with the `patient_policy.updatedThrough` reset trap handled; `has_noah_data=true` narrowing plus the stats-array cap; payer split columns on `cdr_line_item`; 503 handled by narrowing the window instead of retrying. Incremental patient / appointment / line-item harvest remains on the tick.
- **Out of scope.** Removing those three kinds from the scheduled tick. Chart notes. The NOAH source-rank fix, which **shipped in Phase 1b** and must not be rebuilt here. Any further optimization of the Suno NOAH walk — it is a bridge to Phase H (§11.1), and the 3.2x completeness gap is not a performance problem.
- **Risk: a sale-items watermark reset is the candidate to become the *next* long walk.** Incremental `/v1/sale-items/` stays for intra-day freshness **and** payer-split hydration. Incremental watermarks make the steady state fine; a full sweep for a 200k-patient practice — after any watermark reset, or on break-glass — can still be enormous. Size and record that sweep as break-glass risk. Vendor question 7 (those three columns on `line_item.csv`) drops the gap-fill reason only; it does not delete the residual.

### Phase 8 — Operator surface consolidation

- **Goal.** Operators self-serve, and no page describes behavior that no longer exists.
- **Assumes.** Phases 2 through 7 for what there is to display; the minimal readout from Phase 2 already exists.
- **Delivers.** The three intent-named actions; the full pipeline status panel; break-glass confirmations; the seven operator pages and four diagrams from §10.2; manifest registration and `pnpm updocs`.
- **Out of scope.** Nothing deferred past this point.
- **Note.** Pull the status panel forward if Phase 2 lands before operators have any visibility. "Where is my data" will otherwise be answered by a human reading S3.

### 11.1 Parallel track: HIMSA NOAH ES (Phase H)

Not a phase of this plan, and deliberately outside the numbered sequence — different vendor, different auth model, different execution shape, and already designed in [noah-es-api-integration.md](docs/noah-es-api-integration.md) with its own five-phase breakdown. It is named here because it changes what the numbered phases should *not* build.

- **Timing.** The HIMSA agreement is signed; build starts September, concurrent with the early phases of this plan.
- **What it retires.** The Suno NOAH pass-through as a primary source. That is why Phase 7 caps its NOAH investment at two cheap changes — **the §3.2 precedence fix already shipped in Phase 1b.**
- **What it does not retire.** The KB file upload. It stays as the no-connection hydration path and the backfill tool, exactly as the manual Reports upload stays for billing. The human workflow is poor, but it holds the best data available today.
- **Where it touches this plan.** Three seams worth flagging now: `'noah_es_api'` is **already reserved** on `NoahClinicalActionSource` at top rank in §3.2 (Phase 1b); the ES **write path** is still this track. It introduces a **third execution shape** — event-driven per-patient webhook fetch, alongside the scheduled tick and the nightly batch — which the §5 dependency graph must accommodate rather than assume away; and a webhook for a patient Quiver has not yet ingested hits the same patient-dependency edge as everything else — **answered in §5: the edge is identical, but a webhook satisfies it by fetching that one patient on demand rather than deferring.** One patient over HTTP is bounded and cheap; deferring would leave a real clinical measure invisible until a nightly file happened to carry that patient.
- **Watched practices.** Webhook subscriptions are per-tenant and per-event, so "which practices are watched" becomes real configuration state. Read §5 and §6 of the NOAH ES doc before designing it; do not invent a parallel model here.

## 12. Tests the design demands

Not a test plan — these are the assertions that encode decisions made above, so a component plan cannot quietly drop one. Each fails loudly if the corresponding decision is undone:

- **The Sage prefix does not start the splitter**, and **the split prefix does not start the splitter** (§0 prefix layout — the second is the anti-loop guard).
- **A `practice_id` not on the Sage-export allowlist never appears in a Sage outbound file**, including an Arrow-owned portfolio child (§0 Phase 2c — the list is the predicate, not the graph).
- **An unclaimed `practice_id` never appears in a Sage outbound file** (§0 — unclaimed cannot match a listed org).
- **An empty allowlist publishes no outbound objects** (§0 — do not fall back to “all Arrow”).
- **An archive object is never copied to outbound** (§0 — archive is the full vendor dump).
- **A truncated object followed by the complete one does not skip rows**, and does not leave the window marked consumed from the partial pass (§0 stability rule).
- **One orphaned row does not defer a whole file** (§5 per-row deferral).
- **An unclaimed `practice_id` never appears in another org's UI** (§0 unclaimed PHI, and a tenancy assertion regardless).
- **A lower-ranked NOAH write cannot clear a populated field** (§3.2 — **shipped in Phase 1b**, `noahClinicalUpsert.rank.test.ts` drives `upsertMeasureRow`; keep as a regression assertion, do not re-specify as new work).
- **A missing night (no feed kind at all) raises a warning after the grace window** (`noDrop`). A subset of missing kinds does **not** warn — assumed omit. Detection is from delivery, not density.
- **A late file does not raise a missing-type warning** (grace has not elapsed, or kinds already present). **`noDrop` after grace still warns.**
- **Sage publish does not wait for sibling kinds.** An `ok` sale Puts even when refund has no drop.
- **The graph is acyclic and the derived order satisfies every declared edge** (§5 — replaces the literal-equals-literal `HARVEST_ORDER` test).
- **Replay of identical bytes writes nothing, but a later window with `discarded_at` set still applies** (§3 — the two halves of the invariant, which are easy to conflate into losing deletes).
- **A payment and a refund carrying the same numeric id both persist** (§8 — the `ehr_id` namespacing test; without it one silently overwrites the other on `UQ_cdr_payment_org_ehr`).
- **A refund does not increase a payment total, and a `credit_payment` is not silently treated as a refund** (§8 — the direction rule across all three types, plus a loud failure on an unknown fourth).
- **The API path cannot clear a CSV-owned populated field** (§3.1 — the one test a CSV-only suite cannot provide, and the one that fails if `CdrHarvestService` is still blind-assigning).
- **A delta consume does not deactivate rows merely missing from the file** (§0 — guards against inheriting the UI-report stale-line sweep, whose blast radius is the whole billing history).
- **A clinic or staff name that resolves to nothing does not close the patient gate** (§5 — soft edges must not cascade into the whole-kind precondition).
- **Claiming is unique on `(ehr_system, ehr_practice_id)`, and multiple unconnected stubs with NULLs remain insertable** (§8 — both halves, since a naive unique on the string alone breaks stub orgs).
- **A repair read of a specific object version succeeds** (§4 — catches `s3:GetObject` without `s3:GetObjectVersion`, which fails only on the repair path).
- **A three-count mismatch (rows received, rows split, rows applied plus deferred) alarms** (§4 — our integrity, not vendor coverage).

## 13. Deliverables

**ADR-0007 is a short list of decisions, not an architecture page.** Everything this plan works out — the entity source map, per-channel capture kinds, the graph, the prefix layout, the stability rule, precedence mechanics — belongs on the architecture page below. An ADR that carries all of that is an architecture document under an ADR filename: it cannot be superseded cleanly, and readers cannot tell which sentences are the decision. Keep it to the choices a future reader would want to argue with:

- **ADR-0007** — Suno ingest, three decisions: the nightly SFTP feed is the bulk path (the UI report exports stay break-glass); precedence needs **two regimes**, equal-trust timestamp for the dual-written three and ranked-trust source rank for clinical measures, because one rule cannot serve both; and **full/unwatermarked** harvest of patient, appointment, and line-item is break-glass while **watermarked incremental** of those kinds stays on the scheduled tick as gap-fill and intra-day freshness. Context and consequences, then stop.
- **ADR-0008** — Per-practice parallel ingest execution, including the two concurrency governors (§6.1) and an actual comparison of one-task-per-practice against one-task-plus-semaphore measured on writer headroom. **It supersedes two ADR-0001 clauses rather than amending them.** [The ADR README](docs/adr/README.md) L38 is explicit: an accepted ADR is not edited into a different decision, because the trail is the point of the directory. The two:
  1. **"Sequential orgs."** Parallel per-practice execution is a different decision, not a corrected line number.
  2. **"CSV imports remain attended-only"** and attended ingest stays in-process (ADR-0001 L13). Bulk file import is **unattended Fargate even when an operator clicked the button**, which contradicts that clause directly and cannot be read as compatible with it. Record the boundary in the same clause: `DataFileImportPanel` UI-report uploads and Hydrate metadata stay in-process because they are operator-sized; practice-sized file imports do not.

  ADR-0001's status becomes `Superseded by 0008` for those clauses and the file is otherwise unedited.
- **`docs/suno-file-feed-architecture.md`** (new) — the substance: preprocessor and prefix layout (`cdr/suno/split/` locked), object-stability rule, manifest and **file-vs-row** state machine, dependency graph and deferral granularity, entity source map and field ownership (**not** per-kind column maps — those are Phase 5–6), precedence mechanics, unclaimed-practice policy, **Sage 2c republish slot**. Vehicle: [the ADR-0007 design drop](.cursor/plans/adr-0007_design_drop_53342cbd.plan.md); Sage amendment 2026-09-07 on this parent.
- **Delta notes** (not destination-state rewrites) on [docs/suno-cdr-patient-sync.md](docs/suno-cdr-patient-sync.md), [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) headings 13–17 (name headings; do not renumber), [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md), [docs/clinical-data-repository-operations.md](docs/clinical-data-repository-operations.md), and [docs/sftp-relay-operations.md](docs/sftp-relay-operations.md). Keep live **Bring current** copy everywhere the button still exists; box the target. Vehicle: the same design drop.
- [docs/dev/suno-billing-csv-vs-api.md](docs/dev/suno-billing-csv-vs-api.md) gets a **scope note only**, clarifying that it describes the Suno UI report exports (Reports → Line Items / Payments) and not the nightly feed. It is **not** marked superseded: that path stays break-glass, its columns differ from the feed's, and its vendor asks remain open (§0).
- **`docs/dev/suno-nightly-export-questions.md`** (new) — the written ask to Suno, following the "shareable with Suno as-is" precedent set by the billing gap doc. Engineering audience, **not** in the operator-docs manifest.
- NOAH source ranking **shipped with Phase 1b** where the NOAH pages already live: [docs/noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md) and [docs/noah-kb-export-import.md](docs/noah-kb-export-import.md) state the rank order, fill-never-downgrade, higher-rank full apply, and that restore for already-thinned rows is KB re-import; HIMSA NOAH ES is named in prose (the ES integration page is not in the operator-docs manifest). Both fidelity and KB pages **are** manifest-listed, so the wording is operator-facing. Rewritten fidelity paragraphs no longer link `_sandbox/` or `apps/api`.
- Phased roadmap (§11) with sequencing, per-phase assumptions and outcomes, and the parallel HIMSA track.
- New pages added to [manifest.ts](apps/api/src/operatorDocs/manifest.ts) and `pnpm updocs` run. ADRs are not in the manifest, so synced pages must not link to them. The fidelity page's disallowed `apps/api` / `_sandbox/` links in the intro table were dropped in Phase 1b; remaining pre-existing links elsewhere on that page are out of scope to chase further.

No source under `_sandbox/` is referenced from committed docs or code.
