---
name: QVR-258 shadow-table swap
overview: Replace in-place primary-key assign for cdr_source_capture, cdr_visit, and cdr_line_item with one shadow-table load and an atomic RENAME TABLE swap, and keep org.id unchanged. Plan only. A person implements it. Master 4f97242f202c1ca2beaa8f559effdb85ef4e3c91.
todos:
  - id: trial
    content: "Slice 0 (human developer, local only): relative timing trial and the leftover-remap record, including defer shipping"
    status: pending
  - id: keep-org-id
    content: "Slice 1: keep org.id in the map and at every dependent site (BH258R-5 list)"
    status: pending
  - id: shadow-swap
    content: "Slice 2: shadow load, RENAME swap, FK rebind, pack-time schema check for the three tables"
    status: pending
  - id: leftover
    content: "Slice 3: leftover remap only when the trial record is (a), (b), or a mix. Skip the slice when the record is defer shipping"
    status: pending
  - id: human-steps
    content: "Left to a human: the privacy officer signs the next-free map_version draft determination (17 today); the next normal sanitize run records phase_totals"
    status: pending
isProject: false
---

# QVR-258: Shadow-table swap for cdr_source_capture, cdr_visit, and cdr_line_item

This file is the build plan. The card is a `human:dev` card: a person writes the code from this plan. This pull request changes only `.cursor/plans/`. Base: master `4f97242f202c1ca2beaa8f559effdb85ef4e3c91`. Line numbers are for that commit. Re-check them on the working tree before editing.

The spec is the card description at Linear `updatedAt` `2026-11-25T17:50:55.219Z`. QVR-258 replaces QVR-256 item 7 (Mark, relayed by LeBron in `becee98d`). There is no `docs/research/QVR-258.md`. The card is the brief.

Delivery: Mark merging this plan is the approval to build. The code goes in a later pull request whose title ends `(implementation)`. That pull request does not edit this file. Only Mark merges. This change is the sanitize pipeline (`infra/ops/sanitize` and the docs named below). The API types, route, client, and UI items of the done bar do not apply.

No patient names, ids, slugs, dates of birth, log lines, query output, screenshots, env values, internal URLs, hostnames, ARNs, account ids, or secrets belong in this file, in code comments, in tests, or on the card. Test rows are invented. Local timings in the implementation pull request are relative (local versus local) and are labeled that way.

## Open questions

None. Plan review R1 closed the `else_lookup: org` behavior. Security adequacy is Blackhat's call, and Blackhat OK'd the behavior as proposed (`33653eb6`). Any product part goes to Radar through LeBron, and Radar said the behavior fits the keep-`org.id` ruling (`0d961913`). It is not an open question for LeBron.

**Q-BH-1. Audit `else_lookup: org` when `org` has no id map.** The behavior below is what the build implements.

`audit_resource_id` rules whose only lookup is `org` become `action: keep` (section "AC 10 sites"). Two rules are a primary lookup plus `else_lookup: org`:

- `scheduled_work_item`: `lookup: scheduled_work_item`, `else_lookup: org` (`classification-map.yaml:1286-1289`)
- `noah_es_connection`: `lookup: noah_es_connection`, `else_lookup: org` (`classification-map.yaml:1296-1299`)

Today `lookupTarget` (`polymorphicSql.ts:72-89`) treats a missing id-map row on both sides as an orphan. After `org` is no longer permuted, every org id misses the org map. A blanket "missing org map means keep the original value" would also keep a primary-domain id that is on neither map.

Behavior, org-specific, and only when `permutationTables` does not contain `org`:

- A value found in the primary domain's id map is rewritten to that map's `new_id`.
- A value that misses the primary map and equals a live `org.id` is kept.
- A value that misses the primary map and is not an `org.id` stays on today's orphan path (`fail`, `clear`, or `delete_row`) with the same tally.

Person-linked domains keep today's empty-map abort (`empty id map`). Smoke's existing fallback (`smokeRules.ts:120-126`, `rows[0]?.new_id ?? id`) stays, and QVR-258-AC10c locks it for a kept org id. This does not reopen keep-`org.id` itself (Mark, relayed in `eaa80967`). QVR-258-QBH1 is the test. A blanket "missing org map means keep" turns that test red.

## Plan review R1 (head `7bb03db5`)

- **Bob `4e5ec0e6` NOT OK.** The blocker is QVR-258-QBH1. Finding (a) is QVR-258-AC10a, QVR-258-AC10b, and QVR-258-AC10c, and the retargets named under Tests. Finding (b) is the wording in Open questions.
- **Blackhat `33653eb6` OK WITH FOLD-INS.** BH258P-1 is the same QVR-258-QBH1 row, including the smoke case. BH258P-2 is `document.host_id` and `external_credential.host_id` for host type `1`. The determination row is a draft. Outgoing foreign keys stay the run-start snapshot compare.
- **Radar `0d961913` OK WITH FOLD-INS.** RD258P-1 is four rows: `QVR-258-AC10a`, `QVR-258-AC10b`, `QVR-258-AC10c`, and `QVR-258-QBH1`. RD258P-2 is the same wording change. The product fit of Q-BH-1 is recorded above. Outgoing foreign keys stay the run-start snapshot compare.
- **G3.** The old heading "Map columns (73)" sat on the `key_remap` list, which is 33 names. The lists are now labeled 33 and 39. Those 72 names plus the one `targetOrgId` path are 73. Host ids are extra and are not in that 73.

## Plan review R2

Reviewed head `dd926961`. Folded before merge, at Mark's ask.

- **Bob `95eed875`.** Two existing tests still expect an org id to move. `composites.integration.test.ts:179-183` and `:217` expect `org:10` to become `org:2`. Retarget them so the org segment stays `org:10` (location and operating unit still move). `polymorphic.integration.test.ts:127` expects an `audit_log` row with `resource_type` `org` and id `10` to become `2`. That path is the codebook, described below. Retarget `:127` so `10` stays `10`. The denial case is on `QVR-258-AC10`.
- **Blackhat BH258P2-1.** Master `811c49e5184b8e19d5a1f665b19e3115b4a6b280` already has `map_version: 16` for QVR-213 (`ba26f046`). The QVR-258 row is the next free version, 17 today. QVR-213's version 16 row is not edited.
- **Radar RD258P2-1.** The R1 summary above now names four rows, not three.

## Settled before this plan

These are work already decided. The plan implements them and does not re-argue them.

