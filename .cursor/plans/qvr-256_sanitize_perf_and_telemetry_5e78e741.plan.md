---
name: QVR-256 sanitize perf and telemetry
overview: Make the sanitize run observable first (typed phase and page telemetry, per-phase timings on the run record, operator status and stop), then cut the Nov 23 runtime (batched and paged writers, work moved to set-based SQL, one remap pass per table, gated parallel workers) without changing any sanitized output byte. Incorporates Mark's rulings and the Radar, Bob and Blackhat reviews on QVR-256. Written so a less experienced implementer can follow it slice by slice.
todos:
  - id: golden-harness
    content: "Slice 0: golden seed and fixtures captured on unchanged master behavior, injectable page sizes, recording SqlConn, teardown ok assertion in abort test"
    status: completed
  - id: telemetry-emitter
    content: "Slice 1: typed progress emitter as a validating front end over logPhase, timed() phase wrapper, RunProgress in run state, heartbeat fields, migrate raw logInfo outliers"
    status: completed
  - id: run-record-timings
    content: "Slice 2: phase_totals, clone_ready_at and clone_ready_to_final_ms on run.final; per-table phase_timings in manifest; size test"
    status: completed
  - id: paging-batching
    content: "Slice 3: inTransaction, forEachPage with row-count check, JSON batch writer; batch and page EVERY code-side writer including slug owner, polymorphic and composites; skip no-op JSON writes"
    status: completed
  - id: sql-moves
    content: "Slice 4: replace batched code with set-based SQL, one item at a time, each with a TypeScript oracle test and the golden test"
    status: completed
  - id: remap-one-pass
    content: "Slice 5: apply remap one UPDATE and one dangling count per table for non-unique foreign-key columns"
    status: completed
  - id: status-stop
    content: "Slice 6: sanitize status and stop commands, stop audit stream, operator IAM statements in iam_operator.tf, Terraform content tests, policy simulator cases"
    status: completed
  - id: parallel-passes
    content: "Slice 7: P6 parallel workers (assign, apply remap, JSON path writes; column writes stay serial) with BH256R2-1, BH256R2-2 and BH256P-1 guardrails. Mark cleared this section on Blackhat's behalf"
    status: completed
  - id: docs-helper
    content: "Slice 8: runbook Watching a run, start variable table, status and stop docs, sanitize-env helper script, ADR 0019 amendment, first-run record timings, pnpm updocs"
    status: completed
  - id: human-steps
    content: "Human steps: apply slice 6 Terraform before the next v tag; on the first status, check that resource-level DescribeTasks and task log decryption work, and run the policy simulator; run the production re-run and record per-phase timings in the first-run record; run the 8.4 and 8.0 round trip. EXPLAIN plans on the card: skipped, Mark does not need them"
    status: pending
isProject: false
---

# QVR-256: Sanitization performance and telemetry improvements

This file is the build plan. The card is **Planning the Build**. The spec is the card description (no `docs/research/QVR-256.md` exists, so the card is the brief). Base: master `4fba0ff7`, branch `feat/QVR-256-sanitize-performance-telemetry`, nothing ahead of master when this was written. Line numbers are for that base. Re-check them on the working tree before editing.

Delivery: this file goes up first as its own pull request titled `... (plan only)`. Mark merging it is the approval. The code goes in a second pull request titled `... (implementation)`, one commit per slice. Only Mark merges. This change is infra and ops only (`infra/ops/sanitize`, `infra/envs/sanitize`, docs). The API types, route, client and UI items of the done bar do not apply, and the implementation PR says so. No PHI, hostnames, account ids or ARNs belong in this file, in code comments, in tests, or on the card.

## Read this first (rules for whoever builds this)

**Setup and commands.** Run from the repo root.
- `pnpm --filter @quiver/sanitize typecheck`, `lint`, `test` (unit, 90% lines and branches required per file), `build`.
- Integration tests need a throwaway local MySQL 8.0, never `quiver` or `quiver_dev`. The CI job `sanitize-integration` in `.github/workflows/ci-pr.yml` (lines 542-662) shows the exact service, database name and environment variables to copy. Run one file as `pnpm --filter @quiver/sanitize test:integration <file name>` with **no `--`** before the name (after `--` it runs the whole suite). Real-schema tests also need `SANITIZE_REAL_SCHEMA=1` and a database migrated with `pnpm --filter @quiver/api migration:run`.
- After editing `docs/sanitized-data-operations.md`, run `pnpm updocs`. A test fails if the in-app copy differs.

**Conventions.** TypeScript strict, no `any` (R2.3). Imports end in `.js`. No `console.*`; use `logInfo` and `logSafeError` from `src/log.ts` (R7.1). No `process.env` in new library code; only `cli.ts` reads the environment. Table and column names in SQL go through `quoteIdent` or `assertIdent`. A new file needs a unit test in the same slice, because coverage is checked per file.

**Hard rules.**
1. **The pepper never goes into SQL text, an environment variable, or argv.** Pepper-derived values are computed in Node, inserted into a `_sanitize_` helper table, then joined.
2. **No catch, skip or continue inside a page loop.** An error must reach `runPipeline` and fail the run. The only allowed retry is bounded, for fixed transient driver codes, and safe to repeat.
3. **Never nest transactions.** `START TRANSACTION` inside an open transaction silently commits it, and any DDL (`CREATE TABLE`, `ALTER TABLE`, `DROP TRIGGER`) commits too. Create helper tables before you open a page transaction. Do not call `inTransaction` inside `applyRemap` or `assignSurrogates`, which already manage their own transactions.
4. **Page on `id` only**, ordered by `id`, never on a column the phase writes.
5. **No PHI in any log line, test fixture or comment.** Progress lines carry phase names, schema names and numbers only. Test data is invented.
6. **Do not change what the sanitizer produces.** The golden test (slice 0) must stay green after every commit. A red golden test is never fixed by editing the fixture. Find the behavior change.
7. **Do not cut a release, build or push the image, or run anything against production.** Production runs are a human step.

