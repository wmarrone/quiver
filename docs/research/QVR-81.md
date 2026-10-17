# QVR-81 research brief: controller to service to model

Research only. This page records a scope and the service-shape rulings for the layering work. It does not move any code.

The card asks for an inventory of handlers that call model or ORM code directly, a target of controller then service then model, a shrink-only architecture check, and an incremental remediation order. The live layering rule is already **R3** in `docs/dev/engineering-standards.md` (lines 149–164): a controller handles HTTP, it does not touch TypeORM, and a service owns rules and is callable without `Request` or `Response`. The reference controller named there is `apps/api/src/controllers/cdrAppointmentTypeController.ts`.

`docs/dev/engineering-standards.md` line 157 and `docs/dev/craftsmanship-audit.md` line 259 still say 32 of 41 controllers call TypeORM. That count is stale. This brief re-measured the tree.

Bob owns the service shape. Blackhat owns the security criteria on each slice. Where a security ruling and a craft ruling touch the same point, the security ruling is the one this page records. The extraction order in section 5 is that reconciled order.

This page is not in the operator-docs manifest. `apps/api/src/operatorDocs/manifest.ts` lines 4–8 and 16–17 copy only root-level `docs/*.md` files that are listed by name. `docs/research/` is not that list, so this brief stays out of `/admin/docs`.

## 1. What exists today

### How each app is layered

**`apps/api` (Express, TypeORM, MySQL).** HTTP adapters live in `apps/api/src/controllers/` and in a few route modules that define handlers inline. Domain code lives in `apps/api/src/services/`. Persistence types live in `apps/api/src/entities/` (`@Entity` classes). `apps/api/src/repositories/` contains one file, `apps/api/src/repositories/auditLogRepository.ts` (append-only guards start at line 7). Route modules in `apps/api/src/routes/` mostly bind a guard and a controller method. Mount points are in `apps/api/src/app.ts` lines 368–402 and 414–461. The standards text says controller, then service, then repository (`docs/dev/engineering-standards.md` lines 151–156). In the code that already follows the pattern, the service calls TypeORM itself. `cdrAppointmentTypeController.ts` lines 40–48 construct `createCdrAppointmentTypeMappingService` and call `service.listForOrg`. There is no per-entity repository.

**`apps/web`.** Vite React SPA. `apps/web/package.json` lines 14–27 depend on `@quiver/api-client`, React Router, and React Query. There is no TypeORM, Prisma, or database driver. Screens under `apps/web/src/routes/` and `apps/web/src/components/` call the API client. There is no controller, service, or model layer in this app.

**`apps/care` and `apps/apex`.** Guest shells. Both import `GuestApiError` from `@quiver/api-client` (`apps/care/src/App.tsx` line 3, `apps/apex/src/App.tsx` line 3). Their `package.json` dependency lists have the client, core UI, and types, and no database driver. They talk to `/guest`. They have no model layer to bypass.

**`apps/ztheme`.** Design showcase (`apps/ztheme/src/pages/`). `eslint.config.mjs` lines 13–17 lint it as React. It has no API client calls and no database access.

**Other.** `packages/cognito-email-otp-lambda` has no TypeORM usage. `packages/api-client` is the HTTP client the SPAs import. Jobs under `apps/api/src/jobs/` and `apps/api/src/session/typeOrmSessionStore.ts` call TypeORM and are workers or the session store, not HTTP controllers.

### What counts as a bypass

A handler bypasses when the handler file itself calls TypeORM: `getRepository`, `createQueryBuilder`, `DataSource.query`, `DataSource.transaction`, `AppDataSource`, or a value use of `dataSource.manager` / an `EntityManager` (a call such as `dataSource.manager.find`, or passing `dataSource.manager` into a helper that queries). Passing `DataSource` into a service factory is the reference pattern (`cdrAppointmentTypeController.ts` line 40) and is not a bypass. `import type` of an entity, as in `apps/api/src/controllers/cdrInvoiceSerialize.ts` lines 6–11, is a mapping helper, not a handler.

Three controller files hand an `EntityManager` out of the handler today: `orgController.ts` line 291 (`replaceOrgFeatureGrants(dataSource.manager, ...)`), `cdrPatientController.ts` line 249, and `featureAccessInternalController.ts` line 203 (`loadFeatureDefaultEnabledSet(dataSource.manager)`). A rule that only matches `getRepository` would miss those lines.

Many bypassing controllers also call services. The row is here because at least one query or save stays in the handler. Examples: `rptController.ts` constructs cohort and suggestion services at lines 95–96 and still queries `CdrEhrUser` at line 106; `workflowsController.ts` lists through `listAssignments` at line 67 and saves `WorkflowAssignment` at line 261; `bullseyeController.ts` loads measures through `loadBullseyeMeasureContext` at line 146 and loads `CdrPatient` at line 164.

Search of `getRepository|createQueryBuilder|AppDataSource|.query(|.transaction(` in `apps/api/src/controllers/*.ts`, excluding tests, hits 33 files. Those 33 files contain 406 matching lines. Thirty-five of those lines are a `.transaction(` opener. The other 371 are repository or query calls. A matching line is a call site line. It is not a count of distinct queries. Both numbers describe this same search.

`apps/api/src/controllers/` has 55 TypeScript files. Four are not controllers: `cdrInvoiceSerialize.ts`, `cdrPaymentSerialize.ts`, `cdrVisitSerialize.ts`, and `ingestLaunchProblem.ts`. That leaves 51 controller modules. 33 bypass. 18 do not call TypeORM.

Six route files call TypeORM. Five of them are domain handlers and belong on the allowlist: `routes/questionnaires.ts` (`createQuestionnairesController` at line 31, repository calls at lines 162, 221, and 337), `routes/auth.ts`, `routes/guest.ts`, `routes/assistantAuth.ts`, and `routes/assistantOauthToken.ts`. The sixth is `routes/health.ts`, a `SELECT 1` probe, and it is exempt. An earlier note that eight route files call TypeORM does not match this tree. The allowlist is 33 controller files plus those five route files, which is 38 paths. `health.ts` is not one of the 38.

No route file under `apps/api/src/routes/` calls `.transaction(`. All 35 transaction blocks are in the 14 controller files named in the inventory.

### Inventory

App is `api` for every row below. Web, care, apex, and ztheme have zero rows.

“ORM lines” is the matching-line count from the search above, including transaction openers. “Tx” is how many of those lines open a `dataSource.transaction` (or `d.dataSource.transaction`). “Scope in handler” means a tenant or identity predicate is written next to the query. Dropping that predicate on a move changes who can read the row.