- **Q1 (`d3bb95be`).** If the local trial shows neither (a) nor (b) beats today's in-place leftover remap, the recorded outcome is `defer shipping`: the three tables ship, and the trial says why. The three-table swap may ship as its own implementation pull request before slice 3.
- **Q2 (`becee98d`).** QVR-258 replaces QVR-256 item 7. This plan does not edit the QVR-256 plan file.
- **Q3 (`eaa80967`).** Keeping `org.id` is part of this card. Sanitize keeps the original org ids and does not reassign them. Every `org_id` foreign key is copied unchanged. Code that assumes a remap changes to match.
- **Bob R2 (`7871c1bf`) OK.** Incoming foreign keys to `cdr_source_capture` are the 15 names in the card. The chunk workers are an exception for this phase only. Both are specified below.
- **Blackhat R2 (`7b693be4`) YES.** BH258R-1 through BH258R-4 are ACs 12, 13, 2, 3, and 1. BH258R-5 is the site list in this plan.
- **Radar fold (`eaedf30f`).** The folded ACs are the acceptance section below.
- **LeBron R2 (`08b05a82`) CLEARED.** The optional Low is folded here.

Bar for the build: safe enough, not bulletproof. The goal is sanitize speed. No extra hardening and no new per-PR CI beyond the tests named here.

## What the code does today

Assign builds an HMAC-ranked permutation in Node. The pepper never enters SQL (`assignSurrogates.ts:76-86`, `permutationOf`). `permutationTables` (`assignSurrogates.ts:88-96`) keeps entries whose column is `id`, whose `remap_format` is `surrogate_int`, and whose live primary key is a single `id`. For each such table, `writePlanRows` (`assignSurrogates.ts:161-172`) inserts `_sanitize_idmap` (`assignSurrogates.ts:35-40`), then `UPDATE id = id + offset`, then `UPDATE ... JOIN _sanitize_idmap`. That is two in-place primary-key rewrites. `commitPlans` (`assignSurrogates.ts:200-216`) gives each table to one worker. The comment at `assignSurrogates.ts:200-202` says workers never share a table. After the workers finish, `assertUniqueIndexes` (`assignSurrogates.ts:218-241`), `assertNoDuplicateSurrogates` (`assignSurrogates.ts:243-249`), and `ALTER TABLE ... AUTO_INCREMENT` (`assignSurrogates.ts:174-177`) run. `assignSurrogates` (`assignSurrogates.ts:251-279`) calls `assertWatermark` first and turns `FOREIGN_KEY_CHECKS` and `unique_checks` off for the write.

`org` / `id` is still that surrogate (`classification-map.yaml:548-553`). `expandSafe` turns every `key_remap` row into `structural_remap` (`expandSafe.ts:160-170`). `KeyRemapRef` requires `remap_format` (`mapSchema.ts:163-173`). A `keep` entry cannot also carry `remap_format` (`loadMap.ts:84-85`).

Remap runs after assign (`runWrites.ts:46-64`). `remapStatements` (`applyRemap.ts:130-147`) skips a single-column `id` primary key and skips generated columns. `directUpdate` (`applyRemap.ts:74-88`) joins `_sanitize_idmap` on `old_id`. `enforceOrphans` (`orphanPolicy.ts:167-179`) runs first. An empty id map for a live, unpermuted domain aborts with `empty id map` (`orphanPolicy.ts:59-60` and `:124`). `applyRemap` (`applyRemap.ts:344-373`) returns the tallies that the manifest stores.

Pack ignore is delete-rows tables plus live `_sanitize_*` names (`mysqldumpArgs.ts:26-34`). An unmapped `_old` or `_new` table would be dumped. The schema is loaded at run start (`sanitizeConnection.ts:268`) and again just before pack (`sanitizeConnection.ts:358`). `pack` is called after that (`sanitizeConnection.ts:368`). `LiveForeignKey` has table, column, referenced table, and referenced column, and does not have the constraint name or the ON DELETE / ON UPDATE actions (`liveSchema.ts:30-35`, SQL at `:133-137`).

`slugRemap` fills `_sanitize_slugmap` and then `UPDATE ... JOIN` (`slugRemap.ts:187-226` and `:237-252`). `applySecretsNull` (`secretsNull.ts:104-125`) sets a nullable secrets column to NULL with no read-back. `cdr_source_capture.raw_payload` is `secrets_null` (`classification-map.yaml:5537-5542`). Rare values already land in `_sanitize_valuemap` (`valueMap.ts:15-20`) from `replaceRareInSql` (`rareValues.ts:20-34`), called by `guardColumn` when the guard is `min_count_5_or_fake` (`columnGuards.ts:33-35`). Scrub fakes are still page updates (`applyColumnWrites.ts:256-285`).

Secondary indexes on the entities, plus the unique `slug` column on each, are 6, 14, and 10: `CdrSourceCapture.ts:17-31`, `CdrVisit.ts:21-38`, `CdrLineItem.ts:18-26`. `visit_anchor_at` is VIRTUAL generated, expression `COALESCE(scheduled_at, started_at)`, insert and update disabled (`CdrVisit.ts:89-99`). `MAX_WORKERS` is 4 (`pool.ts:13`). `runUnits` takes a closed `Phase` (`pool.ts:164`), so the swap stays inside phase `assign` and does not add a phase to `PHASES` (`progress.ts:4-26`). `recordTable` adds milliseconds across calls (`progress.ts:78-88`).

A failed run tears the clone down in `closeRun` (`runPipeline.ts:258-266` calls `tearDown` at `:230-238`). There is no resume.

## Design

New modules. Do not grow `assignSurrogates.ts` (282 lines at this SHA) into the swap. Keep each new file at or under 500 lines and each function at or under 60 lines.

| Module | Owns |
| --- | --- |
| `infra/ops/sanitize/src/remap/idRanges.ts` | Split sorted old ids into disjoint, covering ranges. |
| `infra/ops/sanitize/src/remap/shadowSwap.ts` | Create `_new`, project, check, rebind, `RENAME`, `DROP`. |
| `infra/ops/sanitize/src/remap/swapTables.ts` | The three table names, the folded columns, and the parent domains the projection joins. |
| `infra/ops/sanitize/src/pack/schemaMatch.ts` | Compare a run-start schema to the pre-pack schema. |
| `infra/ops/sanitize/src/remap/keptOrgId.ts` | The single predicate "this domain is `org` and `org` is not permuted, so the id stays". Callers use it. They do not each invent a fallback. |

`assignSurrogates.ts` keeps map build, the in-place path for every table that is not swapped, and the call into `shadowSwap`. `applyRemap.ts` learns the set of columns the swap already remapped and skips those statements.