**Stop and ask Mark (post on the card) if** the golden test cannot be made byte-identical for a change; a SQL move cannot match its TypeScript oracle on the listed edge cases; an IAM statement would need `Resource "*"` or a key grant; a dump is not byte-stable between two runs; or a slice needs a change to the classification map or the signed determination. Do not work around any of these.

**Terms.** *Page*: up to `pageSize` rows read by `id`. *Set-based*: one SQL statement for many rows. *Oracle*: the existing TypeScript function whose output the SQL version must match exactly. *Golden test*: sanitize a fixed synthetic database with a fixed pepper and compare to a committed artifact. *Fail closed*: any doubt stops the whole run.

## What the review settled

- **Mark, Q1.** Target: under one hour from clone ready to `run.final`. Clone creation, password rotation and connect are not counted. **Plan R1 (Mark, 24 Nov): the one-hour figure is an aspiration, not a requirement.** We will not know how close we got until the changes are in and a re-run is measured. The telemetry (T1, T4) exists so the next round of bottlenecks is found from timings, not guessed. No slice is held to a pass or fail on the hour.
- **Mark, Q2 and the cadence ruling.** A progress line at every page while a phase pages. No fixed-timer floor. A phase inside one long statement may be quiet for a minute or three.
- **Mark, Q3 and Q4.** P6 (parallel passes) and P3 items 5 to 7 are in this card. "Do most of it." This plan names what it leaves out and why.
- **Mark, Q2b (relayed).** T3 alarms are out. This card adds no alarms and no metric filters.
- **Bob.** T1 extends `logPhase` and the `lease renewed` heartbeat. QVR-147 lease and blank-and-count rules stay. The golden test has a named entry and artifact. This plan names the clock start mark.
- **Blackhat.** BH256R-1 to 5 are folded into the slices. BH256R2-1 and BH256R2-2 (P6 guardrails, quarantine ledger) are in slice 7, which must be cleared by Blackhat before it is built.

### Plan review R1 (Radar, Bob, Blackhat, Mark) and where each point landed

- **RD256P-1 and Bob finding 1 (P3 item 7 deferral).** Mark's ruling, confirmed in session: the one hour is an aspirational target that cannot be locked in yet, so it is not a requirement and the deferral stands (Radar's option b). The plan now says plainly that **the first re-run may miss one hour**, because one assign table took about 1h 51m on Nov 23 and slice 7 cannot split a single table. Item 7 is built on this card right after the re-run if the timings call for it. See slice 5.
- **RD256P-2, Bob question and BH256P-2 (clock start).** Mark's ruling: **`clone_ready_at` after the identity probe is the start point** ("ready is the better start point"). No `clone_created_at`. Hardening from BH256P-2 is in the clock section and slice 2.
- **RD256P-3.** Slice 3 now states that nothing gets sampled or scoped down.
- **RD256P-4.** The build order note below explains the departure from the card's order.
- **Bob finding 2.** Slice 1 now says `emitProgress` is a validating front end over `logPhase`, which stays the one writer of phase lines.
- **Bob finding 3.** Slice 1 tests no longer promise per-page lines before `forEachPage` exists. Slice 3 proves them.
- **BH256P-1.** Slice 7 rewritten: column writes stay serial, and every other eligible phase gets same-worker and after-workers rules plus a cross-worker reference test.
- **BH256P-3.** Slice 4 item 3 uses a non-padding collation.

**Plan review R2 (cleared at `bd911653`: Bob OK, Radar approved, Blackhat OK with one Low fold-in).**
- **BH256P2-1.** The slice 7 cross-worker test also fails on a read of another worker's table, not only a write. Folded into slice 7. Slice 7 starts only after slices 1 to 5 have landed.
- Bob's note that "Base: master `4fba0ff7`" is stale after master moved to `75ab0ac1` is covered by the existing instruction to re-check line numbers on the working tree before editing.

## The one-hour clock

- **Start mark: `clone_ready_at`**, stamped in `runPipeline.ts` `executeRun` right after `identityProbe` passes (line 231). Mark confirmed this. Work before it (describe and gate, password rotation, connect, the probe) is outside the clock.
- **Stop mark:** the `run.final` write. `run.final` carries `clone_ready_at` and `clone_ready_to_final_ms`, and they are read against the goal.
- **Preflight is inside the clock.** On Nov 23 the probe passed about nine minutes in and the first write came at about 15.5 minutes, so about six minutes of preflight and bad-value scan fall between the two marks. That is stricter than the card's parenthetical and was accepted. `run.final` also records `writes_start_at` (the watermark creation, `runWrites.ts:70`) so both numbers are visible.
- **How the marks are set (BH256P-2).** `clone_ready_at` and `writes_start_at` are set only in code, from the run's own clock. Never from an environment variable, task override or CLI flag. Each is `null` on a run that ends before its moment is reached. A test covers a probe failure: `run.final` is written, `clone_ready_at` and `writes_start_at` are null, and `clone_ready_to_final_ms` is null.
- `phase_totals` use wall-clock time per phase, not a sum of per-table times, so parallel workers (slice 7) do not inflate them.

## Findings that shape the plan