| Handler | First ORM line | ORM lines | Tx | Touches | PHI | Auth / tenancy | Money | Scope in handler |
| --- | ---: | ---: | ---: | --- | --- | --- | --- | --- |
| `controllers/cdrPatientController.ts` | 92 | 26 | 0 | `cdr_patient`, `cdr_visit`, `cdr_patient_device`, `cdr_patient_measure`, `cdr_patient_policy`, `cdr_source_capture`, `cdr_appointment_type`, `cdr_ehr_user`, `location`, `org_ehr_connection`, `cdr_ingestion_run` | Yes | Yes | No | Yes. List filter `patient.orgId = :orgId` at line 94, bound to `p.effectiveOrgId`. Same predicate on get (line 178), visits (line 412), devices (line 520). Also passes `dataSource.manager` at line 249. |
| `controllers/cdrVisitController.ts` | 98 | 2 | 0 | `cdr_visit` joined to `cdr_patient`, `location`, `cdr_ehr_user`, `cdr_appointment_type` | Yes | Yes | No | Yes. `visit.orgId = :orgId` at line 113. |
| `controllers/cdrNoahDeletedController.ts` | 134 | 1 | 0 | `cdr_patient` (chart lookup). List and chart rows go through `listNoahDeletedRows`. | Yes | Yes | No | Yes. `where: { slug, orgId: principal.effectiveOrgId }` at lines 134–135. |
| `controllers/bullseyeController.ts` | 164 | 1 | 0 | `cdr_patient` for the audit resource id. Measure load is `loadBullseyeMeasureContext`. | Yes | Yes | No | Yes. `slug` plus `orgId: p.effectiveOrgId` at lines 164–165. |
| `controllers/workflowsController.ts` | 261 | 9 | 0 | `workflow_assignment`, `workflow_access_grant`, `workflow_assignment_item`, `workflow_response`, `org` | Yes, when the definition says so | Yes | No | Mixed. List uses `resolveOwnerOrgId` (`apps/api/src/services/workflows/workflowAssignmentService.ts` lines 102–104) then `listAssignments` at controller line 67. Direct saves and grant reads are by assignment id after that load (line 261, grant read at line 326). `listDefinitions` returns `isPhi` at lines 52–60. |
| `routes/guest.ts` | 132 | 3 | 0 | `workflow_assignment` | Yes, packet and verification | Yes, guest plane | No | Guest session. Claim saves the assignment at line 132. Verify loads it by `principal.assignmentId` at lines 168–169 and 210–211. |
| `routes/questionnaires.ts` | 162 | 3 | 0 | `org`, then response rows via `listQuestionnaireResponses` | Yes, responses | Yes, operator | No | Org is loaded by client-supplied `orgSlug` at lines 162–164, then `ownerOrgId: org.id` is passed to the service at lines 170–174. The router is `requireOperator()` at line 417. |
| `controllers/cdrInvoiceController.ts` | 61 | 13 | 0 | `cdr_invoice`, `cdr_line_item`, `cdr_adjustment`, `cdr_payment`, `cdr_patient`, `cdr_ehr_user`, `cdr_source_capture`, `location` | Yes, patient identity on the row | Yes | Yes | Yes. `invoice.orgId = :orgId` at line 68. Line-count query at line 104. Line-item list at line 307. Detail `orgId: p.effectiveOrgId` at line 188. Search `q` also matches patient name and EHR id at lines 73–77 and 312–316. |
| `controllers/cdrPaymentController.ts` | 58 | 8 | 0 | `cdr_payment`, `cdr_invoice`, `cdr_line_item`, `cdr_ehr_user`, `cdr_source_capture`, `location` | Yes, patient identity | Yes | Yes | Yes. `payment.orgId = :orgId` at line 79. Detail at line 206. Search `q` also matches patient name and EHR id at lines 84–88. |
| `controllers/userController.ts` | 93 | 36 | 7 | `user`, `user_org_membership`, `user_location`, `org`, `location`, `cdr_ehr_user` | No | Yes | No | Yes. Membership join `m.orgId = :orgId` at lines 194–195 and the list query at line 298, using `p.effectiveOrgId` (line 267). Transactions at lines 131, 461, 656, 728, 808, 960, and 1036. Line 131 is a helper still defined in the controller file. |
| `controllers/userOrgMembershipController.ts` | 72 | 18 | 3 | `user`, `user_org_membership`, `user_operating_unit_grant`, `org` | No | Yes | No | Yes. Membership reads and writes are by user and org (find at line 155). Transactions at lines 197, 335, and 429. |
| `controllers/meController.ts` | 89 | 3 | 0 | `user`, `org` | No | Yes | No | Session user by `p.userId` at lines 89–90. Effective org by `p.effectiveOrgId` at lines 117–118. Active-org switch loads `org` by slug at lines 173–174, returns 404 when missing (lines 176–178), then 403 when `userHasActiveMembership` is false (lines 182–190). |
| `controllers/impersonationController.ts` | 54 | 4 | 0 | `org`, `user` | No | Yes, break-glass | No | Candidates are scoped to the requested org at lines 54–64. Start loads `User` by numeric id with no org predicate at lines 97–99. The platform-admin refusal is in the handler at lines 110–117. Operator check is in the handler at lines 44 and 87. Stop uses `isPlatformHomeAdmin` at line 139. `apps/api/src/routes/me.ts` lines 14–16 mount these with no `requireOperator`. |
| `routes/auth.ts` | 153 | 7 | 0 | `user`, `org`, `auth_otp_attempt` | No | Yes | No | Login lookups. User by normalized email at lines 153–155. A missing user returns the same 200 as a missing domain (lines 150 and 157). Org by `user.orgId` at line 160. Raw `DELETE` of expired OTP rows at lines 165–167. OTP row create at lines 182–188. Last-login update by session user id at lines 433–435. |
| `routes/assistantAuth.ts` | 123 | 4 | 0 | `auth_domain`, `user` | No | Yes | No | Auth domain by email domain at lines 123–125. User loads at lines 263, 350, and 459. |
| `routes/assistantOauthToken.ts` | 195 | 1 | 0 | `user` | No | Yes | No | `orgForUser` loads `User` by numeric id at line 195 and returns `user.orgId`. |
| `controllers/authDomainController.ts` | 108 | 14 | 3 | `auth_domain`, `org` | No | Yes | No | Org by slug at line 108, then domains for that org at line 113. Transactions at lines 232, 353, and 435. Router is `requireOperator()` (`apps/api/src/routes/authDomains.ts` line 54). Org-scoped create is also operator (`apps/api/src/routes/orgs.ts` lines 46–47). |
| `controllers/authDomainMembershipController.ts` | 37 | 14 | 2 | `auth_domain`, `auth_domain_org_membership`, `org` | No | Yes | No | Same operator router. Membership find at line 124. Transactions at lines 153 and 227. |
| `controllers/orgController.ts` | 81 | 17 | 2 | `org`, `user_org_membership`, `location`, `operating_unit`, `org_ehr_connection`, `user` | No | Yes | No | List is every org, with an optional type filter and soft-delete filter, at lines 163–172. No `effectiveOrgId` predicate. Router is `requireOperator()` (`apps/api/src/routes/orgs.ts` line 94). Transactions at lines 497 and 590. Passes `dataSource.manager` at line 291. |
| `controllers/orgRelationshipController.ts` | 89 | 14 | 1 | `org_relationship`, `org` | No | Yes | No | List at lines 89–105 filters only when the query supplies `sourceOrgId` or `targetOrgId`. It is not bound to `effectiveOrgId`. Router is `requireOperator()` (`apps/api/src/routes/orgRelationships.ts` line 9). Transaction at line 540. |
| `controllers/orgFeatureAccessController.ts` | 38 | 8 | 2 | `org`, `org_feature_grant` | No | Yes | No | Org by slug at line 38. Grants `where: { orgId: org.id }` at line 47. Operator routes (`apps/api/src/routes/orgs.ts` lines 89–91). Transactions at lines 99 and 149. |
| `controllers/featureAccessInternalController.ts` | 39 | 12 | 3 | `feature_default`, `org`, `org_feature_grant` | No | Yes | No | Defaults query has no org predicate (lines 38–40). Operator routes (`apps/api/src/routes/authDomains.ts` lines 84–88). Transactions at lines 74, 121, and 168. Passes `dataSource.manager` at line 203. |
| `controllers/orgEhrConnectionController.ts` | 373 | 17 | 0 | `org`, `org_ehr_connection`, `cdr_ingestion_run` | Yes, sync moves clinical data | Yes, connection row | No | `loadOrgBySlug` is `where: { slug }` at line 373, with no membership predicate. Operator routes (`apps/api/src/routes/orgs.ts` lines 48–77). Harvest services are constructed at lines 367–370; saves of the connection row stay in the handler (line 563). |
| `controllers/orgLocationEhrController.ts` | 93 | 2 | 0 | `org`, `location_ehr_link` | Yes, merge route is PHI-gated | Yes | No | Org by slug at line 93. Link read at line 181. Operator, and merge is also `requirePhiAccess` (`apps/api/src/routes/orgs.ts` lines 32–40). |
| `controllers/operatorBackgroundWorkController.ts` | 21 | 3 | 0 | `org`, `location` | No | Yes | No | `findPractice` loads org by slug at lines 21–23, then checks practice type at line 24. Locations at line 70. Router is `requireOperator()` (`apps/api/src/routes/operatorBackgroundWork.ts` line 11). Enqueue itself is `enqueueScheduledWork` (import at line 16). |
| `controllers/vcpPlannerController.ts` | 115 | 8 | 0 | `operating_unit`, `org`, `location`, `location_tag`, `location_tag_assignment`. Actuals service runs after the scope is resolved. | No | Yes | Yes | Yes. Unit lookup `orgId: In(rollup.orgIds)` at lines 115–118, after `resolvePracticeOrgs(p.effectiveOrgId)` at line 100. Route is `vcp.planner` (`apps/api/src/routes/vcp.ts` lines 9–11). |
| `controllers/rptController.ts` | 106 | 11 | 0 | `cdr_ehr_user`, `rpt_provider_location_assignment`, `location`. Cohort endpoints call `cohortsService` (line 605). | Staff identity, not the chart | Yes | Planning input | Yes. Providers `orgId: p.effectiveOrgId` at line 107. Route is `org-admin.locations.manage` (`apps/api/src/routes/rpt.ts` lines 8–11). |
| `controllers/externalCredentialController.ts` | 104 | 23 | 0 | `external_credential`, `external_credential_rotation`, plus host rows `org`, `location`, `equipment`, `ops_license`, `vendor_contract`, `vendor`, `user` | No | Yes, ciphertext | No | Yes. `resolveHost` takes `effectiveOrgId` at line 99. Scope org ids at line 116. Host `switch` at line 117 checks `orgId: In(scopeOrgIds)` (location branch at line 133). Reveal decrypts in the handler at line 865 and returns the password at lines 889–893. Router feature gate is `operational.facilities.manage` or `operational.equipment.manage` (`apps/api/src/routes/externalCredentials.ts` lines 17–22). |
| `controllers/documentController.ts` | 138 | 20 | 0 | `document`, host rows `org`, `location`, `equipment`, `ops_license`, `vendor_contract`, `user` | Uploaded bytes can carry anything. Hosts in the switch are operational. | Yes | No | Yes. `resolveHost` at lines 128–133. Org branch `id: In(scopeOrgIds)` at lines 138–139. Location branch `orgId: In(scopeOrgIds)` at lines 151–152. Same feature gate as credentials (`apps/api/src/routes/documents.ts` lines 13–18). |
| `controllers/locationController.ts` | 165 | 23 | 3 | `location`, `location_hours`, `location_tag`, `location_tag_assignment`, `operating_unit` | No | Yes | No | Yes. `l.orgId IN (:...orgIds)` at lines 381–384, ids from `resolveOpsScopeOrgIds(..., p.effectiveOrgId)` at line 380. Transactions at lines 551, 756, and 961. Read features include `vcp.planner`; writes do not (`apps/api/src/routes/locations.ts` lines 14–22). |
| `controllers/locationTagController.ts` | 67 | 9 | 1 | `location_tag`, `location_tag_assignment` | No | Yes | No | Yes. `t.orgId IN (:...orgIds)` at lines 67–70. Transaction at line 326. |
| `controllers/operatingUnitController.ts` | 89 | 17 | 2 | `operating_unit`, `org`, `location`, `vcp_plan_unit` | No | Yes | Plan structure | Yes. `ou.orgId IN (:...orgIds)` at lines 194–197. Unit-grant narrowing uses `p.nonclinicalScope` at line 199. Transactions at lines 466 and 539. |
| `controllers/equipmentController.ts` | 135 | 15 | 2 | `equipment`, `equipment_location`, `location`, `user` | No | Yes | No | Yes. `e.orgId IN (:...orgIds)` at line 223. Transactions at lines 405 and 601. Feature `operational.equipment.manage` (`apps/api/src/routes/equipment.ts` line 9). |
| `controllers/contactController.ts` | 63 | 6 | 0 | `contact` | Contact names and phones | Yes | No | Yes. `c.orgId IN (:...scopeOrgIds)` at lines 63–65. |
| `controllers/vendorController.ts` | 53 | 8 | 0 | `vendor`, `contact` | No | Yes | Commercial party | Yes. `v.orgId IN (:...scopeOrgIds)` at lines 117–120. |
| `controllers/vendorContractController.ts` | 134 | 19 | 2 | `vendor_contract`, `vendor_contract_location`, `vendor_contract_practice`, `vendor`, `location`, `org`, `contact` | No | Yes | Yes, contract amounts | Yes. Scope joins start at line 134. Contract query builder at line 350. Transactions at lines 610 and 1046. Feature `operational.facilities.manage` (`apps/api/src/routes/vendorContracts.ts` line 9). |
| `controllers/opsLicenseController.ts` | 110 | 19 | 2 | `ops_license`, `ops_license_location`, `ops_license_practice`, `location`, `org`, `contact` | No | Yes | No | Yes. The applies-to query builders start at line 110. License query builder at line 319. Transactions at lines 536 and 870. Same facilities feature (`apps/api/src/routes/opsLicenses.ts` line 9). |
| `controllers/orgProfileController.ts` | 95 | 6 | 0 | `org_operational_profile`, `org`, `contact` | No | Yes | No | Yes. Contact `orgId: In(scopeOrgIds)` at line 122. Profile load uses `principal.effectiveOrgId` at line 168. Feature `operational.facilities.manage` (`apps/api/src/routes/orgProfile.ts` line 9). |
| `routes/health.ts` | 21 | 3 | 0 | Connectivity probe `SELECT 1` | No | No | No | None. `AppDataSource.query('SELECT 1')` at line 21. Routes `/health` and `/healthz` at lines 35 and 40. Exempt from the allowlist. |