Shadow names are `<table>_new` and `<table>_old` (`cdr_source_capture_new`, and the same shape for `cdr_visit` and `cdr_line_item`). They never start with `_sanitize_`. Helper tables the projection joins (`_sanitize_idmap`, `_sanitize_slugmap`, `_sanitize_valuemap`, and a new `_sanitize_fakemap`) keep the prefix, because the dump already ignores it and they are not copies of the clinical table.

`_sanitize_fakemap` columns: `table_name`, `old_id`, `column_name`, `new_value`. Created with the other helpers before any chunk transaction. Pepper stays in Node. The existing fake functions fill the helper. The projection joins it.

### Order inside `assignSurrogates`

`assertWatermark` stays the first call.

1. Build every id plan with the existing `planIds` / `permutationOf`, including the three swap tables, and insert every `_sanitize_idmap` row. `org` is absent from this set after slice 1. No primary-key rewrite yet. Parent maps exist before any projection.
2. In-place `writePlanRows` for every permutation table that is not one of the three. Still one table per worker. Still the offset update plus the join update. Option B (skip or shrink that offset pass) is not implemented for any table.
3. Swap `cdr_source_capture`, then drop its `_old`, then `cdr_visit` and `cdr_line_item`. Visit and line item loads overlap only when the slice 0 record says overlap won on that machine. Each table still drops its own `_old` before the next `_old` is created. Default when the trial is inconclusive: chunk 25,000 old ids, and do not overlap the two loads.
4. The existing whole-schema unique scan, duplicate-surrogate scan, and `AUTO_INCREMENT` still run for the in-place tables. Swap tables set `AUTO_INCREMENT` and run those two scans on `_new` before `RENAME`. The whole-schema scan also sees the official names after the drop. `ADD UNIQUE KEY` is not a substitute for `assertUniqueIndexes`. Both run.

`FOREIGN_KEY_CHECKS = 0` for the swap, same session window assign already opens. DDL (`CREATE`, `ALTER`, `RENAME`, `DROP`) runs on the main connection, outside `START TRANSACTION`. A chunk `INSERT ... SELECT` is one statement per range.

### One table's swap

1. `assertWatermark`.
2. `enforceOrphans` for every folded remap column on this table (not `org_id`). Same action and same tally as today. Store the tallies and return them from `assignSurrogates` so `runWrites.ts` concatenates them with `applyRemap`'s tallies. `applyRemap` does not plan those columns again.
3. Fill `_sanitize_slugmap` for this table's slug with the existing `assignSlugValues` path. Do not call `applySlugMap` for a table that is about to swap.
4. Fill `_sanitize_fakemap` for this table's `scrub_fake` columns, including `cdr_source_capture.ehr_record_id`. That fold is the same mechanism as the other scrubs. It is not its own acceptance criterion.
5. Fill `_sanitize_valuemap` for this table's `min_count_5_or_fake` columns and do not run that column's later `UPDATE`. The helper already exists, so the rare-value fold is in this projection. Other guards (`plain_path_segments` on `omitted_paths_json`) stay post-swap page updates.
6. `CREATE TABLE <table>_new LIKE <table>`. `LIKE` copies `visit_anchor_at` and does not copy foreign keys. Drop every non-primary index on `_new`. Save index and foreign-key definitions from the run-start schema.
7. Chunk workers, at most `MAX_WORKERS`, disjoint old-id ranges from `idRanges.ts`. `INSERT ... SELECT` lists every non-generated column. `id` is `map.new_id`. Folded foreign keys are the parent map's `new_id`. `org_id` and every other keep column are the source column. Slug is the slug map's `new_slug`. Scrub columns are the fake map. Rare columns are the value map. `raw_payload` on `cdr_source_capture` is the SQL literal `NULL`. `visit_anchor_at` is absent from the column list.
8. Required foreign keys use a join that cannot turn a present old id into NULL or drop the row. After a passed orphan check the join matches. If a chunk inserts fewer rows than the source range, throw `missing parent map <table>.<column>` (or the row-count error if the missing column cannot be named). A missing parent map row never becomes a silent NULL and never disappears.
9. Parent domains joined through `_sanitize_idmap` only, never through the parent table:
   - `cdr_source_capture`: its own id, `cdr_ingestion_run` for `first_run_id` and `last_run_id`.
   - `cdr_visit`: its own id, `cdr_patient`, `location`, `cdr_ehr_user`, `cdr_appointment_type`, `cdr_source_capture`.
   - `cdr_line_item`: its own id, `cdr_invoice`, `cdr_source_capture`.
   `org_id` is not in this list.
10. Fail if `_new`'s row count differs from the source count.
11. `ALTER TABLE ... ADD` each secondary and unique index from the saved definition, original name and column order. Then `assertUniqueIndexes` on `_new`, `assertNoDuplicateSurrogates` for this table, and `AUTO_INCREMENT = n + 1`.
12. Remap child columns whose `domainFor` is this table, on tables that are not themselves still waiting to swap. Visit and line item `source_capture_id` wait for their own projections. `domainFor` includes a `remap_domain` with no live foreign key, on the pattern of `rpt_org_monthly_cohort_member.patient_id` (`classification-map.yaml:7497-7504`). Orphan-check those child columns first, then one `UPDATE ... JOIN` per column (or the existing merged update). The dangling `SELECT` that joins the live parent runs after this table's `RENAME`, because that join matches only once the parent ids are the new ids and the child values are already the new ids. `applyRemap` skips the update for these columns and still runs that dangling select.
13. `assertWatermark`, then `RENAME TABLE <table> TO <table>_old, <table>_new TO <table>`.
14. Incoming foreign keys followed `_old`. Drop each by the snapshot's constraint name and add it again on the child, referenced table the official name, same columns and same ON DELETE / ON UPDATE actions. Then add this table's outgoing foreign keys from the snapshot. The incoming names the test locks for `cdr_source_capture` are the card's 15: `FK_cdr_patient_source_capture`, `FK_cdr_patient_policy_source_capture`, `FK_cdr_ehr_user_source_capture`, `FK_cdr_appointment_type_source_capture`, `FK_cdr_visit_source_capture`, `FK_cdr_patient_device_source_capture`, `FK_cdr_patient_measure_source_capture`, `FK_cdr_invoice_source_capture`, `FK_cdr_line_item_source_capture`, `FK_cdr_payment_source_capture`, `FK_location_ehr_link_source_capture`, `FK_cdr_tag_source_capture`, `FK_cdr_managed_care_plan_source_capture`, `FK_cdr_referral_source_source_capture`, `FK_cdr_adjustment_source_capture`. Visit's three: `FK_cdr_patient_measure_visit`, `FK_cdr_invoice_visit`, `FK_mslm_visit`. Line item's three: `FK_cdr_payment_line_item`, `FK_cdr_adjustment_line_item`, `FK_cdr_patient_device_line_item`. The rebind code reads the run-start snapshot, so a new constraint is included. The test's literal lists fail when the live names differ.
15. `DROP TABLE <table>_old`. Mark the table swapped only after this drop. A throw at any step from creating `_new` through this drop fails the run. `closeRun` still tears the clone down. No pack runs, because `pack` is after the write (`sanitizeConnection.ts:368`) and the throw leaves that call unreached. No extra drop-on-failure path: the clone teardown is the failure drop (Blackhat R1, and AC 11).

