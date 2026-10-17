# QVR-81 research brief: controller to service to model

Research only. This page recommends a scope. It does not choose the service shape, and it does not move any code.

The card asks for an inventory of handlers that call model or ORM code directly, a target of controller then service then model, a shrink-only architecture check, and an incremental remediation order. The live layering rule is already **R3** in `docs/dev/engineering-standards.md` (lines 149–164): a controller handles HTTP, it does not touch TypeORM, and a service owns rules and is callable without `Request` or `Response`. The reference controller named there is `apps/api/src/controllers/cdrAppointmentTypeController.ts`.

`docs/dev/engineering-standards.md` line 157 and `docs/dev/craftsmanship-audit.md` line 259 still say 32 of 41 controllers call TypeORM. That count is stale. This brief re-measured the tree.

This page is not in the operator-docs manifest. `apps/api/src/operatorDocs/manifest.ts` lines 4–8 and 16–17 copy only root-level `docs/*.md` files that are listed by name. `docs/research/` is not that list, so this brief stays out of `/admin/docs`.

## 1. What exists today

### How each app is layered

**`apps/api` (Express, TypeORM, MySQL).** HTTP adapters live in `apps/api/src/controllers/` and in a few route modules that define handlers inline. Domain code lives in `apps/api/src/services/`. Persistence types live in `apps/api/src/entities/` (`@Entity` classes). `apps/api/src/repositories/` contains one file, `apps/api/src/repositories/auditLogRepository.ts` (append-only guards start at line 7). Route modules in `apps/api/src/routes/` mostly bind a guard and a controller method. Mount points are in `apps/api/src/app.ts` lines 368–402 and 414–461. The standards text says controller, then service, then repository (`docs/dev/engineering-standards.md` lines 151–156). In the code that already follows the pattern, the service calls TypeORM itself. `cdrAppointmentTypeController.ts` lines 40–48 construct `createCdrAppointmentTypeMappingService` and call `service.listForOrg`. There is no per-entity repository.

**`apps/web`.** Vite React SPA. `apps/web/package.json` lines 14–27 depend on `@quiver/api-client`, React Router, and React Query. There is no TypeORM, Prisma, or database driver. Screens under `apps/web/src/routes/` and `apps/web/src/components/` call the API client. There is no controller, service, or model layer in this app.

**`apps/care` and `apps/apex`.** Guest shells. Both import `GuestApiError` from `@quiver/api-client` (`apps/care/src/App.tsx` line 3, `apps/apex/src/App.tsx` line 3). Their `package.json` dependency lists have the client, core UI, and types, and no database driver. They talk to `/guest`. They have no model layer to bypass.

**`apps/ztheme`.** Design showcase (`apps/ztheme/src/pages/`). `eslint.config.mjs` lines 13–17 lint it as React. It has no API client calls and no database access.

**Other.** `packages/cognito-email-otp-lambda` has no TypeORM usage. `packages/api-client` is the HTTP client the SPAs import. Jobs under `apps/api/src/jobs/` and `apps/api/src/session/typeOrmSessionStore.ts` call TypeORM and are workers or the session store, not HTTP controllers.

### What counts as a bypass

A handler bypasses when the handler file itself calls TypeORM: `getRepository`, `createQueryBuilder`, `DataSource.query`, `DataSource.transaction`, or `AppDataSource`. Passing `DataSource` into a service factory is the reference pattern (`cdrAppointmentTypeController.ts` line 40) and is not a bypass. `import type` of an entity, as in `apps/api/src/controllers/cdrInvoiceSerialize.ts` lines 6–11, is a mapping helper, not a handler.

Many bypassing controllers also call services. The row is here because at least one query or save stays in the handler. Examples: `rptController.ts` constructs cohort and suggestion services at lines 95–96 and still queries `CdrEhrUser` at line 106; `workflowsController.ts` lists through `listAssignments` at line 67 and saves `WorkflowAssignment` at line 261; `bullseyeController.ts` loads measures through `loadBullseyeMeasureContext` at line 146 and loads `CdrPatient` at line 164.

Search of `getRepository|createQueryBuilder|AppDataSource|.query(|.transaction(` in `apps/api/src/controllers/*.ts`, excluding tests, hits 33 files. Those 33 files contain 406 matching lines. A matching line is a call site line, including a `transaction` wrapper. It is not a count of distinct queries.

`apps/api/src/controllers/` has 55 TypeScript files. Four are not controllers: `cdrInvoiceSerialize.ts`, `cdrPaymentSerialize.ts`, `cdrVisitSerialize.ts`, and `ingestLaunchProblem.ts`. That leaves 51 controller modules. 33 bypass. 18 do not call TypeORM.

One more controller is defined inside a route file: `createQuestionnairesController` in `apps/api/src/routes/questionnaires.ts` line 31, with repository calls at lines 162, 221, and 337.

### Inventory

App is `api` for every row below. Web, care, apex, and ztheme have zero rows.

“ORM lines” is the matching-line count from the search above. “Scope in handler” means a tenant or identity predicate is written next to the query. Dropping that predicate on a move changes who can read the row.

