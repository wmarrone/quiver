---
name: Per-patient policy harvest
overview: Fetch Suno insurance policies with `?patient=` whenever a patient is created or updated, keep the practice-wide list call in code but off, and add a queued full resync on the scheduled Fargate harvest job so this 6+ hour clinic does not run on the API.
todos:
  - id: nested-policies
    content: Require patient= on listInsurancePolicies; nest fetch in patient harvest (outside the per-payload DB transaction); gate unscoped list behind off constant
    status: completed
  - id: long-run-safety
    content: Run heartbeat so the 6h stale sweeper cannot interrupt a live full run; renewable scheduled-harvest lock lease; sweep new source_ref on takeover; update sweeper test and constant comment
    status: completed
  - id: pending-full-flag
    content: Migration + org_ehr_connection.pending_full_resync_at; scheduled job due-now + mode full; clear on succeeded/partial
    status: completed
  - id: operator-ui
    content: types, requireOperator PATCH, api-client, EhrConnectionPanel queue/cancel, audit, denial test
    status: completed
  - id: docs
    content: suno + ingest ops + ADR-0001 amendment; pnpm updocs
    status: completed
isProject: false
---

# Per-patient policies and queued Fargate full resync

Suno's unscoped `/v1/insurance-policies/` fails; `GET /v1/insurance-policies/?limit=100&patient={ehrId}` is confirmed working. Incremental harvest only re-lists patients whose `updated_at` moved, so the patients already in production will not get policies unless we run a **full** patient walk — and that run already takes 6+ hours, which cannot stay on the API ([ADR-0001](docs/adr/0001-in-process-cdr-ingest-execution.md)).

```mermaid
flowchart TD
  subgraph attended [API Fargate]
    BringCurrent[Bring current incremental]
    FullBtn[Full resync button small practices only]
  end
  subgraph job [Scheduled harvest Fargate]
    Tick[EventBridge 30m tick or forced org task]
    Flag{pendingFullResyncAt set?}
    Inc[mode incremental]
    Full[mode full]
    Tick --> Flag
    Flag -->|yes due now| Full
    Flag -->|no if interval elapsed| Inc
  end
  PatientList["GET /v1/patients/"]
  Nested["GET /v1/insurance-policies/?patient=ehrId"]
  Unscoped["GET /v1/insurance-policies/?updated_at__gte"]
  Inc --> PatientList
  Full --> PatientList
  BringCurrent --> PatientList
  PatientList --> Nested
  Unscoped -.->|kept in code flag off| Skip[not called]
```

## 1. Nested policy fetch on every yielded patient

In [SunoClient.ts](apps/api/src/cdr/adapters/suno/SunoClient.ts), add required `patientEhrId` to `listInsurancePolicies` and set `extra.patient` (same shape as `listDevices`). Do **not** send `updatedSince` on the nested call. Keep the unscoped `updated_at__gte` variant reachable so we can turn it back on.

In [CdrHarvestService.ts](apps/api/src/services/cdr/CdrHarvestService.ts), inside the `harvestKind('patient', …)` loop, fetch that patient's policies and reuse the existing capture + `projectFactRow('patient_policy', …)` path.

Implementation constraints that are easy to get wrong:

- **HTTP must not run inside the per-payload DB transaction.** `harvestKind` wraps each payload in `dataSource.transaction(...)`. Do the policy fetch **after** that transaction commits, so the `cdr_patient` row the policy projection looks up already exists, and so a slow Suno call is not holding a MySQL transaction open.
- **Fetch for every patient the iterator yields**, not only when the demographic capture hash was new. `projectFactRow` returns early on `!wasNew`; Suno can bump patient `updated_at` without changing our hash input.
- **Per-patient error isolation.** One patient's policy 500 increments `counts.patient_policy.skipped` and continues. Only escalate to a `kind_errors` entry (run `partial`) if the failure count crosses a threshold — a single bad patient must not abort the patient walk.
- Skip patients whose payload failed `practiceIdMatches` or has no `ehrId`.