The transaction column sums to 35 blocks across 14 controller files. Every other bypassing handler has zero.

`apps/api/src/app.ts` lines 358–402 put `/api/*` behind the principal stack. `/auth` is mounted at line 460. `/guest` is mounted at line 461 with the guest session, separate from the staff principal. `/auth/assistant` is mounted at lines 415–428. `/assistant/oauth` is mounted at lines 429–439.

### Request middleware that also loads entities

These five files run on the request path and call `getRepository` themselves. Extracting them is out of QVR-81. That work is a separate identity card, and that card gets its own security review. A facilities slice does not move them.

They are on the same TypeORM lint rule as the handlers, under `apps/api/src/middleware/**`, with their own frozen list. The frozen list is not part of the 38-path allowlist, and it does not change that count. CI fails when the frozen list gains an entry, and it fails when a listed file already has zero hits, until that entry is deleted. The five paths are the whole list:

| File | Line | What it loads |
| --- | ---: | --- |
| `apps/api/src/middleware/principal.ts` | 50 | `user`, then the principal |
| `apps/api/src/middleware/orgContext.ts` | 39 | `org` for the org switch |
| `apps/api/src/middleware/impersonation.ts` | 86 | target `user` |
| `apps/api/src/middleware/guestPrincipal.ts` | 20 | `workflow_access_grant` |
| `apps/api/src/middleware/assistantBearer.ts` | 156 | `user` for a bearer token |

### Controllers that already follow the pattern

These 18 modules do not call `getRepository`, `createQueryBuilder`, `DataSource.query`, `DataSource.transaction`, or `AppDataSource`. They are the copies to imitate. Several are large; size is independent of the bypass.

| Controller | Delegation |
| --- | --- |
| `cdrAppointmentTypeController.ts` | Service at line 40. `listForOrg(p.effectiveOrgId)` at line 48. This is the R3 reference (`docs/dev/engineering-standards.md` line 151). |
| `cdrEhrListController.ts` | `createCdrEhrListService` at line 8. |
| `cdrEhrUserController.ts` | `createCdrEhrUserService` at line 53. |
| `cdrFeeMappingController.ts` | `createCdrFeeMappingService` at line 35. |
| `cdrInboundDropController.ts` | `createCdrInboundDropService` at line 22. |
| `cdrNoahReviewController.ts` | `new NoahClinicalReviewService` at line 12. `review.list({ orgId: principal.effectiveOrgId })` at line 17. |
| `sageExportAllowlistController.ts` | `createSageExportAllowlistService` at line 14. |
| `financialDashboardController.ts` | `new FinancialMonthToDateService` and `new VcpOrgRollupService` at lines 44–45. Money dashboards already go through services. |
| `vcpPlanController.ts` | `createVcpPlanService` at line 260. The file is long (factory starts at line 238) and still does not query. |
| `marketingSupportListController.ts` | `createMarketingSupportListService` at line 169. Patient-list PHI stays in the service. |
| `noahEsController.ts` | Connection and harvest services. `dataSource` is passed into the activity read at lines 145–155, not queried in the handler. |
| `orgNetworkController.ts` | `createOrgNetworkService` at line 13. |
| `opsScopeController.ts` | `resolveOpsScope(dataSource, p.effectiveOrgId)` at line 17. |
| `platformSettingsInternalController.ts` | `deps.platformSettings.getEffective()` at line 21. |
| `archimedesController.ts` | Calculator services imported at lines 8–16. Factory at line 111. No entity import. |
| `arrowSpeechIndexController.ts` | `loadAsiMeasureContext` and `computeArrowSpeechIndex` imported at lines 7–8. Factory at line 38. |
| `operationalImportController.ts` | Reads import-skill files from disk (lines 19–28). No database. |
| `operatorDocsController.ts` | Reads the manifest and doc files (lines 12–27). No database. |

## 2. Endpoints, tables, and permissions

Mount prefix plus the guard on that router. Tenancy-scoped queries that live in the handler are the “Scope in handler” cells above. This section names the gate and the tables, and calls out queries a move could re-scope by accident.

**Clinical chart, `/api/cdr`.** `apps/api/src/routes/cdr.ts` lines 31–34: read is `cdr.clinical-review.read` or `bullseye.viewer`; Noah list is `cdr.clinical-review.read`; patient, visit, and Noah-deleted routes also use `requirePhiAccess` (lines 58–66). Invoice and payment routes use the read feature and do not add `requirePhiAccess` (lines 67–71); patient identity on those payloads is a separate redaction path, noted in the comment at lines 55–57. Tables: `cdr_patient`, `cdr_visit`, `cdr_patient_device`, `cdr_patient_measure`, `cdr_patient_policy`, `cdr_invoice`, `cdr_line_item`, `cdr_adjustment`, `cdr_payment`, `cdr_source_capture`. Every list query cited in section 1 binds `orgId` to `principal.effectiveOrgId` inside the controller.

**Bullseye, `/api/bullseye`.** `apps/api/src/routes/bullseye.ts` lines 15–22. Viewer feature `bullseye.viewer`, simulator `bullseye.simulator`, compute and preview also `requirePhiAccess`. The only direct table read is `cdr_patient`, scoped at `bullseyeController.ts` lines 164–165.

**Guest workflows.** Staff routes `/api/workflows` require `guest-workflow-access` (`apps/api/src/routes/workflows.ts` line 9). Tables: `workflow_assignment`, `workflow_access_grant`, `workflow_assignment_item`, `workflow_response`, `org`. Owner org comes from `resolveOwnerOrgId` (service lines 102–104). The status save at `workflowsController.ts` line 261 does not repeat the org predicate; it saves the row already loaded for that owner. Guest routes `/guest` (`apps/api/src/app.ts` line 461) load `workflow_assignment` by the guest session’s assignment id (`guest.ts` lines 168–169 and 210–211). That is a different cookie and a different principal. Questionnaire admin `/api/questionnaires` is operator-only (`questionnaires.ts` line 417). Response listing resolves `org` from `?orgSlug=` in the handler (lines 151–174) and then passes `ownerOrgId` into the service.

**Billing reads that are also PHI.** Same `/api/cdr` read feature. `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_adjustment`. Org predicate is in the controller (`cdrInvoiceController.ts` line 68, the line-count query at line 104, the line-item list at line 307, `cdrPaymentController.ts` line 79). The search string `q` matches patient given name, family name, display name, and EHR id on invoices (lines 73–77), line items (lines 312–316), and payments (lines 84–88). Redaction of the response is a separate path: `patientSummaryRef` (`cdrInvoiceSerialize.ts` line 82) and the `canPhi` argument passed at the call sites. The financial dashboard, which aggregates this money, is already a service and is not in the bypass table (`financialDashboardController.ts` lines 44–45, mounted at `app.ts` line 396).

**Identity and the org graph.**