- **The target needs more than the card's P1 to P5.** Nov 23 timings: assign surrogates about 2h 18m, apply remap about 3h 06m, slug remap 4h 54m and unfinished. Assign and apply remap are already set-based SQL, so batching writers does not touch them. In apply remap one source-capture table took about 2h 22m across four whole-table `UPDATE ... JOIN` passes (one per foreign-key column, `applyRemap.ts` `directUpdate`, 57-71) plus one dangling-count scan per column. **This plan adds slice 5: one pass per table.** It is SQL only, covered by the golden test, and it goes straight at the largest measured cost, so it serves Mark's one-hour goal.
- **Slug owner remap is the stall.** `slugRemap.remapOwner` does one autocommit `UPDATE` per row (`updateSlug`, 181-192). Evidence: commit throughput equal to DML throughput at about 180/s, commit latency 4 to 5 ms.
- **Whole-table reads into Node memory** (8 GB task): `jsonPathRemap.rewriteTable` (156-159), `composites.rewriteColumn` (197-200), `polymorphic.remapHostColumn` (232-235) and the audit `resource_id` path (360-364).
- **Silent phases.** `slug remap`, `json path remap`, `polymorphic remap`, `composite remap`, `json path writes`, `secrets null` and `delete rows` log one static string and no timing. `applyColumnWrites` logs three aggregate millisecond values.
- **The abort path is good.** SIGTERM gave outcome `aborted`, teardown `ok`, and a deleted clone in under a minute. `runPipelineAudit.test.ts:67-85` does not assert `teardown: 'ok'`. Slice 0 adds that.
- **Existing seams to reuse, not duplicate.** `measure/visibility.ts` (`logPhase`, key set pinned by `visibility.test.ts:7-15`), `isolate/leaseRenewal.ts:29`, `sql/batchUpdate.ts` (`updateColumnPage`, `WRITE_PAGE = 500`), `orphanPolicy.ts` and `slugRemap.remapCopy` (set-based precedents), `sanitizeConnection.realSchema.integration.test.ts:440` (determinism test), `applyColumnWrites.integration.test.ts` (50,000-row precedent that counts `UPDATE`s), `pipelineFixture.ts`. Existing `assign`, `remap` and `statement` log lines stay exactly as they are (`applyRemap.test.ts:169` pins them).

## Build order

One implementation PR, one commit per slice, each commit green on `typecheck`, `lint`, `test` and the affected integration tests. Slice 0 comes first because the golden artifact must describe unchanged behavior.

**Why this order differs from the card's** (P3 items, then P6 after P1 and T4, then T2, with T5 early). Telemetry (slices 1 and 2) comes first so every later slice is measurable. Slice 7 (P6) is gated on Blackhat's OK and on slices 1 to 5, so it cannot be early. Slice 6 (T2) has a Terraform human step that must be applied before the release tag, so it is built before the docs. Slice 8 (T5 docs) comes last because it documents the final commands and variables. Slice 5 is an addition (see Findings).

### Slice 0. Golden harness and test helpers (no behavior change)

- **0a. Golden seed and test, no source changes.** New `ci/goldenSeed.ts` on the real migrated schema, richer than `resetAndSeed` (`ci/realSchemaSeed.ts`). Every writer this card touches gets rows: a slug owner in a unique index with a forced collision; copy slug columns including a dangling value; polymorphic host and audit `resource_id` (keep, zero, clear, lookup, map, orphan); each composite format; JSON path columns with arrays and an unmapped key to drop; numeric objects; an unreadable datetime (insert with `sql_mode` relaxed in the test session); rare and common min-count values; DOB and ZIP3 edge cases (NULL, zero date, over 90, short, nine-digit and hyphenated ZIP, non-US country); a table with two foreign keys to the same domain and one to a different domain, a NULL foreign key, a sentinel value, and a foreign key inside a unique index.
- **Golden artifact** (`src/testSetup/golden/qvr256.golden.json`, tiny): fingerprint of the sanitized tables, SHA-256 of the uncompressed dump, and `run.final.json_key_drops`. Not timings, not the manifest. **Before committing, run the pipeline twice with the same pepper and confirm the dump hash is identical.** If it is not byte-stable, stop and ask (fall back to a per-table row fingerprint only). The test extends the existing determinism test, a different pepper must give a different fingerprint, and it runs in the `sanitize-integration` job. A refresh switch exists for local use and is refused when `CI` is set.
- **0b. Injectable page sizes (pure refactor).** `slugRemap` `BATCH`, `applyJsonWrites` `PAGE`, `applyColumnWrites` `PAGE`, and `assignSurrogates` `BATCH` become options with today's defaults. The 0a golden must still pass unchanged. Then capture a second golden at small page sizes (2 to 3 rows) so tests cross page boundaries. Keep page boundaries and row order identical in every later slice, because slug collision handling depends on page order.
- **`src/testSetup/recordingConn.ts`**: a `SqlConn` wrapper recording every statement and every `START TRANSACTION`, `COMMIT` and `ROLLBACK`. This is what "at most one statement per 500 ids and one transaction per page" is asserted with.
- **SIGTERM.** Add `teardown: 'ok'` to the abort assertion in `runPipelineAudit.test.ts`.
- *Done when:* both goldens pass on code with no behavior change, and the recording connection has its own unit test.

### Slice 1. T1 telemetry: one typed emitter (BH256R-3, Bob 4)