### Folded writes are skipped only after that drop

A `Set` of tables whose swap finished is the only switch. `slugRemap` skips a slug column of a finished table. `applyColumnWrites` skips `scrub_fake` and `min_count_5_or_fake` on a finished table. `applySecretsNull` skips `cdr_source_capture.raw_payload` only when that table finished. A table that did not finish still takes today's in-place writes. On the success path the swap finishes before those phases (`runWrites.ts` order).

Immediately before pack, one query: `SELECT 1 FROM cdr_source_capture WHERE raw_payload IS NOT NULL LIMIT 1`. A row fails the run. The recording-connection test fails if any other statement after the scan reads `raw_payload`.

### Pack-time schema check (AC 2 and AC 3 are this one comparison)

Extend `LiveColumn` with `generationExpression` and `LiveForeignKey` with `constraintName`, `onDelete`, and `onUpdate`. Select them in `loadLiveSchema`. Update the fixtures that construct those objects.

`schemaMatch.ts` compares the run-start object (`sanitizeConnection.ts:268`) to `beforeDump` (`:358`). Ignore tables whose names start with `_sanitize_`. Compare table names, columns (name, column type, nullable, extra, generation expression), indexes (name, sequence, column, non-unique), and foreign keys (constraint name, child table, child column, parent table, parent column, on delete, on update). An extra table, a missing table, a parent of `_old`, or a name ending in `_new` or `_old` fails the run before `pack`. Call it in `scanAndWrite` after `beforeDump` is loaded and before `pack`.

### Chunk workers and the cross-worker check

`idRanges.ts` sorts the old ids `readIds` already loaded and cuts them into ranges of `SWAP_CHUNK_ROWS` (set from the trial, default 25,000). Each range is `id > lo AND id <= hi`. The first `lo` is `0`. The next `lo` is the previous `hi`. Ranges do not overlap and their union is every source id.

`crossWorker.ts` keeps today's rules for every statement that is not an assign `INSERT` into `<table>_new`. For that insert only:

- The worker's unit owns `<table>`.
- The statement has the range predicate. A `_new` insert without it fails.
- Ranges recorded for the same `_new` table are pairwise disjoint.
- The id-map keys in that statement are the table itself or the parent domains listed above. Any other key fails.
- The statement does not `UPDATE` or `DELETE` the official table or `_sanitize_idmap`.

A read or write of another worker's table in remap, slug, or an in-place assign still fails. The golden harness still asserts `crossWorkerViolations` is empty (`goldenHarness.integration.test.ts:218`).

### Keep `org.id`

`permutationTables` is the switch. When `org.id` is not `surrogate_int`, no org id map is built. Sites that still ask the org map for a new id are changed to call `keptOrgId`. They are not changed to "any missing map returns the same id". A missing patient map still aborts.

`key_remap` cannot say `keep`. `org.id` and every safe-table org-id column leave `key_remap`. Each gets a `safe_table_waivers` row. Reason text, same sentence on every row: `QVR-258 keeps this org id. It is not remapped.` After `org.id` is not a surrogate, `idRemapped` (`safeTablePhi.ts:72-79`) is false for `org`, so `forcedForeignKey` no longer demands `key_remap` for those columns. They are still key-shaped, so the waiver is what `safeTablePhi` accepts (`safeTablePhi.ts:109-116`). Phi-table org-id columns live under `entries`. Their action becomes `keep` and their `remap_format` is removed. `org.slug` stays a slug remap.

On master `811c49e5184b8e19d5a1f665b19e3115b4a6b280`, `classification-map.yaml:1` is already `map_version: 16`. That bump is QVR-213 (`ba26f046`, merged as pull request 179). Its determination row is a draft (`expert-determination.yaml` version 16: `determiner: draft`, `role: unsigned`). `determination.test.ts:85-93` on that commit pins the version 16 hash to the file hash and expects `assertDetermined` for version 16 on `prod-clone` to throw. Do not edit that row. Do not reuse version 16.

The implementation takes the next free version at build time. Today that is 17. Re-check the number on master before editing. Add a new draft row for that version only: `determiner: draft`, `role: unsigned`, no person's name. The rationale states the keep-`org.id` decision and that the row does not authorize a prod-clone pack. Add a matching test literal beside the version 16 assertions, same shape as `determination.test.ts:85-93`: the new version's hash equals the file hash, `determiner` is `draft`, `role` is `unsigned`, and `assertDetermined` for that version on `prod-clone` throws. The version 16 hash literal stays QVR-213's. Signing the new row is left to a human.

`docs/adr/0020-sanitize-keeps-org-id.md` records the decision (next number after `0019` at this SHA; re-check before adding). `docs/sanitized-data-operations.md` states the same behavior in the schema-changes section. Run `pnpm updocs`. The operator page does not link to the ADR.

Own-table ids that `identifies: organization` stay remapped: `noah_es_authorization_request.id`, `noah_es_connection.id`, `operating_unit.id`, `vendor.id`. `connection_id` columns stay remapped to the connection table.

### AC 10 sites (BH258R-5)

Beyond `org` / `id`, these are the sites that change. A missed one fails closed today (`empty id map` or `dangling id`), which is safe and is also a failed first run. The integration test below fails if any `structural_remap` + `surrogate_int` entry still resolves to domain `org`.