- `/api/users` uses `org-admin.users.manage`, with operator-only home-org and practice-wide grant routes (`apps/api/src/routes/users.ts` lines 12–19). Tables `user`, `user_org_membership`, `user_location`, `user_operating_unit_grant`, `org`, `cdr_ehr_user`. The list query’s org predicate is in `userController.ts` (lines 267 and 298).
- `/api/me` has no feature guard beyond the API principal stack (`apps/api/src/routes/me.ts` lines 10–16). Impersonation’s operator check and the platform-admin refusal live in `impersonationController.ts` lines 44, 87, and 110–117. Stop is `isPlatformHomeAdmin` at line 139. Success writes `IMPERSONATION_STARTED` at lines 124–133 and `IMPERSONATION_STOPPED` at lines 147–156, both through `recordAuditEvent` with no `if (req.audit)` skip.
- `/auth` is the staff login router (`app.ts` line 460). It reads and writes `user`, `org`, and `auth_otp_attempt` in the route file. OTP start already returns HTTP 200 and `{ otpAttemptId: null }` when the email is empty (line 144), the domain is missing or not native OTP (line 150), the user is missing or deactivated (line 157), the org is missing or deactivated (line 162), or Cognito does not issue a challenge (lines 177 and 191). A started attempt returns 200 and `{ otpAttemptId: id }` (line 189). The rate limiters on that route (`withMinDuration`, `authOtpStartRateLimitByIp`, `authOtpStartRateLimitByEmail`, `authOtpVerifyRateLimitByIp` at lines 135–137 and 196) stay on the router. `authOtpRateLimit.ts` line 13 returns the same 200 shape when the limiter trips.
- `/auth/assistant` and `/assistant/oauth` read `auth_domain` and `user` in the route files (section 1).
- `/api/auth-domains` and `/api/internal/auth-domains/*` and `/api/internal/feature-access/*` are `requireOperator()` (`authDomains.ts` lines 54 and 79–88). Tables `auth_domain`, `auth_domain_org_membership`, `feature_default`, `org_feature_grant`.
- `/api/orgs` is operator (`orgs.ts` line 29). `orgController.ts` lines 163–172 list orgs with no caller-org predicate. That is an operator-wide read. It sits only behind `requireOperator()`. A move that adds `effectiveOrgId` would change the directory. The extracted service is not called from a practice route or from `/guest`.
- `/api/org-relationships` is operator (`orgRelationships.ts` line 9). The list query at `orgRelationshipController.ts` lines 89–105 is the whole graph unless the client passes source or target ids. Same rule: operator-only, deliberately unscoped, not reused off the operator path.
- `/api/orgs/:slug/feature-access/*` is operator (`orgs.ts` lines 89–91). Grants are loaded for the slug’s org id (`orgFeatureAccessController.ts` line 47) after the slug lookup at line 38. Feature defaults (`featureAccessInternalController.ts` lines 38–40) are the unscoped operator read.
- `/api/orgs/:slug/ehr-connection` and location EHR links are operator (`orgs.ts` lines 32–77). Slug lookup is unscoped inside the handler (`orgEhrConnectionController.ts` line 373, `orgLocationEhrController.ts` line 93). Clinical sync and location merge are the PHI-bearing side effects. Merge also has `requirePhiAccess` (`orgs.ts` lines 39–40).

**VCP and reporting.**

- `/api/vcp/planner/actuals` requires `vcp.planner` (`vcp.ts` lines 9–11). The handler resolves operating unit, tag, and location rows with `rollup.orgIds` (`vcpPlannerController.ts` lines 100 and 115–118) and then calls the actuals service. The location set that selects which money is included is decided in the controller.
- Plan CRUD `/api/vcp/plans` is `vcp.calculator` or `vcp.planner` (`vcp.ts` lines 13–16) and is the compliant `vcpPlanController`. It is the money reference, not a bypass.
- `/api/rpt` requires `org-admin.locations.manage` (`rpt.ts` lines 8–11). Provider and assignment rows are queried in the controller with `effectiveOrgId` (`rptController.ts` line 107). Cohort rebuild is already `cohortsService` (line 605).

**Facilities, credentials, and contracts, under `/api`.**

| Mount | Guard | Tables with a handler-side org predicate |
| --- | --- | --- |
| `/api/locations` | read: `org-admin.locations.manage`, `operational.facilities.manage`, or `vcp.planner`; write: the first two (`locations.ts` lines 14–22) | `location` at `locationController.ts` line 384 |
| `/api/location-tags` | read adds `operational.equipment.manage`; write is facilities (`locationTags.ts` lines 12–17) | `location_tag` at line 70 |
| `/api/operating-units` | same read/write split (`operatingUnits.ts` lines 12–17) | `operating_unit` at line 197, then `nonclinicalScope.kind === 'units'` at line 199 |
| `/api/equipment` | `operational.equipment.manage` (`equipment.ts` line 9) | `equipment` at line 223 |
| `/api/contacts`, `/api/vendors` | facilities or equipment (`contacts.ts` lines 9–14, `vendors.ts` lines 9–14) | `contact` line 65, `vendor` line 120 |
| `/api/vendor-contracts`, `/api/ops-licenses`, `/api/org-profile` | `operational.facilities.manage` | contract and license scope queries at `vendorContractController.ts` line 134 and `opsLicenseController.ts` line 110; profile at `orgProfileController.ts` line 122 |
| `/api/documents`, `/api/external-credentials` | facilities or equipment | host `switch` with `scopeOrgIds` at `documentController.ts` line 134 and `externalCredentialController.ts` line 116 |
| `/api/operator/background-work` | operator | org by slug at `operatorBackgroundWorkController.ts` line 21 |

Credential reveal (`externalCredentialController.ts` lines 836–893) checks nonclinical access, the host feature, and host visibility, then decrypts with `getExternalCredentialPassword` at line 865. The audit `EXTERNAL_CREDENTIAL_REVEALED` is inside `if (req.audit)` at lines 871–886. `Cache-Control: no-store` is set at line 888, and the JSON body is `{ username, password }` at lines 889–893. Rotate (the audit skip is at line 768) does not check `actingAsUserId`. Reveal does not either. The same `if (req.audit)` pattern is at lines 598 and 932.

**Probe.** `GET /health` and `GET /healthz` (`health.ts` lines 35–40) run `SELECT 1`. No tenant, no PHI. Exempt.

## 3. Related tests and the architecture check

### What is pinned today

Three kinds of test show up. They do not pin a refactor equally.

**MySQL integration through the real router.** These exercise HTTP status and a slice of behavior with `AppDataSource`. They are the useful pin, and they cover only the paths they request. The integration gate is `QUIVER_INTEGRATION_DB=1` (`tests/integration/setup.ts` line 10).

| Area | Test |
| --- | --- |
| Users and locations | `apps/api/src/__tests__/users/users.api.integration.test.ts` lines 38–39 |
| Locations | `apps/api/src/__tests__/locations/locations.api.integration.test.ts` line 35 |
| Location tags, operating units, locations | `apps/api/src/__tests__/locationTags/locationTags.api.integration.test.ts` lines 37–39 |
| Operating units | `apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts` line 49 |
| Org relationships | `apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts` line 34 |
| Org profile and contacts | `apps/api/src/__tests__/orgProfile/orgProfile.api.integration.test.ts` lines 43–44 |
| Contacts and vendors | `apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts` lines 43–44 |
| Equipment, vendors, vendor contracts, locations, operating units, users | `apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts` lines 41–46 |
| Vendor contracts portfolio scope | `apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts` line 48 |
| Guest and workflows | `apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts` lines 157–158 |
| Questionnaires, workflows, guest | `apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts` lines 135–137 |

**Handler unit tests with a mocked `DataSource`.** These lock the current `getRepository` shape. Moving the same behavior into a service makes them fail even when the HTTP body is unchanged. They are a poor pin for an extraction, and they are replaced in the same PR as the move. The PR lists that replacement under Deviations.

- `apps/api/src/controllers/__tests__/cdrOffsetListPaging.test.ts` imports the patient, invoice, and payment controllers at lines 6–8 and drives a fake query builder.
- `apps/api/src/__tests__/documents/documentController.test.ts` builds `createDocumentController` with a fake data source (line 187) and mocks `resolveOpsScopeOrgIds` (lines 16–18).
- `apps/api/src/__tests__/externalCredentials/externalCredentialController.test.ts` mocks repositories, including `OpsLicense` at line 218.
- `apps/api/src/__tests__/controllers/impersonationController.test.ts`, `meController.test.ts`, `userOrgMembershipController.test.ts`, `orgFeatureAccessController.test.ts`, `featureAccessInternalController.test.ts`, `operatorBackgroundWorkController.test.ts`, and `apps/api/src/__tests__/controllers/bullseyeController.test.ts` target those handlers.
- `apps/api/src/controllers/__tests__/cdrPatientNestedLists.test.ts`, `cdrPatientClinicalMeasuresGate.test.ts`, `cdrStaysPracticeWide.test.ts`, `cdrVisitList.test.ts`, and `cdrNoahDeletedController.test.ts` cover slices of the clinical handlers with a fake query builder.
- `apps/api/src/controllers/__tests__/vcpPlannerController.test.ts` and `workflowsRecipientContact.test.ts` (creates the controller at line 42).
- Auth router tests: `apps/api/src/__tests__/auth/auth.router.test.ts` line 61 and `auth.callback.flow.test.ts` line 191. They are the start of the auth pin. They do not yet assert that a known user and an unknown user share one status and one body shape.
- Org controller tests cover the EHR-binding update only: `orgEhrPracticeClaim.test.ts` line 136 and `orgUpdateEhrBindingLastTest.test.ts` line 86.
- Org EHR connection has focused tests (`orgEhrConnectionAutoSync.test.ts`, `orgEhrConnectionTest.test.ts`, `orgEhrInboundFiles.test.ts`), not the whole 1,328-line file.
- Auth-domain API tests mount the routers: `apps/api/src/__tests__/authDomains/authDomains.api.test.ts` and `authDomainMembership.api.test.ts`.