New `src/measure/progress.ts`. Shape (adjust names only if a test forces it):
```ts
export const PHASES = ['clone','rotate_password','connect','probe','schema','preflight','coverage',
  'json_walk','scan','delete_rows','assign','remap','slug_remap','json_path_remap','polymorphic',
  'composite','column_writes','json_writes','secrets_null','smoke','pack'] as const
export type Phase = (typeof PHASES)[number]
export type ProgressEvent = 'phase.start' | 'phase.end' | 'phase.progress'
export interface ProgressFields {
  phase: Phase; table?: string; column?: string
  rows_done?: number; rows_total?: number; rows_per_s?: number
  ms?: number; rows?: number; worker?: number   // ms and rows reuse the existing logPhase key names
}
export function emitProgress(event: ProgressEvent, fields: ProgressFields): void // never throws
```
- **One logger, not two (Bob finding 2).** `emitProgress` is a validating front end. It checks its inputs and then calls `logPhase` in `measure/visibility.ts`, which remains the only function that writes a phase line. Extend `PhaseFields` and `PHASE_KEYS` there with the new optional keys (`event`, `rows_done`, `rows_total`, `rows_per_s`, `worker`) and make `ms` optional so start and progress lines need no duration. The existing `logPhase` calls for `assign`, `remap` and `statement` keep their current output. `visibility.test.ts:7-15` is updated for the additive keys and still pins the full key set, so the two paths cannot drift. Do not add a second `logInfo` call site for phase lines.
- It accepts only a phase from the closed list, finite numbers, and table and column names matching the schema-name pattern. Export the `IDENTIFIER` pattern from `pin/imageSchema.ts:15` into `ident.ts` and reuse it. Anything invalid is dropped, never logged. A JSON phase line carries only a map-defined path or ancestor plus `<other>`, never a document key (QVR-255 rule). Errors keep going through `logSafeError`.
- **Wrapper.** `timed(phase, fn)` emits start and end with `ms` and `rows`. Use it for the ten awaited calls in `runWrites.ts` `runEdits` (31-56), the steps in `sanitizeConnection.ts` (preflight, coverage, scan, smoke, pack) and the `executeRun` steps (clone, rotate, connect, probe).
- **Progress at every page.** `forEachPage` (slice 3) calls `emitProgress('phase.progress', ...)` after each page commit. Set-based statements are not paged; they emit start and end only, which Mark's cadence ruling allows. `rows_total` comes from an exact `COUNT(*)` with the same `WHERE` as the page query, taken at phase start (also used for the row-count check in slice 3).
- **Run-state accumulator.** Create a `RunProgress` object in `runPipeline` state and pass it into `SanitizeOpts`, so failed and aborted runs can read it (the existing `result` chain is only filled when a phase returns).
- **Heartbeat.** `leaseRenewal.ts` takes an optional progress source and adds the same fields to `lease renewed`. `runId`, `cloneId` and `until` stay. The line is only written after the tag call resolves, so a hung tag call suppresses it. The task log's page lines are the liveness source and the doc says so.
- **Migrate outliers.** `cloneCluster.ts:215` and `sanitizeConnection.ts:294` put `phase` in a raw `logInfo`. Move them to the emitter.
- **Tests.** A test drives each listed phase and checks for start and end with duration and rows. The emitter test calls the function directly and goes red if a field carries a value or a row id, or if a JSON phase line carries a raw key. **The "line per page" test is not in this slice**, because `forEachPage` does not exist yet. It is written in slice 3 against `forEachPage` and the recording connection. `visibility.test.ts` keeps its pinned key set for `logPhase` (now including the additive keys). `leaseConfig.test.ts` and `leaseError` stay green (QVR-147 bounds unchanged).
- *Done when:* every phase in `runEdits` emits start and end in a pipeline test.

### Slice 2. T4 timings on the run record (BH256R-4)

- `RunFinalInput` and `buildRunFinal` (`auditRecord.ts:252-276`) gain `phase_totals` (phase to `{ms, rows}`, closed key set, wall-clock per phase), `clone_ready_at`, `clone_ready_to_final_ms` and `writes_start_at`. Nothing is removed from `run.final`: keep map version, map SHA-256, census hash, image digest, pack hash, outcome and start and end times. Written on success, failed and aborted runs, for the phases reached (read from `RunProgress`). `clone_ready_at`, `writes_start_at` and `clone_ready_to_final_ms` are set only in code from the run's clock and are `null` when the run ends before that moment (BH256P-2). Test: a probe failure writes `run.final` with all three null, and a failure after the probe but before the watermark has `writes_start_at` null only.
- Per-table timings go in the pack manifest (`PackManifest`, `packDump.ts:37-51`, `buildManifest` 229-246) as `phase_timings`. The manifest has no strict schema, but the exact-key assertion in `packDump.test.ts:112-125` must be updated. Failed runs have no manifest, so their per-table detail is the task log.
- Size: a test builds the largest plausible record and asserts it stays well inside the 200,000-byte event limit alongside the existing 150,000-byte hash budget (`HASH_BUDGET`, `auditRecord.ts:99`).
- *Done when:* a failed and an aborted pipeline test both show `phase_totals` for the phases reached.

### Slice 3. P1, P2, P5: batch, page and fail closed (BH256R-1)

**Helpers** (new files in `src/sql/`, each with unit tests):
```ts
export function inTransaction<T>(conn: SqlConn, fn: () => Promise<T>): Promise<T> // START TRANSACTION; COMMIT; ROLLBACK on error, rethrow
export function forEachPage(
  conn: SqlConn,
  spec: { phase: Phase; table: string; column?: string; select: string; where?: string; pageSize: number },
  handler: (rows: Record<string, unknown>[]) => Promise<void>,
): Promise<number>
```
`forEachPage` counts rows with `COUNT(*)` and the same `where`, then loops keyset pages by `id`, runs each page's `handler` inside `inTransaction`, emits progress after each commit, and at the end **throws if rows processed differs from the count**. A page error propagates. `updateJsonColumnPage` goes next to `updateColumnPage` and wraps each value as `CAST(? AS JSON)`, bounded by bytes as well as 500 ids (mysql2 `query` inlines values, so large JSON can approach `max_allowed_packet`). Every new write path calls `assertWatermark`.