**Safe-table `key_remap` columns (33),** removed and waived: `equipment.org_id`, `location_ehr_link.org_id`, `location_tag.org_id`, `location.org_id`, `marketing_support_list_delivery.org_id`, `marketing_support_list_download_grant.org_id`, `marketing_support_list_guest_download.org_id`, `marketing_support_list_run.org_id`, `marketing_support_list.org_id`, `noah_es_authorization_request.org_id`, `noah_es_connection.org_id`, `operating_unit.org_id`, `ops_license_practice.practice_org_id`, `org_feature_grant.org_id`, `org_operational_profile.org_id`, `org_relationship.owner_active_target`, `org_relationship.source_org_id`, `org_relationship.target_org_id`, `org.id`, `rpt_location_monthly_hours.org_id`, `cdr_concession_mapping_revision.org_id`, `rpt_org_location_monthly_kpi_snapshot.org_id`, `rpt_org_monthly_cohort_materialized.org_id`, `rpt_org_planner_metric_snapshot.org_id`, `rpt_provider_location_assignment.org_id`, `sage_export_allowlist_entry.org_id`, `vcp_plan_unit.target_org_id`, `vcp_plan.org_id`, `vendor_contract_practice.practice_org_id`, `vendor_contract.org_id`, `vendor.org_id`, `workflow_definition.owner_org_id`, `consent_document.org_id`.

`owner_active_target` is VIRTUAL generated and `applyRemap` already skips generated columns (`applyRemap.ts:140`). The map row still changes so the map does not claim a remap the writer skips.

`key_path_remap`: `vcp_plan_revision.working_snapshot.units[].targetOrgId` (`classification-map.yaml:1070-1077`) becomes `action: keep` with no `remap_format` and no `remap_domain`. `working_snapshot.units[].scopeKey` (`:1094-1100`) stays `scope_key`. The lookup below keeps the org portion.

**`entries` columns (39),** action `keep`, `remap_format` removed: `audit_log.actor_org_id`, `audit_log.effective_org_id`, `auth_domain.org_id`, `auth_domain_org_membership.org_id`, `cdr_adjustment.org_id`, `cdr_appointment_type.org_id`, `cdr_ehr_user.org_id`, `cdr_fee_mapping.org_id`, `cdr_adjustment_type_mapping.org_id`, `cdr_ingestion_run.org_id`, `cdr_org_ingest_lease.org_id`, `cdr_invoice.org_id`, `cdr_line_item.org_id`, `cdr_managed_care_plan.org_id`, `cdr_patient.org_id`, `cdr_patient_device.org_id`, `cdr_patient_measure.org_id`, `cdr_patient_policy.org_id`, `cdr_payment.org_id`, `cdr_referral_source.org_id`, `cdr_source_capture.org_id`, `cdr_tag.org_id`, `cdr_visit.org_id`, `contact.org_id`, `document.org_id`, `external_credential.org_id`, `marketing_support_list_membership.org_id`, `noah_es_action_locator.org_id`, `ops_license.org_id`, `org_ehr_connection.org_id`, `rpt_org_monthly_cohort_member.org_id`, `scheduled_work_item.org_id`, `user.org_id`, `user_operating_unit_grant.org_id`, `user_org_membership.org_id`, `workflow_assignment.created_in_org_id`, `workflow_assignment.owner_org_id`, `noah_es_guid_tombstone.org_id`, `noah_es_action_tombstone.org_id`.

The 33 `key_remap` names plus these 39 `entries` names are 72. The `targetOrgId` path below is the 73rd row. Host ids are not in that 73.

**JSON path.** With the entry on `keep`, `jsonPathRemap` no longer visits `targetOrgId` (`jsonPathRemap.ts:232-234`). `leafInt` (`:93-102`) still throws `dangling id` for a surrogate path whose map misses, including `locationId`.

**Composite scope keys.** `remapScopeKey` (`composites.ts:30-52`) and the JSON `scopeKey` path use `keptOrgId` for the `org` segment and the existing map for `location` and `operating_unit`. `applyComposites` loads the org id map at `:299`. The lookup at `:285` returns the original org id when `org` is not permuted. A missing location id still throws `dangling id`.

**Audit resource id.** The four rules whose lookup is only `org` become `action: keep`: `financial_dashboard_worklist` (`:1262-1265`), `financial_dashboard_ledger` (`:1266-1268`), `financial_dashboard_opportunity_visits` (`:1269-1272`), `cdr_scheduled_harvest` (`:1273-1277`). The two `else_lookup: org` rules follow Q-BH-1. `lookupTarget` (`polymorphicSql.ts:72-89`) is where the else branch changes. `applyPolymorphic` (`polymorphic.ts:139-176`) is the phase `writePhases` calls (`runWrites.ts:71-74`).

**Codebook resource type `org` (Bob R2).** This is a different path from those YAML rules and from `else_lookup`. `AUDIT_RESOURCE_DOMAINS` maps the resource type `org` to the domain `org` (`codebooks.ts:58`). `auditDomain` (`polymorphicShared.ts:14-15`) is what `auditTypeRows` stores (`polymorphicResource.ts:77-80`), and the resource-id join reads that domain (`polymorphicSql.ts:92-94`). `polymorphic.integration.test.ts:77-78` inserts `resource_type` `org` with `resource_id` `10`, and `:127` expects `2` because the fixture's org map sends `10` to `2` (`:86-87`). When `org` is not permuted, this path calls `keptOrgId`: a live org id stays `10`, and an empty org map does not abort. A non-org resource type still remaps, and an empty map for that type still aborts. `:128-129` stay: the unlisted type still permutes off `42`.

**Host ids (BH258P-2).** `document.host_id` (`classification-map.yaml:6159-6166`, `remap_domain: document_host`) and `external_credential.host_id` (`:6312-6319`, `remap_domain: external_credential_host`). Host type `1` is `org` in both codebooks (`codebooks.ts:1-16`). `remapHostColumn` (`polymorphic.ts:101-130`) joins `_sanitize_idmap` on the codebook domain, and `checkMissingHostMaps` (`:78-98`) aborts with `empty id map` when that domain is live and not permuted. For host type `1`, call `keptOrgId` and write the original `host_id`. The map rows stay `remap_format: host_id`, because a non-org host type still remaps. Host type `2` (`location`) and host type `6` (`vendor` on the credential book) stay on the id map, and an empty map for those domains still aborts.

**Smoke.** No code change. `mappedId` (`smokeRules.ts:120-126`) already returns `rows[0]?.new_id ?? id`. QVR-258-AC10c and the fourth case of QVR-258-QBH1 lock that for a kept org id, through `assertSmokeRules`.

`assignSurrogates.test.ts:106` builds a hand-made `org` surrogate and expects `permutationTables` to return `['org']`. Point that fixture at another table so a real surrogate still permutes, and add the case that a `keep` `org.id` is absent.

## Local timing trial (slice 0, before cutover code)

