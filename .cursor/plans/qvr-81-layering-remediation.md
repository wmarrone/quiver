# QVR-81 Layering remediation (plan only)

No application code in this change. The implementation is later, one pull request per slice below, after this plan is approved.

Checked against `origin/master` `68d37a9b`. The research brief is `docs/research/QVR-81.md` (evidence, not this plan). Its line cites were taken against an older master. Each slice re-checks the cite in the characterization commit. Hit ceilings are measured by the lint rule when the guard lands. They are not copied from the brief's 406-line count.

Rulings R1–R26 and Bob's S1–S7 stand, with the locks in the decision ledger. This page does not restate the card.

## Open questions

Product calls M1–M6 are answered on the card. This plan does not reopen them, and it does not invent a feature key, a search predicate, or a redaction rule for billing.

Two implementation questions change a locked count or a response body. They are unanswered here.

**OQ1. The express-rule list and `UserOrgMembershipService.ts`.** AC8 names a 14-file shrink-only list, the production files that import `express`. `apps/api/src/services/users/UserOrgMembershipService.ts` does not import `express`. It types `Express.Request` on `sessionActiveOrgId` (line 25) and `setSessionActiveOrgId` (line 31). Callers include `middleware/principal.ts` and `middleware/impersonation.ts`. R8 and AC6 forbid every QVR-81 pull request from editing those files (that edit is QVR-86). A signature change that drops `Express.Request` cannot land without that edit, so the type clause fails the build on day one if the file is outside the list.

This plan does not add the file to the 14, and it does not edit the middleware. The guard pull request turns the rule on for the 14 importers and for every other service file. It leaves `UserOrgMembershipService.ts` unlisted. If the rule then fails on that file, the guard pull request stops and this question is still open. The two answers that keep the build green are: a fifteenth shrink-only row whose only member is this file, deleted by QVR-86 when the helpers no longer mention `Express.Request`; or an explicit decision that the type clause waits until QVR-86. A new service file is never given that row.

**OQ2. Problem `type` when `CdrOrgNotEligibleError` is rebased.** The class at `apps/api/src/services/cdrAccess.ts` carries `status = 422` and `problemType = /problems/cdr-org-not-eligible`. R5 says a `DomainError` has no HTTP fields, and the patient slice rebases this class. R20 says response bodies stay the same except the declared predecessors, and the predecessor list is R4, R24, and R25. R5 is not in that list. A single kind-to-type map replaces `/problems/cdr-org-not-eligible` with whatever URI `unprocessable` uses.

The patient slice's characterization pins today's 422 and today's `type` before any rebase. The rebase commit does not merge until this is answered. The rest of the slices do not wait on it. Slice 0's own test route is new. It does not have a current body to preserve, so OQ2 does not block slice 0.

## Decision ledger

| Lock | What the plan does |
| --- | --- |
| R1 | Layering only. QVR-82 stays its own card. The five request-middleware files stay on QVR-86. |
| R2 | The guard pull request replaces the stale "32 of 41 controllers" sentence in `docs/dev/engineering-standards.md` R3.2 with a pointer to the ESLint rule and the allowlist file. No new rule paragraph. `docs/dev/` is not in the operator-docs manifest, so this edit does not run `pnpm updocs`. |
| R3 | The handler ratchet is files. It starts at 38. ORM line counts are reported beside the file count and are not the ratchet. |
| R4, AC1 | Orders 1–12 do not merge until QVR-82-AC4 is on the base branch and passing. That test is a billing user without PHI access who holds the billing-name permission and receives the customer name on invoice, line-item, and payment responses, while DOB, address, contact, and clinical fields stay null or absent. The old non-PHI search that expected 0 rows is not written and is not kept. The permission key and the response field are QVR-82's. This repo has no `billing-name` symbol. Slice 4 does not name one. |
| Slice 0 | Domain errors and the staff error middleware. It does not wait on QVR-82. It merges before order 1. |
| M2 | Orders 1–12 are dedicated pull requests in this plan. They are not left for later product cards. They merge only after QVR-82, and only in order. |
| M1 | Best effort to extract a listed handler when some other card touches it. Mandatory: a listed handler's recorded hit count cannot rise. New database access goes through a service. The guard's allowlist checker is the test. See AC5 below. |
| M3, AC28 | Dropped. Reveal and rotate stay allowed while impersonating, and stay audited. No impersonation refusal is added on those routes. |
| M4, AC29 | Dropped. An unknown org slug on active-org switch stays 404. A non-member stays 403. Order 7 pins that pair. There is no predecessor pull request. |
| M5 | No extra billing redaction on this card. Slug, name, CPT, and description stay as QVR-82 leaves them. |
| M6, R8, AC6 | QVR-86 exists. This card freezes the five middleware files and does not edit them. |
| R24, AC21 | Kept. `requireOperator()` is added on the three impersonation mounts in `routes/me.ts`. Its own pull request, before order 6. Allowed callers see the same responses. It is not an extraction, so R4 does not make it wait on QVR-82. |
| AC30 | Could. Order 8 lifts one `resolveHost` only when every host arm's characterization stays green. Decrypt stays in the credential service. If any arm would change status or body, the lift is out of that pull request. |
| AC31 | Could, and not a dedicated slice. The first later card that touches licenses, vendor contracts, or equipment writes the license characterization first and lifts the shared applies-to helper once. |