Standalone `iteratorForKind` → `listInsurancePolicies({ updatedSince })` stays, gated by a named constant (e.g. `USE_PRACTICE_WIDE_INSURANCE_POLICY_LIST = false`) with a comment pointing at the Suno timeout. **Keep `patient_policy` in `HARVEST_ORDER`** and make the step a no-op when the constant is false, so `kindCountsSummary` keys, the `errors_summary` shape, and the existing order assertion in [CdrHarvestService.test.ts](apps/api/src/services/cdr/__tests__/CdrHarvestService.test.ts) stay stable. Counts come from the nested fetches. When Suno fixes the list, flip the constant — the nested fetch can stay (overlap is hash-deduped).

**Watermark:** with the unscoped list disabled, `patient_policy` never enters `kindsSucceeded`, so `harvest_state.incremental.patient_policy.updatedThrough` would freeze and the EHR panel would show a permanently stale watermark. Advance `patient_policy` when the `patient` kind succeeds **and no nested policy fetch failed** — advancing past a patient whose policy call errored would claim coverage we do not have. Say in the operator doc that policy freshness now rides on the patient watermark.

**Trap on re-enable:** once we advance that watermark from patient runs it no longer means "we scanned the policy list through T." The first run after flipping the constant back on must be a **full resync**, or `patient_policy.updatedThrough` must be reset to null first, otherwise the list call would skip policies edited while it was disabled. Put this in the constant's comment, not only in the doc.

**Audit:** `CDR_AUDIT_ACTIONS.patientPolicy.create` is already reserved in [cdrAuditActions.ts](apps/api/src/audit/cdrAuditActions.ts) but harvest never emits it — policy writes are PHI writes with no audit row today. Since we are rewriting this write path, emit it on new fact rows through the existing `auditHarvestCdrFact` helper, matching the `appointment_type` / `visit` / `line_item` pattern (`wasNew && factIsNew` only, `ehrId` in `details`, no PHI). That closes done-bar item 6 for policies. `cdr_patient` has the same gap and stays out of scope.

**Cost:** a full walk adds one request per patient. `pageDelayMs` only sleeps between pages, so single-page policy lists add no configured delay, but N sequential round-trips plus 429 backoff make a full run materially longer than the 6h already observed. That is the reason for section 2.