**Apply to every row-at-a-time site, using the 500-id batched writers** (this is the safe, mechanical step; slice 4 may later replace some with SQL):
- `slugRemap.updateSlug` (181-192) and the `remapCopy` dangling loop (263-269).
- `polymorphic.writeMapped` and `writeOrphans` (183-221). Orphan clears are `UPDATE ... WHERE id IN (...)` in chunks of 500, deletes are `DELETE ... WHERE id IN (...)` in chunks of 500.
- `composites.rewriteColumn` (188-211), `jsonPathRemap.rewriteTable` (146-168).
- `applyJsonWrites.rewriteColumn` (169-215) and `enforceOneNumericObject` (217-260), `dropUnmapped.stripRow` (153-174).
- One transaction per page for the already-batched scrub and guard writers in `applyColumnWrites` (each 500-id statement is currently its own autocommit).
- `applyRewrite` (`auth_domain`, a handful of rows) stays per row, with a comment saying why.

**P2.** Read by keyset page: `jsonPathRemap`, `composites`, `polymorphic.remapHostColumn` and the audit `resource_id` path. The audit `unlisted` permutation needs every id first, so pass 1 reads ids only and computes the permutation, and pass 2 pages the writes.

**P5.** Skip writing JSON that did not change, decided only after the whole document is sanitized. Group path entries per `(table, column)` so a column is rewritten once.

**No new sampling, no smaller scope (RD256P-3).** Batching and paging change how rows are read and written, never which rows. Coverage and the unmapped-path check still cover every row. Smoke keeps its fixed 50-row sample (`sampleLimit: 50`, `sanitizeConnection.ts:180`) and its scope does not change. Any code that skips a row, caps a scan or samples a table is a defect, and the row-count check in `forEachPage` is what catches it.

**Tests.** With the recording connection, per site: at most one statement per 500 ids and one transaction per page; a progress line is emitted per page by `forEachPage` (moved here from slice 1, Bob finding 3); a page error propagates and the pipeline outcome is `failed`; a handler that skips a page makes the row-count check fail; a table larger than one page is read in several pages; unchanged JSON is not written; a column with several path entries is rewritten once. Golden tests stay green.
- *Done when:* no `await conn.query` per row remains in the listed sites except `applyRewrite`, and a grep-style unit test over those files confirms it.

### Slice 4. P3 items 1 to 6: replace batched code with set-based SQL

**Order of work for each item:** (a) write the oracle test and a golden case first; (b) implement the SQL path; (c) run the golden and oracle tests; (d) only then delete the old code path. **If an item cannot be made byte-identical, leave the slice 3 batched path in place, say so in the PR, and stop and ask.** Correctness beats speed.

**Rules for every item.** Pepper-derived values are computed in code and inserted in multi-row batches (5,000) into a `_sanitize_` helper table, inside a transaction, then applied by one `UPDATE ... JOIN`. Helper tables are created before any transaction opens, are excluded from the dump by their `_sanitize_` prefix (`mysqldumpArgs.helperTables`) and are skipped by the coverage gate. The TypeScript function is the oracle, with edge cases for case, trailing spaces, NULL and zero dates. **Trailing spaces (BH256P-3, all items):** MySQL's `utf8mb4_bin` pads and treats `'x'` and `'x '` as equal, while JavaScript does not. Any new `GROUP BY`, `DISTINCT` or join on string values uses a non-padding comparison (`utf8mb4_0900_bin`), and the oracle test includes a trailing-space case. The only exception is the existing slug joins in item 1, which keep today's behavior because the golden test pins it. A pre-check that errors fails the run. An error never means "none found". Quarantine accounting is unchanged.

1. **Slug owner** (`remapOwner`, 212-237). Keep the same pages and order. Per page, compute new slugs with the existing `assignSlugValues` (collision and occupancy handling), insert the `(domain, old_slug, new_slug)` pairs, and after all pages apply one `UPDATE t JOIN _sanitize_slugmap ... SET slug = new_slug` like `remapCopy` (256-262). Dangling fakes in `remapCopy` go into the slug map too and join once. Replace the O(page squared) `rows.filter` in `assignSlugValues` (line 111) with a map grouped by slug. **`COLLATE`:** the current join puts `COLLATE utf8mb4_bin` on both sides, which may stop the primary key serving the join. Record `EXPLAIN` plans on a local synthetic table first (human step below), and change the helper column collation only if the plan shows an index is lost.
2. **Unreadable datetimes** (`blankUnreadableDatetimes`, 404-438). Replace the full scan into Node with one SQL pre-check per table that returns the ids of rows where any datetime column could be flagged (zero or partial-zero date). The SQL predicate must be a **superset** of what `classifyDatetime` flags. Run only those candidate rows through the existing code path so `noteQuarantine` and hashes are identical. Check, on the integration database, how a `0000-01-01` datetime is handled by the JavaScript classifier before fixing the predicate.
3. **Minimum-count guard** (`guardMinCount`, 341-368). `SELECT col, COUNT(*) ... GROUP BY col COLLATE utf8mb4_0900_bin HAVING COUNT(*) < 5` returns the rare values. Code computes their fakes with `replaceRareValue` semantics (NULL skipped, `''` counts as a value). Apply with a join on `col COLLATE utf8mb4_0900_bin`. **Do not use `utf8mb4_bin` here (BH256P-3).** In MySQL 8 it pads trailing spaces, so `'x'` and `'x '` group together and a rare value can be counted as common and left unfaked, while the JavaScript frequency map keeps them apart. `utf8mb4_0900_bin` does not pad. Confirm on the integration database that the join is not slowed. The trailing-space oracle case (`'x'` once, `'x '` once, `''` once) is the test that proves this and must be red under `utf8mb4_bin`. The slug joins in item 1 keep their current collation, which the golden test pins.
4. **DOB and ZIP3** (`generalizeColumn`, 278-315). Unreadable DOBs still go through quarantine first and become NULL. Then shape: `generalizeDob` is first-of-month, and if `TIMESTAMPDIFF(YEAR, first_of_month, asOf) >= 90` the value becomes `MAKEDATE(YEAR(asOf) - 90, 1)`. ZIP3 joins to a helper table loaded from `loadZip3Population`, with `isUsCountry` (NULL country is US), `[0-9]` not `\d`, nine-digit and hyphenated ZIPs reduced to five digits, and the 20,000 floor with fallback `'000'`. JavaScript `trim` and `toLowerCase` are broader than MySQL's, so test non-ASCII input. **Verify the column types first** (`DATE` versus `DATETIME`).
5. **Polymorphic and audit** (`polymorphic.ts`). Host columns: a small `_sanitize_` type-to-domain table (from the codebook) joined to `_sanitize_idmap`. Audit `resource_id`: a rules helper table (type, action, domain, lookup, else) with `COALESCE` over two joins for lookup rules. Keep, zero and clear are set statements. Orphans use the `orphanPolicy` `LEFT JOIN` form, and the existing orphan limits and aborts stay. The `audit_unlisted` permutation stays in code (pepper).
6. **Composites** (`composites.ts`). `scope_key`, `trigger_key` and `run_id` become joins with string functions. `idempotency_key` (parse plus slug hash) stays in code and stays batched. Unknown slugs keep the code hash fallback.