| Handler | First ORM line | ORM lines | Touches | PHI | Auth / tenancy | Money | Scope in handler |
| --- | ---: | ---: | --- | --- | --- | --- | --- |
| `controllers/cdrPatientController.ts` | 92 | 26 | `cdr_patient`, `cdr_visit`, `cdr_patient_device`, `cdr_patient_measure`, `cdr_patient_policy`, `cdr_source_capture`, `cdr_appointment_type`, `cdr_ehr_user`, `location`, `org_ehr_connection`, `cdr_ingestion_run` | Yes | Yes | No | Yes. List filter `patient.orgId = :orgId` at line 94, bound to `p.effectiveOrgId`. Same predicate on get (line 178), visits (line 412), devices (line 520). |
| `controllers/cdrVisitController.ts` | 98 | 2 | `cdr_visit` joined to `cdr_patient`, `location`, `cdr_ehr_user`, `cdr_appointment_type` | Yes | Yes | No | Yes. `visit.orgId = :orgId` at line 113. |
| `controllers/cdrNoahDeletedController.ts` | 134 | 1 | `cdr_patient` (chart lookup). List and chart rows go through `listNoahDeletedRows`. | Yes | Yes | No | Yes. `where: { slug, orgId: principal.effectiveOrgId }` at lines 134–135. |
| `controllers/bullseyeController.ts` | 164 | 1 | `cdr_patient` for the audit resource id. Measure load is `loadBullseyeMeasureContext`. | Yes | Yes | No | Yes. `slug` plus `orgId: p.effectiveOrgId` at lines 164–165. |
| `controllers/workflowsController.ts` | 261 | 9 | `workflow_assignment`, `workflow_access_grant`, `workflow_assignment_item`, `workflow_response`, `org` | Yes, when the definition says so | Yes | No | Mixed. List uses `resolveOwnerOrgId` (`apps/api/src/services/workflows/workflowAssignmentService.ts` lines 102–104) then `listAssignments` at controller line 67. Direct saves and grant reads are by assignment id after that load (line 261, grant read at line 326). `listDefinitions` returns `isPhi` at lines 52–60. |
| `routes/guest.ts` | 132 | 3 | `workflow_assignment` | Yes, packet and verification | Yes, guest plane | No | Guest session. Claim saves the assignment at line 132. Verify loads it by `principal.assignmentId` at lines 168–169 and 210–211. |
| `routes/questionnaires.ts` | 162 | 3 | `org`, then response rows via `listQuestionnaireResponses` | Yes, responses | Yes, operator | No | Org is loaded by client-supplied `orgSlug` at lines 162–164, then `ownerOrgId: org.id` is passed to the service at lines 170–174. The router is `requireOperator()` at line 417. |
| `controllers/cdrInvoiceController.ts` | 61 | 13 | `cdr_invoice`, `cdr_line_item`, `cdr_adjustment`, `cdr_payment`, `cdr_patient`, `cdr_ehr_user`, `cdr_source_capture`, `location` | Yes, patient identity on the row | Yes | Yes | Yes. `invoice.orgId = :orgId` at line 68. Line items at line 104. Detail `orgId: p.effectiveOrgId` at line 188. |
| `controllers/cdrPaymentController.ts` | 58 | 8 | `cdr_payment`, `cdr_invoice`, `cdr_line_item`, `cdr_ehr_user`, `cdr_source_capture`, `location` | Yes, patient identity | Yes | Yes | Yes. `payment.orgId = :orgId` at line 79. Detail at line 206. |
| `controllers/userController.ts` | 93 | 36 | `user`, `user_org_membership`, `user_location`, `org`, `location`, `cdr_ehr_user` | No | Yes | No | Yes. Membership join `m.orgId = :orgId` at lines 194–195 and the list query at line 298, using `p.effectiveOrgId` (line 267). Home-org change is a transaction at line 960. |
| `controllers/userOrgMembershipController.ts` | 72 | 18 | `user`, `user_org_membership`, `user_operating_unit_grant`, `org` | No | Yes | No | Yes. Membership reads and writes are by user and org (find at line 155, transaction at line 197). |
| `controllers/meController.ts` | 89 | 3 | `user`, `org` | No | Yes | No | Session user by `p.userId` at lines 89–90. Effective org by `p.effectiveOrgId` at lines 117–118. Active-org switch loads `org` by slug at lines 173–174, then `userHasActiveMembership` (line 181). |
| `controllers/impersonationController.ts` | 54 | 4 | `org`, `user` | No | Yes, break-glass | No | Candidates are scoped to the requested org at lines 54–64. Start loads `User` by numeric id with no org predicate at lines 97–99. The platform-admin refusal is in the handler at lines 110–117. Operator check is in the handler at line 44, not only on the route (`apps/api/src/routes/me.ts` lines 14–16 mount these with no `requireOperator`). |
| `routes/auth.ts` | 153 | 7 | `user`, `org`, `auth_otp_attempt` | No | Yes | No | Login lookups. User by normalized email at lines 153–155. Org by `user.orgId` at line 160. Raw `DELETE` of expired OTP rows at lines 165–167. OTP row create at lines 182–188. Last-login update by session user id at lines 433–435. |
| `routes/assistantAuth.ts` | 123 | 4 | `auth_domain`, `user` | No | Yes | No | Auth domain by email domain at lines 123–125. User loads at lines 263, 350, and 459. |
| `routes/assistantOauthToken.ts` | 195 | 1 | `user` | No | Yes | No | `orgForUser` loads `User` by numeric id at line 195 and returns `user.orgId`. |
| `controllers/authDomainController.ts` | 108 | 14 | `auth_domain`, `org` | No | Yes | No | Org by slug at line 108, then domains for that org at line 113. Writes go through `dataSource.transaction` at line 232. Router is `requireOperator()` (`apps/api/src/routes/authDomains.ts` line 54). Org-scoped create is also operator (`apps/api/src/routes/orgs.ts` lines 46–47). |
| `controllers/authDomainMembershipController.ts` | 37 | 14 | `auth_domain`, `auth_domain_org_membership`, `org` | No | Yes | No | Same operator router. Membership find at line 124. Transaction at line 153. |
| `controllers/orgController.ts` | 81 | 17 | `org`, `user_org_membership`, `location`, `operating_unit`, `org_ehr_connection`, `user` | No | Yes | No | List is every org, with an optional type filter and soft-delete filter, at lines 163–172. No `effectiveOrgId` predicate. Router is `requireOperator()` (`apps/api/src/routes/orgs.ts` line 94). |
| `controllers/orgRelationshipController.ts` | 89 | 14 | `org_relationship`, `org` | No | Yes | No | List at lines 89–105 filters only when the query supplies `sourceOrgId` or `targetOrgId`. It is not bound to `effectiveOrgId`. Router is `requireOperator()` (`apps/api/src/routes/orgRelationships.ts` line 9). |
| `controllers/orgFeatureAccessController.ts` | 38 | 8 | `org`, `org_feature_grant` | No | Yes | No | Org by slug at line 38. Grants `where: { orgId: org.id }` at line 47. Operator routes (`apps/api/src/routes/orgs.ts` lines 89–91). |
| `controllers/featureAccessInternalController.ts` | 39 | 12 | `feature_default`, `org`, `org_feature_grant` | No | Yes | No | Defaults query has no org predicate (lines 38–40). Operator routes (`apps/api/src/routes/authDomains.ts` lines 84–88). |
| `controllers/orgEhrConnectionController.ts` | 373 | 17 | `org`, `org_ehr_connection`, `cdr_ingestion_run` | Yes, sync moves clinical data | Yes, connection row | No | `loadOrgBySlug` is `where: { slug }` at line 373, with no membership predicate. Operator routes (`apps/api/src/routes/orgs.ts` lines 48–77). Harvest services are constructed at lines 367–370; saves of the connection row stay in the handler (line 563). |
| `controllers/orgLocationEhrController.ts` | 93 | 2 | `org`, `location_ehr_link` | Yes, merge route is PHI-gated | Yes | No | Org by slug at line 93. Link read at line 181. Operator, and merge is also `requirePhiAccess` (`apps/api/src/routes/orgs.ts` lines 32–40). |
| `controllers/operatorBackgroundWorkController.ts` | 21 | 3 | `org`, `location` | No | Yes | No | `findPractice` loads org by slug at lines 21–23, then checks practice type at line 24. Locations at line 70. Router is `requireOperator()` (`apps/api/src/routes/operatorBackgroundWork.ts` line 11). Enqueue itself is `enqueueScheduledWork` (import at line 16). |
| `controllers/vcpPlannerController.ts` | 115 | 8 | `operating_unit`, `org`, `location`, `location_tag`, `location_tag_assignment`. Actuals service runs after the scope is resolved. | No | Yes | Yes | Yes. Unit lookup `orgId: In(rollup.orgIds)` at lines 115–118, after `resolvePracticeOrgs(p.effectiveOrgId)` at line 100. Route is `vcp.planner` (`apps/api/src/routes/vcp.ts` lines 9–11). |
| `controllers/rptController.ts` | 106 | 11 | `cdr_ehr_user`, `rpt_provider_location_assignment`, `location`. Cohort endpoints call `cohortsService` (line 605). | Staff identity, not the chart | Yes | Planning input | Yes. Providers `orgId: p.effectiveOrgId` at line 107. Route is `org-admin.locations.manage` (`apps/api/src/routes/rpt.ts` lines 8–11). |
| `controllers/externalCredentialController.ts` | 104 | 23 | `external_credential`, `external_credential_rotation`, plus host rows `org`, `location`, `equipment`, `ops_license`, `vendor_contract`, `vendor`, `user` | No | Yes, ciphertext | No | Yes. `resolveHost` takes `effectiveOrgId` at line 99. Scope org ids at line 116. Host `switch` at line 117 checks `orgId: In(scopeOrgIds)` (location branch at line 133). Router feature gate is `operational.facilities.manage` or `operational.equipment.manage` (`apps/api/src/routes/externalCredentials.ts` lines 17–22). |
| `controllers/documentController.ts` | 138 | 20 | `document`, host rows `org`, `location`, `equipment`, `ops_license`, `vendor_contract`, `user` | Uploaded bytes can carry anything. Hosts in the switch are operational. | Yes | No | Yes. `resolveHost` at lines 128–133. Org branch `id: In(scopeOrgIds)` at lines 138–139. Location branch `orgId: In(scopeOrgIds)` at lines 151–152. Same feature gate as credentials (`apps/api/src/routes/documents.ts` lines 13–18). |
| `controllers/locationController.ts` | 165 | 23 | `location`, `location_hours`, `location_tag`, `location_tag_assignment`, `operating_unit` | No | Yes | No | Yes. `l.orgId IN (:...orgIds)` at lines 381–384, ids from `resolveOpsScopeOrgIds(..., p.effectiveOrgId)` at line 380. Read features include `vcp.planner`; writes do not (`apps/api/src/routes/locations.ts` lines 14–22). |
| `controllers/locationTagController.ts` | 67 | 9 | `location_tag`, `location_tag_assignment` | No | Yes | No | Yes. `t.orgId IN (:...orgIds)` at lines 67–70. |
| `controllers/operatingUnitController.ts` | 89 | 17 | `operating_unit`, `org`, `location`, `vcp_plan_unit` | No | Yes | Plan structure | Yes. `ou.orgId IN (:...orgIds)` at lines 194–197. Unit-grant narrowing uses `p.nonclinicalScope` at line 199. |
| `controllers/equipmentController.ts` | 135 | 15 | `equipment`, `equipment_location`, `location`, `user` | No | Yes | No | Yes. `e.orgId IN (:...orgIds)` at line 223. Feature `operational.equipment.manage` (`apps/api/src/routes/equipment.ts` line 9). |
| `controllers/contactController.ts` | 63 | 6 | `contact` | Contact names and phones | Yes | No | Yes. `c.orgId IN (:...scopeOrgIds)` at lines 63–65. |
| `controllers/vendorController.ts` | 53 | 8 | `vendor`, `contact` | No | Yes | Commercial party | Yes. `v.orgId IN (:...scopeOrgIds)` at lines 117–120. |
| `controllers/vendorContractController.ts` | 134 | 19 | `vendor_contract`, `vendor_contract_location`, `vendor_contract_practice`, `vendor`, `location`, `org`, `contact` | No | Yes | Yes, contract amounts | Yes. Scope joins start at line 134. Contract query builder at line 350. Feature `operational.facilities.manage` (`apps/api/src/routes/vendorContracts.ts` line 9). |
| `controllers/opsLicenseController.ts` | 110 | 19 | `ops_license`, `ops_license_location`, `ops_license_practice`, `location`, `org`, `contact` | No | Yes | No | Yes. The applies-to query builders start at line 110. License query builder at line 319. Same facilities feature (`apps/api/src/routes/opsLicenses.ts` line 9). |
| `controllers/orgProfileController.ts` | 95 | 6 | `org_operational_profile`, `org`, `contact` | No | Yes | No | Yes. Contact `orgId: In(scopeOrgIds)` at line 122. Profile load uses `principal.effectiveOrgId` at line 168. Feature `operational.facilities.manage` (`apps/api/src/routes/orgProfile.ts` line 9). |
| `routes/health.ts` | 21 | 3 | Connectivity probe `SELECT 1` | No | No | No | None. `AppDataSource.query('SELECT 1')` at line 21. Routes `/health` and `/healthz` at lines 35 and 40. |