The human developer runs this locally, before writing slices 1 to 3. This plan run does not run it. It uses a local MySQL 8 server and a local or synthetic dataset, the team's normal local sanitize process: `transform --local` (`cli.ts:275-282`, `docs/sanitized-data-operations.md:43`) with pack directory `sanitize-local-out`, or an existing local dataset under the gitignored `_localdata/` layout. Do not invent a pack name. Local transform is for synthetic data. Do not load a production copy. Do not commit trial SQL, trial output, or anything under `_localdata/` or `_sandbox/`. Do not stand up an AWS clone, a separate production-sanitize experiment, or an instance-size trial.

With `FOREIGN_KEY_CHECKS=0`, for `cdr_source_capture`, then `cdr_visit`, then `cdr_line_item`:

- A timing-only pass may use a stand-in permutation. The oracle tests in slice 2 use the real `permutationOf`. Parent maps exist for the visit and line-item projections.
- `CREATE` `_new` with the primary key only. Define `visit_anchor_at` as VIRTUAL generated and do not insert it.
- Time `INSERT ... SELECT` at 25,000 and at 50,000 old-id chunks, first single-threaded, then with four chunk workers. For visit and line item, also time a load that overlaps after `cdr_source_capture` has finished and its `_old` is dropped. Record rows per second and chunk duration.
- Time `ADD INDEX` / `ADD UNIQUE KEY` for every secondary index, one at a time (6, 14, and 10).
- Time the unique-duplicate check and the `AUTO_INCREMENT` set.
- Time `RENAME TABLE` and the child-FK drop/recreate (15, 3, and 3).
- Time `DROP TABLE` of `_old`. Swap-then-drop per table.
- Confirm `_new`'s row count equals the source, and that a shadow-table check passes only after the drop. Record peak disk while `_new` and `_old` coexist.
- Time today's in-place assign on the same local dataset. Compare local swap to that local baseline.

Hypothesis bands (10 to 25 minutes for `cdr_source_capture`, 3 to 8 for `cdr_visit`, 4 to 10 for `cdr_line_item`, and the end-to-end bands on the card) are planning estimates for the real pipeline. They are not local pass/fail gates. If a local table is not faster, the record says whether the load, an index build, or the drop was the limiter.

Then, on the same local dataset, time leftover in-place remap of `cdr_patient` and `cdr_patient_device` after org ids are kept (copy `org_id`, remap the other foreign keys). That local baseline is the comparison. The 1,278 s worker-4 figure is historical Measured-derived evidence from the 2026-11-25 run. It is not a local target and it is not re-measured on AWS. Then time (a) an Option A projection and swap for `cdr_patient_device` and, if the device result makes it useful, for `cdr_patient`, using the foreign-key lists in the card, and (b) an in-place remap split across workers by column and/or id range, especially `cdr_patient_device.patient_id`. Do not change the remap oracle.

**Where the record goes.** The implementation pull request body, not this file (the implementation pull request does not edit `.cursor/plans/`). For each step: local baseline, local swap, and the ratio. Absolute local seconds may sit beside the baseline, labeled local-only, and are not compared to the 1,278 s figure or to the Hypothesis bands as a gate. The leftover decision is one line: `(a)`, `(b)`, `mix`, or `defer shipping`, plus the limiter when the decision is defer. `SWAP_CHUNK_ROWS` and whether visit and line item loads overlap are set from this record.

CI does not assert wall-clock time.

## Slice 3, only when the record is not `defer shipping`

**(a) for a named table.** The same swap module, with that table added to `swapTables.ts`. Fold its primary key, its non-org foreign keys, its scrubs, and its slug. Copy `org_id`. Drop `_old` before pack. When `cdr_patient` is in the set, also remap `rpt_org_monthly_cohort_member.patient_id` even though it has no foreign key (`classification-map.yaml:7497-7504`). Project `cdr_patient` before `cdr_patient_device` when both are swapped, so the device projection can join the patient map. Incoming and outgoing foreign keys are the lists in the card (patient outgoing 3, patient incoming 12 including the self-FK, device outgoing 5, device incoming 2). Actions come from the run-start snapshot, which is what the test compares to those lists.

**(b).** Split the remaining in-place remap of these tables across workers by table, by column, or by id range, using the existing `runUnits` pool. The remap SQL and the orphan rule stay the ones in `applyRemap.ts`. The cross-worker check gains an explicit range or column exception for this phase, the same shape as the chunk exception, and is otherwise unchanged. Document the split and the local times in the implementation pull request. The local wall is lower than the local in-place baseline. It is not compared to 1,278 s as a gate.

A mix is (a) for one table and (b) for what remains. Option B for the three main tables, or as the only attack on this leftover, is not in the build. AC 9's test is that a non-swap table's assign SQL still contains both `id + ?` and the join update (`assignSurrogates.ts:165-171`).

## Tests

Commands, from the repo root: `pnpm --filter @quiver/sanitize typecheck`, `lint`, `test`, and `build`. Integration: `pnpm --filter @quiver/sanitize test:integration <file>` with no `--` before the name. Real-schema cases set `SANITIZE_REAL_SCHEMA=1` on a database migrated with `pnpm --filter @quiver/api migration:run`, never `quiver` or `quiver_dev`. Coverage: 90% lines and branches on each new file, 90% on changed lines. A new file ships with its test in the same slice.

The product entry is `transform` (`cli.ts:425` to `transform` at `:279`). Tests enter through `sanitizeConnection` or `writePhases`, which that command runs, except the pure range and schema-match tests, which call the function the pipeline calls. Fixtures are inline or under `infra/ops/sanitize/src/**/__tests__/`. No `_sandbox` or `_localdata`. No official clinical reference numbers. Expected ids and org ids in the small oracle are literals.

Reverting the swap (calling `writePlanRows` for the three tables again) turns QVR-258-AC1 and QVR-258-AC5 red. Reverting the map (`org.id` back to `surrogate_int`) turns QVR-258-AC10 red. Deleting the pre-pack compare turns QVR-258-AC2 and QVR-258-AC3 red.