**Left in code on purpose:** JSON path rewrites (nested arrays, path rules and pepper-derived fakes), scrub and fake generation (pepper), `applyRewrite` (tiny table), `idempotency_key`.
- *Done when:* each moved item has an oracle test and a golden case, and the slice 3 batched path for it is removed.

### Slice 5. Apply remap: one pass per table (added by this plan)

In `applyRemap.remapStatements` (113-130), group the **non-unique** foreign-key columns of each table (at most 8 per statement) into one statement. Alias the id map once per column:
```sql
UPDATE t AS c
LEFT JOIN _sanitize_idmap AS ma ON ma.table_name = ? AND ma.old_id = c.a
LEFT JOIN _sanitize_idmap AS mb ON mb.table_name = ? AND mb.old_id = c.b
SET c.a = IF(ma.old_id IS NULL, c.a, ma.new_id),
    c.b = IF(mb.old_id IS NULL, c.b, mb.new_id)
WHERE ma.old_id IS NOT NULL OR mb.old_id IS NOT NULL
```
The `WHERE` keeps the old inner-join behavior (rows with no match are untouched, including NULL and sentinel values). Keep the existing sentinel rule. Today `danglingSelect` (38-52) runs one `LEFT JOIN` to the parent per column (`danglingCount` 132, thrown at 238). It becomes one query per table with a `LEFT JOIN` to each parent that returns a count per column, and the code throws for the first failing column in map order with the **same error text** as today (`dangling foreign key <table>.<column>`, where the label is `${table}.${column}`; `log.ts:74` allowlists that message). Unique-index columns keep the three-step `uniqueShift`. Per-table `COMMIT` and `logPhase` stay. This code is already inside `applyRemap`'s own transaction, so do not add `inTransaction`.
- **Tests:** the golden case with two keys to one domain, one to another, a NULL, a sentinel and a unique-index key; a recording-connection test asserting one write statement per table for non-unique columns; the dangling error text.
- **P3 item 7 (assign surrogates rebuild): left out of this cut, by Mark's ruling.** It replaces two in-place primary-key rewrites with a copy-and-swap, which has real risk (foreign keys, auto-increment, triggers, definers, generated columns). The card's own wording is "measure whether", and Mark ruled that the one-hour figure is a goal, not a requirement.
  - **This plan states plainly that the first re-run may miss one hour.** On Nov 23 assign took about 2h 18m, and one table of about 3M rows took about 1h 51m of that. Slices 3 to 5 do not touch assign's primary-key rewrites, and slice 7 splits work by table, so it cannot shorten one table.
  - **What happens next.** The re-run's per-table timings (slices 1 and 2) decide. If assign is still the largest phase, item 7 is built on this card as a follow-up commit and release, with its own golden case, and a Blackhat review (copy-and-swap would need its own security review). This is not a new card. The decision and the numbers are recorded on the card after the re-run.
  - Blackhat confirmed that leaving the assign path unchanged is safe: FK and unique checks are off only inside `commitPlans`, `assertUniqueIndexes` and `assertNoDuplicateSurrogates` then run, and the settings are restored in `finally`.
- **Clone instance class:** not changed. If the re-run shows the clone is CPU or memory bound, a larger class for the run is a cost decision for Mark (R0), made from the timings.

### Slice 6. T2 operator `status` and `stop` (BH256R-4, BH256R-5)