**Out of scope:** reconciling policies deleted in Suno (deactivating CDR rows absent from a patient's current list). Per-patient lists make that possible later; not required for this fix.

## 2. Long-run safety (blocker — fix before queuing a 6h+ run)

Two existing mechanisms will actively break a legitimately-running 6+ hour harvest. Both must be fixed first.

**a. The stale sweeper will interrupt a live run.** [`interruptStaleRunningIngests`](apps/api/src/services/cdr/staleIngestRuns.ts) marks **any** `running` row with `started_at` older than 6h as `interrupted`. It runs on API boot and at the top of **every** 30-minute scheduled tick, regardless of `source_ref`. Once our full run passes 6h it gets flipped to `interrupted` while still writing. That is not cosmetic: `assertNoRunningIngestForOrg` in [ingestRunRegistry.ts](apps/api/src/services/cdr/ingestRunRegistry.ts) enforces the per-org mutex by looking for a `running` row, so after the flip a **second** harvest can start for the same org and write the same `cdr_*` rows concurrently.

**Decision: heartbeat.** Make the sweeper key off **liveness, not age**. `cdr_ingestion_run` already has `@UpdateDateColumn updated_at`; have the harvest loop touch the run row periodically (progress counters are the natural payload and give the UI live counts), and change the sweeper cutoff to `updated_at < now - maxAge`. A dead task stops heartbeating and is still swept; a live 12-hour run is not. Keep the 6h constant as the liveness window — it does not need to grow once it measures the right thing. Do not special-case `source_ref` for the cutoff.

Write the timestamp **explicitly** in the heartbeat payload rather than relying on TypeORM's `@UpdateDateColumn` firing for `.update()`; the sweeper's correctness should not hinge on ORM behavior. Also update the "Healthy harvests should finish well under this" comment on `STALE_RUNNING_INGEST_MAX_AGE_MS` — it now describes a heartbeat gap, not a run duration — and the `where.startedAt` assertion in [staleIngestRuns.test.ts](apps/api/src/services/cdr/__tests__/staleIngestRuns.test.ts). Side benefit: this also protects an attended Full resync on the API for a large practice, which has the same latent bug today.

**b. The scheduled lock will be stolen mid-run.** `SCHEDULED_HARVEST_LOCK_LEASE_MS` is 6h. At expiry the next tick takes over and calls `interruptRunningScheduledIncrementalIngests`. Renew the lease while work is in flight (same heartbeat cadence) rather than only raising the constant — raising it alone trades a stolen lock for a dead task blocking every org's scheduled sync for the new lease length.

**c. Takeover sweep misses the new `source_ref`.** `interruptRunningScheduledIncrementalIngests` filters on `sourceRef = 'suno-scheduled-incremental'` exactly. Extend it to cover `suno-scheduled-full` (an `In([...])` over both scheduled refs) so a genuinely dead full run still reaches a terminal state.

**d. Global lock starvation.** The scheduled lock is global and orgs run sequentially with `awaitCompletion: true`. A 6h+ full run blocks every other org's scheduled sync for its duration. Preferred operating procedure: queue the flag, then trigger it off-hours as a forced one-off task (`CDR_HARVEST_ORG=<slug>` via [scripts/cd/run-cdr-harvest-task.sh](scripts/cd/run-cdr-harvest-task.sh)) rather than waiting for a random tick. Document the starvation window; do not add lock scoping in this change.

## 3. Queue full resync on the scheduled job

Flag lives on **`org_ehr_connection`** (harvest config lives there today), not `org`. New nullable column `pending_full_resync_at` datetime — nullable timestamp rather than a boolean so the UI can show when it was queued and by which operator action. New migration, next in sequence after `1745645100079-CdrPatientOrgEhrIdIndex.ts`, plus the entity field on [OrgEhrConnection.ts](apps/api/src/entities/OrgEhrConnection.ts).

In [scheduledHarvestJob.ts](apps/api/src/services/cdr/scheduledHarvestJob.ts), which today hardcodes `mode: 'incremental'`:

- Org with `pending_full_resync_at` set, auto-sync enabled, not paused, last test success → **due immediately**, ignoring the `lastScheduledSuccessAt` interval. `isOrgDueForScheduledHarvest` in [autoSyncSchedule.ts](apps/api/src/services/cdr/autoSyncSchedule.ts) owns that predicate.
- Call `runHarvest(..., { mode: 'full', sourceRef: 'suno-scheduled-full', awaitCompletion: true })`.
- Clear the flag when the run reaches **succeeded** or **partial**; leave it set on **failed** / **interrupted** so the next tick retries.
- **Retry trap:** `recordScheduledOutcome` pauses auto-sync after three consecutive failures, and a paused org is not due, so a full run that fails three times leaves the flag set but permanently unreachable until an operator clears the pause. Do not change the pause rule; surface it — the panel should show "queued, but auto-sync is paused" rather than an indefinite "queued" with nothing happening.
- Clear it with a column-scoped `update`, matching the existing comment in `recordScheduledOutcome` about not `save()`ing a stale entity over the harvest state the run just wrote.
- Operator **Full resync** on the EHR panel stays attended and in-process for small practices. It is not the path for this clinic.

`toAutoSyncResponse` exposes the queued state and a `nextDueAt` that reflects due-now.

## 4. Operator UI and API (done bar)

User-visible operator flow, not API-only.

- **Types + Zod:** dedicated PATCH body (`pendingFullResync: boolean`) in [packages/types/src/schemas/orgEhrConnections.ts](packages/types/src/schemas/orgEhrConnections.ts); surface `pendingFullResyncAt` on `OrgEhrConnectionAutoSyncResponse`. Public handle stays the org slug.
- **Route:** new `PATCH /:slug/ehr-connection/full-resync` in [routes/orgs.ts](apps/api/src/routes/orgs.ts) next to the existing `auto-sync` patch, same `operator` guard. No new guard family and no PHI in the response. Audit it with a new reserved action under `CDR_AUDIT_ACTIONS.orgEhrConnection` (e.g. `fullResyncQueued` / `fullResyncCancelled`) rather than overloading `autoSyncUpdated`, whose meaning is the schedule itself.
- **api-client:** method in [packages/api-client/src/orgEhrConnections.ts](packages/api-client/src/orgEhrConnections.ts) alongside `patchAutoSync`, with an msw test following [orgEhrConnections.patchAutoSync.test.ts](packages/api-client/src/__tests__/orgEhrConnections.patchAutoSync.test.ts).
- **UI:** [EhrConnectionPanel.tsx](apps/web/src/components/admin/orgs/EhrConnectionPanel.tsx) gets **Queue full resync on next scheduled run** with a confirm dialog stating it runs on the harvest Fargate task (not the API), requires auto-sync on, and can take many hours. Show queued state with its timestamp and a cancel action. Loading / error states wired like the existing sync mutations.
- **Reject** queuing when auto-sync is off, paused, or re-test is required — the scheduler would never pick it up.

## 5. Docs

- [docs/suno-cdr-patient-sync.md](docs/suno-cdr-patient-sync.md): nested `?patient=` is the canonical policy path; unscoped list disabled and why; policy watermark now rides on `patient`.
- [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md): update the ingest-order list (policies are no longer a standalone step), the watermark table, the "Policies in Suno but empty `cdr_patient_policy`" FAQ (heal by queuing a full resync, not the API button, for large practices), and the queue/cancel runbook including the forced-org task.
- Amend [docs/adr/0001-in-process-cdr-ingest-execution.md](docs/adr/0001-in-process-cdr-ingest-execution.md): unattended **full** harvest is now allowed on the scheduled task when the flag is set. It still must not be an HTTP call into the API; attended full stays in-process. Note the heartbeat as the mechanism satisfying condition 2 (every path reaches a terminal state) for runs longer than the old 6h assumption. The ADR also names the 6h stale sweeper as covering hard kills — that sentence is now wrong and must be corrected in the same edit.
- **Both synced pages are in [manifest.ts](apps/api/src/operatorDocs/manifest.ts); `docs/adr/` is not.** Describe the ADR change in prose there if needed, but do not add a link to it from either page — operators reading `/admin/docs` would get a dead link.
- `pnpm updocs`.

## 6. Tests (requirement, not implementation)

- **Client:** nested call always sends `patient=`; the unscoped list is not called while the constant is false.
- **Harvest:** two patients in the iterator produce two `?patient=` calls and attach policies to the matching `cdr_patient`; a policy fetch failure on patient A still processes patient B; policies are fetched for a patient whose capture hash was unchanged.
- **Stale sweeper:** a `running` row older than the cutoff but heartbeating recently is **not** interrupted; a stale one still is. This is the test that would have caught the concurrent-harvest bug.
- **Takeover:** a leftover `suno-scheduled-full` running row is interrupted on stale-lock takeover.
- **Scheduled:** pending flag yields `mode: 'full'` and `suno-scheduled-full`; org is due even when the interval has not elapsed; flag cleared on succeeded/partial and retained on failed; flag ignored when auto-sync is off/paused/re-test required.
- **Authz:** operator can queue; non-operator gets 403.
- **Audit:** a new `cdr_patient_policy` row from harvest emits `cdr_patient_policy.create` with no PHI in `details`.

No CDR fact-table schema change. One migration on `org_ehr_connection`. No Clinical Review UI change.