## Invariants

These hold for every pull request in this plan.

1. A controller or route handler parses input, reads the already-bound principal, calls a service, and writes the response. It does not call TypeORM. Passing `DataSource` into a service factory stays legal. A type-only entity import stays legal.
2. A service takes plain arguments and returns plain values. It does not import `express`, and it does not name `Express.Request` or `Express.Response`, except the OQ1 file while that question is open. It does not choose an HTTP status.
3. `TenantScope` is `{ orgIds: readonly [number, ...number[]]; nonclinical: NonclinicalScope }` plus a brand that only `tenantScope(principal)` can create. `nonclinical` is the existing union in `services/authz/resolveNonclinicalScope.ts` (`unrestricted`, `none`, `units`). An empty `orgIds` throws `DomainError` kind `forbidden` inside the factory and never reaches `scopedQuery`. There is no default org.
4. `tenantScope(principal)` reads the session principal only: `effectiveOrgId` for a single-org route, and the set `resolveOpsScopeOrgIds` already resolves from that principal for a portfolio route. It does not read `req.params`, `req.body`, `req.query`, or `X-Org-Context`. No slice widens a single-org route to a portfolio set.
5. `scopedQuery(em, Entity, scope)` is the only place a tenant predicate is applied. The predicate is in the `WHERE`. When `nonclinical.kind === 'units'`, the same helper also restricts to the granted unit ids. New and moved code does not write `orgId = :orgId` inline and does not load rows and filter them in JavaScript.
6. A tenant table is any entity with an org column, taken from entity metadata. A service query on a tenant table goes through `scopedQuery` or through a function that takes `OperatorScope`. The baseline records the count of raw query sites per service file that already has them when the rule lands. A new service file is never added. A listed file's count cannot rise, including from a new method. A listed file that is already clean fails until its entry is deleted.
7. `OperatorScope` is a brand that only `operatorScope(principal)` can create. That function calls `isOperator` (`services/authz/operatorAccess.ts`), which is false when `actingAsUserId != null`. It throws `DomainError` kind `forbidden` otherwise, including when the route has no `requireOperator()`. It is not a `TenantScope` with empty `orgIds`. Operator-directory reads and the EHR slug lookup take it. Each call is a "deliberately unscoped" row in the parity table.
8. `GuestScope` is `{ assignmentId }` and a separate brand, built from the guest session. No staff service accepts it. No staff service that reads `effectiveOrgId` is imported by the guest router.
9. A method that returns or searches patient identity takes `canAccessPhi: boolean` with no default. `patientSummaryRef`'s `canPhi` parameter loses the default `true` at `controllers/cdrInvoiceSerialize.ts`.
10. The service method that spans the use case opens the one transaction. Inner helpers take `em: EntityManager`. Controllers do not call `.transaction(`. A state-change audit is written in that transaction. A read or reveal audit is written before the response, and a failed write fails the request. Moved code has no `if (req.audit)`.
11. Success status codes, success bodies, 404-versus-403, audit action names, and audit details stay as they are. The exceptions that are still in scope are R5's patient error mapping (OQ2 for the CDR-eligibility URI) and AC21's router guard, which does not change an allowed caller's response. AC28 and AC29 are not exceptions because they are not built.
12. No migration. A slice that needs one stops.
13. Fixtures are synthetic: made-up names, ids, amounts, and `example.test` domains. CI MySQL only. No PHI, practice names, account ids, hosts, ARNs, or secrets in tests or pull request bodies.
14. The five middleware files are not in any QVR-81 diff. A sixth middleware file that queries fails the frozen list.

### Domain-error map (slice 0)

`DomainError` has `kind` of `not_found`, `conflict`, `validation`, `forbidden`, or `unprocessable`, and no status or problem-type field. One staff error middleware, registered on the staff app and not on the NOAH ES webhook router, maps:

| Kind | Status | Existing `PROBLEM_TYPES` | Title |
| --- | ---: | --- | --- |
| `not_found` | 404 | `notFound` | Not found |
| `conflict` | 409 | `conflict` | Conflict |
| `validation` | 400 | `validationFailed` | Validation failed |
| `forbidden` | 403 | `forbidden` | Forbidden |
| `unprocessable` | 422 | `validationFailed` | Unprocessable |

The body is `application/problem+json` with `type`, `title`, and `status`. It does not include the thrown message, a stack, or a `detail` copied from the error. An unmapped error is status 500, `PROBLEM_TYPES.internalError`, title "Internal error", logged once, with the same body rule. The log line carries the kind and the correlation id. It does not carry the request body.

`routes/noahEsWebhook.ts` keeps `finishWebhookError`: empty body, 413 when the payload is too large, 503 otherwise, not `application/problem+json`.

`/auth` response shapes are unchanged by slice 0.

### M1 checker

The handler allowlist is a committed JSON file of 38 objects, `{ path, hits }`. `hits` is the count of violations the layering rule reports for that file, measured in the guard pull request. CI fails when:

- the file gains a path
- a listed file has zero hits (delete the entry in that pull request)
- live hits are greater than recorded hits (this is M1: no new database access)
- live hits are lower than recorded hits and the pull request did not lower the recorded number in the same commit (the ceiling moves down with the code, so removed calls cannot be added back under the old number)

The file count is printed on the pull request. The middleware list is a second JSON file of exactly five paths and uses the same checker. The 38 does not include those five. Both files have their own lines in `.github/CODEOWNERS`. The owner on those lines is `@mark-arrowaud`, the only login that file names. Adding a path still requires Blackhat's review on the pull request. This plan does not invent a second GitHub login.

`routes/health.ts` is an ESLint override with a comment that it is the `SELECT 1` probe. It is not a row in either list.

## Attack surface

The move is the risk. A predicate, a redaction, or an audit that lives in a handler today is dropped if the service method forgets it. The pins below are what make that drop fail a test.

| Surface | What stays true after the move |
| --- | --- |
| Chart reads (orders 1–3) | Org-B patient, visit, device, Noah-deleted chart, and bullseye patient load return 404 for an org-A principal. Bullseye's audit `resourceId` stays the same patient. `requirePhiAccess` stays on the route. |
| Billing (order 4) | Org predicate stays. These routes still have no `requirePhiAccess`. Identity redaction stays. QVR-82-AC4 stays green: the customer name is present for a billing user who holds the billing-name permission and lacks PHI access, and DOB, address, contact, and clinical fields stay absent. This card does not put patient-name columns back into `q`, and it does not remove them. |
| Users and memberships (orders 5 and 12) | An org-A admin cannot list or change an org-B membership. Operator-only routes still refuse a non-operator. The audit insert shares the transaction with the write. |
| Impersonation (AC21, order 6) | `requireOperator()` is on all three mounts. A non-operator gets 403. A platform-administrator target gets 403 and no `IMPERSONATION_STARTED`. Stop still requires a platform home admin, including while impersonating (`isPlatformHomeAdmin`), and writes `IMPERSONATION_STOPPED` only when a target was set. Reveal and rotate are not refused because of `actingAsUserId`. |
| Active org (order 7) | Unknown slug stays 404. Non-member stays 403. `ACTIVE_ORG_CHANGED` is written only on success. |
| Credentials and documents (order 8) | Every host arm returns 404 for an org-B host. Decrypt runs only inside the credential service, at reveal. Ciphertext and plaintext appear in no log line, no audit `details`, and no response except the reveal body `{ username, password }` with `Cache-Control: no-store`. The reveal audit is written first and fails closed. The four `if (req.audit)` skips are not copied. |
| Auth (order 9) | Known user, unknown user, missing domain, deactivated user, and deactivated org each get 200 and `{ otpAttemptId: string \| null }` on OTP start. A tripped limiter, still mounted on the router, returns that same shape. |
| EHR connection (order 10) | Slug lookup uses `operatorScope()` and is deliberately unscoped. A non-operator gets 403. No practice or guest module imports the service. |
| Guest (order 11) | The guest router imports no staff service that reads `effectiveOrgId`. Claim and verify act only on the session assignment. Another assignment id gets the same refusal as today. |
| Handler lint | A new file under `controllers/`, `routes/`, or `middleware/` that calls `getRepository`, `createQueryBuilder`, `AppDataSource`, `DataSource.query`, `DataSource.transaction`, `dataSource.manager.find`, passes `dataSource.manager` to a helper, or value-imports from `entities/` fails. `eslint-disable`, `eslint-disable-line`, `eslint-disable-next-line`, and a block disable that names the rule fail the grep in all three directories. |
| Service lint | A new service file that imports `express` or names `Express.Request` / `Express.Response` fails. A raw tenant-table query outside `scopedQuery` and the operator path fails. |

## Pull request sequence

The guard and slice 0 do not wait on QVR-82. Orders 1–12 merge only after QVR-82-AC4 is on the base and passing, and only in this order. One controller per pull request except the named groups. No pull request mixes the staff, guest, and auth planes.

Each extraction pull request has four commits, in order: (a) characterization through the real router on CI MySQL, with no mocked `getRepository`; (b) the move into the factory service; (c) deletion of that file's allowlist entry, or a lowered hit count when a named group leaves a file half moved, which this order does not do; (d) the new or changed service file at the R10.3 floor. The floor is 90% lines and 90% branches on the combined unit run and the MySQL run. QVR-80's repo-wide gate is not on this master (coverage thresholds today are the Noah certification files, the assistant list, and three package configs). Until that gate is on the base, the slice adds a file-scoped threshold for the new service file on `apps/api/vitest.integration.config.ts` and on the unit config, and a unit test fails if that path is removed from either. When QVR-80's gate covers the file, the local threshold is deleted in a later commit rather than kept as a second gate.

The pull request body has a heading `## Guard parity` and a table of every route guard, every in-handler check, and every audit action with its details, before and after. Deliberately unscoped reads and every `operatorScope()` call are rows. A guard that moves or changes is labeled a hard-stop divergence in that table. There is no pull request template in the repo. This card does not add one. QVR-79's template test, when it exists, can key on that heading. Until then, Blackhat's review is the AC16 check.