- **CLI (`cli.ts`).** Add `status --run <id>` and `stop --run <id>`. Update `COMMANDS` (379) and `USAGE`, and generalize the `flag()` error text (it hard-codes "fetch requires"). Reuse `isolate/taskMatch.ts` `listRunTasks` and the run-id tag.
- **`status`.** Reads `run/<id>` (the `run.start` and `run.final` lines), the task's own log stream (`sanitize/sanitize/<taskId>`) for the latest progress line, and ECS task state. The task log group name comes from the task definition's awslogs options (the operator already has `DescribeTaskDefinition`), so there is no new environment variable. Prints phase, table, progress, rate and the age of the last line.
- **`stop`.** Gets the operator ARN from STS (as `fetch` does). Refuses a task that lacks the `quiver:sanitize-run=true` tag, in the client and in IAM. Writes a `stop.intent` line (run id, operator session name) to a new `stop/<runId>/<epochSeconds>` audit stream **before** calling `StopTask`, and fails closed if that write fails. Writes a best-effort `stop.outcome` after. Uses a fixed stop reason string. Needs a new branch in the `STREAM` allowlist (`auditRecord.ts:389-390`) and builders that call `assertNoSecret`.
- **Terraform (`iam_operator.tf`, inside the existing `operator` document so the plan guard's data-read list is untouched).**
  - `DescribeRunTasks`: `ecs:DescribeTasks` on `task/<cluster>/*` with `ecs:cluster`. **Check with `scripts/policy-simulator.sh` first that resource-level `DescribeTasks` works.** If it does not, fall back to `Resource "*"` plus `ecs:cluster`, exactly like the reaper's `DescribeSanitizeTasks`, with an R8.7 comment and a register row in `docs/dev/engineering-standards.md`, and update the star-list test at `terraformContents.test.ts:271`.
  - `StopRunTask`: `ecs:StopTask`, same resource, `ecs:cluster` plus `aws:ResourceTag/quiver:sanitize-run = true` (copy the reaper's `StopHardMaxTask`). The reaper task carries no tag, so it cannot be stopped.
  - `ReadRunLogs`: `logs:GetLogEvents` only, on `...:log-stream:sanitize/*` of the task log group (excludes `reaper/*`) and `...:log-stream:run/*` of the audit group. This is a subset of what Blackhat allowed (no filter, describe or query actions, because stream names are known).
  - `AuditStopWrite`: `logs:CreateLogStream` and `logs:PutLogEvents` on `...:log-stream:stop/*`.
  - Not granted: ExecuteCommand, a new `RunTask`, secrets, keys, metrics. Keep the audit mutation deny.
- **Key access.** Per Blackhat, no key grant is added. If the first `status` fails on decryption of the keyed task log group, stop and take it back to Blackhat. Do not add a grant ad hoc.
- **Tests.** `terraformContents.test.ts` content tests for each new statement (model on `StopHardMaxTask` at 313-322); `auditLogTerraform.test.ts:74` ("operator ... `not.toContain('log-stream:run/')`") narrowed to the write statement so the new read on `run/*` does not trip it; policy-simulator cases for the operator allow and deny; CLI tests for refusing an untagged task and for the intent line preceding the stop; `cli.test.ts:120` message update; `runbook.test.ts` coverage for the two commands and any variable they read.
- *Done when:* every new statement has a content test and a simulator case, and no `Resource "*"` was added unless the fallback above was needed and registered.

### Slice 7. P6 parallel passes (gated)

**Gate: do not start until Blackhat has read this slice on the plan PR and said OK. Build it after slices 1 to 5.** Guardrails from BH256R2-1 and BH256R2-2, all required:
- **Eligible phases only (BH256P-1):** assign surrogates, apply remap and JSON path writes (each is per table). **Not eligible: column writes stay serial.** `applyColumnWrites` builds `user.email` from domains read out of `auth_domain` and `org` (`loadEmailDomains`), and `applyRewrite` rewrites `auth_domain.domain` in the same phase. On different workers an email could be built from the real domain or the fake one depending on timing. That could put a real practice domain in the pack and make the output non-deterministic, and a golden test at the maximum cap might not catch the race. Also not eligible: slug remap, JSON path remap, polymorphic and composite (shared helper tables and ordering). Column writes can be revisited only with a Blackhat review of a same-worker rule for `user`, `auth_domain` and `org`.
- **Same-worker rules.** (1) A table whose writes read another table goes on the same worker as that table, in today's order. (2) In the JSON path writes phase, one worker does all three steps for a table in today's order: path rewrite, numeric-object enforcement, then the unmapped-key drop. (3) Subscale keys and the ZIP3 population are loaded once, before any worker starts. (4) In the assign phase, `assertUniqueIndexes`, `assertNoDuplicateSurrogates` and the auto-increment steps run after all workers have settled, on the main connection.
- **SIGTERM.** On SIGTERM a worker starts no new page. Worker connections restore their session settings and close before teardown starts.
- Concurrency inside a phase only. Every worker of phase N finishes before phase N+1 starts. Phase order is unchanged.
- **Worker cap** is a code constant `MAX_WORKERS = 4` with a range test (1 to 8), like the lease bounds. Not an environment variable or task override.
- Workers own **disjoint table sets**, assigned by a deterministic largest-first split over table names sorted alphabetically. Helper tables are written only in rows keyed by the worker's own table. `assertNoDuplicateSurrogates` still runs after the phase.
- Each worker opens its own connection to the same proven clone endpoint over the same TLS, with the same timezone and date options, sets its own session `FOREIGN_KEY_CHECKS` and `unique_checks` and restores them, and calls `assertWatermark` before its first write. This needs a connect factory added to `SanitizeOpts` (`runPipeline.ts` `afterConnect` already holds the endpoint and password).
- **First failure fails the run.** The first error stops new work and signals the others. The run waits for every worker to settle before `finishRun` (so not a bare `Promise.all`). No pack is made. `run.final` records one failure by a stable rule (first table in sorted order), using `logSafeError` fields. Deadlock retries follow the slice 3 rule.
- Smoke, schema and coverage checks run once, after the last phase's workers, over the whole clone at today's scope.
- **Async tasks in one process only**, so `AsyncLocalStorage` keeps the quarantine ledger working. Never `worker_threads` or child processes (`noteQuarantine` would silently drop records). Sort the ledger's `columns()` and `hashes()` (`badValues/ledger.ts:118` and `:136`; the scope lives in `badValues/currentLedger.ts`) and the `json_key_drops` list before they are serialized, so completion order cannot change recorded output. The pepper is never passed by environment variable or argv.
- **Tests:** golden passes byte for byte with the cap at 1 and at its maximum; an injected failure in one worker gives outcome `failed`, no pack, teardown `ok`, and the other workers stopped; sorting is covered by a test that feeds the ledger in two different orders; progress lines carry an optional worker number (a number only); **a cross-worker reference test (BH256P-1, BH256P2-1)** fails if any statement a worker runs in an eligible phase references a table owned by a different worker, whether it writes to it (`UPDATE`, `DELETE`, `INSERT`) **or reads it (`SELECT`, including a `JOIN` or subquery)**. The R1 race was a read feeding a later write, so reads count. The test is built from the code's own table lists and the worker split, not from a hand-written list. Only three cross-table reads are allowed, and each is named in the test: (1) id-only reads for the dangling check, (2) `_sanitize_` helper rows keyed by the worker's own table, and (3) shared lookups loaded once before any worker starts (rule 3 above: subscale keys and the ZIP3 population). Blackhat found no other cross-table read in the eligible phases today. If the test fails on a new read, stop and ask rather than adding it to the allowed list; a SIGTERM test shows workers start no new page and their connections close before teardown.

### Slice 8. Docs and operator helper (T5)

- `docs/sanitized-data-operations.md`: a "Watching a run" section (the task log, `sanitize status`, and which database metrics to read: DML throughput, commit latency, active statements); list `SANITIZE_AUDIT_LOG_GROUP` in the start variable table (97-105); document `status` and `stop` in the pinned `${PIN} <command>` form; update the Maintenance "Cheap speed" bullet (224). The section states no fixed quiet threshold and names three checks (status, task log, database metrics), and a doc test asserts both. Then `pnpm updocs`. `runbook.test.ts` also requires any `SANITIZE_*` variable a command reads to appear in the page, and rejects account ids, ARNs and platform domain names.
- **Helper.** `scripts/cd/sanitize-env.sh` plus a root script `tf:sanitize-env` (style of `sync-sanitize-digest.sh`). It reads only the named Terraform outputs (`cluster_arn`, `task_definition_family`, `private_subnet_ids`, `task_security_group_id`, `audit_log_group_name`, `distribution_bucket_name`) with the management profile, prints `export` lines, never prints secret values or a whole `terraform output -json`, and derives `SANITIZE_OPERATOR_ARN` from the operator session via STS when a profile is given. A scripts content test pins that behavior.
- `docs/adr/0019-sanitize-pipeline-simplification.md`: an amendment (QVR-256) covering operator log read, the `stop/*` stream, and lifting "rebuilds and parallel writes closed until timings". `docs/dev/sanitize-first-run-record.md` gets a timings table for the re-run.

## Where each card requirement is proven

- **T1:** slice 1 tests (phase start and end, emitter goes red on a value, row id or raw key; heartbeat fields) and slice 3 tests (a progress line per page from `forEachPage`).
- **T2:** slice 6 tests (untagged task refused, intent line before stop, Terraform content and simulator cases).
- **T4:** slice 2 tests (failed and aborted runs carry totals, size bound, manifest keys).
- **T5:** slice 8 doc and script tests, plus `pnpm updocs`.
- **P1, P2, P5:** slice 3 recording-connection tests and the golden tests.
- **P3, P4:** slice 4 oracle tests; EXPLAIN plans recorded on the card by a human before the slug join changes.
- **P6:** slice 7 tests (cap 1 and max, injected failure, ledger ordering).
- **Golden test (Bob 4):** slice 0, run in the `sanitize-integration` job on every later commit.
- **SIGTERM:** slice 0 assertion.
- **Performance goal (one hour, aspirational):** the human re-run, read from `run.final.phase_totals` and `clone_ready_to_final_ms`. Not a gate (Mark, plan R1).
- **Plan R1 points (RD256P-1 to 4, BH256P-1 to 3, Bob 1 to 3):** see "Plan review R1" near the top. Tests: `clone_ready_at` null on probe failure (slice 2); cross-worker reference test and SIGTERM test (slice 7); trailing-space oracle case (slice 4 item 3); per-page progress test (slice 3).

## Done bar for the implementation PR

1. Types and slug: not applicable (no public handle). 2, 3 and 4: none, infra and ops only, stated in the PR. 5: runbook, ADR amendment, `pnpm updocs`. 6: the sanitize audit log is the audit surface (`stop.intent`, `run.final` timings), with no PHI in any line. 7: the tests above, each failing without its change, with denial cases (stop of an untagged task, a value or row id in a progress line, a skipped page, one worker failing).
- Unit run: 90% lines and branches per file (`vitest.config.ts`). New integration tests must fit the `sanitize-integration` job's 40-minute limit, which is why page sizes are injectable.

## No weakening

Nothing relaxes PHI scrubbing, remaps, guards, quarantine, or QVR-255 fail-closed behavior. `run.final.json_key_drops` keeps its shape and is in the golden artifact. The 30-minute lease, 10-minute renewal and 24-hour hard max are unchanged and pinned by `leaseError`. Blank-and-count behavior is unchanged (`src/badValues/` tests). Telemetry goes to the two existing log groups only.

## Left to a human

- **Human step:** Mark applies the slice 6 Terraform from merged master, **before** cutting the next `v*` tag. A pending operator-policy diff at pin time fails the plan guard (`unexpected_address`). Follow the Apply once guardrails in the runbook (the plan shows only the operator policy statements).
- **Human step:** record `EXPLAIN` plans (plans and row estimates only, no data) for the slug joins and the primary-key rewrite on a local synthetic table, on the card, before slice 4 item 1 changes those statements.
- **Human step:** the measurement is a released-image production-clone re-run started by a person after a `v*` tag, never while another run is live, and never with a release cut during it. The one hour is a goal, not a pass or fail gate, so the output is the per-phase timings recorded on the card. They decide whether P3 item 7 (likely, see slice 5), the clone class or a different worker cap is next. Any of those is a follow-up commit and release on this same card.

## Non-goals

No Postgres or Python. No new account, topic, bucket or alarm. No map or determination rewrite. No change to API types, route, client or UI. No database stored routines (pepper exposure, a second hash implementation, and `mysqldump --routines` would carry them into the pack).