**Denial or middleware only.** `apps/api/src/__tests__/routes/adminMiddlewareRegression.test.ts` lines 126–129 assert that `GET /api/ops-licenses` without a principal returns 401. The same file mounts users, locations, contacts, vendors, org profile, equipment, vendor contracts, and org relationships without a principal (lines 72–128). That pins the guard, not the query. `apps/api/src/__tests__/routes/rptSetupSuggestions.denial.test.ts` pins the reporting guard. `apps/api/src/__tests__/users/setHomeOrg.api.test.ts` line 17 mounts the users router with an empty data source cast.

**No HTTP behavior pin for patients, invoices, or payments.** A search of `*test*.ts` for `/api/cdr/patients`, `/api/cdr/invoices`, and `/api/cdr/payments` finds no test that requests those paths through the router. `apps/api/src/__tests__/routes/cdr.phiMount.test.ts` lines 26–31 compare Express layer counts (patients have more middleware than invoices and payments) and use a fake `getRepository`. The patient, invoice, and payment characterization is new work, written against real MySQL before any of those handlers move. The surfaces to pin are the ones the controllers already serve: patient list, patient detail, nested visits, nested devices, the visit list, Noah-deleted list and chart, invoice list, invoice detail, line items, payment list, and payment detail. Each pin includes a wrong-org read (404) and a non-PHI principal (redacted identity). That is the size of the characterization for extraction orders 1 through 4. It is not a one-file smoke test.

**No behavior pin found for the license query surface.** `opsLicenseController.ts` (992 lines, 19 ORM lines) appears in tests only as that 401 check and as a stub host inside the document and credential mocks. A license extraction needs new characterization tests first. `R10.6` (`docs/dev/engineering-standards.md` lines 413–414) says a rule that can only be reached through Express plus a database is in the wrong layer. The pin for a move is still an HTTP characterization of the current body, written before the move, plus the service-level test after it. A mock of `getRepository` does not survive the move and does not prove the body stayed the same.

Reporting cohort math, VCP plan rules, and financial rollups already have service tests under `apps/api/src/services/`. Those tests pin the services. They do not pin the controller queries that still sit in front of them (`rptController.ts` line 106, `vcpPlannerController.ts` line 115).

### A shrink-only check is feasible with the linter already in CI

CI runs `pnpm lint` (`.github/workflows/ci-pr.yml` line 26). The flat config is `eslint.config.mjs` lines 9–19, extending `packages/eslint-config/base.js`. That base already enables `@typescript-eslint/consistent-type-imports` (line 13), so a value import of an entity is visible.

`dependency-cruiser` is named as a future check for package boundaries (`docs/dev/engineering-standards.md` lines 104 and 436). It is not installed. Adding it only for this rule is a new tool. The recommendation is to stay on ESLint.

One rule, scoped to `apps/api/src/controllers/**/*.ts`, `apps/api/src/routes/**/*.ts`, and `apps/api/src/middleware/**/*.ts`:

- Flag `getRepository` and `createQueryBuilder` call expressions.
- Flag `AppDataSource`.
- Flag `.query(` and `.transaction(` on a `DataSource`. A bare `.query()` selector also matches unrelated calls, so the first run needs a look at false positives. `req.query` is a property read, not a call, so it stays clear.
- Flag value use of `.manager` and of an `EntityManager` (the three hand-offs in section 1, and a call such as `dataSource.manager.find`).
- Flag value imports from `entities/`. Type-only imports, as in the serialize helpers, stay legal. The reference controllers import `DataSource` as a type and pass it to a service, so they stay legal.

`routes/health.ts` is a permanent exemption, with a comment on the config entry that says it is the `SELECT 1` probe. It is not an allowlist row.

The rule needs a fixture test: a route file that calls `dataSource.manager.find(...)` fails the rule. That is the regression that keeps the manager clause from being edited out later.

Do not turn the TypeORM ban on for `apps/api/src/services/`. Services are the layer the rule is pushing toward, and they call TypeORM today (`workflowAssignmentService.ts` line 118 is one example). A repo-wide ban would fail the build on the destination layer.

**Second rule, shrink-only, on `apps/api/src/services/**` excluding `__tests__`.** `no-restricted-imports` forbids `express`. Fourteen production files import it today and are the initial allowlist for this second rule: `equipmentImportService.ts`, `locationImportService.ts`, `opsScopeWriteTarget.ts`, `financialDashboardScope.ts`, `assistantRuntime.ts`, `AuditLogWriter.ts`, `guestAudit.ts`, `recordAuditEvent.ts`, `sessionPrincipal.ts`, `featureGuards.ts`, `nonclinicalGrantService.ts`, `operatorAccess.ts`, `resolveNonclinicalScope.ts`, and `withinOrg.ts`. Test files under `services/**/__tests__` also import `express`; the rule excludes `__tests__`, or the allowlist is larger than those fourteen. `UserOrgMembershipService.ts` does not import `express`. It types `Express.Request` at lines 25 and 31 through the global namespace. An import ban misses that file. The rule also flags `Express.Request` and `Express.Response` as types on a service export, so that hole is closed. New services do not take `Request` or `Response`.

**Shrink-only allowlist.** The TypeORM allowlist is a committed file of the 38 paths. CI fails when that file gains a path. CI also fails when a listed file has zero hits, and it keeps failing until the entry is deleted. Report the file count on the PR. That count is the measurement to pair with QVR-80. Count files, not ORM lines. A file that is already bypassing will add and remove call sites while it is edited, and that noise is not a new bypass. Removing a path from the list is the shrink. New controllers are not on the list, so they fail the lint until they follow `cdrAppointmentTypeController.ts`.

The allowlist file is named in `.github/CODEOWNERS` (the default owner today is line 5). Adding a path is a review that includes the security reviewer. CI greps `apps/api/src/controllers`, `apps/api/src/routes`, and `apps/api/src/middleware` and rejects an `eslint-disable` that silences this rule. A disable comment is not a way onto either list.

The handler allowlist is the 33 controller files plus `routes/questionnaires.ts`, `routes/auth.ts`, `routes/guest.ts`, `routes/assistantAuth.ts`, and `routes/assistantOauthToken.ts`. That is the 38. The middleware frozen list is a second committed list, the five files in section 1, with the same two CI failures: an added entry fails, and a listed file that is already clean fails until the entry is deleted. Extraction of those five files still waits for the identity card. The lint only stops a sixth middleware file from calling TypeORM unnoticed.

Web, care, apex, and ztheme need no rule. They do not import TypeORM.

### What each extraction PR pins before it moves code

The characterization is its own commit, on real MySQL, through the real router. It does not mock `getRepository`. It fails if the guard is dropped. The minimum pin, where the handler has that behavior today:

- A wrong-org read returns 404.
- A principal with `canAccessPhi === false` receives the redacted identity.
- An impersonating session receives 403 where the handler already refuses one.
- A unit-grant principal is narrowed the way `operatingUnitController.ts` line 199 narrows today.
- The audit row is written with the same action name.

The PR states the mutations that matter (the delete predicate, the redaction, the refusal). Each one turns that test red when removed. Mocked repository tests that only freeze call shape are rewritten against the service in the same PR.

## 4. Risks

The risk is a behavior-preserving refactor that drops a predicate, or one that adds a predicate the operator paths do not have today. Both change authorization. Guards on the router are not a substitute for the `WHERE` in the handler: `R3.3` (`docs/dev/engineering-standards.md` lines 159–160) says org scope has to be structural. Today it is a line in the controller.

**PHI predicates that live only in the handler.**

- Patient list and detail: `cdrPatientController.ts` lines 94, 178, 412, and 520. A service method that takes an optional org id, or that forgets `TenantScope.orgIds`, returns another tenant’s chart. The patient methods pass `orgIds: [effectiveOrgId]`.
- Visits: `cdrVisitController.ts` line 113. The query joins the patient row (lines 101–104). An unscoped visit query is an unscoped demographic query.
- Invoices and payments: `cdrInvoiceController.ts` line 68, the line-count query at line 104, the line-item list at line 307, and `cdrPaymentController.ts` line 79. These routes are reachable without `requirePhiAccess` (`cdr.ts` lines 67–71). The org predicate is what keeps one practice’s ledger off another practice’s session. Patient names on the payload make a dropped predicate a PHI disclosure, not only a money disclosure.
- Billing search confirms a patient without returning the name. When `q` is set, invoices match `patient.givenName`, `patient.familyName`, `patient.displayFullName`, and `patient.ehrId` (lines 73–77). Line items match the same patient columns plus line description, CPT, and serial (lines 312–316). Payments match the same patient columns plus payment fields (lines 84–88). `patientSummaryRef` (`cdrInvoiceSerialize.ts` lines 82–90) can hide the name in the JSON and still let the filter succeed. A session with `canAccessPhi === false` can learn that a named person is a patient and can read the slug, amounts, dates, clinic, staff, and line description. This is a live leak. It is fixed as its own change, QVR-82, before any extraction starts. The fix removes those patient columns from `q` when `canAccessPhi` is false and keeps the invoice, charge, and line fields. The test uses a synthetic patient name: the non-PHI search returns 0 rows, and the same search with PHI access returns the row.
- `patientSummaryRef(patient, canPhi = true)` at `cdrInvoiceSerialize.ts` line 82 defaults to showing identity. Callers in the invoice, payment, and visit serializers pass `canPhi` today. A moved caller that omits it would show names. The parameter becomes required. There is no default.
- Noah-deleted chart lookup: `cdrNoahDeletedController.ts` lines 134–135. The list path is already a service that takes `orgId` (lines 141–143). The chart path still does its own patient load. The bullseye and Noah-deleted handlers move as one pair so the two clinical reads do not drift.
- Bullseye audit load: `bullseyeController.ts` lines 164–165. The measure load is already scoped inside `loadBullseyeMeasureContext` (lines 146–151). The extra patient read is what picks `resourceId` for the audit (lines 168–176). Dropping it changes the audit. Loosening it attaches the audit to the wrong patient or skips the org check on this one read.
- Workflow definitions advertise `isPhi` (`workflowsController.ts` lines 52–60). Assignment status is saved in the handler (line 261) after a scoped load. Guest claim updates assignment status in the route (`guest.ts` lines 126–132) from the guest session. A staff service that reads `effectiveOrgId` and is reused on `/guest` would bind the wrong org. Guest is a separate cookie and a separate router (`app.ts` line 461). Staff services are not called from the guest router.