New services follow S1: `createXService(deps)` in `apps/api/src/services/<domain>/<entity>Service.ts`, verb-first methods. Existing classes are not restyled. `repositories/` stays the audit-log file it is.

### Guard (no query move)

Files:

- ESLint rule `quiver-layering/no-orm-in-handlers`, scoped to `apps/api/src/controllers/**`, `routes/**`, and `middleware/**`.
- ESLint rule on `apps/api/src/services/**` excluding `__tests__`: no `express` import, and no `Express.Request` or `Express.Response` type. Shrink-only list of the 14 production importers: `equipmentImportService.ts`, `locationImportService.ts`, `opsScopeWriteTarget.ts`, `financialDashboardScope.ts`, `assistantRuntime.ts`, `AuditLogWriter.ts`, `guestAudit.ts`, `recordAuditEvent.ts`, `sessionPrincipal.ts`, `featureGuards.ts`, `nonclinicalGrantService.ts`, `operatorAccess.ts`, `resolveNonclinicalScope.ts`, `withinOrg.ts`. OQ1 governs `UserOrgMembershipService.ts`.
- `scopedQuery` door rule or test for `services/**`, with the per-file baseline of raw tenant-table query sites. New files are rejected from the baseline by the checker.
- Handler allowlist (38) and middleware frozen list (5), the M1 checker, the disable grep, and the two CODEOWNERS lines.
- `docs/dev/engineering-standards.md` R3.2 status sentence, replaced by the pointer.
- `TenantScope`, `tenantScope`, `OperatorScope`, `operatorScope`, `GuestScope`, and `scopedQuery`, with their unit tests. No handler is switched to them in this pull request. Slice 0's `DomainError` may land here or in slice 0. It lands in slice 0 so the guard pull request contains no behavior change.

`health.ts` override is the only exemption.

### Slice 0

`DomainError`, the staff error middleware, and the map above. Mounted on the staff app in `createApp`. Not mounted on `createNoahEsWebhookRouter`. No controller is switched yet, except a test-only route that the integration test mounts and production does not. `/auth` is untouched. The five middleware files are untouched.

### AC21, before order 6

`routes/me.ts`: `requireOperator()` on `GET /impersonate/candidates`, `POST /impersonate`, and `DELETE /impersonate`. Handler checks stay. No query moves.

### Orders 1–12

| Order | Moves | Service | Allowlist entries removed |
| --- | --- | --- | --- |
| 1 | `controllers/cdrPatientController.ts` | `createCdrPatientService` with `listPatients`, `getPatient`, `listVisits`, `listDevices`, and the clinical-measures sync the handler owns | 1 |
| 2 | `controllers/cdrVisitController.ts` | `createCdrVisitService` with `listVisits` | 1 |
| 3 | `controllers/bullseyeController.ts`, `controllers/cdrNoahDeletedController.ts` | Patient load for the bullseye audit moves next to `loadBullseyeMeasureContext`. Chart lookup moves next to `listNoahDeletedRows` in `services/cdr/noahDeletedRead.ts`, which already takes `orgId`. That function gains `TenantScope` in this pull request. It is not a new class. | 2 |
| 4 | `controllers/cdrInvoiceController.ts`, `controllers/cdrPaymentController.ts` | `createCdrInvoiceService`, `createCdrPaymentService`. `patientSummaryRef` `canPhi` becomes required in this pull request, at every existing caller, including the visit serializer if it passes `canPhi` today. | 2 |
| 5 | `controllers/userController.ts` | `createUserService`. Seven transaction blocks move as units. The controller helper that opens a transaction at the first site moves with them. | 1 |
| 6 | `controllers/impersonationController.ts` | `createImpersonationService`. Platform-admin refusal and `IMPERSONATION_STARTED` move together. Middleware `impersonation.ts` stays. | 1 |
| 7 | `controllers/meController.ts` | `createMeService` for the session read and `setActiveOrg`. Unknown slug stays 404, then non-member stays 403. | 1 |
| 8 | `controllers/externalCredentialController.ts`, `controllers/documentController.ts` | `createExternalCredentialService` (decrypt only in `reveal`), `createDocumentService`. Storage stays `DocumentStorageService` (S3, not TypeORM). AC30's shared `resolveHost` is in this pull request only under the Could rule above. | 2 |
| 9 | `routes/auth.ts`, `routes/assistantAuth.ts`, `routes/assistantOauthToken.ts` | `createStaffAuthService`, `createAssistantAuthService`. Rate limiters stay on the routers. | 3 |
| 10 | `controllers/orgEhrConnectionController.ts` | `createOrgEhrConnectionService`. Slug lookup takes `OperatorScope`. May split into read, put, and sync pull requests if one characterization cannot cover the file. Each split still deletes no allowlist entry until the file is clean, and it lowers `hits` when a group of queries leaves. | 1, when the file is clean |
| 11 | `routes/guest.ts`, `controllers/workflowsController.ts`, `routes/questionnaires.ts` | Guest methods take `GuestScope` and live under `services/guest/`. Staff workflow saves stay in `services/workflows/`. `createQuestionnairesController` moves to `controllers/questionnairesController.ts`. The route file keeps the `requireOperator()` mount. | 3 |
| 12 | `controllers/userOrgMembershipController.ts`, `controllers/authDomainController.ts`, `controllers/authDomainMembershipController.ts` | Factory methods beside the existing `UserOrgMembershipService` class. The class is not restyled. OQ1's `Express.Request` helpers stay until QVR-86. Auth-domain writes go through `createAuthDomainService`. Operator routes keep `requireOperator()` and take `OperatorScope` for the unscoped reads. | 3 |