`apps/api/src/app.ts` lines 358–402 put `/api/*` behind the principal stack. `/auth` is mounted at line 460. `/guest` is mounted at line 461 with the guest session, separate from the staff principal. `/auth/assistant` is mounted at lines 415–428. `/assistant/oauth` is mounted at lines 429–439.

### Request middleware that also loads entities

These are not controllers. They run on the request path and call `getRepository` themselves. A layering ratchet aimed only at `controllers/` would miss them. Folding them into the same allowlist would mix a session refactor into QVR-81.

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

**Billing reads that are also PHI.** Same `/api/cdr` read feature. `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_adjustment`. Org predicate is in the controller (`cdrInvoiceController.ts` line 68, `cdrPaymentController.ts` line 79). The financial dashboard, which aggregates this money, is already a service and is not in the bypass table (`financialDashboardController.ts` lines 44–45, mounted at `app.ts` line 396).

**Identity and the org graph.**

- `/api/users` uses `org-admin.users.manage`, with operator-only home-org and practice-wide grant routes (`apps/api/src/routes/users.ts` lines 12–19). Tables `user`, `user_org_membership`, `user_location`, `user_operating_unit_grant`, `org`, `cdr_ehr_user`. The list query’s org predicate is in `userController.ts` (lines 267 and 298).
- `/api/me` has no feature guard beyond the API principal stack (`apps/api/src/routes/me.ts` lines 10–16). Impersonation’s operator check and the platform-admin refusal live in `impersonationController.ts` lines 44 and 110–117.
- `/auth` is the staff login router (`app.ts` line 460). It reads and writes `user`, `org`, and `auth_otp_attempt` in the route file.
- `/auth/assistant` and `/assistant/oauth` read `auth_domain` and `user` in the route files (section 1).
- `/api/auth-domains` and `/api/internal/auth-domains/*` and `/api/internal/feature-access/*` are `requireOperator()` (`authDomains.ts` lines 54 and 79–88). Tables `auth_domain`, `auth_domain_org_membership`, `feature_default`, `org_feature_grant`.
- `/api/orgs` is operator (`orgs.ts` line 29). `orgController.ts` lines 163–172 list orgs with no caller-org predicate. That is the operator directory. A move that adds `effectiveOrgId` would change the directory. A move that drops the operator guard would expose it.
- `/api/org-relationships` is operator (`orgRelationships.ts` line 9). The list query at `orgRelationshipController.ts` lines 89–105 is the whole graph unless the client passes source or target ids.
- `/api/orgs/:slug/feature-access/*` is operator (`orgs.ts` lines 89–91). Grants are loaded for the slug’s org id (`orgFeatureAccessController.ts` line 47) after the slug lookup at line 38.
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