**Auth and tenancy rules that live in the handler.**

- Impersonation start loads a user by numeric id (`impersonationController.ts` lines 97–99). The refusal to impersonate a platform administrator is the next `if` (lines 110–117) and returns 403 with no audit write. The success audit is `IMPERSONATION_STARTED` at lines 124–133. The route file does not apply `requireOperator` (`me.ts` lines 14–16); the handler does (lines 44 and 87). Stop refuses anyone who is not a platform home admin (line 139) and audits `IMPERSONATION_STOPPED` only when a target was set (lines 146–156). The predecessor change adds `requireOperator()` on the three impersonation mounts in `me.ts`. The handler checks stay. Allowed callers still get the same 403 from the platform-admin refusal. The extraction moves that refusal and the start audit together, in that order, with a denial test: a platform-admin target returns 403 and does not write `IMPERSONATION_STARTED`. A non-operator on `POST /api/me/impersonate` returns 403.
- Reveal and rotate do not look at `actingAsUserId` (`externalCredentialController.ts` reveal at line 836, rotate audit at line 768). An operator acting as a facilities user can read a third-party password. A separate change, before the impersonation slice, refuses reveal and rotate when `actingAsUserId != null`.
- User list and membership writes encode the caller’s org in the query (`userController.ts` lines 267 and 298, `userOrgMembershipController.ts` line 155). Home-org change is a transaction in the controller (line 960).
- Active-org switch looks up an org by slug and returns 404 when the slug is missing (`meController.ts` lines 173–178), then 403 when the caller has no membership (lines 182–190). The two statuses tell a caller whether the slug exists. A separate change, before the `me` slice, returns the same 403 for both. `ACTIVE_ORG_CHANGED` (lines 195–208) stays on the success path only. The extraction itself does not invent that collapse.
- Login resolves the user by email and the org by that user’s `orgId` (`auth.ts` lines 153–160), and writes OTP attempt rows in the same handler (lines 182–188). Last login is updated in the refresh handler (lines 433–435). Unknown and known users already share HTTP 200. The auth slice adds a test that a known user and an unknown user get that same 200 and the same response shape (`{ otpAttemptId: string | null }` on OTP start). The rate limiters stay on the router, untouched. The `/auth` body is not redesigned in this card.
- Assistant token exchange maps a user id to an org id in the route (`assistantOauthToken.ts` lines 194–196). Assistant authorize resolves the identity provider from `auth_domain` by email domain (`assistantAuth.ts` lines 123–125).
- Operator directories are intentionally unscoped: all orgs (`orgController.ts` lines 163–172), relationship graph unless filtered (`orgRelationshipController.ts` lines 89–105), feature defaults (`featureAccessInternalController.ts` lines 38–40), EHR connection by slug (`orgEhrConnectionController.ts` line 373). The protection is `requireOperator()` on the router. Each of these is listed as deliberately unscoped in the parity table of the PR that moves it. The service is constructed only for an operator principal and is not imported by a practice or guest handler. A filter on `effectiveOrgId` would change operator behavior.
- Host resolution for documents and credentials repeats the org check inside each `switch` arm (`documentController.ts` lines 134–152, `externalCredentialController.ts` lines 116–133). `docs/dev/craftsmanship-audit.md` lines 280–286 (CRAFT-011) already records this: a missed arm is a cross-org read. Credential reveal and rotate are on this path (`externalCredentials.ts` lines 26–28). Decrypt happens in the service, at reveal time, and nowhere else. The ciphertext column and the plaintext password stay out of list and detail bodies, out of logs, and out of audit `details`. The reveal HTTP body stays `{ username, password }` with `Cache-Control: no-store` (lines 888–893). That header stays. The password is not written to any other response.

**Audit that can skip.** State-changing and reveal handlers in `externalCredentialController.ts` log only inside `if (req.audit)` (lines 598, 768, 871, and 932). A missing `req.audit` returns the password anyway (lines 888–893). The ruling for every slice: a state-change audit is written in the same transaction as the change, and a failure rolls the change back. A read or reveal audit is written before the body is sent, and a failure to write it fails the request closed. There is no `if (req.audit)` skip.

**Money.** Invoice and payment predicates above, plus the search leak. VCP actuals choose the location set in the controller before the money service runs (`vcpPlannerController.ts` lines 96–118). Vendor-contract scope joins (`vendorContractController.ts` line 134) decide which locations a contract applies to. The financial dashboard service is already the safe pattern for money reads.

**Nonclinical scope is a second filter next to the org set.** Operating-unit list applies org ids at line 197 and then, when `nonclinicalScope.kind === 'units'`, restricts to granted unit ids (line 199). Location, equipment, and license handlers call `assertNonclinicalAccess` and `resolveOpsScopeOrgIds` in the controller (location list at lines 376–384). A service that takes one org id and forgets the unit grant widens access inside the org. Both values travel in the required `TenantScope` (S3).

**Tests that freeze the wrong seam.** Mocked repositories will fail as soon as the call leaves the controller. Treating that failure as a behavior change encourages the author to keep a query in the controller so the mock still hits. Section 3 is the mitigation: characterize the HTTP body first, on real MySQL, and replace the mock in the same PR.

**Middleware.** `principal.ts` line 50, `orgContext.ts` line 39, and `impersonation.ts` line 86 are how every staff request becomes a principal. Moving those queries is the identity card. The QVR-81 lint still freezes the five middleware files so a new one cannot call TypeORM without an entry on that list.

**Errors that carry HTTP.** `CdrOrgNotEligibleError` (`apps/api/src/services/cdrAccess.ts` lines 9–12) has `status = 422` and `problemType`. `cdrPatientController.ts` lines 629–639 maps failures by comparing `error.message` to `'Patient missing EHR id'` and `'Org EHR connection not configured'`. The staff app has no terminal error middleware. Production does have one router-level error middleware: `apps/api/src/routes/noahEsWebhook.ts` line 58 calls `finishWebhookError` (lines 69–78). Slice 0, before extraction order 1, adds one `DomainError` and one staff middleware so later slices stop inventing a status code on the service. The webhook handler stays where it is (S5).

## 5. Recommended scope and prioritization

The rulings below are the service shape and the order. Mark still has the two product calls in section 6 (whether a touched file must be extracted, and whether the dedicated slices start now). This page does not reopen the order.

### Service shape

**S1. One factory per aggregate.** One factory service per domain aggregate, one method per use case. `createCdrPatientService(deps)` exposes `listPatients`, `getPatient`, `listVisits`, and `listDevices`. That is the factory form of the R3 reference (`cdrAppointmentTypeController.ts` line 40). It is not one service per controller and not one file per use case. New and extracted code uses factories. Existing classes stay as they are until a slice touches them. Path: `services/<domain>/<entity>Service.ts`. Methods are verb-first. Measured against `export function create*Service` and `export class *Service`: 20 files export a `create*Service` factory and 31 files export a `*Service` class. Some files export both. Broader counts of every `create*` function or every exported class are larger and are not this ruling.

**S2. No HTTP in services.** No `express` import, no `Request` or `Response`, no status codes. The second shrink-only rule in section 3 is this ruling. The fourteen production importers are the allowlist. `UserOrgMembershipService.ts` lines 25 and 31 are in scope of the type clause even though they do not import `express`.

**S3. One required `TenantScope`, applied in the query.** A single `orgId: number` does not match the handlers that already filter by a set. Fourteen controller files put a set of org ids into `IN` or `In(`: contact, document, equipment, external credential, location, location tag, operating unit, ops license, org, org profile, VCP planner, vendor, vendor contract, and auth-domain membership. Examples: `locationController.ts` line 384 (`l.orgId IN (:...orgIds)`), `documentController.ts` lines 139–197 (host `switch`), `vcpPlannerController.ts` line 118 (`orgId: In(rollup.orgIds)`). A re-check counts 49 such lines. This pass counts 55 lines with `orgId IN (:...`, `orgId: In(`, or `id: In(scopeOrgIds|orgIds|opsScopeOrgIds)` in those same 14 files. The type does not depend on that gap.

Tenant-scoped methods take one required scope value:

```ts
type TenantScope = {
  orgIds: number[] // non-empty
  nonclinical: NonclinicalScope // apps/api/src/services/authz/resolveNonclinicalScope.ts line 22
}
```

