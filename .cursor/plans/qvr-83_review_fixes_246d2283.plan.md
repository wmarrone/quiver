---
name: QVR-83 review fixes
overview: Fix the Phase D bugs and test gaps, finish the R21 waiver on the card first, make Linear the authoritative home for QVR-83 (including a real AC audit table), delete the two local Cursor plans, and do the query-layer polish last.
todos:
  - id: s0-baseline
    content: Baseline run on the staged tree (typecheck, lint, unit, definitions, integration on CI MySQL, web) and confirm integration actually executes; record what is red before any change
    status: completed
  - id: s1-r37
    content: Post the R37 waiver and Blackhat comment on QVR-83 (Mark's OAuth, no status move)
    status: completed
  - id: m1-invocation
    content: Strict argument tokenizer for precompute run.ts plus table-driven tests (env ignored)
    status: pending
  - id: m1-interrupt-origin
    content: Preserve origin on interrupted visit-date re-queue; COALESCE origin in upsert; test the follow-on is still enqueued
    status: pending
  - id: m1-acting-as-migration
    content: "Migration 1745645100120: nullable acting_as_user_id on scheduled_work_item; save handler passes the impersonated-by user; up/down/up test"
    status: pending
  - id: m1-worker-recheck
    content: Worker re-checks per origin, acting-as on both audit entries, failed completion on a failed check and on interrupt, denial tests, assistant bearer 403 on operator dry run and apply (F7)
    status: pending
  - id: m1-receipt-binding
    content: Bind the operator receipt to the user who created it; consume only by that user
    status: pending
  - id: m1-starter-dryrun-dead
    content: Best-effort ECS task id in audit start; CLI dry run prints the plan; remove dead trailing-months getter; document snapshot-on-deploy
    status: pending
  - id: m2-integration-tests
    content: "Integration tests: stamp, migration up/down/up, AC23a-d, AC25 read, body-version 400, call-site scan, CODEOWNERS, web two-step test"
    status: pending
  - id: m3-hash
    content: Computation fingerprint, hashes:write script, flagged map and scope-test hashes in the baseline JSON (not the entry schema), fix misnamed test
    status: pending
  - id: m4-ac-audit
    content: Write the AC1-AC28 audit table (met, partly met, not built, evidence) and the QVR-84 gap list, for the Linear document
    status: pending
  - id: m5-docs
    content: Update ops and architecture docs, run pnpm updocs
    status: pending
  - id: m6-linear-doc
    content: Create the Linear build-record document (drift register, rename mapping, schema as built, as-built notes, AC audit table, gap list); draft session comment and QVR-80 note for OK
    status: pending
  - id: m7-plan-cleanup
    content: Make waiver consistent in approved plan, add authoritative-card note, then delete build and leftovers plans after the Linear doc reads back
    status: pending
  - id: p1-query-layer
    content: "Polish, last and droppable: Q2 scope parity test, real firstQualifyingTest builder and delete re-exports, drop pass-through wrappers, inline draft status, real boundary scan, widen literal scan"
    status: pending
  - id: v-verify
    content: Typecheck, lint, unit, definitions, integration on CI MySQL, web tests; compare to the baseline
    status: pending
isProject: false
---

# QVR-83 review fixes

Attended session. Changes stay in the working tree on `feature/definition-registry-kpi-cleanup-2026-10`. No commits unless you ask. No gate moves. Verification uses typecheck, lint, unit, definitions package, and integration on CI MySQL (`QUIVER_INTEGRATION_DB=1`; a skipped run does not count).

Decisions already made:
- Blackhat gets a comment on the QVR-83 card (no separate notice). Blackhat reviews the whole PR after QVR-109 is coded.
- Delete the two local Cursor plans (`qvr-83_definitions_build_4fcb795d.plan.md` and `qvr-83_leftovers_34c6ef83.plan.md`). Keep [qvr-83-definition-registry.md](.cursor/plans/qvr-83-definition-registry.md) as the PR 41 artifact (slices, writer and origin tables). Linear is authoritative for rulings and ACs.
- Content not on the card moves to a Linear document attached to QVR-83. No docs or architecture page needs it: the drift register and rule-id rename mapping are delivery history, not behavior.
- Acting-as: build it. A new nullable column and migration, carried from the session (answered).
- The flagged-entry list and scope-test mapping live in the baseline JSON and checker config, not in the entry schema, so the API, MCP and `/definitions` shapes and their pinned key lists do not change (answered).

Work is split into **must-fix** (steps 0 to 7) and **polish** (step 8, done last and droppable if it gets noisy on a branch Blackhat will review whole).

```mermaid
flowchart LR
  s0[0 Baseline run] --> s1[1 Post R37]
  s1 --> s2[2 Phase D bugs]
  s2 --> s3[3 Tests that can fail]
  s3 --> s4[4 Hash check]
  s4 --> s5[5 AC audit and docs]
  s5 --> s6[6 Linear document]
  s6 --> s7[7 Plan file cleanup]
  s7 --> s8[8 Query layer polish]
  s8 --> s9[9 Verify against baseline]
```

## 0. Baseline run

Run typecheck, lint, unit, definitions tests, web tests, and the integration suite on the staged tree before any edit. Confirm the integration run actually executes (MySQL reachable, tests not skipped). Record what is already red, so a later failure is attributable. If integration cannot run here, say so and stop for your call.

## 1. Post R37 first

It is independent of the code, and the card currently contradicts the plan. Post on QVR-83 through your Linear OAuth, no status move:

"R37. R21 base-branch read waived for this branch (Mark, Oct 26). The base-branch read of the definition hash file and its fail-closed test stay on QVR-80. Slice 7 and Phase D on this branch no longer wait for it. Reason: this is the first pass at the corrected definitions, and Mark and the SMEs are reviewing every definition; several entries are provisional pending SME review. Control until R21 ships: Mark's code-owner review of the definitions package, SME review of the provisional entries, and the same-PR hash check. That check catches a forgotten regeneration, not a change that regenerates the file. This supersedes the last bullet of R36 (BH-83P-1 home) and the QVR-80 wait in Mark's Oct 22 comment. Blackhat: this loosens BH-83P-1 for this branch only. You review the whole pull request before merge, after QVR-109 is coded. Later PRs that touch the definitions package rely on the same-PR check until QVR-80 ships the read. Merge order is unchanged: QVR-83, QVR-84 and QVR-98 together, and QVR-98 not ahead of QVR-84."

I do not edit the card description or anyone's comment. R37 supersedes the old sentence, as earlier rulings did. The follow-up note for QVR-80 (wire the base-branch read once R21 ships) is drafted and shown to you, not posted.

## 2. Phase D bugs

- **Strict argument parsing** in [precomputeInvocation.ts](apps/api/src/jobs/precompute/precomputeInvocation.ts). One tokenizer replaces the filter-and-includes logic. Allowed tokens: `--dry-run`, `--recompute-visit-dates` (no `=value`), `--org <v>` or `--org=<v>`, `--trailing-months <n>` or `=<n>`. Anything else fails closed: positionals, single-dash tokens, `--dry-run=1`, repeated flags, a flag that swallows another flag as its value. Manual means "argv is not empty"; empty argv is the only nightly path. Table-driven test over each of those cases, plus env vars set to prove they are ignored.
- **Interrupted visit-date rows keep their origin.** In `interruptRows` ([scheduledWorkQueue.ts](apps/api/src/services/workQueue/scheduledWorkQueue.ts)) pass `precomputeOrigin: row.origin` (validated) on the re-queue. In the upsert, `origin = COALESCE(origin, VALUES(origin))` so origin and user stay a consistent pair. Test: an interrupted `timezone-save` row, re-claimed and completed, still enqueues the follow-on precompute.
- **Acting-as column.** New migration `1745645100120-ScheduledWorkActingAs.ts`: nullable `acting_as_user_id INT` on `scheduled_work_item`, no backfill, `down` drops it, registered in `apps/api/src/db/data-source.ts`. The time-zone save handler passes `principal.actingAsUserId` from the session (never from a body) into `enqueueLocationTimeZoneChange`, which writes it on the visit-date row and copies it to the follow-on. Entity, claimed-item type and queue select gain the field. Up, down, up integration test.
- **Worker re-checks** (approved plan origin table and AC23 R36 row), in a new helper called first in `runVcpPrecompute` ([scheduledWorkHandlers.ts](apps/api/src/services/workQueue/scheduledWorkHandlers.ts)):
  - `operator` and `operator-follow-on`: requester is still an active operator, and the row was not made while impersonating.
  - `timezone-save`: requester is still a member with full nonclinical access, reusing the check the recompute route uses in `rptController` (not re-derived), and the run org equals the saved org.
  - A failed re-check writes no rows and records a failed completion entry. Acting-as from the new column goes on both audit entries.
  - Interrupt of `vcp.precompute` records a failed completion entry instead of only `console.log`.
  - One denial test per origin (removed user, non-admin, impersonated, wrong org). Check that an assistant bearer gets 403 on the operator dry run and on apply (approved plan F7); add the test if missing.
- **Receipt binding.** `consumeCohortReceipt` for the operator channel requires the same `requested_by_user_id` as the creator. Denial test: a second operator cannot use the first's receipt.
- **R35(c) starter id.** Read the ECS task id from the container metadata endpoint, best effort: a failed lookup records null and never fails or delays the job, and nothing read from it changes scope or version. Add the key to the allowed paired keys in [cohortRecomputeAudit.ts](apps/api/src/services/rpt/cohortRecomputeAudit.ts). AWS ids stay in the audit row only.
- **CLI dry run prints the plan again.** `--dry-run --org` runs the existing planned-count pass (`precomputeAllOrgs` with `dryRun: true`), prints it, then mints the receipt. The operator dry run stays receipt-only. Previewing counts there adds a response field and is your call; the card comment says so.
- Delete dead `getVcpPlannerPrecomputeTrailingMonths` in [env.ts](apps/api/src/config/env.ts) and any docs or Terraform mention of its env var.
- **Snapshots on deploy.** Keep the strict `definition_version` match: snapshots computed under the pre-fix rules should miss. Record in the operations doc and the card document: after deploy every org reads live until its next precompute (nightly at 2 AM Central, or a manual run).

## 3. Tests that fail without the feature (R10, done bar 7)

New integration tests on CI MySQL under `tests/integration/rpt/`, using a partial mock of `@quiver/definitions` to run the deployed constant at 2 over rows stored at 1:
- `materializeOrgMonth` stamps `definition_version` on member and materialized rows (fails if the stamp lines are removed).
- AC22 migration up, down, up with seeded `patient_id` unchanged, for both `1745645100118` and `1745645100120` (follow the existing migration test pattern). Replace the source-grep test and drop the column check from `revenueParity.test.ts`.
- AC23d: the no-argument nightly path over two orgs rewrites trailing months, rows and snapshots carry 2, each org has its own intent and completion entries with old 1 and new 2 and `snapshotRows`.
- AC23a/b/c per writer with a denial case where the plan table lists one; a same-version org-admin run needs only the lock and the intent entry.
- AC25: a read with stored version 1 and deployed 2 returns the stored figure and writes nothing. Replace `cohortReadPathVersion.test.ts`.
- Controller: a `definitionVersion` key in the recompute body is 400 and `startCohortRecompute` is not called. Delete the `not.toBe(999)` line.
- Call-site scan covers `enqueueVcpPrecompute(` callers (exactly the three origins), raw `INSERT INTO scheduled_work_item`, and a payload `origin` key. Fix its title.
- Web: component test for the two-step "Record dry run" then "Apply planner snapshot" in `apps/web/src/routes/admin/background-work`.
- CODEOWNERS test (AC22): last-match-wins resolves `packages/definitions/src/version.ts` to exactly `@mark-arrowaud`. None exists today.

## 4. Hash check (AC20, AC22)

In [packages/definitions](packages/definitions/src): replace whole-file hashing with a computation fingerprint: the strings the SQL helpers produce at fixed aliases, the rule constants, and for each catalog entry only the computation fields (`kind`, `unit`, `axis`, `inputs`, `bucketDate`, `completionClock`, `grain`). Exclude `label`, `plainLanguage`, `reviewStatus`, `effectiveDate`, `fields`, `dependents`, `version`. A wording change then needs no bump and no recompute, and a test proves it. One `hashes:write` script generates the baseline; the test imports the same fingerprint function.

Flagged half of AC20: the R19 flagged ids and the path of each one's scope test live in `definition-hashes.json` (or the checker's config), not on the entry type. The checker fails when a flagged fingerprint changes and its scope-test file hash does not. No change to entry shape, the definitions API, the MCP tools, or the web screen. Fix the misnamed test. Synthetic-diff tests exercise the checker.