**Probe.** `GET /health` and `GET /healthz` (`health.ts` lines 35–40) run `SELECT 1`. No tenant, no PHI.

## 3. Related tests and the architecture check

### What is pinned today

Three kinds of test show up. They do not pin a refactor equally.

**MySQL integration through the real router.** These exercise HTTP status and a slice of behavior with `AppDataSource`. They are the useful pin, and they cover only the paths they request.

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

**Handler unit tests with a mocked `DataSource`.** These lock the current `getRepository` shape. Moving the same behavior into a service makes them fail even when the HTTP body is unchanged. They are a poor pin for an extraction.

- `apps/api/src/controllers/__tests__/cdrOffsetListPaging.test.ts` imports the patient, invoice, and payment controllers at lines 6–8 and drives a fake query builder.
- `apps/api/src/__tests__/documents/documentController.test.ts` builds `createDocumentController` with a fake data source (line 187) and mocks `resolveOpsScopeOrgIds` (lines 16–18).
- `apps/api/src/__tests__/externalCredentials/externalCredentialController.test.ts` mocks repositories, including `OpsLicense` at line 218.
- `apps/api/src/__tests__/controllers/impersonationController.test.ts`, `meController.test.ts`, `userOrgMembershipController.test.ts`, `orgFeatureAccessController.test.ts`, `featureAccessInternalController.test.ts`, `operatorBackgroundWorkController.test.ts`, and `apps/api/src/__tests__/controllers/bullseyeController.test.ts` target those handlers.
- `apps/api/src/controllers/__tests__/cdrPatientNestedLists.test.ts`, `cdrPatientClinicalMeasuresGate.test.ts`, `cdrStaysPracticeWide.test.ts`, `cdrVisitList.test.ts`, and `cdrNoahDeletedController.test.ts` cover slices of the clinical handlers.
- `apps/api/src/controllers/__tests__/vcpPlannerController.test.ts` and `workflowsRecipientContact.test.ts` (creates the controller at line 42).
- Auth router tests: `apps/api/src/__tests__/auth/auth.router.test.ts` line 61 and `auth.callback.flow.test.ts` line 191.
- Org controller tests cover the EHR-binding update only: `orgEhrPracticeClaim.test.ts` line 136 and `orgUpdateEhrBindingLastTest.test.ts` line 86.
- Org EHR connection has focused tests (`orgEhrConnectionAutoSync.test.ts`, `orgEhrConnectionTest.test.ts`, `orgEhrInboundFiles.test.ts`), not the whole 1,328-line file.
- Auth-domain API tests mount the routers: `apps/api/src/__tests__/authDomains/authDomains.api.test.ts` and `authDomainMembership.api.test.ts`.

