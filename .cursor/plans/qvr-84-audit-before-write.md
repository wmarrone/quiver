# QVR-84 audit-before-write and per-org lock

Plan only. No application code in this change.

Checked against master `68d37a9b` (merge of PR #36, which added `docs/research/QVR-83.md` and no schema). The card's basis commit is `ab1698a`. On this tip, `recomputePatientCohorts` is still `apps/api/src/controllers/rptController.ts:622-693`, and `patchMapping` still audits after the save with `resourceId: p.userId` (`apps/api/src/controllers/cdrAppointmentTypeController.ts:12-78`).

Linear MCP is not signed in on this cloud agent, so this plan did not read the live card, its comments, or its links. The locked spec is the copy at the path the session named. `docs/research/QVR-83.md` is evidence that the cohort definition-version column is still absent. It is not a work order.

The implementation pull request waits on the questions below. The sections after them record the locked decisions and the code they touch. Where a question changes the shape, the plan marks the fork and does not pick.

## Open questions

**Question 1. Does the HTTP recompute stay on the request?**

The draft fix says the recompute runs outside the request. No acceptance criterion requires a 202, a queue, or a worker. Every screen below awaits `POST /api/rpt/patient-cohorts/recompute` and treats HTTP 204 as "the months are rebuilt." Moving the work off the request changes those screens.

**Question 2. What does the nightly job do when the lock is already held?**

AC3 refuses a second recompute and changes no rows. The nightly loop is `precomputeAllOrgs` (`apps/api/src/services/vcp/precomputeVcpPlanner.ts:170`), also entered one org at a time from the work-queue handler `runVcpPrecompute` (`apps/api/src/services/workQueue/scheduledWorkHandlers.ts:105-127`). When org A is locked, does the job skip A's cohort recompute and continue (hours and snapshot for A, then org B), or fail A's run?

The plan's lock is a new table, not `cdr_org_ingest_lease`. Reusing that lease would also change harvest. Say so if that is the lock you want.

**Question 3. What is the lock TTL, and does the holder renew it?**

M3 has no month cap, so a legal range can outlive a short TTL. A dead holder must lose the lock (AC3 takeover). A live holder that is still writing must not lose it mid-run. What is the TTL, and does the holder renew until `finally`?

**Question 4. Which status is the refusal, and what do the screens say?**

AC3 says the second call is refused. It does not name the problem status. The refresh card and the full-refresh hook today show one toast for every failure (`RptPatientCohortRefreshCard.tsx:98-100` and `:233-236`). Is the refusal a distinct status, and do those screens get a distinct message?

**Question 5. Does a nightly skip write an audit row?**

A job with no session follows the existing unattended pattern: `actor_user_id` null, `actor_org_id` from `getAuthSystemAuditOrgId()`, `effective_org_id` the practice, inserted with `appendAuditEvent`. Scheduled harvest writes no audit on a dry run (`docs/clinical-data-repository-architecture.md` §11). This plan uses that actor and that dry-run silence. The open part is a lock conflict: when the nightly job skips an org because the lock is held, does it write an audit row?

**Question 6. What does the completion entry contain?**

The locked line says the completion entry has the same fields as the intent. AC5 says the completion matches row counts and the outcome (`succeeded` or `failed`). Which counts (months visited, member rows deleted, member rows inserted, watermark rows)? Must the completion repeat who, months, org, old version, new version, environment, and commit SHA?

**Question 7. What happens when the completion insert fails after a successful recompute?**

Intent failure writes nothing and changes no cohort rows (AC1, AC5). After the membership rows are committed, a thrown completion insert can no longer roll that write back inside the same rule. Is the response a failure that leaves the intent with no completion, or does the handler retry the completion insert before it responds?

**Question 8. Is the two-entry audit recompute-only?**

AC5 requires two entries for a recompute. AC2 requires one appointment-type entry whose resource is the type. Confirm the PATCH stays a single before-write entry.

**Question 9. Does this lock cover lazy cohort fill?**

`ensureOrgCohortMonths` (`apps/api/src/services/vcp/vcpPlannerPatientCohortFacts.ts:63-80`) writes the same membership tables from planner reads. Coordination today is the in-process map `inFlightEnsures`. `isVcpPlannerLazyMaterialize` is off in prod when the env var is unset (`apps/api/src/config/env.ts`). Does this card lock that path too, or only `POST .../recompute` and the nightly `recomputeOrgMonths` call?

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| M1 | Org admins keep `POST /api/rpt/patient-cohorts/recompute`. The route stays on `requireFeature('org-admin.locations.manage')` (`apps/api/src/routes/rpt.ts:7-24`). It does not become operator-only. | Mark, 17 Oct, 10:48 PM CT. AC6. |
| M2 | Only an org admin with full location access can `PATCH /api/cdr/appointment-types/:slug`. | Mark, 17 Oct, 11:04 PM CT. AC4. |
| M2b | Full location access is `nonclinicalScope.kind === 'unrestricted'` via `assertUnrestrictedNonclinical`. That is practice-wide, an operator who is not impersonating, an org that does not use nonclinical grants, or the practice-admin exception when the org has no active operating unit. `user_location` is not an access boundary (identity §6.3). | Identity §6.3. The UI already disables the mapping controls on `units` and `none` (`AppointmentTypeMappingAdmin.tsx:69-71`). The server check is the one that is missing. |
| M3 | No month cap. One org per run. Per-org lock, then an audit written before the cohort write, failing closed. | Mark, 17 Oct, 10:47 PM CT. AC1, AC3, AC5, AC7. |
| L1 | The lock is a row in a new table `rpt_org_cohort_recompute_lock` (`org_id` primary key, `holder`, `acquired_at`, `expires_at`). MySQL `GET_LOCK` is session-scoped, and TypeORM returns connections to the pool, so a lock taken on one connection is not the lock `finally` releases. | Spec allows a row or an advisory lock. This is the row. Question 2 covers reuse of `cdr_org_ingest_lease`. |
| L2 | Acquire is one conditional statement: insert, or update where `expires_at` is in the past. Release in `finally` deletes only the row whose `holder` is the caller. A takeover by a second holder is not cleared by the first caller's `finally`. | AC3. |
| L3 | The lock service takes `now`. Tests expire a lock by passing a later `now`. They do not sleep. | R10.7. |
| A1 | Recompute audit is two rows. The intent is written after the lock is held and before `recomputeOrgMonths`. If the writer is missing or the insert throws, the cohort write does not run and `finally` releases the lock. | AC1, AC5. Question 8 if the PATCH also grows a second row. |
| A2 | Until a definition-version column exists on the cohort tables, `oldVersion` and `newVersion` are both `PATIENT_COHORT_COMPUTATION_VERSION`, a code constant of the deployed build. `RptOrgMonthlyCohortMember` and `RptOrgMonthlyCohortMaterialized` have `computed_at` and no version column (confirmed on this tip; `docs/research/QVR-83.md` records the same gap). This card does not add the column and does not read one. | AC8 and the "until QVR-83's column exists" rule. |
| A3 | A request field named `version` is accepted and ignored. The handler never reads it. `recomputeRptPatientCohortsRequestSchema` is `.strict()` today (`packages/types/src/api/rptPatientCohorts.ts:25-36`), so `{ version: 1 }` is a 400 before any audit. The schema grows an optional `version` and the route discards it. | AC8. |
| A4 | Environment is `getEnvName()`. Commit SHA is `getCommitSha()` (`apps/api/src/config/env.ts`). Both go through `config/env.ts` (R6.1). A missing SHA is stored as null, not as a value from the body. | AC5. |
| A5 | Who and org are the audit columns, not patient fields. HTTP: `actorUserId` = `homeUserId`, `actorOrgId` = `homeOrgId`, `effectiveOrgId` = `principal.effectiveOrgId`, `actingAsUserId` when impersonating (identity §8.2). Resource type `rpt_org_monthly_cohort_materialized`, resource id the effective org id. Job: null actor user, `getAuthSystemAuditOrgId()`, effective org the practice being recomputed. | AC5, AC7. Identity §8.1–8.2. CDR architecture §11. |
| A6 | Appointment-type audit action stays `cdr_appointment_type.update`. Resource type `cdr_appointment_type`. Resource id is the appointment type's numeric primary key. `details.typeSlug` keeps the public slug. `audit_log.resource_id` is an int (`AuditLog.ts:48-49`). The slug cannot go in that column. | AC2. CDR architecture §11 (slug in `details`). |
| A7 | A non-session principal is 403 before the lock and before either audit. The only non-session method on `PrincipalAuthn` is `assistant_bearer` (`apps/api/src/types/principal.ts:56-63`), for both `via: 'direct'` and `via: 'mcp'`. Absent `authn` remains a staff session, matching the type comment. | AC6. |
| A8 | Cohort `details` may carry months, versions, environment, commit SHA, outcome, and aggregate counts. They carry no patient id, name, slug, date of birth, or clinical payload. The same ban covers logs. | AC5. Identity hard line on PHI in `details`. |
| N1 | Screen requests bind `principal.effectiveOrgId` only. The body has no org id. The controller does not read `X-Org-Context`. The nightly loop stays one org per iteration, which it already is. | AC7. Identity §6.3. |

## Callers

### `POST /api/rpt/patient-cohorts/recompute`

Guard today: `requireFeature(dataSource, 'org-admin.locations.manage')` on the whole `/api/rpt` router, then `assertUnrestrictedNonclinical` inside the handler (`rptController.ts:626`). This card adds the human check, the lock, and the two audit rows. It leaves the feature guard in place (M1).

| Caller | What it sends |
| --- | --- |
| `packages/api-client` `createRptApi.recomputePatientCohorts` (`packages/api-client/src/rpt.ts:155-159`) | `POST` with the JSON body and optional `X-Org-Context` from the existing client helper. |
| `useRecomputeRptPatientCohortsMutation` (`apps/web/src/hooks/useRptPatientCohorts.ts:31-42`) | The only web caller of that client method. On success it invalidates `['rpt', 'patient-cohorts']` and `['vcp', 'planner', 'actuals']`. |

Screens that mount that hook:

| Screen | Route | Component path |
| --- | --- | --- |
| Appointment types | `/appointment-types` | `AppointmentTypesRoute` → `AppointmentTypeMappingAdmin`. The refresh card sends `{ from, to }`. `usePatientCohortFullRefresh` sends `{}` (server resolves earliest hearing-test month through the current month). The suggest dialog mounts `ReportingHoursSetupWizard` at step 2, which uses the same empty-body refresh. Feature gate: `org-admin.users.manage` or `org-admin.locations.manage`. |
| Admin appointment types | `/admin/orgs/:slug/appointment-types` | Same `AppointmentTypeMappingAdmin`, inside `AdminGate` plus `RequireAnyFeatureLayout` for those two keys. Org comes from the existing admin org context, not from a new header read. |
| Patient cohort cache | `/admin/orgs/:slug/cohort-cache` | `AdminOrgCohortCacheRoute` renders `RptPatientCohortRefreshCard` only. Inside `AdminGate` (platform operator, not impersonating). No feature layout on this route. The API still requires `org-admin.locations.manage`. This screen does not call the appointment-type PATCH. |
| Reporting hours | `/reporting-hours` | `ReportingHoursRoute` → `ReportingHoursAdmin` → `ReportingHoursSetupWizard` → `usePatientCohortFullRefresh` (empty body). Feature gate: `org-admin.locations.manage`. |
| Admin reporting hours | `/admin/orgs/:slug/reporting-hours` | Same wizard, inside `AdminGate` and `RequireFeatureLayout` for `org-admin.locations.manage`. |
| Locations | `/locations` | `OrgLocationsRoute` → `LocationList` mounts `ReportingHoursSetupWizard` at step 1, which calls the empty-body refresh. Feature gate: `org-admin.locations.manage`. |
| Admin locations | `/admin/orgs/:slug/locations` | Same `LocationList` / wizard, inside `AdminGate` and the locations-manage layout. |

Non-HTTP writers of the same cohort function, which must take the same lock and the same two audit rows (AC7):

| Caller | How it gets there |
| --- | --- |
| Nightly / CLI | `pnpm vcp:nightly` → `apps/api/src/jobs/precompute/run.ts` → `precomputeAllOrgs` → `precomputeOrgCohorts` → `RptPatientCohortsService.recomputeOrgMonths` (`precomputeVcpPlanner.ts:129-142`). Dry run returns before that call. The loop is already one org at a time (`:170`). |
| Work queue | `runVcpPrecompute` calls `precomputeAllOrgs` with a single `orgIds: [item.orgId]`. |

`POST /api/rpt/provider-assignments/suggestions/apply` can update appointment-type mappings. It is a different route. When the body includes appointment types it already calls `assertUnrestrictedNonclinical` (`rptController.ts:779-785`). This card does not change it.

### `PATCH /api/cdr/appointment-types/:slug`

Guard today: `requireAnyFeature` of `org-admin.users.manage` or `org-admin.locations.manage` (`apps/api/src/routes/cdr.ts:35-38` and `:73`). No location-scope check. Audit runs after `updateMapping` and is skipped when `req.audit` is missing (`cdrAppointmentTypeController.ts:21-24` and `:68-77`).

| Caller | What it sends |
| --- | --- |
| `packages/api-client` `patchAppointmentTypeMapping` (`packages/api-client/src/cdr.ts:440-445`) | `PATCH /api/cdr/appointment-types/:slug` with the mapping body. |
| `usePatchCdrAppointmentTypeMappingMutation` (`apps/web/src/hooks/useCdrAppointmentTypeMappings.ts:15-40`) | The only web caller. Invalidates `['cdr', 'appointment-types']` on success. |

Screens: `/appointment-types` and `/admin/orgs/:slug/appointment-types`, both through `AppointmentTypeMappingAdmin` (single-row key change, single-row payer channel, and the bulk apply at `AppointmentTypeMappingAdmin.tsx:121`). The controls are disabled when the session scope is `units` or `none`. A missing `nonclinicalScopeKind` is treated as unrestricted in the UI (`:69-71`). The server uses the resolved principal scope, not that fallback.

No other client method calls this PATCH.

## Invariants

1. A cohort membership write from the HTTP recompute or from `precomputeOrgCohorts` happens only after the intent row has committed, and only while that call still holds the org's lock.
2. A missing audit writer, or a thrown intent insert, leaves cohort tables unchanged for that call.
3. `finally` releases the lock on success, on a thrown recompute, and on a thrown intent insert. Release matches `holder`.
4. Two overlapping recomputes for one org cannot both change rows. Two orgs do not block each other.
5. An expired row can be taken. The previous holder's later `finally` does not delete the new row.
6. One invocation reads and writes one org. The HTTP org is `principal.effectiveOrgId`.
7. There is no maximum month count.
8. `oldVersion` and `newVersion` on both recompute rows equal `PATIENT_COHORT_COMPUTATION_VERSION` from the running build. The request body cannot change them.
9. A principal with `authn.method === 'assistant_bearer'` receives 403 and creates no lock and no recompute audit.
10. An org admin whose resolved scope is `units` or `none` receives 403 on recompute and on the appointment-type PATCH, and neither call changes a row. The 403 fixtures are orgs that use nonclinical grants and have an active operating unit, so the no-unit admin exception cannot turn `none` into `unrestricted`. The test asserts that setup before the status assertion (AC4, AC6).
11. An unrestricted human org admin with the feature grant still succeeds on recompute (M1) and on the PATCH (M2), and both successes are audited.
12. The appointment-type audit resource id is the type's primary key. A 404 for an unknown slug happens before the audit and before the save.
13. Neither recompute audit row contains patient data. Counts, when Question 6 names them, are aggregates.
14. The controller does not read `X-Org-Context` and does not touch TypeORM. The lock, the version pair, and the recompute orchestration live in a service the job can call (R3.2, R3.4). `rptController.ts` is already past the 500-line review signal (R3.7); the new orchestration does not grow it further.

## Attack surface

| Surface | What goes wrong today | What the change closes |
| --- | --- | --- |
| Optional audit | Both handlers skip the audit when `req.audit` is missing, and both write it after the mutation. | Intent first, fail closed. A test removes the writer and asserts no row change. |
| Appointment-type resource | `resourceId` is `p.userId`, so the audit names the actor as the resource. | Resource id is the type primary key. AC2 fails if it returns to the user id. |
| Location scope on an org-wide mapping | Any caller who passes the feature guard can remap every type in the org, including an admin limited to some operating units. The UI hide is not the control. | `assertUnrestrictedNonclinical` before the read-for-update. AC4. |
| Unbounded concurrent recompute | Any number of tasks can run `recomputeOrgMonths` for one org inside the request. ECS runs more than one task. `inFlightEnsures` is process-local and covers only the lazy read path. | Shared row lock. Second caller changes nothing. Question 9 is the lazy path. |
| Lock leak | A thrown recompute today has no lock. A lock without `finally`, or a release that ignores `holder`, sticks or steals. | `finally` plus holder match. Expiry so a dead task does not stick forever. |
| Cross-org | The body cannot name an org today. A future body field, or a nightly batch under one lock and one audit, would. | Org comes from the principal or from the single id the loop already passes. AC7. |
| Version spoof | No version is stored. Once audits claim a version, a client-supplied `version` would forge it. `.strict()` currently 400s the field, which hides the bug AC8 describes. | Schema accepts `version`. Handler discards it. Audit shows the constant. |
| Non-human principal | `assistant_bearer` is a real principal and can call `/api` with the user's grants. | 403 before lock and audit. AC6. |
| PHI in the audit | Cohort computation reads patient membership. A details blob of ids or names would leave the audit boundary. | Allow-list in A8. The completion test asserts the details object has no patient keys. |
| Stolen lock on a long range | Without renewal, expiry plus takeover lets a second writer start while the first is still in `recomputeOrgMonths`. | Question 3. The implementation does not ship a TTL that the plan has invented. |
| Completion gap | A crash after the intent and before the completion leaves intent-only, which AC5 requires. A crash after the data commit and a failed completion insert is Question 7. | Tests cover intent-only and failed-completion as separate cases. |
| Wizard apply | Out of this PATCH, and already unrestricted when appointment types are in the body. Noted so a reviewer does not treat it as an unguarded second editor. | No change. |

## Implementation shape

Pending Questions 1–9, the locked path is the following. Forks are named. They are not chosen.

### Version constant

Add `PATIENT_COHORT_COMPUTATION_VERSION` beside the cohort writer (the planner snapshot constant `PLANNER_SNAPSHOT_COMPUTATION_VERSION` in `vcpPlannerMetricSnapshot.ts` is the precedent). One function returns `{ oldVersion, newVersion }` with both set from that constant. The audit calls that function. QVR-83 replaces the function body when its column exists. This card does not look for the column at runtime.

### Request schema

`recomputeRptPatientCohortsRequestSchema` gains optional `version` (any JSON value) and stays strict for every other extra key. The controller parses, then drops `version` before the service sees the body. The service signature has no version argument.

### Lock service

New entity and migration `1745645100117` (next after `AssistantOauthGrant1745645100116` on this tip; take the next free number if master moves). `CREATE TABLE` only, registered in `apps/api/src/db/data-source.ts`, so `pnpm migration:lint` stays on the expand-only path. Columns: `org_id` PK, `holder` varchar, `acquired_at`, `expires_at`. No patient columns.

`acquireOrgCohortRecomputeLock` / `releaseOrgCohortRecomputeLock` live in a service with an injected clock. Acquire is conditional SQL. Release is `DELETE ... WHERE org_id = ? AND holder = ?`.

TTL and renewal wait on Question 3. The service accepts a TTL argument so the test can expire a row without a production constant being guessed in the test.

### Recompute orchestration

A service method, callable without `Request` (R3.4), does: acquire → intent audit → `recomputeOrgMonths` → completion audit, with release in `finally`. The HTTP handler does authz, parse, and month resolution, then calls it. The nightly `precomputeOrgCohorts` calls the same method instead of `recomputeOrgMonths` directly, so the job cannot bypass the lock.

HTTP authz order: principal present, reject non-session `authn`, `assertUnrestrictedNonclinical`, parse (and drop `version`), resolve months, reject `from > to`, then the service. A 403 does not acquire and does not write a recompute intent. The existing `AUTHZ_FORBIDDEN` scope denial stays.

Question 1 fork: if the work stays on the request, the handler returns 204 after completion, and the screens stay as they are except for Question 4's toast. If the work leaves the request, the screens, the client return type, and the invalidation timing change, and that design is written only after Question 1 is answered.

Question 2 fork: the job's reaction to a busy lock is whatever that answer says. The HTTP reaction is fixed by AC3: refusal, no row change.

Question 6 fork: the completion `details` object is the intent field set plus the counts and `outcome` that the answer names. Proposed action strings, both under the varchar(50) limit, if the answer keeps two actions: `RPT_PATIENT_COHORTS_RECOMPUTE_INTENT` and `RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED`. `outcome` lives in `details` so a failed run is still the completion action (AC5: a failed run leaves a completion marked failed). Identity §8.4 gains those names.

Question 7 fork: the completion write is a separate step after the membership transaction. Retry-or-return follows the answer. It does not expand into a silent swallow.

### Appointment-type PATCH

Order: principal, `assertUnrestrictedNonclinical`, slug param, parse body, load the org-scoped row, 404 if missing, audit with `resourceId` = `type.id`, then `save`. If `req.audit` is missing or `log` throws, `save` is not called. Question 8 keeps this as one entry. The action string does not change, so identity §8.4 does not grow a CDR action; §11 of the CDR architecture gains one sentence that this update is audited before the save and that the resource id is the type.

The list route is unchanged.

### Docs

- `docs/vcp-planner-performance.md` — the nightly cohort fill takes the per-org lock, writes the intent before the fill, and has no month cap. This page is not in the operator-docs manifest.
- `docs/identity-and-auth-architecture.md` §8.4 — the two recompute action names, once Question 6 confirms them. This page is in the manifest. The implementation runs `pnpm updocs`.
- `docs/clinical-data-repository-architecture.md` §11 — one sentence on the appointment-type audit order and resource id. Manifest page. Same `pnpm updocs`.
- `docs/vcp-planner-data-and-attribution.md` — a sentence on the staff-visible refusal only if Question 4 adds one. Manifest page.

No new doc file. No training page.

## Tests in

CI MySQL is `pnpm test:integration` (`apps/api/vitest.integration.config.ts`), the suite AC3, AC5, and AC8 name. Fixtures are synthetic orgs, users, and appointment types. No `_sandbox`, no `_localdata`, no patient names or real ids (R10.7). Each test is named for the rule. Each one fails if the guard it names is removed (R10.1, R10.2, R10.5).

Shared fixture for AC4 and AC6: a practice org that uses nonclinical grants, plus at least one active operating unit. The test asserts `orgUsesNonclinicalGrants` and the unit count before the HTTP call. Three memberships: `none`, `units` with one unit, and practice-wide (`unrestricted`). A wrong setup that widens `none` to unrestricted fails this assertion instead of turning a 403 into a 200.

| AC | Test | Fails when |
| --- | --- | --- |
| AC1 | Recompute and PATCH, with `req.audit` missing and with `log` throwing. Assert the cohort membership watermark is unchanged, and the appointment-type key and payer channel are unchanged. Response is an error. | The save or `recomputeOrgMonths` runs without a committed audit. |
| AC2 | PATCH as an unrestricted admin. The new `audit_log` row has `resource_type = cdr_appointment_type` and `resource_id` equal to that type's id, and `details.typeSlug` equal to the slug. `resource_id` is not the user id. | The resource id goes back to `p.userId`. |
| AC3 | Two service instances, two connections, one CI database. Instance A holds org 1. Instance B's acquire for org 1 is refused and org 1's membership rows are unchanged. Instance B acquires org 2 while A still holds org 1. A's run throws; a third acquire of org 1 then succeeds. A's lock is expired via the injected clock; B's acquire succeeds and becomes the holder; A's `finally` leaves B's holder in place. The proof is the lock row a connection that did not acquire can `SELECT`. | The lock is in-memory, global, not released in `finally`, or never expires. A module-level `Map` leaves no row, so this test fails it. |
| AC4 | On the fixture above: `units` admin PATCH returns 403 and the mapping columns are unchanged. Practice-wide admin PATCH returns 200 and the AC2 audit row exists. Setup assertion runs first. | The scope check is removed, or the fixture is not an org that uses grants. |
| AC5 | Forced intent-insert failure: no membership change, no completion row. Success: intent `toMatchObject` on who (actor and effective org columns), months, org, `oldVersion`, `newVersion`, environment, `commitSha`, all equal to the build constant and `getCommitSha()` / `getEnvName()`. Completion `toMatchObject` on the counts and `outcome: 'succeeded'` that Question 6 names, and on the repeated intent fields if that answer requires them. Thrown recompute: a completion row with `outcome: 'failed'`. Interrupted run: the test calls the function that writes the intent and acquires the lock, then stops before the completion writer (the process-death shape). The intent row is present and no completion row exists for that request id. Details have no patient id, name, or slug key. | Intent moves after the write, intent does not fail closed, a required field is dropped, or a thrown run has no failed completion. |
| AC6 | Same grant fixture. `units` → 403. `none` → 403. Unrestricted human → 204, intent row present. `assistant_bearer` (direct and mcp) with an otherwise unrestricted admin and the feature grant → 403, no lock row, no recompute audit. | The check at `rptController.ts:626` is removed, a success is not audited, or a non-session principal is accepted. |
| AC7 | HTTP body cannot name a second org (strict schema, no org field). One request's audit `resource_id` is that principal's effective org only. `precomputeAllOrgs` over two synthetic orgs records acquire/release per org in order (A fully released before B acquires) and two intent rows with those two resource ids. A range longer than the nightly 13-month default (36 months is enough) on an org with no hearing-test rows returns success and the intent records that `from` and `to`. | One lock or one audit covers both orgs, or a long range is rejected. |
| AC8 | Route test. Body `{ from, to, version: 999 }`. Intent `oldVersion` and `newVersion` equal `PATIENT_COHORT_COMPUTATION_VERSION` and are not 999. A second request with `version: 'from-the-client'` behaves the same. | The handler reads the body version into the audit. |

Unit tests that stay, and are not the AC proof: `rptPatientCohortsService.test.ts` (month walk and lost-lease stop) and the schema tests in `packages/types/src/api/__tests__/rptPatientCohorts.test.ts`, extended so a `version` field parses and an unknown other key still fails.

## Tests out

- A test that a long range returns 400. That would encode the month cap M3 removed.
- A test that a non-operator org admin is denied recompute. M1 keeps that access.
- A test that `user_location` membership grants or denies the PATCH. Identity §6.3 says that table is not the boundary.
- A test that reads or writes a definition-version column. The column is not on this tip.
- A lazy-fill lock test, unless Question 9 puts that path in scope. `inFlightEnsures` stays as it is until that answer.
- A UI test that the screens render. They already do. Question 1 and Question 4 are the only reasons to change them. The appointment-type smoke test mocks `patchAppointmentTypeMapping` and does not prove AC4.
- Terraform, IAM, KMS, and any AWS role assumption. This card does not touch them.
- PHI fixtures, screenshots, or log excerpts in the pull request.

## Done bar for the implementation pull request

Not this pull request. When the questions are answered and the code is written:

1. No new public slug. Existing slugs stay the client handle. The audit resource id is an internal int, which §11 already requires.
2. Routes keep the guards above, plus the scope and human checks.
3. `packages/api-client` methods stay the ones the screens import. A return-type change happens only if Question 1 moves the work off the request.
4. Screens stay wired. Loading, empty, and error on the refresh card stay. A new refusal message happens only if Question 4 asks for one.
5. The doc edits above, then `pnpm updocs` because identity and the CDR architecture page are in the operator-docs manifest.
6. Both writes emit `req.audit.log` (the job uses `appendAuditEvent`) with the actor, effective org, resource, and action. No PHI in `details`.
7. The AC table above. A helper unit test alone is not done.