## 5. AC audit and docs

- Walk AC1 to AC28 (including AC23a to d) against the branch and write the table: criterion, status (met, partly met, not built, blocked), evidence, gap. Check each test would fail if the requirement were removed. Add the QVR-84 gap list the D0 preflight was supposed to produce. Both go into the Linear document. Anything the audit finds that adds a route, guard, type or migration beyond this plan is reported to you before I build it.
- Update [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md) (strict arguments, CLI dry run output, snapshot-on-deploy, task id, acting-as), [docs/financial-month-to-date-architecture.md](docs/financial-month-to-date-architecture.md) and [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) (what lives where after step 8), then run `pnpm updocs`.

## 6. Linear document

Create one document attached to QVR-83 ("QVR-83 build record"): drift register, rule-id rename mapping, entry schema as built, Phase A to C as-built notes (from the build plan), the AC audit table, the QVR-84 gap list, and the snapshot-on-deploy note. Scan for URLs, hostnames, ARNs and ids before saving; nothing patient-level goes there. Then draft the session-end comment (decisions, what changed, next steps) and the QVR-80 note, and show both to you before posting.

## 7. Plan file cleanup

- In [qvr-83-definition-registry.md](.cursor/plans/qvr-83-definition-registry.md): make the waiver consistent at lines 22, 26, 45, 59, 150, 253, 344, 346, 442 and 444 (each points at R37). Add a top line saying the card is authoritative for rulings and ACs and this file holds slices and tables.
- Delete the build plan and the leftovers plan last, only after the Linear document is saved and read back to me. Nothing else in the repo references them.

