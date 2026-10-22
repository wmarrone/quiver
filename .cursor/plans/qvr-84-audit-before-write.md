# QVR-84 audit-before-write and per-org lock

Plan only. No application code in this change.

Checked against master `68d37a9b` (merge of PR #36, which added `docs/research/QVR-83.md` and no schema). The card's basis commit is `ab1698a`. On this tip, `recomputePatientCohorts` is still `apps/api/src/controllers/rptController.ts:622-693`, and `patchMapping` still audits after the save with `resourceId: p.userId` (`apps/api/src/controllers/cdrAppointmentTypeController.ts:12-78`). Round 2 folds the send-back on plan head `2c1c241b`. Round 3 folds Bob's re-check of head `9e259604`. Blackhat is OK at that SHA. F3 and the doc notes are folded here. Blackhat does not re-review this round. Bob is OK on craft at `8a0268e2`, on the condition of the Coverage at review paragraph.

Linear MCP is not signed in on this cloud agent, so this plan did not read the live card. The locked spec is the copy the session named. `docs/research/QVR-83.md` is evidence that the cohort definition-version column is still absent. It is not a work order.

The nine questions are answered. Blackhat BH-84-P1 through P8 and Bob's ten items are folded below, then Bob's round-3 re-check. This file is the build contract for the implementation pull request.

## Round 2 folds

| Id | Where this plan answers it |
| --- | --- |
| BH-84-P1, Bob 1 | Lock handoff — pending TTL and the staff wait |
| BH-84-P2 | Lock handoff — plain insert, lock refuses first |
| BH-84-P3, Bob 2 | Work-queue kind |
| BH-84-P4 | Fence inside the month write |
| BH-84-P5 | Version check at claim |
| BH-84-P6, Bob 5, Bob 6 | Audit identity |
| BH-84-P7 | Non-session allow-list |
| BH-84-P8 | Status kind, PATCH `none`, lock-holder secrecy |
| Bob 3 | Status never reports succeeded |
| Bob 4 | Status follows the lock |
| Bob 7 | Units |
| Bob 8 | Appointment-type PATCH |
| Bob 9 | Tests in |
| Bob 10 | Coverage |
| Wording | Wording fixes |

## Round 3 folds

Bob's re-check of `9e259604`. Blackhat's F1 and F2 are the same gaps as Bob 4 and Bob 3. F3 is the `lockHolder` wording. No CI or vitest coverage config changes in this card.

| Id | Where this plan answers it |
| --- | --- |
| Bob 1 | Coverage at review — command-line flags, table in the implementation PR, under 90% blocks merge |
| Bob 2 | Fence inside the month write — `{ fence: { holder } }` |
| Bob 3, Blackhat F2 | Status follows the lock — this run's holder |
| Bob 4, Blackhat F1 | One completion per run |
| Bob 5 | Work-queue kind — first-pass drain |
| Wording | Units — `scheduledWorkHandlers.ts` |
| Blackhat F3 | Audit identity — the builder rejects `lockHolder` |
| Notes | Docs — light kind, and the 409 after a nightly takeover |

## Answered questions

**Question 1. The HTTP recompute runs off the request.**

There is no month cap, so the work does not stay inside the POST. The route does authz, takes the lock, writes the intent entry (fail closed), inserts the run, and returns **202** with the run id. The run id is `scheduled_work_item.slug` (opaque, 24 characters). The response does not include the numeric primary key.

The work queue drains on `rate(30 minutes)` (`infra/envs/prod/work_queue.tf:52`, `infra/envs/test/work_queue.tf:51`). The lock's first TTL covers that wait. The five-minute TTL starts when the worker claims the row. See "Lock handoff".

Screens tell staff the run is queued and can take about 45 minutes. They learn the outcome from the status read. Cache invalidation runs only after a derived status of `succeeded`.

The worker becomes the lock holder because the request generates the holder id, stores it on the lock row, and copies that same id into the work payload. The worker renews and releases that id. It does not acquire a second lock.

If the insert fails after the intent is written, the request releases the lock (holder match) and writes the intent's completion with `outcome: 'failed'`. It does not return 202.

**Question 2. A held lock skips that org's cohort fill.**

The nightly loop keeps going. It skips cohort recompute for the locked org, writes the skip audit (Question 5), and still runs the rest of that org (hours and the planner snapshot) and then the next org. The lock is a new table, `rpt_org_cohort_recompute_lock`. It does not reuse `cdr_org_ingest_lease`.

**Question 3. Two TTLs. Renewal checks expiry and owner.**

Pending, from the 202 until the worker claims: `COHORT_RECOMPUTE_PENDING_TTL_MS = 45 * 60 * 1000`. That is the 30-minute EventBridge cadence plus 15 minutes for the task to start and for this kind's own first pass. The budget is not "one pass of eight mixed items." `listDuePendingWork` orders by `id ASC` (`scheduledWorkQueue.ts:415-419`), and a light weight only skips the ingest lease. This kind is drained in its own first pass, the way NOAH events already are (Work-queue kind). If that pass still misses the window, the claim fails closed with `lock_expired_before_start`.

Running, from the claim until `finally`: `COHORT_RECOMPUTE_RUNNING_TTL_MS = 5 * 60 * 1000`, renewed every `COHORT_RECOMPUTE_LOCK_RENEW_MS = 60 * 1000`. A live writer keeps the lock by renewal. A dead holder frees the org within five minutes (AC3).

Every renew and every fence requires `holder` match **and** `expires_at > NOW(3)`. An expired row does not renew, even if nobody else has taken it. A thrown renew counts as lost once the last successful renew is older than the running TTL minus one renew interval (four minutes).

**Question 4. Refusal is 409.**

`409` with problem type `/problems/conflict`. The refresh card and `usePatientCohortFullRefresh` both show **A recompute is already running for this org.** The second request leaves no intent and no lock of its own. Other failures use **Patient cohort recompute failed.** The old sentence about a browser timeout is removed.

**Question 5. A nightly lock skip writes one audit row.**

Action `RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED`. No patient data. Unattended actor user is null. `actor_org_id` is `getAuthSystemAuditOrgId()`. `effective_org_id` is the practice. `details.systemActor` is the fixed job name plus environment (Audit identity). Details also carry `reason: 'lock_held'` and the month window. This is one row, because no cohort write was attempted. A dry run still takes no lock and writes no audit.

**Question 6. The completion entry repeats the intent and adds counts.**

Both rows carry `details.runSlug`. The completion repeats who (actor, home org, effective org, acting-as), months (`from`, `to`), org, `oldVersion`, `newVersion`, environment, and the intent's commit SHA. It adds `outcome` (`succeeded` or `failed`), `monthsVisited`, `rowsDeleted`, and `rowsInserted`. Counts only. No patient ids. The audit builder rejects a details object that contains `lockHolder`.

**Question 7. Retry the completion insert once.**

One retry. If the second insert fails, the handler returns outcome `completion_audit_failed`. `workOutcomeFailed` treats that as failure, so `runOne` stores status `failed` (`runWorkQueueTick.ts:170-179`). The status read never reports `succeeded`. The intent with no completion is the accepted evidence. An error-level log names the org id, the run slug, and the error name.

**Question 8. The appointment-type PATCH writes one before-write entry.**

Only recompute writes two (intent and completion).

**Question 9. Lazy fill stays out of scope.**

`ensureOrgCohortMonths` and `inFlightEnsures` stay as they are while `isVcpPlannerLazyMaterialize` is off in prod. Unset, that function is true outside prod (`env.ts:600-605`): it returns true when `VCP_PLANNER_LAZY_MATERIALIZE` is empty and `getEnvName()` is not `prod`. Dev, test, and local fill on the request path. The lazy call `materializeOrgMonth(dataSource, orgId, year, month)` at `vcpPlannerPatientCohortFacts.ts:136` stays a four-argument call, with no holder, in those environments too. Follow-up, written into `docs/vcp-planner-performance.md`: if that flag is on, `ensureOrgCohortMonths` must take `rpt_org_cohort_recompute_lock` before `materializeOrgMonth`. The in-process map is not that lock. Build notes records the default.

## Wording fixes

- Body `version` is `z.unknown().optional()`. AC8 sends both `999` and `'from-the-client'`. Every other extra key still fails `.strict()`.
- `RPT_PATIENT_COHORTS_RECOMPUTED` (`rptController.ts:679`) is retired. Nothing else references it. The three new action names replace it.
- The non-session check is the allow-list in BH-84-P7.
- Status JSON `status` is the derived work-row status (`pending`, `running`, `succeeded`, `failed`, `interrupted`). Status JSON `outcome` is the work-row code (`completed`, `cohort_lock_lost`, `lock_expired_before_start`, `completion_audit_failed`, `version_changed`, `malformed_payload`, `interrupted`). The completion audit's `outcome` is only `succeeded` or `failed`. Those two words are not the status JSON `outcome`.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| M1 | Org admins keep `POST /api/rpt/patient-cohorts/recompute`. The route stays on `requireFeature('org-admin.locations.manage')` (`apps/api/src/routes/rpt.ts:7-24`). It does not become operator-only. | Mark, 17 Oct. AC6. |
| M2 | Only an org admin with full location access can `PATCH /api/cdr/appointment-types/:slug`. Membership `none` and `units` both get 403. | Mark, 17 Oct. AC4. Bob 8. |
| M2b | Full location access is `nonclinicalScope.kind === 'unrestricted'` via `assertUnrestrictedNonclinical`. `user_location` is not an access boundary (identity §6.3). | Identity §6.3. |
| M3 | No month cap. One org per run. Per-org lock, then an audit written before the cohort write, failing closed. The HTTP run is queued. | Mark, 17 Oct. AC1, AC3, AC5, AC7. |
| L1 | New table `rpt_org_cohort_recompute_lock` (`org_id` primary key, `holder`, `acquired_at`, `expires_at`). Not `GET_LOCK`. Not `cdr_org_ingest_lease`. | Question 2. AC3. |
| L2 | Acquire inserts, or updates where `expires_at <= NOW(3)`. Release and renew match `holder` and, for renew, `expires_at > NOW(3)`. A takeover is not cleared by the previous holder's `finally`. | AC3. BH-84-P1. |
| L3 | Pending TTL 45 minutes. Running TTL 5 minutes, renewed every minute, only while unexpired. Production uses the database clock. Tests pass an injected clock. | Question 3. BH-84-P1. BH-84-P4. |
| A1 | Recompute audit is two rows, both with `details.runSlug`. The intent is written after the lock is held and before the insert and before any cohort write. The PATCH stays one before-write entry. | AC1, AC5. Question 8. Bob 5. |
| A2 | Until a definition-version column exists, both versions on the intent are `PATIENT_COHORT_COMPUTATION_VERSION`. The worker refuses the run when its own constant differs. | AC8. BH-84-P5. |
| A3 | Optional body `version` is `z.unknown().optional()` and is ignored. | AC8. Wording. |
| A4 | Environment is `getEnvName()`. The intent's commit SHA is `getCommitSha()` of the POST. A missing SHA is null. | AC5. R6.1. |
| A5 | HTTP intent uses `req.audit.log`, which already stores acting-as (identity §8.2). Worker and nightly completions use `appendAuditEvent` after it accepts `actingAsUserId`. Unattended rows set `details.systemActor` to the job name plus environment. An operator-requested `vcp.precompute` names that operator as `actorUserId`. | BH-84-P6. Bob 5. Bob 6. QVR-83-AC23c. |
| A6 | Appointment-type action stays `cdr_appointment_type.update`. Resource id is the type's numeric primary key. `details.typeSlug` keeps the public slug. | AC2. |
| A7 | Allow-list: `authn == null \|\| authn.method === 'session'`. Anything else is 403 before the lock and before either audit, on POST and on GET. | BH-84-P7. |
| A8 | Recompute `details` may carry `runSlug`, months, versions, environment, commit SHA, outcome, reason, `systemActor`, and the three counts. No patient data. The audit builder rejects a details object that contains `lockHolder`. | AC5. BH-84-P8. Blackhat F3. |
| N1 | One org per run. HTTP and the status read use `principal.effectiveOrgId`. The controller does not read `X-Org-Context`. | AC7. |
| Q4 | Second recompute is `409 /problems/conflict` at the lock, before an intent. | Question 4. BH-84-P2. |
| BH2 | `setAuditContextModeForTests` throws when the mode is not `present` and `NODE_ENV` is not `test`. Production cannot delete the writer or stub `log` through this switch. | Blackhat BH2. |
| J1 | Job audit rows are job-originated (`requestMethod` `JOB`). The `127.0.0.1` IP is a placeholder. A job has no client address. | Blackhat BH4. |

## Units

Bob 7. `rptController.ts` is 832 lines and does not gain the POST or the GET. `apps/api/src/routes/rpt.ts` points both routes at a new controller. The old `recomputePatientCohorts` method is deleted. One guarded runner serves the worker and the nightly path.

| Unit | File | Owns |
| --- | --- | --- |
| Lock repository | `apps/api/src/services/rpt/cohortRecomputeLock.ts` | Acquire, renew, release, and the in-transaction fence. Database clock in production, injected clock in tests. |
| Recompute audit | `apps/api/src/services/rpt/cohortRecomputeAudit.ts` | Intent, completion, and skip builders. The A8 allow-list lives in this one module. Every paired entry sets `details.runSlug`. Builders reject a details object that contains `lockHolder` or a patient key. |
| Fail-closed audit | `apps/api/src/services/audit/requireAuditLog.ts` | Throws `AuditUnavailableError` when `req.audit` or `req.audit.log` is missing, then awaits `log`. The PATCH and `startCohortRecompute` both use it. `auditContext.ts:12` always installs a writer on the app, so tests stub `log` to throw and, separately, delete `req.audit` before the handler. |
| Starter | `apps/api/src/services/rpt/startCohortRecompute.ts` | Lock, intent, plain insert, compensate. No HTTP types. |
| Guarded runner | `apps/api/src/services/rpt/runGuardedCohortRecompute.ts` | The only caller of `recomputeOrgMonths` for this card. Used by the work-queue handler and by `precomputeOrgCohorts`. Owns the renew timer, the cohort-lock stop, the optional ingest-lease `throwIfLostLease`, the version check, the completion retry, and the `finally` release. |
| Status | `apps/api/src/services/rpt/cohortRecomputeStatus.ts` | Read by slug, org, and kind. Derives the status from the lock. |
| HTTP | `apps/api/src/controllers/rptCohortRecomputeController.ts` | Thin POST and GET: authz, parse, one service call, map to HTTP. |
| Payload and kind | `apps/api/src/services/workQueue/scheduledWorkPayload.ts` | Kind list, weight, and the strict payload schema. |
| Work-queue handler | `apps/api/src/services/workQueue/scheduledWorkHandlers.ts` | `runPatientCohortRecompute` is the handler for this kind. `dispatchScheduledWork` gains that case and calls `runGuardedCohortRecompute`. `workOutcomeFailed` lives in this file (`scheduledWorkHandlers.ts:44`). It does not move to `scheduledWorkPayload.ts`. |
| Insert and interrupt | `apps/api/src/services/workQueue/scheduledWorkQueue.ts` | Plain insert for this kind. Terminal interrupt. Shutdown releases the cohort lock. The general due-query excludes this kind. |

`CdrAppointmentTypeMappingService.updateMapping` splits into `findActiveForOrg` and `applyMapping` (Bob 8). The controller loads, returns 404, calls `requireAuditLog`, then `applyMapping`.

## Callers

### `POST /api/rpt/patient-cohorts/recompute`

Guard: `requireFeature(dataSource, 'org-admin.locations.manage')` on the whole `/api/rpt` router, then the allow-list and `assertUnrestrictedNonclinical` in `rptCohortRecomputeController`. The handler calls `startCohortRecompute` and returns **202** `{ slug }`.

`packages/api-client` `recomputePatientCohorts` returns `{ slug: string }` (`packages/api-client/src/rpt.ts:62-65` and `:155-159` today return `Promise<void>`). `useRecomputeRptPatientCohortsMutation` does not invalidate caches when the POST fulfills.

### `GET /api/rpt/patient-cohorts/recomputes/:slug`

Same router guard, same allow-list, same unrestricted check. Lookup is `slug` **and** `org_id = principal.effectiveOrgId` **and** `kind = 'rpt.patient_cohorts_recompute'`. Any miss is **404**, including another kind's slug in the same org and another org's slug. The body is `slug`, derived `status`, work-row `outcome`, and the three counts when the completion exists. No `last_error`, no numeric id, no patient fields, no `lockHolder`.

New client method `getPatientCohortRecompute(slug, xOrgContext)`. The mutation hook polls it. No screen calls the client except through that hook.

### Screens

All seven routes go through `useRecomputeRptPatientCohortsMutation`. The hook owns polling and invalidation. `RptPatientCohortRefreshCard` and `usePatientCohortFullRefresh` own the toasts. `refreshFromEarliestData` resolves `true` only after derived status `succeeded`. `onRefreshSucceeded` (`RptPatientCohortRefreshCard.tsx:58-60`, `:96`, `:230`) fires only then, so `/appointment-types` clears its unsaved-changes guard only then (`AppointmentTypeMappingAdmin.tsx:72-79`, `:390-399`).

| Screen | Route |
| --- | --- |
| Appointment types | `/appointment-types` — refresh card (`{ from, to }`), full refresh (`{}`), wizard at step 2. |
| Admin appointment types | `/admin/orgs/:slug/appointment-types` — same component, inside `AdminGate`. |
| Patient cohort cache | `/admin/orgs/:slug/cohort-cache` — refresh card only. Inside `AdminGate`. Does not call the PATCH. |
| Reporting hours | `/reporting-hours` — wizard → full refresh. |
| Admin reporting hours | `/admin/orgs/:slug/reporting-hours` — same wizard. |
| Locations | `/locations` — `LocationList` mounts the wizard at step 1. |
| Admin locations | `/admin/orgs/:slug/locations` — same list and wizard. |

What staff see:

- **202:** toast **Recompute queued. It starts on the next background pass (about 45 minutes).** The card keeps that sentence while the derived status is `pending`. The button stays busy from the POST through the terminal status.
- Poll every 30 seconds while `pending`, then every 2 seconds while `running`. Stop on a terminal status or on unmount.
- **`running`:** the card says **Recompute running.**
- **`succeeded`:** success toast, then `onRefreshSucceeded`, then invalidate `['rpt', 'patient-cohorts']` and `['vcp', 'planner', 'actuals']`.
- **`failed` or `interrupted`:** **Patient cohort recompute failed.** Do not invalidate. Do not call `onRefreshSucceeded`. Do not say the recompute succeeded.
- **409:** **A recompute is already running for this org.**

### Nightly writers

| Caller | Behavior |
| --- | --- |
| `pnpm vcp:nightly` → `precomputeAllOrgs` → `precomputeOrgCohorts` | Calls `runGuardedCohortRecompute` in process, one org at a time (`precomputeVcpPlanner.ts:170`). The runner acquires, renews, writes intent and completion, and releases in `finally`. A held lock skips the cohort fill, writes the skip audit, and continues hours, snapshot, and the next org. An expired HTTP handoff is a takeover: nightly acquires, and the old pending work row stays until the next queue tick fails it. Dry run does none of this. `systemActor` is `vcp-nightly:` plus `getEnvName()`. |
| Work queue `vcp.precompute` | Same runner, one org id. Unattended `systemActor` is `work-queue:vcp.precompute:` plus `getEnvName()`. When `requestedByUserId` is set (operator screen, `operatorBackgroundWorkController.ts`), that user is `actorUserId` and `systemActor` is omitted. |
| Work queue `rpt.patient_cohorts_recompute` | The HTTP worker. It does not acquire. It calls the runner with the payload's holder. |

After a nightly takeover, a new POST can receive **409** for up to one queue cycle. While nightly still holds the lock, acquire refuses. After nightly releases, the old pending row still occupies the unique open slot, so the plain insert refuses until the next tick's first pass claims that row and fails it with `lock_expired_before_start`. The 409 clears on its own. Staff retry. No one deletes the row by hand.

`POST /api/rpt/provider-assignments/suggestions/apply` is unchanged. It already calls `assertUnrestrictedNonclinical` when the body includes appointment types (`rptController.ts:779-785`).

### `PATCH /api/cdr/appointment-types/:slug`

`requireAnyFeature` of `org-admin.users.manage` or `org-admin.locations.manage` stays (`apps/api/src/routes/cdr.ts:35-38` and `:73`). The handler adds `assertUnrestrictedNonclinical`.

`findActiveForOrg` then 404, then `requireAuditLog` with `resourceId` = `type.id`, then `applyMapping`. A missing writer or a thrown `log` means `applyMapping` is not called.

Callers are unchanged: `patchAppointmentTypeMapping` (`packages/api-client/src/cdr.ts:440-445`) and `usePatchCdrAppointmentTypeMappingMutation` (`apps/web/src/hooks/useCdrAppointmentTypeMappings.ts:15-40`). Screens are `/appointment-types` and `/admin/orgs/:slug/appointment-types`. The UI disable on `units` and `none` (`AppointmentTypeMappingAdmin.tsx:69-71`) is not the control.

## Lock handoff

### Pending TTL and the staff wait

BH-84-P1 and Bob 1. Between the 202 and the claim, nobody is inside the process to renew. A five-minute lock would die, a second click or the nightly job would take it, and the worker's first renew would fail. Most screen runs would fail that way.

The insert sets `expires_at` to database `NOW(3)` plus 45 minutes. A second POST during that window gets **409** at acquire, before it writes an intent. At minute 10 the lock is still held. At minute 31 the worker can still claim, switch the row to the five-minute TTL, and finish the recompute. Staff see the queued sentence above for that wait.

The worker's first act after `markWorkRunning` is a renew that sets `expires_at` to `NOW(3)` plus five minutes, with `AND expires_at > NOW(3) AND holder = ?`. That renew is the switch from the pending TTL to the running TTL. Zero rows means the handoff expired. The handler returns `lock_expired_before_start`, writes a failed completion with that reason, and writes no cohort rows.

When a later POST takes over an expired handoff, `startCohortRecompute` updates the old row only with `WHERE status = 'pending'` (the same condition `markWorkRunning` already uses, `scheduledWorkQueue.ts:434-449`). The outcome on that update is `lock_expired_before_start`. It writes that run's failed completion only when the update affected exactly one row and no completion exists yet for that `runSlug`. Zero rows means the worker already claimed it, and this request writes no completion for the old run. Then it writes the new intent and inserts the new row. See "One completion per run."

### Plain insert, lock refuses first

BH-84-P2. `enqueueScheduledWork` is `INSERT … ON DUPLICATE KEY UPDATE` (`scheduledWorkQueue.ts:152-178`). For a kind other than visit dates it keeps the existing payload and returns the existing slug. It does not throw. A second caller would get 202 for the first run, leave an orphan intent, and leave a lock nobody releases.

This kind does not call `enqueueScheduledWork`. `insertCohortRecomputeWork` is a plain `INSERT`. HTTP passes no job-audit write (`recordJobAudit` does not apply). The lock acquire runs **before** the intent and **before** the insert.

- Lock held: **409**. No intent. No insert. The existing payload's `lockHolder` is unchanged. The second request inserts no lock row.
- Lock free, but a pending row still exists (the takeover case above is the only path that replaces it): a duplicate-key error from the plain insert is **409**, the new lock is released, and the new intent gets a failed completion. The existing payload is not rewritten.
- Any other insert failure: release the lock, failed completion, **500**, no 202.

`lockHolder` is compared inside the service. It is not logged and not copied into audit details.

### Work-queue kind

BH-84-P3 and Bob 2.

- Add `rpt.patient_cohorts_recompute` to `SCHEDULED_WORK_KINDS` and to the hard-coded list in `isScheduledWorkKind` (`scheduledWorkPayload.ts:61-67`). Missing it makes dispatch return `unknown_kind`.
- `scheduledWorkWeight` returns `'light'` for this kind by name. It does not fall through to the heavy default (`:55-59`). Light means `runOne` does not take the six-hour ingest lease (`runWorkQueueTick.ts:134-153`). Light does not move the row ahead of a heavy `vcp.precompute` with a lower id. The first pass below is what keeps the 45-minute budget.
- `runWorkQueueTick` drains this kind in its own first pass, the same shape as NOAH (`runWorkQueueTick.ts:76`, `drainDue(…, 'noah_es.drain_events')`). Order in the tick: the NOAH pass, then `drainDue(…, 'rpt.patient_cohorts_recompute')`, then the two general drains. The general drains exclude this kind as well as `noah_es.drain_events`. `listDuePendingWork` takes a single `excludeKind` today (`scheduledWorkQueue.ts:411-413`), so that argument becomes a list. The dedicated pass uses the same cap of 8. A pending recompute whose id sits behind eight heavy rows is still claimed in that pass. Rows left past the cap wait for the next tick's first pass, not for the heavy rows in this tick. A claim that misses the 45 minutes still returns `lock_expired_before_start` and writes no cohort rows.
- `interruptRows` (`scheduledWorkQueue.ts:515-555`) does not re-enqueue this kind. Visit dates stay the only kind that copies a payload forward. This kind's interrupt is terminal: status `interrupted`, outcome `interrupted`, no successor, no empty payload. The reclaimer writes a failed completion from the stored payload only when none exists yet for that `runSlug`. Staff retry with a new click.
- `shutdownWorkQueue` (`runWorkQueueTick.ts:210-217`) releases the cohort lock for in-flight rows of this kind, matching the payload `lockHolder`. It does not delete a row owned by someone else. It writes a failed completion only when none exists yet for that `runSlug`.
- The handler is `runPatientCohortRecompute` in `scheduledWorkHandlers.ts`. It parses the payload with a strict Zod schema (holder, months, actor ids, versions, environment, commit SHA, `runSlug`) and calls `runGuardedCohortRecompute`. A malformed payload returns `malformed_payload` and writes no cohort rows.

### Fence inside the month write

BH-84-P4 and Bob 2. The renew timer is not the fence. The fence is an option the guarded runner must pass. `materializeOrgMonth` keeps writing when the option is absent, which is the lazy path.

`recomputeOrgMonths` already takes `{ throwIfLostLease }`. Add `fence?: { holder: string }` on that options object. `runGuardedCohortRecompute` always passes `fence: { holder }` with this run's holder. `recomputeOrgMonths` forwards it. The signature of the month write becomes `materializeOrgMonth(dataSource, orgId, year, month, options?: { throwIfLostLease?: () => void; fence?: { holder: string } })`. The call at `rptPatientCohortsService.ts:108` that passes `stop` as a bare function moves that callback onto `options.throwIfLostLease`. Callers that omit `fence` do not run the lock `SELECT`.

The lazy fill stays a four-argument call (`vcpPlannerPatientCohortFacts.ts:136`). This card does not add a holder there. QVR-83-AC22 stamps the definition version inside this same function. The optional fence stays optional so that stamp does not force a holder onto the lazy path.

When `options.fence` is present, the transaction runs this before the member delete:

```sql
SELECT holder, expires_at
FROM rpt_org_cohort_recompute_lock
WHERE org_id = ?
FOR UPDATE
```

Abort the transaction unless `holder` matches and `expires_at > NOW(3)`. The row lock is held until commit, so a takeover waits. Production uses `NOW(3)` from that connection. Tests bind the injected clock in place of `NOW(3)` for that call.

A renew that affects zero rows sets the lost flag immediately. A renew that throws does not. It sets the lost flag once the last successful renew is older than four minutes. The next month is not started. The in-transaction fence still runs for a runner that passed `fence`, so a takeover between timer ticks aborts that month even if the flag was not set yet. The AC3 fence test drives `runGuardedCohortRecompute` and fails if that runner stops passing `{ fence: { holder } }`.

### Version check at claim

BH-84-P5. After a successful first renew and before any month write, the runner compares its `PATIENT_COHORT_COMPUTATION_VERSION` with the payload's `newVersion`. A mismatch returns `version_changed`, writes a failed completion, and writes no cohort rows. That completion repeats the intent fields, sets `outcome: 'failed'`, `reason: 'version_changed'`, and records the worker's own `getCommitSha()` as `workerCommitSha`. Counts are zero.

### Status never reports succeeded

Bob 3. `runOne` stores `succeeded` unless `workOutcomeFailed(outcome)` is true (`runWorkQueueTick.ts:170-179`). Today that function is only `handler_failed` and `unknown_kind` (`scheduledWorkHandlers.ts:44-46`). Extend it so these also count as failed: `cohort_lock_lost`, `lock_expired_before_start`, `completion_audit_failed`, `version_changed`, `malformed_payload`. The AC3-renew and AC5-retry tests drive `runWorkQueueTick` / `runOne`, not the handler alone.

The status reader still refuses `succeeded` unless a completion row for that `runSlug` has `outcome: 'succeeded'`. A work row that says `succeeded` without that completion is returned as `failed`.

### Status follows the lock

Bob 4 and Blackhat F2. `reclaimStaleRunningWork` waits `WORK_QUEUE_HEARTBEAT_STALE_MS` (six hours, `scheduledWorkPayload.ts:5`) before it notices a dead worker. The status reader does not. The lock table is keyed on `org_id` only (L1), so "the org has a lock" is the wrong check. After a crash, the nightly job or another POST can hold a fresh lock for the same org. The dead run would stay `pending` or `running` until the tick reclaimed it.

For this kind, derive `interrupted` when the row is `pending` or `running`, it has no successful completion, and no unexpired lock row has **this run's** `lockHolder` from the stored payload. A missing row, an expired row, and a row owned by a different holder all count. The GET does not write the work row. The next tick's reclaimer for this kind uses that same holder check, then takes the terminal interrupt path (no successor) and writes a failed completion only when none exists for that `runSlug`. Other kinds keep the six-hour heartbeat reclaim.

### One completion per run

Bob 4 and Blackhat F1. One completion entry per `runSlug`. Four paths can write a failed completion for the same run: the worker (`lock_expired_before_start`), the takeover in `startCohortRecompute`, the reclaimer, and shutdown. A worker that crashes after the succeeded completion and before `finishWorkItem` must not gain a second, failed completion from the reclaimer.

The takeover update is conditional on `status = 'pending'`. It writes the failed completion only when that update affected exactly one row and no completion exists yet. The worker writes `lock_expired_before_start` only after `markWorkRunning` claims the row, and only when no completion exists yet. The reclaimer and shutdown write a failed completion only when none exists for that `runSlug`. "None exists" means no `RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED` row whose `details.runSlug` is that slug. A crash between the conditional update and the completion insert leaves the orphan intent Question 7 already accepts. A later path still writes only when none exists. The test crashes the worker after the succeeded completion and asserts exactly one completion afterward. That crash returns derived status `failed`. The work row never reached `succeeded`, so the reader does not report `succeeded`. Staff see **Patient cohort recompute failed.** The staff doc says this (Build notes).

## Audit identity

BH-84-P6, Bob 5, and Bob 6.

`appendAuditEvent` hard-codes `actingAsUserId: null` (`AuditLogWriter.ts:202`). Add an optional `actingAsUserId` argument and store it. Callers that omit it still write null. The worker and the nightly runner call it with `requestMethod: 'JOB'` and `requestPath: '/internal/cohort-recompute'`.

Both the intent and the completion set `details.runSlug` to the work-item slug. A nightly in-process run generates its own opaque slug for the pair (it has no work row). The AC5 "no completion" assertion looks up by `runSlug`, not by org and months.

HTTP intent acting-as comes from `req.audit.log` and the principal. The worker copies `actingAsUserId` from the payload into `appendAuditEvent`. An impersonation test asserts the completion column equals the intent column, and both details carry the same `runSlug`.

Unattended nightly and skip rows: `actorUserId` null, `details.systemActor` exactly `vcp-nightly:<env>` or `work-queue:vcp.precompute:<env>` from `getEnvName()`. The value is never blank and never a user id (QVR-83-AC23c). An operator-requested `vcp.precompute` sets `actorUserId` to `requestedByUserId` and does not set `systemActor`.

`lockHolder` is not a details key. The audit builder rejects a details object that contains `lockHolder`. It does not drop the key and write the rest. Every caller in this card uses that builder. The rejection is the same rule as A8, the units table, and the attack-surface row.

## Non-session allow-list

BH-84-P7. The check is `authn == null || authn.method === 'session'`. Any other method, including `assistant_bearer` for `direct` and `mcp`, is 403 on POST and GET. A future method fails closed. `PrincipalAuthn` today has only those two (`types/principal.ts:56-63`).

A real bearer token never reaches `/api/rpt` (`ASSISTANT_BEARER_READ_ROUTES` denies by default), so an end-to-end bearer test would stay green if this check were deleted. The test injects `authn: { method: 'assistant_bearer', ... }` on the principal at the route, for POST and for GET.

## Invariants

1. A cohort membership write happens only after that run's intent has committed, only while the fence sees the same holder and an unexpired lock, and only when the worker's computation version equals the intent's `newVersion`.
2. A missing audit writer, or a thrown intent insert, leaves cohort tables unchanged, inserts nothing, and releases a lock the request had acquired.
3. The request releases the lock when the intent fails or the insert fails. After a successful insert, only the runner's `finally` releases it, and only when `holder` matches. Shutdown releases the same way.
4. A second recompute for a held lock receives **409** before it writes an intent and inserts no lock row. A different org is not blocked.
5. An expired row can be taken. The previous holder's `finally` does not delete the new row. Renew does not extend an expired row. A lost or throwing renew writes no further month.
6. One invocation reads and writes one org. The status read is that org and this kind.
7. There is no maximum month count.
8. Intent versions equal the POST's build constant. The body cannot change them. A worker whose constant differs writes nothing.
9. A principal that fails the allow-list receives 403 and creates no lock, no intent, and no work row.
10. Membership `units` and `none` receive 403 on POST, GET, and PATCH, and no cohort or mapping row changes. Fixtures use nonclinical grants and an active operating unit. The test asserts that setup first.
11. An unrestricted human with the feature grant receives **202**, an intent, and a pending work row (M1). The PATCH returns 200 and one audit row (M2).
12. The appointment-type resource id is the type's primary key. The 404 for an unknown slug happens after the scope check and before the audit.
13. Intent, completion, skip, status JSON, and error logs contain no patient data and no `lockHolder`.
14. Derived status is `succeeded` only when the work row succeeded and the completion for that `runSlug` says `succeeded`. Lost lock, failed completion, version mismatch, and interrupt do not report `succeeded`.
15. A `pending` or `running` row is derived as `interrupted` when no unexpired lock has this run's `lockHolder`. A different holder's lock does not keep the dead run looking active. The reader does not wait six hours.
16. A nightly lock conflict skips only that org's cohort fill, writes one skip audit with `systemActor`, and continues. After a nightly takeover, a new POST can be 409 for up to one queue cycle, and that 409 clears on its own.
17. `rptController.ts` does not gain a route handler. The new controller stays thin (R3.2, R3.4).
18. Lazy cohort fill does not take this lock in this card. `materializeOrgMonth` without `fence` still writes. Only the guarded runner passes `{ fence: { holder } }`.
19. At most one completion row exists for a `runSlug`. The worker, takeover, reclaimer, and shutdown write a failed completion only when none exists yet. Takeover also requires the pending update to affect exactly one row. The worker writes only after it claims the row.

## Attack surface

| Surface | What the change closes |
| --- | --- |
| Optional audit | `requireAuditLog` before enqueue and before `applyMapping`. AC1 removes the writer and asserts no work row and no membership change. |
| Appointment-type resource | One before-write row. Resource id is the type primary key. `none` and `units` are 403. |
| Five-minute lock against a 30-minute queue | 45-minute pending TTL. Second POST at minute 10 is 409. Claim at minute 31 still runs. Claim after 45 minutes writes nothing. |
| Renew of an expired row | Predicate `expires_at > NOW(3)`. An abandoned holder does not get the lock back for free. |
| `ON DUPLICATE KEY UPDATE` merge | Plain insert. Lock refuse happens first. A duplicate key does not return the first slug as 202. |
| Heavy weight and empty requeue | Kind is light and registered. Interrupt is terminal. Malformed payload writes nothing. |
| Fence only on a timer flag | The runner passes `{ fence: { holder } }` into `materializeOrgMonth`. The lazy call does not. A thrown renew becomes lost after four minutes. |
| Version drift while queued | Mismatch fails closed with no cohort write. |
| Acting-as dropped on the worker | `appendAuditEvent` stores the argument. Both rows carry `runSlug`. |
| Blank nightly actor | `systemActor` is the job name plus environment. Operator-requested precompute names the operator. |
| Status `succeeded` after a lost lock | `workOutcomeFailed` plus the reader's completion check. |
| `running` for six hours after a crash | Derived `interrupted` when this run's holder is missing, expired, or replaced. |
| Cross-org or cross-kind status | Filter is slug, effective org, and this kind. Miss is 404. |
| `lockHolder` leaks | The audit builder rejects a details object that contains `lockHolder`. It is absent from logs and the status JSON. |
| Two completions for one run | Takeover updates only `pending`. Reclaimer and shutdown write a failed completion only when none exists. |
| Recompute stuck behind heavy rows | This kind has its own first pass. The general drains exclude it. |
| Non-session principal | Allow-list, tested by injecting the principal at the route. |
| PHI | A8 allow-list. Tests assert the keys. |

## Tests in

CI MySQL is `pnpm test:integration`. Fixtures are synthetic. No `_sandbox`, no `_localdata`, no patient names (R10.7). Each row names the entry point. Each one fails if its guard is removed (R10.1, R10.2, R10.5). `auditContext.ts:12` always sets `req.audit`, so "writer missing" means a test middleware deletes `req.audit`, and "writer throws" means `log` rejects. Both are required for AC1.

Shared fixture for AC4 and AC6: a practice org that uses nonclinical grants, plus one active operating unit. The test asserts that setup before the HTTP call. Memberships: `none`, `units`, and practice-wide.

| Id | Entry point | Test | Fails when |
| --- | --- | --- | --- |
| AC1 | Supertest POST and PATCH | Delete `req.audit`, and separately make `log` throw. No membership change, no work row, no mapping change. POST is not 202. | Enqueue or `applyMapping` runs without a committed audit. |
| AC2 | Supertest PATCH | One audit row, `resource_id` is the type id, `details.typeSlug` is the slug, not the user id. No second row. | Resource id returns to `p.userId`. |
| AC3 | Two apps, one MySQL, supertest | A holds org 1. B's POST is **409** and changes no rows. B acquires org 2 while A holds org 1. The proof is the lock row the other connection reads. | The lock is in-memory, global, or gone. |
| AC3 finally | `runWorkQueueTick`, clock frozen | The handler throws. A later acquire of that org succeeds while `expires_at` is still in the future. | A missing `finally` is hidden by expiry. |
| AC3 renew | `runWorkQueueTick`, injected clock | Multi-month run. Clock advances past five minutes between months and the renew timer has run: the same holder still owns the lock and later months write. A second case loses the lock after month 1: month 2 is not written, completion is `failed`, derived status is not `succeeded`. | The test only renews once at the start, or a lost lock still writes. |
| AC3 fence | `runGuardedCohortRecompute` on CI MySQL | The runner passes `{ fence: { holder } }`. Takeover between timer ticks aborts the next month and that month's rows are unchanged. Renew throws until the last success is older than four minutes: the run stops. `materializeOrgMonth` without `fence` still writes one month (the lazy signature). | The runner stops passing `fence`, the fence is only the timer flag, or a thrown renew is ignored. |
| P1 wait | Supertest, then `runWorkQueueTick` | Second POST at minute 10 of the pending window is 409 with no new intent. Enqueue, advance 31 minutes, run the tick: the run succeeds and the holder is unchanged. Advance past 45 minutes before claim: no cohort write, failed completion `lock_expired_before_start`, status is not `succeeded`. | The pending TTL is five minutes, or an expired holder can renew. |
| P2 | Supertest | Pending row and held lock already exist. Second POST is 409, inserts no intent and no lock, and the pending payload's `lockHolder` is unchanged. A plain-insert duplicate (pending row, lock already expired, takeover not used) releases the new lock and writes a failed completion. The returned slug is not the first run's slug. | The handler calls `enqueueScheduledWork` and treats the merged slug as 202. |
| P3 | `reclaimStaleRunningWork` and `interruptRunningForHolder` | A running row of this kind leaves no new pending row. Status is `interrupted`. A failed completion is written only when none exists for that `runSlug`. An empty or malformed payload writes no cohort rows. | Interrupt re-queues with `{}`, or a second completion is written. |
| AC4 | Supertest PATCH | `units` and `none` return 403 and the mapping is unchanged. Practice-wide returns 200 and the AC2 row exists. Setup assertion runs first. | The scope check is removed, or `none` is untested. |
| AC5 | `runWorkQueueTick` | Intent failure: no work row, no completion. Success: intent and completion `toMatchObject` on who, acting-as, `runSlug`, months, org, versions, environment, commit SHA, and the completion adds `outcome: 'succeeded'` plus the three counts. Thrown recompute: completion `failed`, status not `succeeded`. Stop after the intent: that `runSlug` has no completion. No patient keys and no `lockHolder`. | Pairing has no run id, acting-as is null, or a failed run reads `succeeded`. |
| AC5 retry | `runWorkQueueTick` | First completion insert throws, the retry commits, status `succeeded`. Both throw: status `failed`, outcome `completion_audit_failed`, no `succeeded`. | `workOutcomeFailed` ignores `completion_audit_failed`. |
| AC6 | Supertest, principal injected at the route | `units` and `none` are 403 on POST and on GET. Unrestricted human POST is **202** `{ slug }`, intent present, work row pending. GET returns that slug. Injected `assistant_bearer` on POST and GET is 403 with no lock, no audit, and no work row. Another org's slug is 404. Another kind's slug in the same org is 404. | The allow-list is removed, the GET omits a 403 case, or the kind filter is missing. |
| AC7 | `precomputeAllOrgs` | Two orgs: acquire and release in order, two intents, two `systemActor` values `vcp-nightly:<env>`. When org 1's lock is held, org 1's cohort function is not called, its skip row has `systemActor` and `reason: 'lock_held'`, and org 2 still gets a lock and an intent. An operator-requested `vcp.precompute` sets `actorUserId` to that operator. A 36-month POST returns **202** and the intent records `from` and `to`. | One audit spans two orgs, the skip is silent, or `systemActor` is blank. |
| AC8 | Supertest POST, then the worker | Body `version: 999` and body `version: 'from-the-client'` both return 202. Intent versions equal the constant. The worker copies them when its constant matches. A worker constant that differs writes no rows and a failed completion with `reason: 'version_changed'` and `workerCommitSha`. | The body version is read, or a mismatched build still writes. |
| Q1 compensate | Supertest, insert forced to throw | Lock row for that holder is gone, completion is `failed`, response is not 202. | The lock sticks or the route returns 202. |
| Bob 4 | Supertest GET, clock past the running TTL, row left `running` | Derived status is `interrupted`. It does not stay `running`. A second case leaves the row `running` while a different holder owns an unexpired lock for that org: derived status is still `interrupted`. | The reader waits for the six-hour heartbeat reclaim, or any lock on the org keeps the dead run `running`. |
| F1 completion | `runWorkQueueTick`, then the reclaimer | The worker writes the succeeded completion and crashes before `finishWorkItem`. After the reclaimer, that `runSlug` has exactly one completion, and it is `succeeded`. Derived status is `failed`. A takeover whose pending update affects 0 rows writes no completion. A takeover that affects 1 row writes one failed completion only when none exists. | The reclaimer appends a failed completion beside the succeeded one, the takeover updates a `running` row, or the status read returns `succeeded`. |
| Bob 5 drain | `runWorkQueueTick` | Eight pending heavy rows have lower ids than one pending recompute. The first pass claims the recompute. The heavy rows are not required to finish first. | This kind waits in the general `id ASC` drain. |
| Web | `RptPatientCohortRefreshCard` and `usePatientCohortFullRefresh` | 409 shows the already-running sentence. 202 shows the queued sentence, including the 45-minute wait. The button stays busy until the terminal status. `onRefreshSucceeded` and both cache invalidations run only when status is `succeeded`. The timeout sentence is gone. | Invalidation or the unsaved-changes clear runs on the 202, or the 409 uses the generic toast. |

Unit tests that stay, and are not the AC proof: the month-walk test in `rptPatientCohortsService.test.ts`, and `packages/types/src/api/__tests__/rptPatientCohorts.test.ts` extended so `version` accepts a number and a string and another extra key still fails.

## Coverage

Bob 10 and Bob 1. The 90% bar is a per-file list. This card does not change CI coverage config, `apps/api/vitest.config.ts`, `apps/api/vitest.integration.config.ts`, `apps/web/vitest.config.ts`, package-script coverage commands, or `.github/workflows/ci-pr.yml`. Build-tool changes stay on QVR-80. QVR-80 is what makes this list a CI gate. Thresholds do not move down, and this card does not add a threshold.

### Coverage at review

The builder runs coverage over every API and web file listed below, using command-line flags only, with no config edits. The builder pastes the per-file table into the implementation pull request. Any listed file under 90% blocks the merge.

New files:

- `apps/api/src/services/rpt/cohortRecomputeLock.ts`
- `apps/api/src/services/rpt/cohortRecomputeAudit.ts`
- `apps/api/src/services/rpt/startCohortRecompute.ts`
- `apps/api/src/services/rpt/runGuardedCohortRecompute.ts`
- `apps/api/src/services/rpt/cohortRecomputeStatus.ts`
- `apps/api/src/controllers/rptCohortRecomputeController.ts`
- `apps/api/src/services/audit/requireAuditLog.ts`

Changed files, including the five the round-2 list missed:

- `apps/api/src/services/workQueue/scheduledWorkHandlers.ts` (`runPatientCohortRecompute`, and `workOutcomeFailed`)
- `apps/api/src/services/vcp/precomputeVcpPlanner.ts`
- `apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts`
- `apps/api/src/services/rpt/rptPatientCohortsService.ts`
- `apps/api/src/services/audit/AuditLogWriter.ts`
- `apps/api/src/controllers/cdrAppointmentTypeController.ts`
- `apps/api/src/services/cdr/cdrAppointmentTypeMappingService.ts`
- `apps/api/src/services/workQueue/scheduledWorkPayload.ts`
- `apps/api/src/services/workQueue/scheduledWorkQueue.ts`
- `apps/api/src/services/workQueue/runWorkQueueTick.ts`
- `apps/web/src/hooks/useRptPatientCohorts.ts`
- `apps/web/src/components/reporting/RptPatientCohortRefreshCard.tsx`

## Tests out

- A test that a long range returns 400.
- A test that a non-operator org admin is denied recompute. M1 keeps that access.
- A test that `user_location` grants or denies the PATCH.
- A test that reads or writes a definition-version column.
- A test that lazy fill takes the cohort lock.
- A test that a dry run writes a skip audit.
- An end-to-end bearer call as the only proof of the allow-list. The route test injects the principal.
- Terraform apply, IAM changes, and assuming an AWS role. The plan cites `work_queue.tf` and does not edit it.
- Edits to vitest coverage config, package-script coverage commands, or the CI workflow's coverage env. That is QVR-80.
- PHI fixtures, screenshots, or log excerpts in the pull request.

## Docs

- `docs/vcp-planner-performance.md` — 202, 45-minute queue wait, five-minute running TTL, light kind, nightly skip, no month cap, and the Question 9 follow-up. Not in the operator-docs manifest. One sentence on the light kind: this kind does not take `cdr_org_ingest_lease`, so it drops the ADR-0011 serialization that keeps nightly precompute from writing beside a queued heavy run. A nightly snapshot may read cohort months while a recompute is mid-window. Each month write commits on its own, so one month is consistent, and the snapshot may mix months from before and after the rewrite. That mix is accepted. The next nightly run rewrites the snapshot. A second sentence: after a nightly takeover, a new POST can receive 409 for up to one queue cycle, and that 409 clears on its own.
- `docs/identity-and-auth-architecture.md` §8.4 — the three new action names, and a note that `RPT_PATIENT_COHORTS_RECOMPUTED` is retired. Manifest page. Implementation runs `pnpm updocs`.
- `docs/clinical-data-repository-architecture.md` §11 — one appointment-type audit row, before the save, resource id the type. Same `pnpm updocs`. The page's note that `appendAuditEvent` does not carry acting-as is updated, because this card adds that argument.
- `docs/vcp-planner-data-and-attribution.md` — the queued sentence, the 45-minute wait, and the 409 sentence, including that after a nightly takeover a new POST can receive 409 for up to one queue cycle and that it clears on its own. Manifest page. Same `pnpm updocs`. The crash sentence is in Build notes.

## Build notes

These land in the implementation pull request. This plan pull request does not edit them.

- **Lazy fill default.** `docs/vcp-planner-performance.md` notes that lazy fill is on by default outside prod. `isVcpPlannerLazyMaterialize` (`apps/api/src/config/env.ts:600-605`) returns true when `VCP_PLANNER_LAZY_MATERIALIZE` is unset and `getEnvName()` is not `prod`. The four-argument lazy call stays as it is in those environments.
- **ADR-0011.** Add one line to `docs/adr/0011-background-work-queue.md`: the light kind `rpt.patient_cohorts_recompute` skips harvest serialization because it does not take `cdr_org_ingest_lease`. That file is not in the operator-docs manifest.
- **Staff doc.** `docs/vcp-planner-data-and-attribution.md` says a crash right after a successful run shows **failed**. That crash is the succeeded completion written and `finishWorkItem` not reached. Derived status is `failed`. The card shows **Patient cohort recompute failed.** The completion row stays the one `succeeded` entry. Manifest page. Implementation runs `pnpm updocs`.

## Done bar for the implementation pull request

Not this pull request.

1. The public run handle is the work-item slug. No numeric id in the 202 or the status body.
2. POST and GET use the rpt feature guard, the allow-list, and `assertUnrestrictedNonclinical`. The PATCH keeps its feature guard and gains the scope check. Both HTTP handlers live in `rptCohortRecomputeController`.
3. `recomputePatientCohorts` returns `{ slug }`. `getPatientCohortRecompute` is the status method the hook imports.
4. The seven screens share the hook. Staff see the queued wait. The button stays busy. `onRefreshSucceeded` and cache invalidation run only after `succeeded`. The 409 sentence is on the card and the full-refresh hook.
5. The doc edits above, then `pnpm updocs`.
6. Intent and completion share `runSlug` and acting-as. The skip and unattended nightly rows carry `systemActor`. No PHI and no `lockHolder` in `details` or the status JSON.
7. The test table and the Coverage at review paragraph. The implementation pull request includes the per-file table from a command-line coverage run. Any listed file under 90% blocks the merge. A helper unit test alone is not done. This pull request does not edit coverage config.