`scopedQuery(em, Entity, scope)` is the only way to apply it. `orgIds` has at least one id. An empty list is not a valid scope, and there is no default org. A single-org handler passes `[effectiveOrgId]`. A portfolio handler passes the resolved set, the way `resolveOpsScopeOrgIds` feeds `locationController.ts` line 380 today. `nonclinical` is the existing `NonclinicalScope` (`unrestricted`, `none`, or `units`). Omitting it is not allowed. When `kind === 'units'`, the predicate also restricts to the granted unit ids, as `operatingUnitController.ts` line 199 does now.

Methods that return or search patient identity also take a required `canAccessPhi: boolean`, beside `TenantScope`, so a default inside the scope object cannot fail open. `patientSummaryRef` (`cdrInvoiceSerialize.ts` line 82) loses its default. `canPhi` is required. The current default `true` fails open.

No inline `orgId = :orgId` in new code, and no loading rows and filtering them in JavaScript. The literal string `orgId = :orgId` occurs 20 times in controller source (user 7, patient 4, invoice 3, location 2, and one each in visit, payment, document, and membership). That count is the exact string. A re-check of every inline org-predicate form counts 116 lines in 26 files. A recount of the equality form, `orgId IN (:...`, `orgId: In(`, and an `orgId:` bound to `effectiveOrgId`, in controller source only, is 116 lines in 23 files. Adding the route files that match those same patterns brings the total to 124 lines in 26 files. The ruling follows the wider set: those predicates move into `scopedQuery`.

Operator-wide reads (org list, relationship list, feature defaults, EHR connection by slug) do not take a `TenantScope`. They take the result of `operatorScope()`, and that function is called only from a path already behind `requireOperator()`. Grep for `operatorScope(` is how a reviewer finds every deliberately unscoped read. They are listed as deliberately unscoped in the parity table, and they are never called from a non-operator path. `operatorScope()` is not a `TenantScope` with an empty `orgIds`. `GuestScope` is a separate value `{ assignmentId }`. A staff service does not accept it.

There is no per-entity repository class. `repositories/` stays the audit-log file it is today.

**S4. Transactions and audit.** The service method that spans the use case opens `deps.dataSource.transaction(em => …)`. Inner helpers take `em: EntityManager`. Controllers never begin a transaction. A cross-service use case has one transaction in the outer service and passes `em` down. No nested transactions. Thirty-six service files outside `__tests__` already mention `EntityManager`. Controller helpers are often typed `DataSource | EntityManager`; the extraction ends that.

Audit for a state change is written in the same transaction as the change. If the audit insert fails, the change rolls back. Audit for a read or a reveal is written before the data is returned, and a failure fails the request closed. Moved audit calls are unconditional. `if (req.audit)` is not copied forward. The four skips in `externalCredentialController.ts` (lines 598, 768, 871, 932) are the pattern this ruling removes.

**S5. Domain errors, before the first extraction.** Slice 0 lands before extraction order 1. It is a typed `DomainError` base with `kind` of `not_found`, `conflict`, `validation`, `forbidden`, or `unprocessable`, and no HTTP fields. One terminal staff middleware maps `kind` to `sendProblem`, logs once, and turns an unmapped error into a 500 problem document. One supertest throws from a service and asserts `application/problem+json`. Existing error classes are rebased when a slice touches them, starting with `CdrOrgNotEligibleError` (`cdrAccess.ts` lines 9–12). The string compare at `cdrPatientController.ts` lines 629–639 is replaced when the patient slice moves, by throwing a `DomainError` of the matching kind. Slice 0 does not change the `/auth` response shape.

The NOAH ES webhook keeps its own error middleware. `createNoahEsWebhookRouter` installs a four-argument `router.use` at `apps/api/src/routes/noahEsWebhook.ts` line 58. The file’s own comment (lines 11–13) says every path finishes the response and nothing calls `next()`. The GET and POST handlers already catch and call `finishWebhookError` (lines 34–36 and 53–55). That function (lines 69–78) answers with an empty body: 413 when the raw parser rejects the payload, 503 otherwise. The staff middleware speaks `application/problem+json`. Folding the webhook into it would change the public receiver’s status and body. Slice 0 leaves `finishWebhookError` in place. The webhook router is not on the 38-path extraction list.

**S6. The allowlist counts files.** The handler list starts at 38. The middleware frozen list starts at 5 and is a separate file, so the 38 does not become 43. Each list fails CI when it gains a path and when a listed file is already clean. The ORM line count (406, of which 35 are transaction openers) is informational. It is not the ratchet.

**S7. Order and PR shape.** One controller per PR, except the pairs named in the order below. Each extraction PR does four things, in order: (a) the HTTP characterization from section 3, committed before the move, including the wrong-org denial; (b) the queries move into the S1 service; (c) the allowlist entry is deleted; (d) the new service file is at 90% or better line coverage. No response, guard, or audit change rides along, except the declared predecessors below. A guard that moves or changes inside an extraction PR is a hard stop. The parity table shows it before and after.

### Declared predecessors

These are small behavior changes. They are not folded into a “move the query” PR. Each one says, in the PR body, what status or body changes.

1. **QVR-82, before any extraction.** When `canAccessPhi` is false, drop patient name and EHR id columns from billing `q` on invoices (lines 73–77), line items (lines 312–316), and payments (lines 84–88). Keep the invoice, charge, and line fields. Test: a non-PHI search for a synthetic patient name returns 0 rows; the same search with PHI access returns the row. Whether a stable patient slug plus a line-item CPT or description counts as PHI for a non-PHI session is a separate product call (section 6). It does not block the column removal.
2. **Slice 0, before extraction order 1.** `DomainError` and one staff error middleware (S5). The NOAH ES webhook error handler at `noahEsWebhook.ts` line 58 stays. This is layering infrastructure. It is not a query extraction, and QVR-82 does not wait on it.
3. **Before the impersonation slice.** Refuse credential reveal and rotate when `actingAsUserId != null`. Add `requireOperator()` on the impersonation mounts in `me.ts` (lines 14–16). Callers who already fail `isOperator` still receive 403. The platform-admin refusal and `IMPERSONATION_STARTED` are not changed by this predecessor; they move intact during the extraction, with the denial test in section 4.
4. **Before the `me` slice.** `setActiveOrg` returns 403 for an unknown slug and for a non-member. Today those are 404 (lines 176–178) and 403 (lines 182–190).

### Per-slice security criteria

Every extraction PR, including the tail:

- **Guard parity.** The PR body has a table of each route guard, each in-handler check (`isOperator`, the platform-admin refusal, `canAccessPhi` redaction, `assertNonclinicalAccess`, unit-scope narrowing, host visibility), and each audit action with its details. The table shows where each one lived before and after. Guards stay unless the PR moves them intact. Operator-wide reads are rows in that table marked deliberately unscoped.
- **Pin first.** The characterization commit from section 3. Real MySQL. No mocked `getRepository`. The test fails if the guard is dropped.
- **Filter in the WHERE.** S3. Required `TenantScope` (`orgIds` non-empty, `nonclinical` present). Required `canAccessPhi` where patient identity is in play. `patientSummaryRef`’s `canPhi` is required. Deliberately unscoped reads call `operatorScope()` and show that call in the parity table. Audit calls are unconditional.
- **No behavior change.** Same status, same bodies, same 404-versus-403, same audit names and details, same operator-directory unscoping. Staff services that read `effectiveOrgId` are not used on `/guest`. The predecessors above are the only declared exceptions, and they land in their own PRs.
- **Allowlist hygiene.** The allowlist file is in `CODEOWNERS`. Adding a path needs security review. `eslint-disable` does not silence the rule.

### Must

- Land QVR-82 before any handler extraction.
- Land slice 0 (S5) before extraction order 1.
- Record the 38 handler paths as the shrink-only allowlist, and the 5 middleware paths as the separate frozen list. Turn on both ESLint rules from section 3, including `middleware/**`, the manager/`EntityManager` clause, the clean-file failure on each list, the `dataSource.manager.find` fixture, the `CODEOWNERS` line, and the `eslint-disable` grep. Report the handler file count on each PR. The middleware list stays at 5 until the identity card deletes an entry.
- Extract in the order below. One controller per PR except where the order names a pair. Each slice starts with the HTTP characterization, then moves the queries, then deletes that path from the allowlist.
- Leave response shapes, guards, and audit actions where they are, apart from the four predecessors. The extraction slice is the location of the query. The platform-admin refusal and its audit move intact.

### Could

- When a product card edits a listed handler outside the ordered band, extract that handler in the same change and delete its allowlist entry. The recommendation for the open M1 call: mandatory for any file marked PHI, auth/tenancy, or money in section 1; best effort for the facilities files that only a facilities card will touch.
- On the credentials-and-documents pair, lift one `resolveHost` that requires the scope org ids (the switches CRAFT-011 describes, `documentController.ts` line 134 and `externalCredentialController.ts` line 117). Decrypt stays inside the credential service.
- The first time licenses, vendor contracts, or equipment are extracted, lift the shared applies-to sequence those three handlers repeat (`opsLicenseController.ts` line 110, `vendorContractController.ts` line 134, and the equipment scope at line 223). `docs/dev/craftsmanship-audit.md` lines 292–301 (CRAFT-012) describe that duplication.

### Out

- A rewrite of all 33 controllers in one change.
- A repository class for every entity. S3 leaves TypeORM in the service.
- Web, care, apex, and ztheme. They have no model layer.
- `routes/health.ts`. It is the probe, with a commented permanent exemption.
- Extracting the five middleware files in section 1, the session store, and job runners. Those five stay on the frozen lint list. Moving their queries is a separate identity card with its own security review.
- Controllers in the “already follow the pattern” table. Do not restyle them in this effort.
- Services that already call TypeORM, except for the express-import ratchet in S2.
- Any change to JSON bodies, status codes, or which feature key guards a route, beyond the predecessors in this section.