| Id | Entry | Proves | Turns red when |
| --- | --- | --- | --- |
| QVR-258-AC1 | `writePhases` on the golden harness (`goldenHarness.integration.test.ts`) plus a small `shadowSwap.integration.test.ts` | Primary keys equal `permutationOf` for the same pepper. Child foreign keys equal the parent map. Scrub, guard, and slug columns match a literal oracle. `raw_payload` is NULL. Org ids are the literal originals. A non-org column fixture (a patient id, a slug, a scrubbed value) matches the pre-change literal. | The projection writes a different id, copies `raw_payload`, or remaps `org_id`. |
| QVR-258-AC1b | same golden, refresh only with `SANITIZE_GOLDEN_REFRESH=1` and `CI` unset | The recaptured artifact. The implementation pull request states the reason: kept org ids. If the dump hash also moves because index order or DDL bytes moved, the pull request says that too. Rows that are not org ids are covered by the literal oracle above so the recapture cannot hide them. | The refresh is used with no reason, or a non-org literal moves. |
| QVR-258-AC2 | `schemaMatch` unit test, and an integration test on the migrated schema | After a swap the live indexes, the VIRTUAL `visit_anchor_at` expression, and the incoming and outgoing foreign keys equal the run-start snapshot. The integration test's expected names are the literals in the design section. A missing name fails. | A rebind drops one of the named constraints, or the generation expression changes. |
| QVR-258-AC3 | `schemaMatch` through `sanitizeConnection`'s pre-pack path (a test double that stops before the real dump) | A leftover `_new` or `_old` fails the run. A table named `_sanitize_cdr_source_capture_new` is the wrong fix and the test fails if the swap uses that prefix. `RENAME` and `DROP` SQL appear only after a watermark `SELECT`. | The compare is removed, or the shadow is given the `_sanitize_` prefix. |
| QVR-258-AC4 | `shadowSwap` unit test with the recording connection | A progress line is emitted per chunk and per index build via `logPhase`, phase `assign`, with table, rows, and ms only. No duration assertion. | The chunk loop stops calling `logPhase`. |
| QVR-258-AC5 | `shadowSwap.integration.test.ts` | `_new` count equals the source count. Deleting one source row from the `SELECT` (a test that stubs a short insert) fails the run. An empty range is a failure, not a skipped table. | The count check is removed. |
| QVR-258-AC6 | no CI wall-clock test | The implementation pull request contains the local before/after record and one of `(a)`, `(b)`, `mix`, or `defer shipping`. | This row has no automated test. The pull request is incomplete without the record. |
| QVR-258-AC7 | same harness as AC1, only if slice 3 ships (a) for that table | AC1 through AC5 for the added table, and `rpt_org_monthly_cohort_member.patient_id` follows the patient map when `cdr_patient` is swapped. | The cohort column is left for the later remap and then skipped, or it is updated twice. |
| QVR-258-AC8 | `applyRemap` integration, only if slice 3 ships (b) | The same remap literals as a single-worker run. The cross-worker recorder accepts the documented split and rejects an overlapping range. The pull request records the local times. | The split changes a remapped id, or the recorder is loosened for a non-split phase. |
| QVR-258-AC9 | `assignSurrogates.test.ts` | A table outside the swap set still gets both in-place updates. | `writePlanRows` loses the offset update. |
| QVR-258-AC10 | `loadMap` of `classification-map.yaml` plus `permutationTables` on a migrated schema, and `applyPolymorphic` (`polymorphic.ts:139`) | `org` is absent. No `structural_remap` surrogate resolves to domain `org`. `org.slug` is still a slug remap. A patient id is still permuted. Golden org ids are the originals. A `document` row and an `external_credential` row with `host_type` `1` keep the literal `host_id`. A `document` row with `host_type` `2` follows the location map. An empty location map still throws `empty id map`. An `audit_log` row with `resource_type` `org` and `resource_id` `10` stays `10` and does not throw `empty id map` when the org map is empty. A non-org resource type still remaps, and an empty map for that type still throws. | `org.id` stays `surrogate_int`, one org column is left as a remap, host type `1` is rewritten from an org id map, host type `2` is left unchanged, or the org `resource_id` is rewritten or the run aborts on an empty org map. |
| QVR-258-QBH1 | `applyPolymorphic` (`polymorphic.ts:139`, called from `runWrites.ts:71-74`) for the three audit cases, and `assertSmokeRules` (the smoke path that calls `mappedId` at `smokeRules.ts:120-126`) for the fourth | Four literals on an `else_lookup: org` rule (`scheduled_work_item`): a primary-map hit is rewritten to that map's `new_id`; a miss that equals a live `org.id` stays that id; a miss that is not an `org.id` is cleared and the tally's cleared count is 1; smoke, given an empty id map, reads the row with the original org id. | The rule regresses to a blanket "missing org map means keep" (the non-org miss stays and the tally is 0), a primary-map hit is left unchanged, a live org id is cleared, or smoke does not return the original id. |
| QVR-258-AC10a | `applyComposites` (`composites.ts:270`) and `remapScopeKey` (`composites.ts:30-52`) | With `org` not permuted, literal `org:10` stays `org:10`, literal `org:10:loc:20` becomes `org:10:loc:3`, and a missing location id still throws `dangling id`. | The org segment is rewritten, or a missing location id is kept. |
| QVR-258-AC10b | `jsonPathRemap` (`jsonPathRemap.ts:220`), the phase `runWrites.ts:66-69` awaits | `working_snapshot.units[].targetOrgId` stays the inserted literal `30` (`jsonPathRemap.integration.test.ts:83`). `locationId` is still `2` and `operatingUnitId` is still `4`. | `targetOrgId` becomes `1`, or `locationId` stays `10`. |
| QVR-258-AC10c | `assertSmokeRules`, which calls `mappedId` (`smokeRules.ts:120-126`) | An empty `_sanitize_idmap` read returns the literal org id unchanged, and the follow-up read uses that same id. | `mappedId` stops using the `?? id` fallback. |
| QVR-258-AC11 | `sanitizeConnection` or `runPipeline` test with a connection that throws on `CREATE`, on `RENAME`, and on `DROP` | The error propagates, the outcome is `failed`, and `pack` is not called. A second test asserts `shadowSwap.ts` has no resume or checkpoint read. Teardown is the existing `closeRun` path (`runPipeline.ts:258-266`); the pipeline test asserts that path still runs on a thrown swap, the same way the existing failure test asserts teardown. | The swap catches and continues, or pack runs after the throw. |
| QVR-258-AC12 | `shadowSwap.integration.test.ts` with one orphan parent id | The orphan action matches today's `enforceOrphans` result and the tally object has the same cleared and deleted counts. A missing map row fails the projection. `applyRemap` SQL for that column has no `UPDATE`. The dangling select still runs after rename. | The projection uses a `LEFT JOIN` that writes NULL, or the later remap updates the column again. |
| QVR-258-AC13 | recording connection through `writePhases` | After a finished swap, no `UPDATE` of that table's slug, scrub, rare-value, or `raw_payload` column. A swap that throws before `DROP` (the set does not contain the table) still issues those updates when the later phases are invoked on purpose in the unit test. The `LIMIT 1` read runs before pack and fails when a non-NULL `raw_payload` is present. | The skip is unconditional, or the read is removed. |
| QVR-258-AC14 | `idRanges.test.ts` and `crossWorker.test.ts` | Ranges in the unit test are disjoint and their union equals the literal id list `1,2,3,4,5` cut at a chunk of 2. The recorder accepts two workers inserting disjoint ranges into `cdr_visit_new` and rejects an overlap, a missing predicate, an id-map key outside the parent list, and a worker `UPDATE` of `cdr_visit`. An in-place assign worker that touches another table still fails the existing cases. | The new allow branch returns early for every assign statement. |