**Denial or middleware only.** `apps/api/src/__tests__/routes/adminMiddlewareRegression.test.ts` lines 126–129 assert that `GET /api/ops-licenses` without a principal returns 401. The same file mounts users, locations, contacts, vendors, org profile, equipment, vendor contracts, and org relationships without a principal (lines 72–128). That pins the guard, not the query. `apps/api/src/__tests__/routes/rptSetupSuggestions.denial.test.ts` pins the reporting guard. `apps/api/src/__tests__/users/setHomeOrg.api.test.ts` line 17 mounts the users router with an empty data source cast.

**No behavior pin found for the license query surface.** `opsLicenseController.ts` (992 lines, 19 ORM lines) appears in tests only as that 401 check and as a stub host inside the document and credential mocks. A license extraction needs new characterization tests first. `R10.6` (`docs/dev/engineering-standards.md` lines 413–414) says a rule that can only be reached through Express plus a database is in the wrong layer. The pin for a move is still an HTTP characterization of the current body, written before the move, plus the service-level test after it. A mock of `getRepository` does not survive the move and does not prove the body stayed the same.

Reporting cohort math, VCP plan rules, and financial rollups already have service tests under `apps/api/src/services/`. Those tests pin the services. They do not pin the controller queries that still sit in front of them (`rptController.ts` line 106, `vcpPlannerController.ts` line 115).

### A shrink-only check is feasible with the linter already in CI

CI runs `pnpm lint` (`.github/workflows/ci-pr.yml` line 26). The flat config is `eslint.config.mjs` lines 9–19, extending `packages/eslint-config/base.js`. That base already enables `@typescript-eslint/consistent-type-imports` (line 13), so a value import of an entity is visible.

`dependency-cruiser` is named as a future check for package boundaries (`docs/dev/engineering-standards.md` lines 104 and 436). It is not installed. Adding it only for this rule is a new tool. The recommendation is to stay on ESLint.

A practical rule, scoped to `apps/api/src/controllers/**/*.ts` and to the route files in the inventory (`auth.ts`, `guest.ts`, `questionnaires.ts`, `assistantAuth.ts`, `assistantOauthToken.ts`):

- Flag `getRepository` and `createQueryBuilder` call expressions.
- Flag `AppDataSource`.
- Flag `DataSource.query` and `DataSource.transaction` carefully. A bare `.query()` selector also matches unrelated calls, so the first run needs a look at false positives. `req.query` is a property read, not a call, so it stays clear.
- Flag value imports from `entities/`. Type-only imports, as in the serialize helpers, stay legal. The reference controllers import `DataSource` as a type and pass it to a service, so they stay legal.

`routes/health.ts` is a probe. Leave it out of the rule.

Do not turn the rule on for `apps/api/src/services/`. Services are the layer the rule is pushing toward, and they call TypeORM today (`workflowAssignmentService.ts` line 118 is one example). A repo-wide ban would fail the build on the destination layer.