After order 12 the handler list has 20 paths left: the tail below. The middleware list still has 5.

### Tail (not scheduled)

These stay listed. M1 applies: their hit counts cannot rise. Extraction is best effort when a later card touches the file, and that card uses the same characterization, parity table, and floor.

`orgController.ts`, `orgRelationshipController.ts`, `orgFeatureAccessController.ts`, `featureAccessInternalController.ts`, `orgLocationEhrController.ts`, `operatorBackgroundWorkController.ts`, `vcpPlannerController.ts`, `rptController.ts`, `locationController.ts`, `locationTagController.ts`, `operatingUnitController.ts`, `equipmentController.ts`, `contactController.ts`, `vendorController.ts`, `vendorContractController.ts`, `opsLicenseController.ts`, `orgProfileController.ts`.

Operator directories and the small operator slug lookups are deliberately unscoped and take `operatorScope()` when they move. They are not given an `effectiveOrgId` filter.

### Screens that call a handler this plan moves

Web, care, and apex have no data layer. They call `packages/api-client`. No screen changes in any slice, because success bodies do not change. The client methods stay. Admin org routes under `/admin/orgs/:slug/clinical-review/...` render the same clinical-review components as the practice routes.

| Slice | Handler | Client | Screens |
| --- | --- | --- | --- |
| 0 | Staff error middleware. No success handler changes. | Every staff client call that today receives an unhandled throw. | No screen calls a new method. Unhandled staff failures become a problem document instead of an Express error page. Guest and the NOAH ES webhook are not on this middleware. |
| AC21, 6 | `impersonationController` via `routes/me.ts` | `client.me.listImpersonationCandidates`, `startImpersonation`, `stopImpersonation` | `ActAsUserDialog` and `ImpersonationBanner`, mounted from `ShellSelector`. `UserList` also calls `startImpersonation`. Screens: the shell on every signed-in page, `/users`, and `/admin/orgs/:slug/users`. |
| 1 | Patient list, detail, nested visits, nested devices, clinical-measures sync | `client.cdr.listPatients`, `getPatient`, nested visits and devices | `PatientList` on `/clinical-review`. `PatientDetailView`, `VisitsCard`, `DevicesCard`, `MeasuresCard` on `/clinical-review/:patientSlug`. `BullseyePatientPicker` and `BullseyeView` on `/bullseye`. `WorkflowSubjectPatientField` on `/workflows`. |
| 2 | Visit list | `client.cdr.listVisits` | `AppointmentList` on `/clinical-review/appointments`. |
| 3 | Noah-deleted list and chart. Bullseye patient load for the audit. | `client.cdr` Noah-deleted list and `getPatientNoahDeleted`. Bullseye compute and preview. | `NoahDeletedListPage` on `/clinical-review/deleted-in-noah`. `NoahDeletedSection` on the patient page and `/clinical-review/noah/:patientSlug`. `BullseyeView` on `/bullseye`. The simulator route posts measurements only and does not hit the patient query. |
| 4 | Invoice list, detail, line items. Payment list and detail. | `client.cdr.listInvoices`, `getInvoice`, line items, `listPayments`, `getPayment` | `InvoiceList` on `/clinical-review/invoices`. `InvoiceDetailView` on `/clinical-review/invoices/:invoiceSlug`. `LineItemList` on `/clinical-review/line-items`. `InvoicesCard` and `InvoiceLineItemsExpand` on the patient page. `PaymentList` on `/clinical-review/payments`. `PaymentDetailView` on `/clinical-review/payments/:paymentSlug`. `PaymentsCard` on the patient page. |
| 5 | User list, get, create, update, deactivate, home-org, invite-from-EHR | `client.users.*` except the membership methods, which are order 12 | `UserList` on `/users` and `/admin/orgs/:slug/users`. `AddUserForm`, `EditUserDialog`, `DeactivateUserDialog`. `ChangeHomeOrgDialog` on `/users/:userSlug` and the admin user page. `AssigneeSelect` and `EquipmentForm` call the user list and the EHR invite. |
| 7 | Session payload and active-org switch | `client.me` session read, `client.me.setActiveOrg` | `SelectOrgPage` on `/auth/select-org`. `ShellSelector` on every signed-in page. `useSession` on the shell. |
| 8 | Documents and external credentials, including reveal and rotate | `client.documents.*`, `client.externalCredentials.*` | `/operational/documents` (`OrgDocumentsView`). `/operational/facilities/external-credentials` (`OrgExternalCredentialsView`). `DocumentsPanel` and `ExternalCredentialsPanel` on `/operational/locations/:slug`, `/org-profile`, the location lists, `OpsLicenseList` (`/operational/licenses`), `VendorContractList` (`/operational/contracts`), `VendorList` (`/operational/vendors`), and `EquipmentManagementView`. |
| 9 | Staff OTP and assistant auth | `client.auth.otpStart`, `otpVerify`, `initiate`, `refresh` | `AuthInitiatePage` on `/auth/initiate`. `useSessionKeepAlive` on the shell. Settings → Assistant (`/settings/assistant`) links to `/auth/assistant/connect`. No staff screen calls the assistant token route. That route stays a client of the assistant, not of the SPA. |
| 10 | Org EHR connection read, put, sync | Org EHR connection client methods used by the panels | `EhrConnectionPanel` on `/admin/orgs/:slug/ehr`. `FilePipelinePanel` on `/admin/orgs/:slug/file-pipeline`. |
| 11 | Guest claim and verify. Staff workflow assignment saves. Questionnaire admin. | `guestApi` in care and apex. `client.workflows.*`. `client.questionnaires.*` | Care `App` claim button and `GuestVerifyForm`. Apex `App` claim button, `GuestVerifyForm`, and `MarketingDownloadPage` at `/m`. Staff `/workflows` and `/workflows/:slug`. Admin `/admin/questionnaires`, `/admin/questionnaires/:slug/:version`, and the response routes under that slug. |
| 12 | Membership writes and auth-domain writes | `client.users` membership methods. `client.authDomains.*` | `UserMembershipsPanel` and `AddUserMembershipDialog` on `/users/:userSlug` and `/admin/orgs/:slug/users/:userSlug`. `AuthDomainMembershipsPanel` and `AddAuthDomainMembershipDialog` on `/admin/auth-domains/:slug`. Auth-domain list and org auth-domain page: `/admin/auth-domains` and `/admin/orgs/:slug/auth-domains`. |