`ci/goldenSeed.ts` gains synthetic rows for the three tables, one child foreign key onto each, a non-NULL `raw_payload` that the swap must null, and a kept `org_id`. Invented values only. The QVR-256 seed today names `cdr_visit` as an audit resource type (`goldenSeed.ts:218`) and does not seed these three tables.

Retarget these existing tests. Do not delete them.

- `composites.test.ts:29-35` stays the case where the injected lookup returns a new org id (`org:10` becomes `org:2`, and `org:99` throws). QVR-258-AC10a adds the kept-org literals beside it.
- `composites.integration.test.ts` is the MySQL test that still expects `org:10` to become `org:2`. `maps` inserts `['org', 10, 2]` (`:62`). The scope rows inserted at `:123` are `org:10`, `org:10:loc:20`, and `org:10:ou:30`, and `:179-183` expects `org:2`, `org:2:loc:3`, and `org:2:ou:1`. `:217` expects the JSON `scopeKey` `org:2:loc:3`. The oracle at `:318` maps `org:10` to `2`, so the edge-case test at `:357` follows it. Retarget the org segment to stay `10`: expected scopes `org:10`, `org:10:loc:3`, `org:10:ou:1`, JSON `scopeKey` `org:10:loc:3`, and the oracle returns `10` for org. Location `20` stays `3` and operating unit `30` stays `1`. Trigger, idempotency, and run-id expectations in that file stay. Do not delete the test.
- `jsonPathRemap.integration.test.ts:182` changes the expected `targetOrgId` from `1` to the inserted `30`. `:183-184` stay. `:185` changes the expected `scopeKey` from `org:1:loc:2` to `org:30:loc:2`.
- `slugRemap.integration.test.ts:76` changes the structural-remap path count from `11` to `10`. `:79` stops requiring `targetOrgId` in that list. `:78` and `:80-82` stay.
- `polymorphic.integration.test.ts:118` changes the expected `document.host_id` from `2` to the inserted `10` (`:72`, host type `1`). `:120` stays (`external_credential` host type `6` is still `6`). The unknown `host_type` abort at `:136` stays. `:127` changes the expected `audit_log` `resource_id` for `resource_type` `org` from `2` to `10` (`:77-78`). `:128-129` stay. The denial case on `QVR-258-AC10` goes red if that `10` is rewritten or the run aborts on an empty org map.
- `polymorphicSql.integration.test.ts:400-402` changes the host type `1` expected `host_id` from `2` to `10`. The host type `2` expected `3` stays. `:413` moves the `empty id map` assertion from host type `1` onto host type `2` with an empty location map; the host type `1` row with no org map keeps `host_id` `10`. `:416-424` keeps a delete tally of 1 by using a non-org host type for the orphan row. The org-hosted row in that test keeps its id.

## What only a real sanitize run can prove

These are not CI gates and not local gates. The human who runs the next normal sanitize after the change ships records them. This plan does not run that, and it does not add an AWS or production experiment.

- AC 1's sentence that correctness on the real pipeline is confirmed by that next run.
- AC 4's Hypothesis bands, the same way.
- AC 6's sentence that the real pipeline confirms the leftover choice, the same way.
- The outcome measure (not a gate): `assign` in `phase_totals` on `run.final`, plus `remap` when slice 3 shipped, compared with the 2026-11-25 run, written into the Timings table in `docs/dev/sanitize-first-run-record.md:58-85`. That page is the QVR-256 timings table the card names.

## Left to a human

The card has no line that starts with `Human step:`. These stay with a person:

- **Determination signature.** The privacy officer signs the new draft row (the next free `map_version`, 17 today). The implementation writes that row as `determiner: draft` and `role: unsigned` and does not put a person's name on it. It does not edit QVR-213's version 16 row. `assertDetermined` refuses a prod-clone pack until a signed row replaces the new draft.
- **Next normal sanitize run** after the image that contains this change is what production runs. Record the outcome measure in the timings table above. No separate experiment.

The local trial is slice 0 of the implementation, specified above. It is not one of these skipped steps.

## Deploy

No TypeORM migration and no column drop. The swap is DDL on the sanitize clone. The clone starts from a restored copy, so a half-finished `_new` or `_old` exists only on a clone `closeRun` deletes. A re-run restores a new clone. There is no feature flag: the pipeline behavior changes with the sanitize image, which matches this card's bar (no extra switch). Deploy order: merge the implementation, Mark tags, the sanitize image rolls, the next normal run uses it. If the image rolls and a run fails mid-swap, the pack is not written and the clone is torn down. The previous image remains the previous task definition until the roll completes.

Web-before-API does not apply. No backfill of production tables.

## Done bar

1. Public handles are unchanged. No new slug.
2. No new HTTP route. The entry is the sanitize CLI `transform`.
3. No `packages/api-client` method. API-only is the wrong label; this is ops-only.
4. No product UI.
5. `docs/sanitized-data-operations.md` and ADR 0020, then `pnpm updocs`.
6. The run's existing `run.final` line and teardown result stay the audit record. Swap progress uses `logPhase` / `recordTable` and lands in `phase_timings`. New logs carry table, index, rows, and ms. Errors go through `logSafeError`. No new audit line type. No PHI in `details`.
7. The tests in the table above. QVR-258-AC10 is the denial case for a remap that assumed `org` still moves. QVR-258-AC3 is the denial case for a shadow table reaching the pack.

## Out of scope

`audit_log` as a rebuild. The `ehr_record_id` fold and the rare-value fold are not separate acceptance criteria; they ride along only because the projection already joins the fake map and the value map. Person-linked ids stay remapped. Option B is not the visit path and is not the sole leftover path. AWS clone experiments, production-data experiments, and instance-size trials are out. QVR-99 (Archimedes calculator smoke flake) is not edited.