**Shrink-only allowlist.** ESLint overrides can turn the rule off for a file list. An override can also grow, so the override alone does not enforce “never goes up.” The recommendation is a committed list of the bypassing paths and a CI check that fails when that set gains a path. Report the count on the PR, which is the measurement the card asks to pair with QVR-80. Count files, not call sites: a file that is already bypassing will add and remove call sites while it is edited, and that noise is not a new bypass. Removing a path from the list is the shrink. New controllers are not on the list, so they fail the lint until they follow `cdrAppointmentTypeController.ts`.

The initial file set this brief would hand that list is the 33 controller files, `routes/questionnaires.ts`, `routes/auth.ts`, `routes/guest.ts`, `routes/assistantAuth.ts`, and `routes/assistantOauthToken.ts`. That is 38 paths. Middleware in section 1 stays off this list until an identity card owns it.

Web, care, apex, and ztheme need no rule. They do not import TypeORM.

## 4. Risks

The risk is a behavior-preserving refactor that drops a predicate, or one that adds a predicate the operator paths do not have today. Both change authorization. Guards on the router are not a substitute for the `WHERE` in the handler: `R3.3` (`docs/dev/engineering-standards.md` lines 159–160) says org scope has to be structural. Today it is a line in the controller.

**PHI predicates that live only in the handler.**

- Patient list and detail: `cdrPatientController.ts` lines 94, 178, 412, and 520. A service method that takes an optional org id, or that forgets the argument, returns another tenant’s chart.
- Visits: `cdrVisitController.ts` line 113. The query joins the patient row (lines 101–104). An unscoped visit query is an unscoped demographic query.
- Invoices and payments: `cdrInvoiceController.ts` line 68 and `cdrPaymentController.ts` line 79. These routes are reachable without `requirePhiAccess` (`cdr.ts` lines 67–71). The org predicate is what keeps one practice’s ledger off another practice’s session. Patient names on the payload make a dropped predicate a PHI disclosure, not only a money disclosure.
- Noah-deleted chart lookup: `cdrNoahDeletedController.ts` lines 134–135. The list path is already a service that takes `orgId` (lines 141–143). The chart path still does its own patient load. Moving only half of the file is how the two paths drift.
- Bullseye audit load: `bullseyeController.ts` lines 164–165. The measure load is already scoped inside `loadBullseyeMeasureContext` (lines 146–151). The extra patient read is what picks `resourceId` for the audit (lines 168–176). Dropping it changes the audit. Loosening it attaches the audit to the wrong patient or skips the org check on this one read.
- Workflow definitions advertise `isPhi` (`workflowsController.ts` lines 52–60). Assignment status is saved in the handler (line 261) after a scoped load. Guest claim updates assignment status in the route (`guest.ts` lines 126–132) from the guest session. A staff-shaped service that trusts `effectiveOrgId` and gets reused on `/guest` would bind the wrong org. Guest is a separate cookie and a separate router (`app.ts` line 461).

**Auth and tenancy rules that live in the handler.**

- Impersonation start loads a user by numeric id (`impersonationController.ts` lines 97–99). The refusal to impersonate a platform administrator is the next `if` (lines 110–117). The route file does not apply `requireOperator` (`me.ts` lines 14–16); the handler does (line 44). Moving the lookup into a generic `findUser(id)` and leaving the refusal behind, or behind a comment, reopens break-glass.
- User list and membership writes encode the caller’s org in the query (`userController.ts` lines 267 and 298, `userOrgMembershipController.ts` line 155). Home-org change is a transaction in the controller (line 960).
- Active-org switch looks up an org by slug with no membership predicate, then checks membership (`meController.ts` lines 173–181). The safe move keeps both steps. A lookup that returns the org to the client before the membership check would leak org records.
- Login resolves the user by email and the org by that user’s `orgId` (`auth.ts` lines 153–160), and writes OTP attempt rows in the same handler (lines 182–188). Last login is updated in the refresh handler (lines 433–435). These are session establishment, not a normal CRUD service.
- Assistant token exchange maps a user id to an org id in the route (`assistantOauthToken.ts` lines 194–196). Assistant authorize resolves the identity provider from `auth_domain` by email domain (`assistantAuth.ts` lines 123–125).
- Operator directories are intentionally unscoped: all orgs (`orgController.ts` lines 163–172), relationship graph unless filtered (`orgRelationshipController.ts` lines 89–105), feature defaults (`featureAccessInternalController.ts` lines 38–40), EHR connection by slug (`orgEhrConnectionController.ts` line 373). The protection is `requireOperator()` on the router. A “helpful” `effectiveOrgId` filter changes operator behavior. A service extracted without the operator gate, and later called from a practice route, exposes the directory.
- Host resolution for documents and credentials repeats the org check inside each `switch` arm (`documentController.ts` lines 134–152, `externalCredentialController.ts` lines 116–133). `docs/dev/craftsmanship-audit.md` lines 280–286 (CRAFT-011) already records this: a missed arm is a cross-org read. Credential reveal and rotate are on this path (`externalCredentials.ts` lines 26–28). The ciphertext must stay behind the existing secret store; a layering move that starts returning the column would be a secret disclosure. This brief does not describe that column.

