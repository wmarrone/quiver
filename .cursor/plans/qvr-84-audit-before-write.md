# QVR-84 audit-before-write and per-org lock

Plan only. No application code in this change.

Checked against master `68d37a9b` (merge of PR #36, which added `docs/research/QVR-83.md` and no schema). The card's basis commit is `ab1698a`. On this tip, `recomputePatientCohorts` is still `apps/api/src/controllers/rptController.ts:622-693`, and `patchMapping` still audits after the save with `resourceId: p.userId` (`apps/api/src/controllers/cdrAppointmentTypeController.ts:12-78`).

Linear MCP is not signed in on this cloud agent, so this plan did not read the live card, its comments, or its links. The locked spec is the copy at the path the session named. `docs/research/QVR-83.md` is evidence that the cohort definition-version column is still absent. It is not a work order.

The nine questions are answered. This file is the build contract for the implementation pull request.

## Answered questions

**Question 1. The HTTP recompute runs off the request.**

There is no month cap, so the work does not stay inside the POST. The route does authz, takes the lock, writes the intent entry (fail closed), queues the run, and returns **202** with the run id. The run id is the existing `scheduled_work_item.slug` (opaque, 24 characters). The response does not include the numeric primary key.

The screens show **Recompute started** and learn the outcome from a status read by that slug. Cache invalidation moves from the POST success to a terminal `succeeded` status.

The queued worker becomes the lock holder because the request generates the holder id, stores it on the lock row, and copies that same id into the work payload. The worker renews and releases that id. It does not acquire a second lock. See "Lock handoff" below.

If the queue insert fails after the intent is written, the request releases the lock (holder match) and writes the intent's completion with `outcome: 'failed'`. It does not return 202.

**Question 2. A held lock skips that org's cohort fill.**

The nightly loop keeps going. It skips cohort recompute for the locked org, writes the skip audit (Question 5), and still runs the rest of that org (hours and the planner snapshot) and then the next org. The lock is a new table, `rpt_org_cohort_recompute_lock`. It does not reuse `cdr_org_ingest_lease`.

**Question 3. Five-minute TTL, renewed every minute.**

`COHORT_RECOMPUTE_LOCK_TTL_MS = 5 * 60 * 1000`. `COHORT_RECOMPUTE_LOCK_RENEW_MS = 60 * 1000`. The holder renews until `finally`. An expired row can be taken over (AC3).

Why these numbers: a run has no month cap, so the TTL is not "long enough for the biggest range." Renewal is what keeps a live writer. Five minutes is long enough that one missed minute-tick still leaves four minutes before takeover, and short enough that a dead holder (no renewal) frees the org in minutes rather than the six hours of the ingest lease. A renew every minute is five chances inside the TTL, the same missed-tick grace the ingest lease gets from a 30-second renew against a six-hour TTL, scaled to a short TTL.

Renewal fails safe. The renew statement is `UPDATE ... SET expires_at = ? WHERE org_id = ? AND holder = ?`. Zero rows means the lock is lost. The holder sets a lost flag and stops before the next month write. It does not start another month, and it does not clear a row it no longer owns.

**Question 4. Refusal is 409.**

`409` with problem type `/problems/conflict`. The refresh card and `usePatientCohortFullRefresh` both show **A recompute is already running for this org.** Other failures keep the existing failure toast.

**Question 5. A nightly lock skip writes one audit row.**

Action `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED`. No patient data. Actor user is null, `actor_org_id` is `getAuthSystemAuditOrgId()`, `effective_org_id` is the practice. Details are `reason: 'lock_held'` plus the org's month window (`from`, `to`). This is one row, not an intent/completion pair, because no cohort write was attempted. A dry run still takes no lock and writes no audit (CDR architecture §11).

**Question 6. The completion entry repeats the intent and adds counts.**

The completion row repeats every intent field: who (actor, home org, effective org, acting-as), months (`from`, `to`), org, `oldVersion`, `newVersion`, environment, and commit SHA. It adds `outcome` (`succeeded` or `failed`), `monthsVisited`, `rowsDeleted`, and `rowsInserted`. Counts only. No patient ids.

**Question 7. Retry the completion insert once.**

One retry. If the second insert fails, log at error level (no patient data, no row payloads) and mark the run `failed` on the status read. The intent with no completion is the accepted evidence. The status read never reports success in that case. The HTTP 202, if it was already sent, is not rewritten; the status is what the screen trusts.

**Question 8. The appointment-type PATCH writes one before-write entry.**

Only recompute writes two (intent and completion).

**Question 9. Lazy fill stays out of scope.**

`ensureOrgCohortMonths` and `inFlightEnsures` stay as they are while `isVcpPlannerLazyMaterialize` is off in prod. Follow-up, written into `docs/vcp-planner-performance.md`: if that flag is ever turned on, `ensureOrgCohortMonths` must take `rpt_org_cohort_recompute_lock` before `materializeOrgMonth`. The in-process map is not that lock.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| M1 | Org admins keep `POST /api/rpt/patient-cohorts/recompute`. The route stays on `requireFeature('org-admin.locations.manage')` (`apps/api/src/routes/rpt.ts:7-24`). It does not become operator-only. | Mark, 17 Oct, 10:48 PM CT. AC6. |
| M2 | Only an org admin with full location access can `PATCH /api/cdr/appointment-types/:slug`. | Mark, 17 Oct, 11:04 PM CT. AC4. |
| M2b | Full location access is `nonclinicalScope.kind === 'unrestricted'` via `assertUnrestrictedNonclinical`. That is practice-wide, an operator who is not impersonating, an org that does not use nonclinical grants, or the practice-admin exception when the org has no active operating unit. `user_location` is not an access boundary (identity §6.3). | Identity §6.3. The UI already disables the mapping controls on `units` and `none` (`AppointmentTypeMappingAdmin.tsx:69-71`). The server check is the one that is missing. |
| M3 | No month cap. One org per run. Per-org lock, then an audit written before the cohort write, failing closed. The HTTP run is queued (Question 1). | Mark, 17 Oct, 10:47 PM CT. AC1, AC3, AC5, AC7. Question 1. |
| L1 | New table `rpt_org_cohort_recompute_lock` (`org_id` primary key, `holder`, `acquired_at`, `expires_at`). Not `GET_LOCK` (a pooled connection is not the connection `finally` runs on). Not `cdr_org_ingest_lease`. | Question 2. AC3. |
| L2 | Acquire is one conditional statement: insert, or update where `expires_at` is in the past. Release deletes only `org_id` and `holder`. A takeover is not cleared by the previous holder's `finally`. | AC3. |
| L3 | TTL 5 minutes, renew every minute, injected clock in tests. Lost renew stops the next month write. | Question 3. R10.7. |
| A1 | Recompute audit is two rows. The intent is written after the lock is held and before the queue insert and before any cohort write. If the writer is missing or the insert throws, nothing is queued and no cohort row changes. The PATCH stays one before-write entry. | AC1, AC5. Question 8. |
| A2 | Until a definition-version column exists, `oldVersion` and `newVersion` are both `PATIENT_COHORT_COMPUTATION_VERSION`. The cohort entities have `computed_at` and no version column. This card does not add the column. The worker copies the versions stored at intent time onto the completion row. | AC8. |
| A3 | Optional body `version` is accepted and ignored. The schema is `.strict()` today (`packages/types/src/api/rptPatientCohorts.ts:25-36`). It grows optional `version` and stays strict for every other extra key. | AC8. |
| A4 | Environment is `getEnvName()`. Commit SHA is `getCommitSha()`. A missing SHA is null. | AC5. R6.1. |
| A5 | Who and org are audit columns. HTTP intent uses identity §8.2 (`homeUserId`, `homeOrgId`, `effectiveOrgId`, `actingAsUserId`). Resource type `rpt_org_monthly_cohort_materialized`, resource id the effective org id. The worker copies those fields onto the completion. Nightly and skip rows use a null actor user and `getAuthSystemAuditOrgId()`, with `effective_org_id` the practice. | AC5, AC7. Question 5. |
| A6 | Appointment-type action stays `cdr_appointment_type.update`. Resource id is the type's numeric primary key. `details.typeSlug` keeps the public slug. `audit_log.resource_id` is an int. | AC2. |
| A7 | `authn.method === 'assistant_bearer'` (direct or mcp) is 403 before the lock and before either audit. Absent `authn` remains a staff session. | AC6. |
| A8 | Recompute `details` may carry months, versions, environment, commit SHA, outcome, and the three counts. No patient id, name, slug, date of birth, or clinical payload. The status JSON has the same ban. | AC5. Question 6. |
| N1 | One org per run. HTTP uses `principal.effectiveOrgId`. The controller does not read `X-Org-Context`. The status read is the same org. The nightly loop stays one org per iteration. | AC7. Question 1. |
| Q4 | Second recompute is `409 /problems/conflict`. Both screen entry points use the sentence in Question 4. | Question 4. AC3. |

## Callers

### `POST /api/rpt/patient-cohorts/recompute`

Guard today: `requireFeature(dataSource, 'org-admin.locations.manage')` on the whole `/api/rpt` router, then `assertUnrestrictedNonclinical` inside the handler (`rptController.ts:626`). This card adds the human check, the lock, the intent, the queue insert, and **202**. It leaves the feature guard in place (M1).

The client method today returns `Promise<void>` and the hook treats fulfillment as a finished recompute (`packages/api-client/src/rpt.ts:62-65` and `:155-159`, `useRptPatientCohorts.ts:31-42`). Both change. `recomputePatientCohorts` returns `{ slug: string }`. The hook does not invalidate caches on that fulfillment.

### `GET /api/rpt/patient-cohorts/recomputes/:slug`

New route on the same router, so it already requires `org-admin.locations.manage`. The handler repeats the human check and `assertUnrestrictedNonclinical`. Lookup is `slug` **and** `org_id = principal.effectiveOrgId`. A slug that exists for another org is **404**. The body is the public work row: `slug`, `status` (`pending`, `running`, `succeeded`, `failed`, `interrupted`), `outcome`, and, when finished, `monthsVisited`, `rowsDeleted`, `rowsInserted`. No `last_error` string, no patient fields, no numeric id.

New client method `getPatientCohortRecompute(slug, xOrgContext)` on `createRptApi`. New hook `useRptPatientCohortRecomputeStatusQuery(slug)` used by the mutation hook below. No screen calls the client except through that hook.

### Screens that await the recompute today

All of them go through `useRecomputeRptPatientCohortsMutation`. The hook owns polling and invalidation. `RptPatientCohortRefreshCard.handleRefresh` and `usePatientCohortFullRefresh.refreshFromEarliestData` own the toasts. `refreshFromEarliestData` resolves `true` only after status `succeeded`. A 202 does not resolve `true`.

| Screen | Route | What changes |
| --- | --- | --- |
| Appointment types | `/appointment-types` | `AppointmentTypeMappingAdmin` uses the refresh card (`{ from, to }`), `usePatientCohortFullRefresh` (`{}`), and `ReportingHoursSetupWizard` at step 2 (same empty-body refresh). Feature gate: `org-admin.users.manage` or `org-admin.locations.manage`. |
| Admin appointment types | `/admin/orgs/:slug/appointment-types` | Same component, inside `AdminGate` and `RequireAnyFeatureLayout`. Org comes from the existing admin org context. |
| Patient cohort cache | `/admin/orgs/:slug/cohort-cache` | `AdminOrgCohortCacheRoute` renders the refresh card only. Inside `AdminGate`. The API still requires `org-admin.locations.manage`. This screen does not call the PATCH. |
| Reporting hours | `/reporting-hours` | `ReportingHoursAdmin` → `ReportingHoursSetupWizard` → `usePatientCohortFullRefresh`. Feature gate: `org-admin.locations.manage`. |
| Admin reporting hours | `/admin/orgs/:slug/reporting-hours` | Same wizard, inside `AdminGate` and the locations-manage layout. |
| Locations | `/locations` | `LocationList` mounts the wizard at step 1. Feature gate: `org-admin.locations.manage`. |
| Admin locations | `/admin/orgs/:slug/locations` | Same `LocationList` / wizard, inside `AdminGate` and the locations-manage layout. |

Toast and cache rules for every one of those screens:

- **202:** toast **Recompute started**. Poll the status slug every 2 seconds until `succeeded`, `failed`, or `interrupted`, and stop on unmount.
- **`succeeded`:** success toast, then invalidate `['rpt', 'patient-cohorts']` and `['vcp', 'planner', 'actuals']`. That invalidation is the one the mutation hook does today on POST success (`useRptPatientCohorts.ts:38-41`). It moves here.
- **`failed` or `interrupted`:** the existing failure toast. Do not invalidate. Do not tell the user the recompute succeeded.
- **409:** **A recompute is already running for this org.** on both the refresh card and the full-refresh hook.
- Any other POST or poll failure: the existing failure toast.

The refresh card already has loading, empty, and error states for the status table. Those stay. The button stays busy from the POST through the terminal status.

### Nightly writers

| Caller | Behavior |
| --- | --- |
| `pnpm vcp:nightly` → `apps/api/src/jobs/precompute/run.ts` → `precomputeAllOrgs` → `precomputeOrgCohorts` | In-process, one org at a time (`precomputeVcpPlanner.ts:170`). Acquires the cohort lock with its own holder, renews every minute, writes intent, calls `recomputeOrgMonths`, writes completion, releases in `finally`. A lost renew stops the next month and completes as `failed`. If the lock is held, skip the cohort fill, write `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED`, and continue hours, snapshot, and the next org. Dry run does none of this. |
| Work queue `vcp.precompute` (`runVcpPrecompute`) | Same `precomputeAllOrgs` path, one org id. The skip rule is the same. |
| Work queue kind `rpt.patient_cohorts_recompute` (new) | The HTTP 202 worker. Described under "Lock handoff". |

`POST /api/rpt/provider-assignments/suggestions/apply` can update appointment-type mappings. When the body includes appointment types it already calls `assertUnrestrictedNonclinical` (`rptController.ts:779-785`). This card does not change it.

### `PATCH /api/cdr/appointment-types/:slug`

Guard today: `requireAnyFeature` of `org-admin.users.manage` or `org-admin.locations.manage` (`apps/api/src/routes/cdr.ts:35-38` and `:73`). This card adds `assertUnrestrictedNonclinical` and moves the one audit to before the save.

| Caller | What it sends |
| --- | --- |
| `packages/api-client` `patchAppointmentTypeMapping` (`packages/api-client/src/cdr.ts:440-445`) | `PATCH /api/cdr/appointment-types/:slug`. Signature unchanged. |
| `usePatchCdrAppointmentTypeMappingMutation` (`apps/web/src/hooks/useCdrAppointmentTypeMappings.ts:15-40`) | The only web caller. Still invalidates `['cdr', 'appointment-types']` on success. |

Screens: `/appointment-types` and `/admin/orgs/:slug/appointment-types`, both through `AppointmentTypeMappingAdmin` (single-row key, single-row payer channel, and bulk apply at `AppointmentTypeMappingAdmin.tsx:121`). The controls are disabled when the session scope is `units` or `none`. A missing `nonclinicalScopeKind` is treated as unrestricted in the UI (`:69-71`). The server uses the resolved principal scope, not that fallback.

No other client method calls this PATCH.

## Lock handoff

The HTTP request and the worker share one holder id. The work-queue row's own `holder` column (set when the worker claims the row) is a different string. Cohort renewal and release use only the id from the payload.

1. After authz and month resolution, the request generates `lockHolder` (random, not a user id).
2. `acquire` inserts the lock row for `effectiveOrgId` with that holder and `expires_at = now + 5 minutes`. A held, unexpired row returns busy. The route responds **409** and writes no intent.
3. Intent audit. Fields are the ledger rows A2–A5 and A8. Failure here releases the lock and does not enqueue. No cohort write.
4. `enqueueScheduledWork` for kind `rpt.patient_cohorts_recompute`. Payload: `lockHolder`, `from`, `to`, `oldVersion`, `newVersion`, `environment`, `commitSha`, `actorUserId`, `actorOrgId`, `effectiveOrgId`, `actingAsUserId`, `requestId`. No patient fields. The kind joins `SCHEDULED_WORK_KINDS` and `dispatchScheduledWork`. The existing work-queue process (`apps/api/src/jobs/work-queue/run.ts`) claims it. No new table and no new ECS service. `kind` is already `varchar(64)`.
5. On a successful insert the route returns **202** `{ slug }` and does **not** release the lock. The worker's `finally` is the release for this path.
6. If the insert throws, or the unique open slot (`org_id`, kind) is already pending: release the lock, write completion `outcome: 'failed'` (retry once, Question 7), and do not return 202. A unique-slot conflict is **409** with the Question 4 message, because a run for this org is already queued. Any other insert failure is **500**.

Worker (`runScheduledWorkHandler` for the new kind):

1. Read `lockHolder` from the payload. Do not call `acquire`.
2. Renew immediately. Zero rows means the lock was lost (the five minutes elapsed, or another holder took the expired row). Mark the work row `failed`, write the failed completion from the payload fields, and return without calling `recomputeOrgMonths`. `finally` releases only if `holder` still matches, which it will not, so the new holder stays.
3. Start a one-minute renew timer. Each tick is the same conditional update. A lost renew sets the flag that `throwIfLostLock` checks before the next month, same shape as `throwIfLostLease` in `recomputeOrgMonths`.
4. On success, write the completion with the repeated intent fields plus `monthsVisited`, `rowsDeleted`, `rowsInserted`, and `outcome: 'succeeded'`. `recomputeOrgMonths` must return those three counts. The completion insert retries once (Question 7). If both attempts throw, log an error-level line with org id, work slug, and the error name, mark the work row `failed`, and do not set `succeeded`.
5. On a thrown recompute, write completion `outcome: 'failed'` with the counts of months already visited, then mark the work row `failed`.
6. `finally`: clear the timer, then `DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ? AND holder = ?`.

The nightly in-process path uses the same acquire, renew, stop-on-loss, completion, and `finally` release. It does not enqueue.

## Invariants

1. A cohort membership write from the queued worker or from `precomputeOrgCohorts` happens only after that run's intent has committed, and only while renew still finds the same `lockHolder`.
2. A missing audit writer, or a thrown intent insert, leaves cohort tables unchanged, enqueues nothing, and releases the lock when the request had acquired it.
3. The request releases the lock when the intent fails or the queue insert fails. After a successful enqueue, only the worker's `finally` releases it, and only when `holder` matches.
4. A second recompute for the same org receives **409** and changes no rows. A different org is not blocked.
5. An expired row can be taken. The previous holder's `finally` does not delete the new row. A lost renew writes no further month.
6. One invocation reads and writes one org. The HTTP org and the status read org are `principal.effectiveOrgId`.
7. There is no maximum month count. A long range is accepted, queued, and audited.
8. `oldVersion` and `newVersion` on the intent equal `PATIENT_COHORT_COMPUTATION_VERSION` from the build that handled the POST. The body cannot change them. The completion copies the intent's values.
9. `assistant_bearer` receives 403 and creates no lock, no intent, and no work row.
10. An org admin whose resolved scope is `units` or `none` receives 403 on recompute, on the status read, and on the appointment-type PATCH, and none of those calls change a cohort or mapping row. The 403 fixtures are orgs that use nonclinical grants and have an active operating unit. The test asserts that setup before the status assertion (AC4, AC6).
11. An unrestricted human org admin with the feature grant receives **202**, an intent row, and a queued work row (M1). The PATCH still returns 200 and one audit row (M2).
12. The appointment-type audit resource id is the type's primary key. A 404 for an unknown slug happens before the audit and before the save. The PATCH writes one audit row.
13. Intent, completion, skip audit, status JSON, and error logs contain no patient data. Completion counts are `monthsVisited`, `rowsDeleted`, and `rowsInserted`.
14. The status read for a slug outside `effectiveOrgId` is 404.
15. A failed completion insert, after one retry, leaves the run `failed`. The status read does not report `succeeded`. The orphaned intent is the evidence.
16. A nightly lock conflict skips only that org's cohort fill and writes one skip audit. Hours, snapshot, and later orgs still run.
17. The controller does not read `X-Org-Context` and does not touch TypeORM. Lock, enqueue, renewal, and completion live in services (R3.2, R3.4). `rptController.ts` is already past the 500-line review signal (R3.7). The new orchestration does not grow it further.
18. Lazy cohort fill does not take this lock in this card. The performance doc records the follow-up (Question 9).

## Attack surface

| Surface | What goes wrong today | What the change closes |
| --- | --- | --- |
| Optional audit | Both handlers skip the audit when `req.audit` is missing, and both write it after the mutation. | Intent first, fail closed. A test removes the writer and asserts no queue row and no membership change. |
| Appointment-type resource | `resourceId` is `p.userId`. | Resource id is the type primary key. One entry, before the save. |
| Location scope on an org-wide mapping | Any caller who passes the feature guard can remap every type in the org. | `assertUnrestrictedNonclinical` before the read-for-update. AC4. |
| Unbounded concurrent recompute | Any number of tasks can run `recomputeOrgMonths` for one org inside the request. | Shared row lock. Second caller gets 409 and changes nothing. |
| Lock released before the worker runs | A request-scoped `finally` would drop the lock in the gap before the worker, and a second request could write. | The request keeps the lock after a successful enqueue. The worker renews the handed-off holder. |
| Lock leak | A thrown queue insert, or a worker crash, could stick the row. | Failed enqueue releases in the request. The worker releases in `finally`. Expiry is five minutes without a renew. |
| Lost lock mid-run | A long range outlives the TTL. Another task can take the row and both would write. | Minute renew. Zero-row renew stops the next month. |
| Stolen release | `finally` deletes whatever row is there. | Delete matches `holder`. |
| Cross-org by run id | A slug is unguessable but must not be a global key. A caller in org A who learns org B's slug must not read B's status. | Status query filters `org_id = effectiveOrgId`. Miss is 404. |
| Cross-org write | A body org id, or one nightly lock covering two orgs, would. | Org comes from the principal or from the single id the loop already passes. |
| Version spoof | `.strict()` 400s `version` today, which hides the bug AC8 describes. | Schema accepts `version`. Handler discards it. Intent shows the constant. |
| Non-human principal | `assistant_bearer` can call `/api` with the user's grants. | 403 before lock and audit, on POST and on the status read. |
| PHI in the audit or the status body | Cohort computation reads patient membership. | Allow-list in A8. Tests assert the details object and the status JSON have no patient keys. |
| Queue insert failure after intent | The intent would claim a run that never starts, and the lock would stick. | Release, failed completion, no 202. |
| Completion insert failure | A success status with no completion row would hide the gap. | One retry, then `failed` and an error log. Never `succeeded`. |
| Nightly skip silence | A locked org could look like a successful empty fill. | One skip audit, cohort counts stay 0, the loop continues. |
| Lazy fill | `inFlightEnsures` is process-local. Off in prod, so this card does not change it. | Follow-up note: turning the flag on requires this same lock first. |
| Wizard apply | A different route, already unrestricted when appointment types are in the body. | No change. |

## Implementation shape

### Version constant

Add `PATIENT_COHORT_COMPUTATION_VERSION` beside the cohort writer (`PLANNER_SNAPSHOT_COMPUTATION_VERSION` in `vcpPlannerMetricSnapshot.ts` is the precedent). The POST sets both audit versions from that constant. QVR-83 replaces that assignment when its column exists. This card does not look for the column.

### Request schema and 202 body

`recomputeRptPatientCohortsRequestSchema` gains optional `version` and stays strict otherwise. The controller drops `version` before the service sees the body.

New types in `@quiver/types`: `RecomputeRptPatientCohortsResponse` `{ slug: string }` and `RptPatientCohortRecomputeStatusResponse` with `slug`, `status`, `outcome`, and the three nullable counts. The public handle is the slug.

### Lock table

Migration `1745645100117` (next after `AssistantOauthGrant1745645100116` on this tip; take the next free number if master moves). `CREATE TABLE` only, registered in `apps/api/src/db/data-source.ts`, so `pnpm migration:lint` stays expand-only. Columns: `org_id` PK, `holder` varchar(128), `acquired_at`, `expires_at`. No patient columns.

Service: `acquireOrgCohortRecomputeLock`, `renewOrgCohortRecomputeLock`, `releaseOrgCohortRecomputeLock`, with an injected clock. Renew and release are conditional on `holder`.

### HTTP handler order

Principal present, reject non-session `authn`, `assertUnrestrictedNonclinical`, parse and drop `version`, resolve months, reject `from > to`, then the handoff steps above. A 403 does not acquire and does not write an intent. The existing `AUTHZ_FORBIDDEN` scope denial stays.

`recomputeOrgMonths` returns `{ monthsVisited, rowsDeleted, rowsInserted }`. `materializeOrgMonth` reports the member rows it deleted and inserted. The HTTP handler does not call `recomputeOrgMonths`.

### Appointment-type PATCH

Order: principal, `assertUnrestrictedNonclinical`, slug param, parse body, load the org-scoped row, 404 if missing, one audit with `resourceId` = `type.id`, then `save`. If `req.audit` is missing or `log` throws, `save` is not called. The action string does not change.

The list route is unchanged.

### Docs

- `docs/vcp-planner-performance.md` — HTTP recompute returns 202 and the work-queue worker holds the lock; the nightly fill uses the same lock, skips a held org, and has no month cap. Follow-up sentence for Question 9. This page is not in the operator-docs manifest.
- `docs/identity-and-auth-architecture.md` §8.4 — `RPT_PATIENT_COHORTS_RECOMPUTE_INTENT`, `RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED`, and `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED`. This page is in the manifest. The implementation runs `pnpm updocs`.
- `docs/clinical-data-repository-architecture.md` §11 — the appointment-type update is one audit row, written before the save, resource id the type. Manifest page. Same `pnpm updocs`.
- `docs/vcp-planner-data-and-attribution.md` — staff see "Recompute started", then the outcome from the status read, and "A recompute is already running for this org." when one is in progress. Manifest page. Same `pnpm updocs`.

No new doc file. No training page.

## Tests in

CI MySQL is `pnpm test:integration` (`apps/api/vitest.integration.config.ts`). Fixtures are synthetic orgs, users, and appointment types. No `_sandbox`, no `_localdata`, no patient names or real ids (R10.7). Each test is named for the rule. Each one fails if the guard it names is removed (R10.1, R10.2, R10.5).

Shared fixture for AC4 and AC6: a practice org that uses nonclinical grants, plus at least one active operating unit. The test asserts `orgUsesNonclinicalGrants` and the unit count before the HTTP call. Three memberships: `none`, `units` with one unit, and practice-wide (`unrestricted`).

| AC | Test | Fails when |
| --- | --- | --- |
| AC1 | Recompute POST and PATCH, with `req.audit` missing and with `log` throwing. Cohort membership is unchanged, no `scheduled_work_item` row exists, and the appointment-type key and payer channel are unchanged. The POST is an error, not 202. | The save, the enqueue, or `recomputeOrgMonths` runs without a committed audit. |
| AC2 | PATCH as an unrestricted admin. The one new `audit_log` row has `resource_type = cdr_appointment_type` and `resource_id` equal to that type's id, and `details.typeSlug` equal to the slug. `resource_id` is not the user id. There is no second audit row. | The resource id goes back to `p.userId`, or a completion row is added. |
| AC3 | Two service instances, two connections, one CI database. Instance A holds org 1. Instance B's acquire for org 1 is refused and a POST from B returns **409** with no membership change. Instance B acquires org 2 while A still holds org 1. A's worker throws; a later acquire of org 1 succeeds. A's lock is expired via the injected clock; B's acquire succeeds and becomes the holder; A's `finally` leaves B's holder in place. The proof is the lock row a connection that did not acquire can `SELECT`. | The lock is in-memory, global, not released in `finally`, or never expires. A module-level `Map` leaves no row. |
| AC3 renew | Worker renews with the payload `lockHolder` and the row's `expires_at` moves forward. A renew that affects 0 rows does not call `materializeOrgMonth`. The work row is `failed`. | Renewal is skipped, or a lost lock still writes a month. |
| AC4 | On the fixture above: `units` admin PATCH returns 403 and the mapping columns are unchanged. Practice-wide admin PATCH returns 200 and the AC2 audit row exists. Setup assertion runs first. | The scope check is removed, or the fixture is not an org that uses grants. |
| AC5 | Forced intent-insert failure: no membership change, no work row, no completion row. Success path, driven through the worker: intent `toMatchObject` on who, months, org, `oldVersion`, `newVersion`, environment, `commitSha`. Completion `toMatchObject` on those same fields plus `outcome: 'succeeded'`, `monthsVisited`, `rowsDeleted`, `rowsInserted`. Thrown recompute: completion `outcome: 'failed'`. Interrupted run: intent written, worker stopped before the completion writer. The intent row is present and no completion row exists. Details have no patient id, name, or slug key. | Intent moves after the write, intent does not fail closed, a required field is dropped, or a thrown run has no failed completion. |
| AC5 retry | Completion insert throws once and the retry commits: status `succeeded`, one completion row. Both attempts throw: status `failed`, no completion row, an error-level log, and the status JSON is not `succeeded`. | The handler reports success with no completion, or it does not retry. |
| AC6 | Same grant fixture. `units` → 403. `none` → 403. Unrestricted human → **202**, body `{ slug }`, intent row present, work row pending for that org. Status GET with that slug returns `pending` or a later status. `assistant_bearer` (direct and mcp) on POST and on GET → 403, no lock row, no recompute audit, no work row. A slug for another org returns **404**. | The check at `rptController.ts:626` is removed, a 202 is not audited, a non-session principal is accepted, or the status read ignores org. |
| AC7 | HTTP body cannot name a second org. The intent `resource_id` is that principal's effective org only. `precomputeAllOrgs` over two synthetic orgs acquires and releases per org in order and writes two intents. The second org still runs when the first org's lock is already held: first org's cohort function is not called, a skip audit exists for it, and the second org gets its own lock and its own intent. A 36-month range on an org with no hearing-test rows returns **202**, and the intent records that `from` and `to`. | One lock or one audit covers both orgs, a held lock aborts the rest of the nightly org or the next org, or a long range is rejected. |
| Q1 queue | Queue insert throws after the intent. The lock row is gone, a completion row says `failed`, the response is not 202, and no extra work row remains. | The lock sticks, or the route returns 202 without a row. |
| Q4 toast | Web test for `RptPatientCohortRefreshCard` and `usePatientCohortFullRefresh`: a 409 surfaces "A recompute is already running for this org." A 202 surfaces "Recompute started" and does not invalidate the cohort or planner queries until the status read returns `succeeded`. | The 409 uses the generic failure toast, or invalidation runs on the 202. |
| AC8 | POST body `{ from, to, version: 999 }` returns 202. Intent `oldVersion` and `newVersion` equal `PATIENT_COHORT_COMPUTATION_VERSION` and are not 999. A second request with `version: 'from-the-client'` behaves the same. The worker's completion copies those intent versions. | The handler or the worker reads the body version. |

Unit tests that stay, and are not the AC proof: `rptPatientCohortsService.test.ts` (month walk, lost-lock stop, and the three counts) and the schema tests in `packages/types/src/api/__tests__/rptPatientCohorts.test.ts`, extended so a `version` field parses and an unknown other key still fails.

## Tests out

- A test that a long range returns 400. That would encode the month cap M3 removed.
- A test that a non-operator org admin is denied recompute. M1 keeps that access.
- A test that `user_location` membership grants or denies the PATCH. Identity §6.3 says that table is not the boundary.
- A test that reads or writes a definition-version column. The column is not on this tip.
- A test that lazy fill takes the cohort lock. Question 9 leaves that path unchanged. The doc sentence is the follow-up.
- A test that a dry run writes a skip audit.
- Terraform, IAM, KMS, and any AWS role assumption.
- PHI fixtures, screenshots, or log excerpts in the pull request.

## Done bar for the implementation pull request

Not this pull request.

1. The public run handle is the work-item slug. No numeric id in the 202 body or the status body.
2. POST and GET sit on the existing rpt feature guard, plus the human check and `assertUnrestrictedNonclinical`. The PATCH keeps its feature guard and gains the same scope check.
3. `packages/api-client` grows `getPatientCohortRecompute`, and `recomputePatientCohorts` returns `{ slug }`. The screens import those methods through the hooks above.
4. Every screen in the caller table shows Recompute started, polls to a terminal status, invalidates only after `succeeded`, and shows the 409 sentence from the refresh card and the full-refresh hook. Loading, empty, and error on the cohort card stay.
5. The four doc edits above, then `pnpm updocs`.
6. Intent, completion, and the nightly skip emit audit rows with actor, effective org, resource, and action. No PHI in `details` or in the status JSON.
7. The test table above. A helper unit test alone is not done.