Tail handlers are not moved here. Their screens (locations, operating units, equipment, contacts, vendors, licenses, contracts, org profile, VCP planner, reporting hours, org directory, feature access, background work) stay callers of the listed files, under the M1 ceiling.

## Tests in and tests out

Characterization and denial tests that go through HTTP live in `tests/integration/**/*.test.ts`. That is the include list on `apps/api/vitest.integration.config.ts`, and it is what the integration job runs with `QUIVER_INTEGRATION_DB=1`. A file under `apps/api/src/__tests__/` does not run there. Lint and type tests live in `apps/api/src/__tests__/layering/` and run on `pnpm test`.

Each `it` title begins with the criterion id, so QVR-80's id check can count it. AC28 and AC29 are not given titles. Their ids are not reused.

### Tests in

| Id | File and title | Entry | Breaks if |
| --- | --- | --- | --- |
| AC1 | No new test. QVR-82-AC4, already on the base, must stay green on every later slice. | `GET` invoice, line-item, and payment list routes with `q`, as that test already does. | An extraction changes what a billing user without PHI access can see, or an extraction merges before that test is on the base. The 0-rows search test is not the break condition. |
| AC2 | `tests/integration/layering/staffErrorMiddleware.integration.test.ts` — "QVR-81-AC2 DomainError kinds map to problem+json, unmapped is 500" | Test route on the real staff app. One throw per kind, plus an unmapped `Error`. | Middleware removed, a kind's status changes, `DomainError` gains a status field, or the 500 body contains the stack or the message. |
| AC3 | `tests/integration/noah-es/noahEsWebhook.errors.test.ts` — "QVR-81-AC3 webhook errors stay empty-body 413 and 503" | Webhook POST with an oversized synthetic payload, and a synthetic handler that throws. | Webhook responses become problem documents, or a body contains error text. |
| AC4 | `apps/api/src/__tests__/layering/layeringRule.test.ts` — "QVR-81-AC4 handler ORM calls fail, dataSource.manager.find fixture fails" | ESLint RuleTester fixtures for each forbidden call, in controller, route, and middleware shapes. A passing fixture for a type-only entity import and for `DataSource` passed to a factory. The standards page is read and must not contain "32 of 41". | The `.manager` clause is removed, the glob shrinks to named files, or the exemption matches anything other than `health.ts`. |
| AC5, M1 | `apps/api/src/__tests__/layering/layeringAllowlist.test.ts` — "QVR-81-AC5 added entry fails, clean entry fails, count reported" | Checker on synthetic lists. A second assertion in that `it` raises the recorded hit count's live side. CODEOWNERS is parsed for the two paths. | An added path, a zero-hit entry, or a live count above the recorded count is accepted, or the CODEOWNERS line is gone. |
| AC6 | Same checker — "QVR-81-AC6 middleware list is separate, frozen at 5" | A synthetic sixth middleware path. Each later pull request's diff is checked by the author against the five paths, and a hit is a hard-stop divergence in the pull request body. | The five are merged into the 38, a sixth path is accepted, or a QVR-81 diff contains one of the five. |
| AC7 | `apps/api/src/__tests__/layering/layeringDisableGrep.test.ts` — "QVR-81-AC7 every disable form fails in all three directories" | Grep script on fixtures for all four disable forms, in `controllers/`, `routes/`, and `middleware/`. | A directory or a disable form is missing from the script. |
| AC8 | `apps/api/src/__tests__/layering/servicesNoExpress.test.ts` — "QVR-81-AC8 express import and Express.Request type fail in services" | Rule on a fixture shaped like `UserOrgMembershipService.ts` (type, no import) and on a value import. List checker rejects a fifteenth importer. | The type clause is removed, or the importer list can grow. OQ1 decides whether the production file is a listed exception. The fixture itself fails either way. |
| AC9 | `apps/api/src/__tests__/layering/tenantScope.test.ts` — "QVR-81-AC9 empty orgIds throws and never reaches scopedQuery" | Factory, a spy on `scopedQuery`, `@ts-expect-error` for `[]` and for a missing `nonclinical`, and a unit-grant case on synthetic rows in the integration file `tests/integration/layering/tenantScope.mysql.test.ts`. | `orgIds` becomes an unbounded `number[]` with no throw, the scope becomes optional, an empty list means all rows, or the units clause is dropped. |
| AC10 | `tests/integration/layering/tenantScope.principal.integration.test.ts` — "QVR-81-AC10 a request naming another org can't add it to orgIds" | Added in order 1 on the patient list and detail routes. Each later slice adds its own routes to this file. A type test rejects a literal `TenantScope`. | The factory reads params, body, or query, or a single-org route receives a portfolio set. |
| AC11 | `apps/api/src/__tests__/layering/operatorScope.test.ts` — "QVR-81-AC11 non-operator throws without route guard" | Direct call, a brand type test, and a denial through the real router on each moved operator route (orders 10 and 12, and the tail when it moves). Impersonating operator follows `isOperator` and is refused. | The check inside `operatorScope` is removed, or the brand is dropped. |
| AC12 | `apps/api/src/__tests__/layering/scopedQueryOnlyDoor.test.ts` — "QVR-81-AC12 raw tenant-table query in a service fails" | Fixtures for `getRepository`, `createQueryBuilder`, `find`, and `query` on an entity that has an org column. Baseline checker: add fails, count-up fails, clean entry fails. | The check misses `EntityManager`, or a new service file can be baselined. |
| AC13 | Type tests with `@ts-expect-error` next to `patientSummaryRef` and the identity-returning methods. Integration title "QVR-81-AC13 non-PHI principal gets redacted identity" inside the chart and billing characterization files. | Real chart and billing routes. | `canPhi = true` returns, or `canAccessPhi` becomes optional. |
| AC14 | Inside each slice that moves an audit: "QVR-81-AC14 audit failure rolls back the change and fails reads closed". Plus `apps/api/src/__tests__/layering/noAuditSkip.test.ts` grepping `if (req.audit)` in `services/**` and in handlers that have been removed from the allowlist. | Real router, forced audit failure on CI MySQL. | The audit runs after the commit, the read audit runs after the response, or a skip returns. |
| AC15 | `tests/integration/<area>/<area>.characterization.integration.test.ts` — "QVR-81-AC15 <area> wrong-org 404, redaction, refusal, audit" | The slice's real routes. First commit of the pull request. The pull request body lists the mutations (delete the predicate, the redaction, the refusal, the audit) and that each one turned this test red. | A guard, predicate, redaction, or audit is removed, or a status or body changes in the move. |
| AC16 | Reviewer check. Heading `## Guard parity` in the pull request body. | The body. | A guard, check, or audit in the diff has no row, or a guard change is not marked as a hard stop. |
| AC17 | Allowlist count report from AC5, the per-file 90% threshold, and the AC4 ban on `.transaction(` in handlers. | Each slice's pull request. | A slice merges out of order, an entry remains after the file is clean, or a new service file is under the floor. |
| AC18 | `tests/integration/cdr/cdrChart.characterization.integration.test.ts` — "QVR-81-AC18 chart wrong-org 404 and bullseye audit resourceId" | `/api/cdr` patient, visit, and Noah-deleted routes, and the bullseye route. Orders 1–3 extend this one file. | An `orgId` predicate is removed, including the Noah-merge survivor lookup and the measure query. |
| AC19 | `tests/integration/cdr/cdrBilling.characterization.integration.test.ts` — "QVR-81-AC19 billing wrong-org 404, redaction, search" | Invoice and payment routes. The search assertion is QVR-82-AC4's, required to stay green. It is not a 0-rows assertion. | The org predicate or the redaction is removed, `canPhi` is omitted, or the billing-name behavior from QVR-82-AC4 changes. |
| AC20 | `tests/integration/users/users.characterization.integration.test.ts` and `tests/integration/users/memberships.characterization.integration.test.ts` — "QVR-81-AC20 membership predicate and transactional audit" | `/api/users`, membership, and auth-domain routes. | The membership `orgId` predicate is removed, or the audit leaves the transaction. |
| AC21 | `tests/integration/me/impersonation.routes.test.ts` — "QVR-81-AC21 non-operator 403 at the router" | `POST /api/me/impersonate` and the other two mounts. | `requireOperator()` is removed from a mount. |
| AC22 | `tests/integration/me/impersonation.characterization.integration.test.ts` — "QVR-81-AC22 platform-admin target 403 with no audit" | Start and stop. | The platform-admin refusal or the in-service operator check is removed. |
| AC23 | `tests/integration/me/me.characterization.integration.test.ts` — "QVR-81-AC23 non-member switch refused, audit on success only" | `/api/me` and active-org. Unknown slug still 404. | The membership check is removed, the audit fires on refusal, or the unknown slug becomes 403. |
| AC24 | `tests/integration/operational/credentialsDocuments.characterization.integration.test.ts` — "QVR-81-AC24 cross-org host 404 per arm, plaintext only in reveal body" | Documents and credentials, including reveal and rotate. Log capture searches for a synthetic secret. | A host arm loses its org check, decrypt moves out of reveal, `no-store` is dropped, or the reveal audit is skipped. |
| AC25 | `tests/integration/auth/auth.characterization.integration.test.ts` — "QVR-81-AC25 known and unknown users share 200 and shape" | `/auth` OTP start and verify, and the assistant auth routes. Synthetic identities. | A branch returns a different status or shape, or a limiter leaves the router. |
| AC26 | `tests/integration/admin/orgEhrConnection.characterization.integration.test.ts` — "QVR-81-AC26 non-operator 403, service only on operator router" | EHR connection read, put, and sync. An import-boundary test fails if a non-operator route imports the service. | `requireOperator()` or the check inside `operatorScope` is removed, or a practice or guest module imports the service. |
| AC27 | `apps/api/src/__tests__/layering/guestPlane.boundary.test.ts` — "QVR-81-AC27 guest router imports no staff service". Plus `tests/integration/guest/guest.characterization.integration.test.ts` for another assignment id. | `/guest` routes and the module graph. `createQuestionnairesController` is asserted to live under `controllers/`. | A staff service is imported on `/guest`, or the assignment check is removed. |
| AC30 | `tests/integration/operational/resolveHost.test.ts` — "QVR-81-AC30 every host arm applies the scope" | Only if order 8 includes the shared helper. One synthetic cross-org row per arm. | Any arm drops its scope predicate. |
| AC31 | Not written on this card. The later card uses `tests/integration/operational/opsLicense.characterization.integration.test.ts` — "QVR-81-AC31 license wrong-org 404 and unit narrowing". | Ops-license routes, when that card opens. | The applies-to org or unit predicate is removed. |