**Money.** Invoice and payment predicates above. VCP actuals choose the location set in the controller before the money service runs (`vcpPlannerController.ts` lines 96–118). Vendor-contract scope joins (`vendorContractController.ts` line 134) decide which locations a contract applies to. The financial dashboard service is already the safe pattern for money reads.

**Nonclinical scope is a second filter next to org id.** Operating-unit list applies org ids at line 197 and then, when `nonclinicalScope.kind === 'units'`, restricts to granted unit ids (line 199). Location, equipment, and license handlers call `assertNonclinicalAccess` and `resolveOpsScopeOrgIds` in the controller (location list at lines 376–384). A service that accepts `orgId` and forgets the unit grant widens access inside the org.

**Tests that freeze the wrong seam.** Mocked repositories will fail as soon as the call leaves the controller. Treating that failure as a behavior change encourages the author to keep a query in the controller so the mock still hits. Section 3 is the mitigation: characterize the HTTP body first.

**Middleware.** `principal.ts` line 50, `orgContext.ts` line 39, and `impersonation.ts` line 86 are how every staff request becomes a principal. Extracting them in a drive-by with a facilities card would change session behavior for the whole API.

## 5. Recommended scope and prioritization

Recommendation only. Mark still has M1 and M2. Bob still chooses what a service is (granularity, naming, transactions), which the card already assigns to him.

The service to copy is the one `cdrAppointmentTypeController.ts` line 40 already uses: the handler parses and authorizes, the service takes `orgId` and plain values, the service calls TypeORM. Building a repository class per entity is a larger design than this card needs. `repositories/` has a single file today. Recommendation: do not block remediation on a new repository layer. If Bob wants repositories, start with one helper that requires `orgId`, which is what `R3.3` describes, and use it inside services.

Each move keeps the response body. The card says the move is a refactor without a behavior change.

### Must

- Record the measured bypass list (section 1) as the shrink-only allowlist, and turn on the ESLint check from section 3 so a new controller cannot join the list. Report the file count on each PR. The tree has already grown past the “32 of 41” sentence at `engineering-standards.md` line 157; leaving the rule aspirational adds more files before anyone extracts the old ones.
- Dedicated slices, one handler or one tight pair at a time, for the risk order below through the auth-domain row. Each slice starts with an HTTP characterization that does not mock `getRepository`, then moves the queries, then deletes that path from the allowlist.
- Leave response shapes, guards, and audit calls where they are. The slice is the location of the query.

### Could

- When a product card edits a listed handler outside that top band, extract that handler in the same change and delete its allowlist entry. Recommendation for M1: mandatory for any file marked PHI, auth/tenancy, or money in section 1; best effort for the facilities files that only a facilities card will touch.
- The first time documents or credentials are extracted, lift one `resolveHost` that requires the scope org ids (the four switches CRAFT-011 describes). The second controller then becomes a caller.
- The first time licenses, vendor contracts, or equipment are extracted, lift the shared applies-to sequence those three handlers repeat (`opsLicenseController.ts` line 110, `vendorContractController.ts` line 134, and the equipment scope at line 223). `docs/dev/craftsmanship-audit.md` lines 292–301 (CRAFT-012) describe that duplication. Doing it on the first touch avoids doing it three times.

### Out

- A rewrite of all 33 controllers in one change.
- A repository class for every entity before Bob asks for one.
- Web, care, apex, and ztheme. They have no model layer.
- `routes/health.ts`. It is a probe.
- Middleware in section 1, the session store, and job runners. They call TypeORM on purpose. An identity card can move them later.
- Controllers in the “already follow the pattern” table. Do not restyle them in this effort.
- Services that already call TypeORM. They are the destination.
- Any change to JSON bodies, status codes, or which feature key guards a route.

### Risk-ordered remediation

Dedicated slice means a small PR whose only job is this extraction. Opportunistic means wait until a card edits the file, then extract it before adding behavior.

| Order | Handler | Why this high | How |
| --- | --- | --- | --- |
| 1 | `cdrPatientController.ts` | Largest PHI query surface. Org predicate repeated at lines 94, 178, 412, 520. 26 ORM lines. | Dedicated. Pin list, detail, visits, and devices, including a wrong-org denial. |
| 2 | `userController.ts` | Identity writes and the org predicate at line 298. 36 ORM lines, 1,067-line file. | Dedicated. Pin list, invite, deactivate, and home-org (`users.ts` lines 17–18 are operator). |
| 3 | `impersonationController.ts` | Platform-admin refusal and operator check live in the handler (lines 44 and 110–117) beside an id lookup (line 97). | Dedicated, with the impersonation middleware left alone. |
| 4 | `routes/auth.ts`, then `assistantAuth.ts` and `assistantOauthToken.ts` | Session and OTP rows, user lookup by email (auth line 153), org id for tokens (`assistantOauthToken.ts` line 195). | One auth slice. Existing router tests are the start of the pin; add the OTP persistence cases they do not cover before moving queries. |
| 5 | `meController.ts` | Session payload and active-org membership (lines 173–181). | Dedicated, same PR as impersonation only if the pin covers both. Safer as the next small PR. |
| 6 | `cdrInvoiceController.ts` and `cdrPaymentController.ts` | Money and patient identity. Predicates at invoice line 68 and payment line 79. Routes are not PHI-gated (`cdr.ts` lines 67–71). | Dedicated pair. The financial dashboard service shows the destination. Do not change redaction. |
| 7 | `externalCredentialController.ts` | Secret reveal plus host org checks in the `switch` (line 117). | Dedicated. Keep ciphertext behind the current secret store. |
| 8 | `orgEhrConnectionController.ts` | 1,328 lines. Slug lookup at line 373. Clinical sync and connection saves (line 563) sit beside harvest services (lines 367–370). | Dedicated, split by endpoint group (read, put, sync). Operator behavior stays unscoped by `effectiveOrgId`. |
| 9 | `routes/guest.ts` and `workflowsController.ts` | Guest state machine (guest line 132) and staff assignment save (workflows line 261), including PHI definitions (line 59). | Dedicated guest-plane slice. Do not share a staff service that reads `effectiveOrgId` with `/guest`. `questionnaires.ts` org lookup (line 162) can ride along as the operator side of the same plane. |
| 10 | `userOrgMembershipController.ts`, `authDomainController.ts`, `authDomainMembershipController.ts` | Membership graph. Operator on the auth-domain routers (`authDomains.ts` line 54). | Dedicated after users, or the membership half of the user slice if the pin is already there. |