### Extraction order

Dedicated means a small PR whose only job is this extraction. The order replaces the earlier risk list. It is settled.

| Order | Handler | Why this is here | How |
| --- | --- | --- | --- |
| 1 | `cdrPatientController.ts` | Largest PHI query surface. Org predicate at lines 94, 178, 412, and 520. Manager hand-off at line 249. No HTTP pin through the router (section 3). | Dedicated. Pin list, detail, visits, and devices, including a wrong-org 404 and a non-PHI redaction, before the move. |
| 2 | `cdrVisitController.ts` | Visit query joins the patient (lines 101–104) and binds `visit.orgId` at line 113. | Dedicated, immediately after patients. The visit pin is part of the same characterization effort. |
| 3 | `bullseyeController.ts` and `cdrNoahDeletedController.ts` | One call site each (bullseye line 164, Noah line 134). The chart lookup and the bullseye audit load are the same class of scoped patient read. | One PR. Pin the wrong-org denial and the audit `resourceId`. |
| 4 | `cdrInvoiceController.ts` and `cdrPaymentController.ts` | Money and patient identity. Predicates at invoice line 68, the line-count query at line 104, the line-item list at line 307, and payment line 79. Routes are not PHI-gated (`cdr.ts` lines 67–71). QVR-82 has already removed the name columns from `q`. | One PR. Pin list, detail, line items, and payments, including wrong-org 404 and non-PHI redaction. Do not change redaction in this PR. `patientSummaryRef`’s `canPhi` is required (S3) as part of moving the caller. |
| 5 | `userController.ts` | Identity writes, the org predicate at line 298, and seven transactions (lines 131, 461, 656, 728, 808, 960, 1036). 36 ORM lines. | Dedicated. Pin list, invite, deactivate, and home-org. The transaction moves inside the service (S4), with the audit in that same transaction. |
| 6 | `impersonationController.ts` | Platform-admin refusal (lines 110–117) and the start audit (lines 124–133) move intact. `requireOperator()` is already on `me.ts` from the predecessor. | Dedicated. The impersonation middleware stays on the identity card. Denial test: platform-admin target is 403 and writes no `IMPERSONATION_STARTED`. |
| 7 | `meController.ts` | Session payload and active-org membership (lines 173–190). The 404-versus-403 collapse has already landed as its own change. | The next PR after impersonation. Pin the session body and the 403. |
| 8 | `externalCredentialController.ts` and `documentController.ts` | Shared host `switch` (credential line 117, document line 134). Reveal decrypts at line 865. | One PR. Decrypt only in the service at reveal time. Ciphertext and plaintext stay out of logs and out of every response except the reveal body. Keep `no-store`. Reveal and rotate already refuse `actingAsUserId != null` from the predecessor. |
| 9 | `routes/auth.ts`, `routes/assistantAuth.ts`, `routes/assistantOauthToken.ts` | Session and OTP rows. User lookup by email at auth line 153. The known-user and unknown-user paths already share 200 (lines 150, 157, 177, 189, 191). | One PR, after credentials. Add the test that a known user and an unknown user get the same 200 and the same response shape. Leave the rate limiters on the router. Do not change the `/auth` body. |
| 10 | `orgEhrConnectionController.ts` | 1,328 lines. Slug lookup at line 373 is deliberately unscoped. Clinical sync and connection saves (line 563) sit beside harvest services (lines 367–370). | Dedicated, split by endpoint group (read, put, sync) if one PR cannot carry the pin. The parity table marks the slug lookup deliberately unscoped. The service is not reused off the operator router. |
| 11 | `routes/guest.ts`, `workflowsController.ts`, `routes/questionnaires.ts` | Guest state machine (guest line 132), staff assignment save (workflows line 261), PHI definitions (line 59), operator org lookup (questionnaires line 162). | One PR. `createQuestionnairesController` moves to `controllers/` in this slice. Do not share a staff service that reads `effectiveOrgId` with `/guest`. |
| 12 | `userOrgMembershipController.ts`, `authDomainController.ts`, `authDomainMembershipController.ts` | Membership graph. Operator on the auth-domain routers (`authDomains.ts` line 54). Transactions at membership lines 197, 335, 429, auth-domain lines 232, 353, 435, and membership-of-domain lines 153 and 227. | One PR, after users. |

The tail stays opportunistic until a card edits the file. When it is extracted, the same per-slice criteria apply, including a new HTTP pin where section 3 says none exists (licenses).

| Handler | Note |
| --- | --- |
| `orgController.ts`, `orgRelationshipController.ts`, `orgFeatureAccessController.ts`, `featureAccessInternalController.ts` | Operator directories. Deliberately unscoped (`orgController.ts` lines 163–172, `orgRelationshipController.ts` lines 89–105, `featureAccessInternalController.ts` lines 38–40). Listed that way in the parity table. Not called from practice or guest routes. |
| `orgLocationEhrController.ts`, `operatorBackgroundWorkController.ts` | Small operator slug lookups. Same unscoping rule. |
| `vcpPlannerController.ts` | Scope resolution only (line 115). Actuals math is already a service. Money risk is the location set. |
| `rptController.ts` | Provider queries (line 106). Cohorts already delegated (line 605). |
| `locationController.ts`, `locationTagController.ts`, `operatingUnitController.ts`, `equipmentController.ts`, `contactController.ts`, `vendorController.ts`, `vendorContractController.ts`, `opsLicenseController.ts`, `orgProfileController.ts` | Same org-scope shape (`location` line 384 is typical). Operating units also require the unit grant (line 199). Licenses have no behavior pin (section 3). Write that pin when the first of license, contract, or equipment is touched, and extract the shared applies-to helper then. |

No batching across the staff, guest, and auth planes. The allowlist starts at 38 paths and shrinks by the files in that PR.

## 6. Open questions

The order is settled. Section 5 is the ruling. These are the calls this page does not make, and the measurements a review note asked about.

1. **M1.** Is extraction mandatory when a card touches a listed handler, or best effort? Recommendation in section 5: mandatory for PHI, auth, tenancy, and money; best effort for the facilities tail. Mark decides.
2. **M2.** Do the dedicated slices start now, or when a product card opens? Recommendation: the ordered slices are dedicated; the tail waits. Mark decides the timing. The sequence itself is not open.
3. **Patient slug and line-item text on a non-PHI session.** QVR-82 removes patient name and EHR id from billing search. Whether a stable patient slug, plus line-item CPT or description, still counts as PHI for a principal with `canAccessPhi === false` is a product call. It is independent of the extraction order.
4. **Coverage was read, not executed.** Integration versus mock versus denial is from imports and assertions in the test files named in section 3. A coverage report might show more indirect hits. It will not turn the license 401 test, or the layer-count test in `cdr.phiMount.test.ts`, into a pin of patient, invoice, or payment queries.
5. **Not every query arm was re-read.** Representative predicates are cited. A full row-scope audit of all 406 lines is the access-control audit’s job. CRAFT-009 and CRAFT-011 in `docs/dev/craftsmanship-audit.md` (lines 254–288) match what this pass saw; their controller counts and some line numbers do not match this tree anymore.

### Recorded rulings and measured corrections

These were open in the first draft. They are recorded here so a later reader does not reopen them.

- **Service shape.** S1 through S6 in section 5, including the Blackhat addenda on `canAccessPhi`, `patientSummaryRef`, operator-wide reads, and audit. S7’s order is the table in section 5.
- **Allowlist unit.** Files. The ratchet number is 38. ORM lines are not the ratchet. 406 matching lines include 35 transaction openers; 371 is the rest of that same search.
- **Route files.** Six call TypeORM. Five are on the allowlist. `health.ts` is the exempt sixth. The figure of eight route files does not match this tree.
- **`orgId = :orgId`.** 20 occurrences in controller source. That exact string is 20. Every inline org-predicate form is the wider set in S3 (a re-check: 116 lines in 26 files). The count of 65 for the exact string is not in this tree. The scope type is `TenantScope`, because 14 controller files filter by a set of org ids.
- **`UserOrgMembershipService.ts`.** Uses `Express.Request` at lines 25 and 31 and does not import `express`. The express ban includes that type use. Fourteen production files do import `express`; tests under `services/**/__tests__` are excluded from that count.
- **Factories.** 20 files export `create*Service`. 31 files export `class *Service`. Those counts are the `*Service` names only.
- **Questionnaires.** `createQuestionnairesController` (`questionnaires.ts` line 31) moves to `controllers/` in extraction order 11.
- **Pins.** HTTP characterization on real MySQL is the pin. Mocked `getRepository` tests are replaced in the same PR and listed under Deviations.
- **Operator directories.** Confirmed unscoped on purpose. They call `operatorScope()`, which is only built behind `requireOperator()`, are listed in the parity table, and are never reused from a non-operator path.
- **Middleware.** Query extraction is the identity card. The same TypeORM rule covers `middleware/**` with a frozen list of the five files, separate from the 38, with the same add-and-clean CI failures.
- **`/auth` shape.** Unchanged by the layering work. The new test locks the shared 200 and the shared body shape. Rate limiters stay on the router.
- **Credentials.** Decrypt only in the service at reveal time. Ciphertext and plaintext stay out of logs and out of every response except the reveal body. `Cache-Control: no-store` stays.
- **Impersonation route.** `requireOperator()` is added on `me.ts` before the extraction. The platform-admin refusal and `IMPERSONATION_STARTED` move intact, with a denial test.