### Tests out

Mocked `getRepository` tests that only freeze call shape are replaced in the same pull request as the move and named under "Deviations from plan". They are not deleted quietly.

| Slice | Replaced or rewritten |
| --- | --- |
| 1–2, 4 | `controllers/__tests__/cdrOffsetListPaging.test.ts`, `cdrPatientNestedLists.test.ts`, `cdrPatientClinicalMeasuresGate.test.ts`, `cdrStaysPracticeWide.test.ts`, `cdrVisitList.test.ts`. The HTTP characterization is the pin. Paging rules that are real behavior move to the service test or the characterization, not to a fake query builder. |
| 3 | `controllers/__tests__/cdrNoahDeletedController.test.ts`, `apps/api/src/__tests__/controllers/bullseyeController.test.ts`. |
| 5, 12 | `userOrgMembershipController.test.ts` and the users tests that mock repositories. `tests/integration/admin/users.test.ts` stays. It is already a real-router test. |
| 6, 7 | `impersonationController.test.ts`, `meController.test.ts`. |
| 8 | `documents/documentController.test.ts`, `externalCredentials/externalCredentialController.test.ts`. |
| 9 | `auth.router.test.ts` and `auth.callback.flow.test.ts` stay where they still assert router behavior the characterization does not cover. Assertions that only freeze a repository call are rewritten. |
| 10 | `orgEhrConnectionAutoSync.test.ts`, `orgEhrConnectionTest.test.ts`, `orgEhrInboundFiles.test.ts` stay as behavior tests if they hit the real service. Repository mocks inside them are rewritten. |
| 11 | `workflowsRecipientContact.test.ts` is rewritten against the service. `guestWorkflow.api.integration.test.ts` and `questionnaireCore.api.integration.test.ts` stay. They already mount routers. |

`cdr.phiMount.test.ts` compares middleware layer counts and uses a fake `getRepository`. It is not a behavior pin. Order 4 does not treat it as AC19. It stays until a reviewer deletes it under the QVR-80 rule for weakening a denial test. This plan does not delete it.

## Out of this plan

- QVR-82's billing-name change, including the feature key.
- QVR-86's middleware extraction. The frozen list is the whole of that surface here.
- AC28 and AC29, and any pull request whose purpose is those criteria.
- The tail, until a later card touches a listed file.
- Web, care, apex, and ztheme source. No screen edit.
- `routes/health.ts`, except the commented exemption.
- Controllers that already delegate. They are not restyled.
- Jobs, the session store, and per-entity repository classes.
- A schema migration.
- A new problem-type URI, until OQ2 is answered.
- Terraform, AWS roles, and any live account.