The tail, opportunistic unless a card is already open:

| Handler | Note |
| --- | --- |
| `documentController.ts` | Same host `switch` as credentials. Do it when the shared resolver from the credential slice exists. |
| `orgController.ts`, `orgRelationshipController.ts`, `orgFeatureAccessController.ts`, `featureAccessInternalController.ts` | Operator directories. Preserve the absence of an `effectiveOrgId` filter (`orgController.ts` lines 163–172, `orgRelationshipController.ts` lines 89–105). |
| `orgLocationEhrController.ts`, `operatorBackgroundWorkController.ts` | Small. Operator slug lookup. Take them when those screens are edited. |
| `vcpPlannerController.ts` | Scope resolution only (line 115). Actuals math is already a service. High leverage, small move, whenever planner work is open. Money risk is the location set, not a second ledger. |
| `rptController.ts` | Provider queries (line 106). Cohorts already delegated (line 605). Opportunistic. |
| `bullseyeController.ts`, `cdrNoahDeletedController.ts`, `cdrVisitController.ts` | One to two call sites, predicates already obvious (visit line 113, Noah line 134, bullseye line 164). Cheap dedicated fixes if the patient slice does not absorb visits. Visits should ride with the patient slice. |
| `locationController.ts`, `locationTagController.ts`, `operatingUnitController.ts`, `equipmentController.ts`, `contactController.ts`, `vendorController.ts`, `vendorContractController.ts`, `opsLicenseController.ts`, `orgProfileController.ts` | Same org-scope shape (`location` line 384 is typical). Licenses have no behavior pin (section 3). Write that pin when the first of license, contract, or equipment is touched, and extract the shared applies-to helper then. |

No big-bang. The allowlist starts at 38 paths and shrinks by one path per slice.

## 6. Open questions

These are unanswered from the code.

1. **M1.** Is extraction mandatory when a card touches a listed handler, or best effort? Recommendation above: mandatory for PHI, auth, tenancy, and money; best effort for the facilities tail. Mark decides.
2. **M2.** Dedicated slices now, or wait for a product card? Recommendation: dedicated slices for orders 1–10. The tail waits. Mark decides.
3. **Bob.** What is a service here: one class per controller, one per use case, or a function module like `createCdrAppointmentTypeMappingService`? Do transactions stay visible to the handler? Is a repository layer in scope, or does the service keep calling TypeORM the way current services do (`workflowAssignmentService.ts` line 118)?
4. **Allowlist unit.** This brief recommends counting files (38 paths) so in-file edits do not flap the QVR-80 number. The card says the allowlist count must never go up. Confirm file count rather than ORM-line count.
5. **Middleware.** Should `principal.ts`, `orgContext.ts`, `impersonation.ts`, `guestPrincipal.ts`, and `assistantBearer.ts` be a second allowlist, or out of QVR-81 until an identity card? This brief leaves them out of the 38.
6. **`questionnaires.ts`.** The controller is declared in the route module (line 31). Is a file move to `controllers/` part of the extraction, or only the three `Org` lookups?
7. **Which test is allowed to fail during the move?** Mocked `getRepository` tests will fail when behavior is unchanged. The recommendation is to treat HTTP characterization as the pin and rewrite those mocks once the service exists. Confirm that so a red mock is not treated as a behavior regression.
8. **Operator queries that are unscoped on purpose.** Confirm the product rule that org list (`orgController.ts` lines 163–172), relationship list (`orgRelationshipController.ts` lines 89–105), and feature defaults (`featureAccessInternalController.ts` lines 38–40) stay global for operators. The code is consistent with that reading. The identity doc is the authority if they disagree.
9. **Nonclinical unit grants.** Should the unit-id narrowing at `operatingUnitController.ts` line 199 be part of the org-scoped repository helper, or a separate argument? The code has both filters. This brief does not choose the helper’s signature.
10. **Coverage was read, not executed.** Integration versus mock versus denial is from imports and assertions in the test files named in section 3. A coverage report might show more indirect hits. It will not turn the license 401 test into a pin of license queries.
11. **Not every query arm was re-read.** Representative predicates are cited. A full row-scope audit of all 406 lines is the access-control audit’s job. CRAFT-009 and CRAFT-011 in `docs/dev/craftsmanship-audit.md` (lines 254–288) match what this pass saw; their controller counts and some line numbers do not match this tree anymore.