## 8. Query-layer polish (last, droppable)

- **Q2 test.** Rename to an invoice-scope parity test. Add a canceled and a deactivated invoice row. Assert both builders drop the same rows, not that revenue equals Invoiced. Fix the `invoicedByLocationDay` docstring and note that QVR-109 changes the planner revenue basis, so only scope is compared.
- **Q5 made honest.** Move `firstQualifyingTestRankSql` into [metrics/firstQualifyingTest.ts](apps/api/src/services/metrics/firstQualifyingTest.ts) as real code, with `vcpHearingTestEvents.ts` importing it. Delete the two pure re-export files (`haidSaleWithinWindow.ts`, `testingAppointmentWhere.ts`) and the `as` import renames; callers import from `@quiver/definitions`. Revert the one-hop `carries` change in `catalog.test.ts`. Fix the doc sentence that calls them shared builders.
- **Q1 and Q6.** Drop the pass-through `countableInvoiceWhere` and `activeLineWhere`. Replace the `:draftStatus` binding hidden in `draftInvoiceWhere` with an inline constant, and update the callers and `financialCivilDateWindows.test.ts`.
- **Q7.** Replace `metricsBoundary.test.ts` with a scan that fails on bypass: files under `services/financial` and `services/vcp` outside a pinned allow-list may not name `cdr_invoice`, `cdr_payment`, `cdr_adjustment` or the excluded-status literals, and a new file fails until reviewed. Widen the literal-scan regex to the draft and collected-scan shapes. Remove the unused `sources()` helper.

Every step here is behavior-preserving. Any parity failure is stop-and-report.

## 9. Verification

Repeat the baseline run and compare:
- `pnpm --filter @quiver/api typecheck`, lint, full unit suite.
- `pnpm --filter @quiver/definitions test` including literal scan, docs drift, hash and CODEOWNERS tests.
- Integration with `QUIVER_INTEGRATION_DB=1`: new rpt tests, both migration tests, `planner-civil-date`, `cohort-recompute-*`, forecast and opportunity-visit, invoice-scope parity.
- Web tests for the background-work route.
- Done bar: API-only except the existing background-work screen and the api-client dry-run type; `req.audit.log` and the QVR-84 audit pair stay as shaped, with no PHI in `details`.

## Risks

- The acting-as migration is a second migration on top of 1745645100118 and 1745645100119. It is nullable and reversible, so it needs no data move.
- Snapshot-on-deploy: until each org's next precompute, snapshot reads fall back to live queries. This is intended, and it is documented.
- With R21 waived, a change that regenerates the hash file without a version bump is caught only by review until QVR-80 ships the read.

## Out of scope

QVR-109 delivery rule and returns, the operator dry-run preview, the QVR-80 base-branch read, and any card or gate status change.
