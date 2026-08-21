---
name: ""
overview: ""
todos: []
isProject: false
---

---
name: Staff and employment module
overview: "Add a user-centric staff/employment module to Quiver's IWMS: platform `user` rows remain the single person identity, with new normalized employment, credential, and license tables layered on top. Compensation, SSN, and classified HR documents sit behind an explicit per-employing-org grant model with no cascade or inheritance, issued only by platform operators, and are row-filtered by employment cost center — never by the roster location union. Operational staff files (licenses, certificates) stay on the roster feature key. Includes a prerequisite switch from Secrets Manager to KMS field-level encryption to make per-person secrets affordable."
todos:
  - id: crypto-kms
    content: "Create a dedicated app-fields CMK (alias/quiver-app-fields) in AA-Security-Audit via infra/security-audit — do not use the central workload CMK. Key policy allows HIPAA-Prod Encrypt/Decrypt/DescribeKey with encryption-context conditions (purpose, env), no kms:ViaService. Wire EncryptedFieldService to that key ARN through config/env.ts only (R6.1 — no process.env in the service), validated in the boot schema so a missing ARN exits non-zero instead of failing on first write (R6.2), and added to .env.example with a placeholder (R6.5); task-role IAM and developer SSO grant Encrypt/Decrypt/DescribeKey on that ARN only (leave the central CMK statement as Decrypt + GenerateDataKey for S3/SSE). Add a test fake so unit tests never call KMS. Then migrate external_credential off Secrets Manager: expand with password_ciphertext, backfill from SM, contract by dropping password_secret_arn and force-deleting secrets. Keep password_preview, rotation history, EXTERNAL_CREDENTIAL_REVEALED audit, and Cache-Control: no-store. Add rate limiting to the reveal route keyed by user id. Leave org_ehr_connection and auth_domain secrets on Secrets Manager."
    status: pending
  - id: staff-vocab
    content: Add staff vocabularies to @quiver/types (STAFF_CLASSES, STAFF_EMPLOYMENT_TYPES, STAFF_EMPLOYMENT_STATUSES, STAFF_TERMINATION_REASONS, STAFF_CREDENTIALS, STAFF_SPECIALTIES, BENEFIT_TYPES) as coded BY_CODE/BY_KEY maps with type guards; reuse LICENSE_STATUSES and US_STATES. Add api/ DTOs and schemas/ Zod files. Add record_only (code 4) to USER_PROVISIONING_STATUSES. Work email (user.email) is allowed on record_only and does not confer access. Harden onAuthSuccess so a record_only row is refused before cognito_sub bind or provisioning_status=active (LOGIN_FAILURE reason record_only_not_invited; UserNotProvisionedError or a dedicated error — do not create a second user). PATCH /api/users/:slug must not flip record_only → invited on email add (ehr_imported → invited on email add stays). Add the badge/filter to UserList for practice-wide (any) callers — subset Users lists exclude record_only. Tests: record_only+email+SSO leaves status and cognito_sub unchanged; Users PATCH email on record_only stays record_only; ehr_imported email add still becomes invited.
    status: pending
  - id: staff-core
    content: "Create staff_employment (org-scoped spans with one-active-span enforced inside a transaction: SELECT … FOR UPDATE the user row, then count current spans, then insert — a check-then-insert outside a lock races; optional STORED generated column unique index is a belt, not a substitute; MySQL has no partial unique index; no deactivated_at on the span; including nullable operating_unit_id FK to operating_unit RESTRICT; work_phone + work_phone_ext live here, not on user), staff_profile (1:1 on user_id, unique npi_number where not null, personal_phone), staff_credential and staff_specialty child tables, plus user_location.is_primary (at most one true per user per location.org_id, not global). Roster visibility uses the current (active/on_leave) span only — a Waterloo→AudHQ transfer hides the person from Waterloo; includeFormer is terminated spans and does not union historical units. Migrations start at 1745645100073 (…068 through …072 are taken); register entities in entities/index.ts and db/data-source.ts. Build /api/staff behind a new operational.staff.manage feature key as thin controller -> staffService -> repositories (R3.2: no TypeORM in the controller; R3.4: the service is callable without HTTP; R3.3: repository helpers take org id as a required argument), with resolveOpsScopeOrgIds reads, resolveOpsWriteTarget writes, and a new assertStaffVisible helper for person-level tables. POST /api/staff is find-then-mint, never silent merge: existingUserSlug attaches; else email lookup via findUserByEmailInOpsScope; else NPI lookup (confirm-only); else mint record_only. In-scope email/NPI hits return 409 /problems/staff-person-exists (slug, name, employing orgs in ops scope) and retry with existingUserSlug; out-of-scope email is generic 409 duplicateEmail with no slug. Attach writes membership at the target org if missing (is_admin false, is_provider from staff class, nonclinical_scope none), an employment span, and locations only after validateLocationIdsBelongToOrg(..., inScopeLocationIds(principal.nonclinicalScope)) — extract that helper from userController; requiring operating_unit_id in grant is not enough if they attach a Unit B site and widen the sibling roster; it must not change user.org_id, email, cognito, or provisioning_status, must not overwrite an existing staff_profile (fill blanks only), and 422s if a current (active/on_leave) span already exists at that org. Do not reuse POST /api/users/:slug/memberships. Extract findUserByEmailInOpsScope so from-ehr-user and Users from-ehr-user share it. POST /api/staff/from-ehr-user: harvest already upserted this org's cdr_ehr_user — never skip or delete it; org-local link first, then ops-scoped email lookup; on hit add membership + employment and set THIS membership's cdr_ehr_user_id to THIS org's harvested row, leaving the other practice's membership pointing at its own row; 409 outside the portfolio still leaves the harvested cdr_ehr_user in place for clinical FKs. GET /api/staff/ehr-candidates and POST /api/staff/from-ehr-user are practice-wide only (assertUnrestrictedNonclinical, same as bulk import) — cdr_ehr_user has no unit, so a unit predicate cannot exist; do not invent one. Harvest and clinical FKs stay unfiltered by operating unit. Subset GET ehr-candidates / POST from-ehr-user is 403. GET /api/staff/ehr-candidates lists active cdr_ehr_user rows with no staff_employment. Allow staff_employment.org_id to name a network for corporate staff, rejecting operating_unit_id unless org_id is a practice that owns the unit. Settle the open question first: may operating_unit_id name a GROUP unit (operating_unit_member_unit / operating_unit_member_location, added by 1745645100069) or leaf units only? Record the answer in the plan; neither staff helper changes either way because resolveNonclinicalScope expands group grants to member leaves before the predicate runs. Add operating-unit enforcement: call assertNonclinicalAccess on every route, add staffVisibleInNonclinicalScope (roster: direct operating_unit_id in scope OR assigned locations intersect scope locations; hidden when neither) and staffCostCenterInNonclinicalScope (sensitive/cost-center: operating_unit_id in scope and not null; locations never consulted), return 404 via sendOutOfUnitScopeNotFound for out-of-scope reads, require an in-scope operating_unit_id when a unit-scoped user creates staff, and in operatingUnitController.remove null staff_employment.operating_unit_id in the same transaction as location.operating_unit_id / vcp_plan_unit / deleteGrantsForOperatingUnit / the group-membership deletes — unconditionally, outside the existing if (!isGroup) that guards the location clear (RESTRICT does not fire on soft-deactivate; those people become needs-assignment and disappear from unit-scoped views; do not terminate employment; audit clearedStaffEmploymentCount alongside clearedLocationCount / clearedPlanUnitCount / clearedCode). Subset PATCH of operating_unit_id requires both the current and new values in scope (cannot steal a Unit A cost center because the person covers a Unit B site; cannot set null); 404 if the current unit is out of scope even when the person is roster-visible via location. Keep user_location strictly on the subject side of visibility: it maps a staff record into units for the roster helper and must never be read from the caller to widen their scope, and must never be consulted by the cost-center helper. Add a test asserting the staff read path derives scope only from principal.nonclinicalScope, and a code comment at each helper saying so. Close the /api/users dump: do not change subjectIsVisibleToCaller (it stays grant-admin); compose userAdminVisibleToCaller in userController so subset callers no longer see every none membership. For subset GET/PATCH/GET-one /api/users: intersecting units grants and practice (read-only) still show; none shows only when staffVisibleInNonclinicalScope OR (no staff_employment and locations empty-or-in-scope); record_only is excluded from subset Users lists even if in-unit (invite is POST /api/staff/:userSlug/invite, never Users PATCH). Practice-wide any callers still see record_only with the badge. POST /api/staff/:userSlug/invite is the only record_only → invited transition: require user.email (422 if missing), assertEmailMatchesOrgAuthDomain, flip status, do not send a Cognito mail (platform invite is status, then SSO bind). PATCH /api/staff email must not flip status. Do not reuse PATCH /api/users/:slug as an invite shortcut. Subset Users create requires at least one in-scope location or an in-scope units grant (422 otherwise). Subset locationIds writes require staffVisibleInNonclinicalScope already true, merge in-scope sites only (never replaceUserLocations wholesale), 404 if the person is not on /api/staff, and practice-grant subjects stay location-read-only. Extend ouAccessSubdivision.api.integration.test.ts as focused it blocks sharing its fixture (it is one giant it today, gated on QUIVER_INTEGRATION_DB, so also unit-test the helpers unguarded per R10.3/R10.4) with the Waterloo/Unit B none, record_only, location pull-in, dual-unit merge, dual-employed is_primary per org, Waterloo→AudHQ transfer (current span only), includeFormer terminated-not-transfer, subset operating_unit_id steal, covering-site cost-center leak (roster 200 / compensation 404), second-practice email attach, out-of-portfolio duplicateEmail, NPI confirm, from-ehr-user two cdr_ehr_user_ids, Waterloo GET ehr-candidates 403 / practice-wide 200, Waterloo create with a Unit B locationId 404, and OU deactivate nulling staff cost centers (needs-assignment, unit-scoped 404) cases."
    status: pending
  - id: staff-licenses
    content: Create staff_license (person-level, many per person by state and type, reusing LICENSE_STATUSES and US_STATES) with migration, sub-resource API under /api/staff/:userSlug/licenses, and expiration-aware list filtering.
    status: pending
  - id: staff-web
    content: Build the /operational/staff roster and /operational/staff/:userSlug detail using DataTable, react-hook-form with zodResolver, OwnerPracticePicker, and TanStack Query hooks keyed on xOrgContext. Roster columns include Operating unit and the platform-access badge, plus an operating-unit filter, a location-tag filter (tags live on locations, so this means staff assigned to a location carrying the tag — filter only, never authorization), a needs-unit-assignment view for practice-wide admins, and the 'in the EHR, not on the HR roster' candidate view backed by GET /api/staff/ehr-candidates (practice-wide only; hide the tab when nonclinicalScopeKind is units). Create form is find-then-mint: search GET /api/staff?q= before submit for an existing-person picker (existingUserSlug); on 409 /problems/staff-person-exists show name and in-scope employing orgs and confirm attach; generic duplicateEmail has no attach affordance. Detail page is a composable section list; staff-web ships Person, Employment, Credentials & licenses, Locations, with Documents and Equipment assigned added by their own workstreams. Person / licenses / SSN panels state that person-level facts are shared across employing orgs (assertStaffVisible is the gate; do not invent per-org copies). Add the Operational nav group (Staff-only Operational group when operationalScopeOrgCount is 0 — do not copy the facilities/equipment empty-portfolio early return), give the new staff feature keys a navSection in the operational category so productFamilyForFeature derives business and nav hides when nonclinicalScopeKind is none (do not add a productFamily field), seed them post-freeze in two migrations — feature_default template rows (practice_manager at org types 2/3, org_admin at org type 1) plus an org_feature_grant backfill for every existing org including platform_admin rows at the Platform org, since defaultFeatureEnabled/buildFeatureDefaultRows are dead at runtime and org_feature_override is dropped; do not copy equipment.manage and do not copy the pre-freeze OperationalFeatures snapshot, and embed a location-filtered staff list on the location detail page. Point AssigneeSelect at GET /api/staff (staffVisibleInNonclinicalScope) instead of useUsersList so equipment assignment cannot list Unit B staff; drop useCdrEhrUsersList from that picker (EHR-only rows are not equipment assignees). Label record_only so it is not mistaken for a login. Staff create/edit can store work email without inviting; Invite is an explicit action calling POST /api/staff/:userSlug/invite (disabled until email is set). UserList for subset callers must not merge GET /api/cdr/ehr-users (same dump as ehr-candidates); practice-wide still uses buildUnifiedUserRoster. UserList record_only badge/filter is for practice-wide (any) callers; subset Users lists will not include those rows.
    status: pending
  - id: sensitive-access-control
    content: "Build the compensation/SSN authorization layer BEFORE any sensitive data exists. Create staff_sensitive_grant (grantee_user_id, subject_org_id naming the employing org, data_class compensation|sensitive_identity, access_level, issued_by_user_id, note, revoked_at, revoked_by_user_id, last_used_at; unique on the triple, no expiry). Build resolveSensitiveDataAccess returning a SensitiveDataAccess capability object (never a boolean) whose subjectOrgId is the only source of the WHERE clause; it does a single row lookup plus a grantee-is-active check, and must never consult CrossOrgAccessResolver, resolveOpsScope, org relationships, manager_user_id, or feature defaults. Operators pass as source: 'operator' only via isOperator(p), which is already false while impersonating. Do not use isPlatformHomeAdmin or canAccessPhi (impersonation forces the latter true as PHI break-glass). While acting-as, resolution looks up the target user's grant row — impersonating someone with no payroll grant must 404, not become source: 'operator'. Compose with operating units: the capability carries the principal's already-resolved nonclinicalScope and the repository narrows the subject employment through staffCostCenterInNonclinicalScope (employment.operating_unit_id only — never the roster location union), so a unit-scoped manager with a compensation grant sees payroll only for staff whose cost center is in their units, not staff who merely cover a site there; this can only narrow and is never an alternative authorization source. Add operator-only /api/admin/staff-sensitive-grants CRUD using requireOperator; issuance hard-blocks with 422 unless sensitiveGrantPremise holds: subjectOrgId is the grantee's home org or reachable from it over active portfolio/holding edges, OR an active stakeholder path from that home org to the subject (direct, or stakeholder to a network from which the subject is portfolio/holding-reachable). support_service never qualifies — not any graph path; franchise and buying_group are retired vocabularies and must not be reintroduced. Implement this with a dedicated portfolio+holding walk and do NOT call resolveOpsScopeOrgIds, which also walks support_service edges and would grant the exact case this rule denies. Stakeholder-only paths force access_level to view. The compensation read path still must never consult resolveOpsScope, CrossOrgAccessResolver, or org relationships. Do NOT gate the compensation read path on canAccessPhi, since stakeholder edges set it false and that would silently block the investor case; correspondingly, never return PHI alongside compensation."
    status: pending
  - id: sensitive-grant-lifecycle
    content: "Keep the relationship premise true over time without putting a BFS in the read path. Build a single reconcileSensitiveGrants(dataSource, actor, trigger) sweep that re-evaluates the premise for every active grant and revokes the orphans, and call it from every org-graph mutation path: relationship create/update/deactivate, and membership create/deactivate (including default-org membership loss). Do not hook user.org_id — nothing in the API assigns it after create; hat switching is session.activeOrgId and does not change grants. Reconcile treats inactive home-org (user.org_id) membership as premise-false. Use a sweep rather than targeted per-site revocation because graph changes have non-local effects — deactivating one high edge can orphan grants several levels below, and identifying affected grants requires the same reachability computation anyway. Attribute revocations to the system with STAFF_SENSITIVE_GRANT_AUTO_REVOKED naming the trigger. Add an independent reconciliation flag on the operator admin page as a safety net for future mutation paths that forget to call the sweep. Scheduled job deferred. Test the divestiture case end to end: deactivating the portfolio edge from network N to practice A revokes N's users' grants on A, including grants orphaned several levels down. Same sweep function as issuance: a support_service edge alone must not keep a grant alive, and deactivating the only stakeholder edge revokes the investor grant. Deactivating the grantee's membership at user.org_id revokes their grants even though user.org_id is unchanged. Use a sweep rather than targeted per-site revocation because graph changes have non-local effects — deactivating one high edge can orphan grants several levels below, and identifying affected grants requires the same reachability computation anyway. Attribute revocations to the system with STAFF_SENSITIVE_GRANT_AUTO_REVOKED naming the trigger. Add an independent reconciliation flag on the operator admin page as a safety net for future mutation paths that forget to call the sweep. Scheduled job deferred. Test the divestiture case end to end: deactivating the portfolio edge from network N to practice A revokes N's users' grants on A, including grants orphaned several levels down. Same sweep function as issuance: a support_service edge alone must not keep a grant alive, and deactivating the only stakeholder edge revokes the investor grant."
    status: pending
  - id: sensitive-grant-surfaces
    content: "Build the grant UI surfaces. Operator admin page next to /admin/feature-access: list by practice, list by user, issue with required note, revoke, last_used_at review, and orphaned-grant flags. Customer self-audit at GET /api/staff/compensation-access?orgSlug=... plus its page: read-only, no comp values, no grant required. Caller must be an admin and the subject practice must be in resolveOpsScopeOrgIds(viewerHatOrgId) where viewerHatOrgId is principal.orgId (session.activeOrgId hat, else user.org_id) — not user.org_id, which diverges for multi-hat users. Grantees are filtered to those whose **default org** (user.org_id, never the active hat or a practice membership) is also in that set, implementing 'you never see upward'. Build the response from the filtered query with no totals, no pagination metadata derived from the unfiltered set, and no static hint that upstream grantees exist; test that the omission cannot be detected. Do not import subjectIsVisibleToCaller (it treats none and practice as visible, so a Waterloo admin would list every practice-home compensation grantee). Do not reuse grantAdminPower as the visibility filter. New sensitiveAuditGranteeVisibleToCaller: unrestricted callers see home-org-filtered grantees; subset callers see only grantees whose membership is units intersecting theirs — none and practice stay hidden. Pin Waterloo: practice-wide HR grantee and none grantee omitted, Waterloo-unit grantee listed. Emit STAFF_SENSITIVE_GRANT_LIST_VIEWED. Extend ouAccessSubdivision.api.integration.test.ts rather than starting a new suite (focused it blocks, not more assertions in its single existing test), covering both isolation axes: a network user granted practice A gets 200 for A and 404 for practice B, a unit-scoped manager with a compensation grant gets 200 for staff whose employment.operating_unit_id is in their units and 404 for a sibling unit's and for a Unit A cost-center employee who only covers a Unit B location, revoking the operating-unit grant alone closes that access (must not remain open via location), and revocation takes effect on the next request with no caching. Issuance 422 when the only path is support_service, including the coverage-network case where resolveOpsScopeOrgIds would have said yes; stakeholder-only issuance succeeds at view and cannot be issued as manage."
    status: pending
  - id: staff-sensitive
    content: "Create staff_compensation (org-scoped, effective-dated, cents) and staff_benefit child rows, plus staff_sensitive_identity (ssn_ciphertext via EncryptedFieldService, ssn_last4, date_of_birth). Every repository function takes the SensitiveDataAccess capability as its first required argument and derives WHERE org_id from capability.subjectOrgId, then applies staffCostCenterInNonclinicalScope (never staffVisibleInNonclinicalScope) to the employment span at that org. Endpoints require an explicit orgSlug query param and are never aggregated: GET|POST|PATCH /api/staff/:userSlug/compensation and POST /api/staff/:userSlug/ssn/reveal with Cache-Control: no-store. Compensation POST|PATCH uses the same cost-center predicate as GET. Add a distinct StaffCompensationResponse DTO so StaffResponse carries no comp fields. Emit STAFF_COMPENSATION_VIEWED on every read and STAFF_SSN_REVEALED on reveal, with no amounts, DOB, or SSN in audit details. Build lazily-loaded per-employment frontend panels holding plaintext only in local React state; empty state is person-scoped ('you don't have access to this person's compensation'), not 'no grant on this practice', because a covering-site viewer may hold the practice grant and still 404. Add the module boundary test asserting only the compensation service imports these entities and that resolveOpsScopeOrgIds is never referenced there. Add operational.staff.sensitive.view as a nav-visibility and per-org kill switch only, defaulting off for every role, enforced **in-handler** on the sensitive routes alongside the grant. Do not mount any route guard for this key: requireFeature resolves against principal.orgId (the caller's home org, not effectiveOrgId), so no guard can express a kill switch on the *subject* org — a network grantee drilling into practice B via X-Org-Context still resolves against their own org. isOperator always passes the kill switch (narrow documented exception on a per-org customer setting, same cut as source: operator; carries an ADR-0004 register row). Distinct problem type per denial reason so a granted user's feature-disabled failure is debuggable. Pin: customer with grant + key off → feature-disabled; operator + key off → 200 source operator; impersonating a granted user at a kill-switched practice → feature-disabled. Roster keeps requireFeature(operational.staff.manage). Pin the covering-site leak in ouAccessSubdivision: Unit A cost center + Unit B location, Unit B manager with grant → roster 200, compensation/SSN 404. Impersonation: operator acting-as a no-grant user → 404; acting-as a granted user → 200 source grant, not operator."
    status: pending
  - id: staff-documents
    content: "Add staff as DOCUMENT_HOST_TYPES code 6, but that is not the wiring. hostFeatureKey maps everything that is not equipment to operational.facilities.manage — staff needs a third arm (operational.staff.manage) and must not fall through to facilities. allowedDocumentHostTypeCodes / FACILITIES_DOCUMENT_HOST_KEYS get a third if (staff.manage); do not put staff on the facilities key list. resolveHost / resolveHostById / loadHostsForDocuments need an explicit case 'staff' (hostId = user.id, orgId = employing org not user.org_id, scoped via assertStaffVisible + current-span unit helper); default return null would 404 all staff hosts. hostVisibleInNonclinicalScope returns false for unknown types — staff case must take document.orgId (the helper has no orgId today) and must not union the person's locations globally. Do not add staff to externalCredentialController. UploadDocumentDialog maps all DOCUMENT_HOST_TYPES — filter the org-wide picker or keep staff uploads on the staff-detail panel. Do not add a catch-all hr_record type. Add requiredDataClass null | compensation | sensitive_identity on DocumentTypeDefinition (existing facility/equipment types stay null and stay ungated on their hosts). Staff host uses a closed allowlist: reuse license, certificate, photo; add credential_copy, resume, offer_letter, compensation_agreement, i9, tax_form, identity_document, background_check. Reject every other type on staff including other, contract, and invoice. Consult requiredDataClass only when hostType is staff. Staff host itself is gated by operational.staff.manage; classified types additionally require resolveSensitiveDataAccess for document.org_id (view to list/content, manage to upload/patch/delete), staffCostCenterInNonclinicalScope on the employment at that org (not the roster location union), and the operational.staff.sensitive.view kill switch **in-handler** (no route guard for this key — requireFeature resolves on the caller's home org, not the subject org; isOperator always passes), with distinct problem types. Operational types stay on hostVisibleInNonclinicalScope (location union) so a covering-site manager can still see a public-record license. Enforce this on every documentController path including the org-wide registry — staff enters the registry IN list only via the third staff.manage if, then still omit classified rows the caller cannot see (no filenames, no type keys that disclose an I-9). Content/download of a classified type the caller cannot access is 404 not 403. DocumentsPanel on staff detail splits Credentials & operational vs Restricted HR files; the type picker only lists types the caller can upload; the restricted group uses the same no-access empty state as compensation and never shows a locked I-9 row. No third data_class. Lands after sensitive-access-control so classified uploads cannot exist before grants. Update operational-documents-storage.md: operational staff files stay non-PHI operational; compensation/identity PDFs are confidential PII in the same CMK bucket."
    status: pending
  - id: staff-links
    content: Add an Equipment assigned panel to the staff detail view reading equipment.assigned_to_user_id, and build the deferred vendor_contract_staff applies-to-staff join table with API and UI so vendor contracts can target specific staff.
    status: pending
  - id: staff-import
    content: "Optional: bulk paste roster import following the locationImportService and PasteImportPage pattern, with a staff TSV template, generated JSON schema, dry-run review with changedFields, and reuse of the phone/state/date normalizers, and an operating-unit code column resolving against operating_unit.code. Gate behind assertUnrestrictedNonclinical like equipment import. No compensation or SSN columns and no classified document types — paste import must not become a side door around the grant model. Email (and NPI) columns must go through the same find-then-mint attach path as POST /api/staff, not mint a second user on collision. Email on import stays record_only — paste must not invite."
    status: pending
  - id: staff-docs
    content: Write docs/staff-and-employment.md covering the identity model, the two independent lifecycles (work email on record_only is not an invite; onAuthSuccess refuses to bind until POST /api/staff/:userSlug/invite; employment former is terminated+ended_on with no span deactivated_at; user.deactivated_at is platform access only), the person-level vs org-level split (work phone on staff_employment, personal_phone on staff_profile, nothing on user; editing NPI/licenses/SSN at A updates B — assertStaffVisible is the gate, the form must say so) and its authorization invariant, why roster visibility uses the current span only (a Waterloo→AudHQ transfer hides from Waterloo; includeFormer is terminated not historical units), why user_location.is_primary is one per location.org_id not global, why user_location maps staff records into operating units on the subject side of the roster helper but is never an access boundary on the principal side and is never consulted for compensation/SSN/classified documents, why /api/users (access admin) and /api/staff (HR roster) share user rows but not the same visibility predicate, the find-then-mint attach path for second-practice hire (ops-scoped email/NPI, never silent merge, never reuse memberships admin), that cdr_ehr_user harvest and clinical FKs are independent of attach and of operating-unit scope (one user, per-org vendor staff rows, membership.cdr_ehr_user_id points at THIS org's row; the HR candidate list is practice-wide because cdr_ehr_user has no unit — do not invent one; charts still resolve preferred provider regardless of unit), and the compensation grant model (why a feature key is insufficient, the one-employing-org no-cascade rule and why person-level SSN resolves through any employing org while compensation does not, operator-only issuance, the hard-blocked relationship premise (allow-list: a dedicated portfolio/holding walk plus stakeholder-as-view; never support_service, and never resolveOpsScopeOrgIds, which walks support_service) and its lifecycle revocation, stakeholder/investor eligibility, the operator read branch (isOperator only — impersonation uses the target's grant, never isPlatformHomeAdmin), that operational.staff.sensitive.view is an in-handler customer kill switch (no route guard can express it, because requireFeature resolves on the caller's home org; operators always pass it), the customer self-audit predicate (sensitiveAuditGranteeVisibleToCaller, not subjectIsVisibleToCaller — none and practice stay hidden from unit admins), how the grant composes with operating-unit scope via staffCostCenterInNonclinicalScope rather than the roster location union — covering a Unit B site must not leak Unit A payroll — and how classified staff documents inherit the same two data classes and the same cost-center predicate rather than a third grant). Cross-reference the operating-unit access subdivision in docs/iwms-operations-and-portfolio-scoping.md §2a and docs/identity-and-auth-architecture.md rather than restating it. Add an operator runbook section for issuing and reviewing grants that states plainly that no customer-facing view is a complete answer, so 'who else can see our compensation' remains an operator function, and that classification of PDF contents is user-asserted so offer letters must not be uploaded as license. Update persona-capabilities.md to flip the planned HR records row, external-credentials.md for the dedicated app-fields CMK (not the central workload key), operational-documents-storage.md for mixed classification (operational staff files vs confidential compensation/identity PDFs in the same bucket), identity-and-auth-architecture.md / identity-and-auth-operations.md for the Users vs Staff predicate, the roster vs cost-center helpers, the location merge rule, record_only+email vs invite (bind refusal), and impersonation vs source: operator (target's grant, not isPlatformHomeAdmin), clinical-data-repository-operations.md for the per-org cdr_ehr_user link on attach, and link this plan from the operations_data_capture progress table.
    status: pending
isProject: false
---

# Staff & employment (IWMS people layer)

> **Umbrella plan.** Like [operations_data_capture](operations_data_capture_29dd907a.plan.md), this is larger than one session. Each workstream below gets its own focused sub-plan. Link this plan from the `staff` row of the operations plan's progress table when work starts.

## Changes since the first draft

This plan was written before several platform-wide changes landed and was re-verified against the codebase on 2026-08-20. Anything not listed here was checked and still holds. The corrections that mattered:

- **`requireFeatureOrOperator` / `requireAnyFeatureOrOperator` were deleted** ([ADR-0004](docs/adr/0004-feature-catalog-authorization.md)). Roster routes use `requireFeature`; operators pass by holding real Platform-org grants. The in-handler kill switch survives, but on a new and better argument — feature resolution keys off the caller's **home** org, so no route guard can test the **subject** org.
- **The feature-grant freeze changed how a key is born.** `1745645100070` materialized `org_feature_grant`, dropped `org_feature_override`, and made `platform_admin` all-on. `defaultFeatureEnabled()` / `buildFeatureDefaultRows()` are dead at runtime, so the old "seed from `buildFeatureDefaultRows()`" instruction was a no-op. Seeding is now two migrations, one of which has no precedent to copy.
- **`franchise`, `franchisor`, and `buying_group` were retired.** They are gone from the feature matrix and from the grant premise, and must not be reintroduced.
- **A real bug in `sensitiveGrantPremise` was found and fixed here.** It called `resolveOpsScopeOrgIds`, which walks `support_service` edges — granting exactly the case the surrounding text said to deny. It now needs its own portfolio/holding walk.
- **Operating-unit *groups* exist** (`1745645100069`). Neither staff helper changes, but whether a cost center may name a group unit is an open question flagged for `staff-core`.
- **Roles and org types are different axes.** `investor` and `support_service` are org types; practices have no `org_user` role at all.
- **`docs/dev/engineering-standards.md` now exists** as a numbered contract, and its layering rules (R3.2 especially) change how the API workstreams are described.
- **Migration numbering moved.** Start at `1745645100073`, not `…068`.

## Progress

Update the Notes column as each workstream ships — migration numbers, feature keys, route paths, and any decision that changed during implementation. This table is the durable record; the frontmatter todos only track status.

| Workstream | Status | Notes |
| --- | --- | --- |
| KMS field-level encryption (`crypto-kms`) | Not started | **ADR first.** Dedicated `alias/quiver-app-fields` CMK in Security-Audit (not the central workload key); `EncryptedFieldService` with the ARN via `config/env.ts` (R6.1/R6.2/R6.5); migrate `external_credential` off Secrets Manager. Prerequisite for SSN. |
| Vocabularies + `record_only` status (`staff-vocab`) | Not started | Staff vocabs in `@quiver/types`; `USER_PROVISIONING_STATUSES` code 4; work email without access; `onAuthSuccess` refuses to bind `record_only`; Users PATCH must not auto-invite. |
| Staff core (`staff-core`) | Not started | `staff_employment` (incl. `operating_unit_id`, `work_phone`; **no** span `deactivated_at`; current-span roster; one-current-span in a **transaction + user-row lock**); **open question: may the cost center name a group unit or leaf only?**; OU deactivate nulls staff cost centers in `operatingUnitController.remove` (same txn, outside the `!isGroup` branch; needs-assignment); create/attach locations via `validateLocationIdsBelongToOrg` + `inScopeLocationIds`; `/api/staff`; find-then-mint attach; `POST .../invite`; EHR candidates practice-wide; `assertStaffVisible` + both unit helpers; `userAdminVisibleToCaller`. Migrations start at `1745645100073`. |
| Staff licenses (`staff-licenses`) | Not started | `staff_license`, person-level, reuses `LICENSE_STATUSES`. |
| Staff web (`staff-web`) | Not started | `/operational/staff` roster + detail; person-level “shared across employers” copy; nav (Staff on empty-portfolio networks); post-freeze seeding in two migrations (`feature_default` template + `org_feature_grant` backfill incl. `platform_admin`), defaults `practice_manager`/`org_admin` only; location embed; AssigneeSelect on `/api/staff` (no EHR-user dump; empty `org_user` picker is intentional); create attach confirm; EHR candidate tab practice-wide only. |
| Sensitive access control (`sensitive-access-control`) | Not started | **ADR first** (second authz axis beside ADR-0004). API-only, no UI. `staff_sensitive_grant` + `resolveSensitiveDataAccess` composed with cost-center helper; issuance premise is its **own** portfolio/holding walk **or** stakeholder — never `resolveOpsScopeOrgIds`, which walks `support_service`; operator grant API; `source: 'operator'` is `isOperator` only (impersonation uses the target's grant). **Must land before `staff-sensitive`.** |
| Grant lifecycle (`sensitive-grant-lifecycle`) | Not started | API-only, no UI. `reconcileSensitiveGrants` on relationship + membership mutations (not `user.org_id`); auto-revoke orphans. |
| Grant surfaces (`sensitive-grant-surfaces`) | Not started | Operator admin page; customer self-audit via `sensitiveAuditGranteeVisibleToCaller` (not `subjectIsVisibleToCaller`); isolation cases as focused `it` blocks in `ouAccessSubdivision`, plus unguarded unit tests for the helpers. |
| Compensation & sensitive identity (`staff-sensitive`) | Not started | `staff_compensation` / `staff_benefit` / `staff_sensitive_identity`; audited reveal; kill switch in-handler (no route guard — `requireFeature` resolves on the caller's home org). |
| Staff documents (`staff-documents`) | Not started | Host switch is not “add code 6”: third `hostFeatureKey` / `allowedDocumentHostTypeCodes` branch, `case 'staff'` in resolveHost (hostId = `user.id`), `hostVisible` takes `document.orgId`; classified files inherit the two grants **and** the cost-center predicate; org-wide registry must not leak. |
| Cross-entity links (`staff-links`) | Not started | Equipment-assigned panel; `vendor_contract_staff` applies-to-staff join. |
| Roster bulk import (`staff-import`) | Not started | Optional. No compensation, SSN, or classified document columns. |
| Docs (`staff-docs`) | Not started | New `docs/staff-and-employment.md` + operator runbook; update the existing docs listed in sequencing step 13; run `pnpm updocs` for any operator-docs page. |

## Goal & scope boundary

Capture and manage practice **people** data — who works where, in what role, with what credentials and licenses, at what compensation — as the permanent operational source of truth. This closes the staff gap the IWMS build deliberately left open.

- **In scope:** operations stage only. Roster, employment lifecycle, credentials/licenses, location assignment, gated compensation and sensitive identity, staff documents (operational files on the roster key; classified HR files on the same two grants), and the deferred `applies_to_staff` / equipment-assignment links.
- **Out of scope:** acquisition and integration stages (no `acqStaffOverview` equivalent, no diligence snapshots), the `ops_task` worklist module (confirmed deferred to its own plan), structured per-location scheduling, provider productivity / wRVU, onboarding-offboarding workflow engines, payroll and bank data.
- **Not adopted:** the prototype's noun/attribute engine. Normal normalized TypeORM entities throughout.

## Decisions (settled)

- **Identity: user-centric.** A staff member *is* a `user` row. No third person type. This preserves the existing `user_org_membership` → `cdr_ehr_user` EHR link, `user_location` assignment, and `equipment.assigned_to_user_id`, and avoids a staff/user/EHR-user dedup problem. Second-practice hire **attaches** employment (and a fail-closed membership) to that existing user; it does not mint a second person. `cdr_ehr_user` remains per-org harvest — attach never skips it, and operating-unit filters never apply to harvest or clinical FKs. The HR candidate list is practice-wide because vendor staff rows have no unit.
- **Two independent lifecycles.** Platform access (`user.provisioning_status`, `user.deactivated_at`) and employment (`staff_employment.employment_status` + `ended_on`) never cascade into each other. Employment has **no** `deactivated_at` — former is `terminated` + `ended_on`, not a third soft-delete. Work email on a `record_only` row is not an invite; only `POST /api/staff/:userSlug/invite` moves `record_only` → `invited`, and `onAuthSuccess` refuses to bind `record_only`. This is what makes "never used the system" and "former user, former staff" both representable.
- **Current span only for live roster visibility.** Helpers take the active/on_leave span at the org, never a union of historical spans. A transfer from Waterloo to AudHQ hides the person from Waterloo managers. `includeFormer` lists terminated spans; it is not “previous units.”
- **Work phone is on the job.** `user` has `first_name`, `last_name`, `email` — no phone. `staff_employment.work_phone` / `work_phone_ext` is the work number; `staff_profile.personal_phone` is personal.
- **Primary site is per employing org.** `user_location.is_primary` means primary site among that org’s locations, not one primary globally. Dual-employed people have one primary per employer.
- **Person-level vs org-level split.** Facts that follow the human across portfolio practices (NPI, credentials, specialties, state licenses, SSN, DOB, personal phone) hang off `user_id` with no `org_id`. Facts that belong to a job (title, class, employment type, dates, work phone, comp) hang off `(user_id, org_id)`. `user` still has no phone. **Editing a person-level fact at practice A changes it for practice B.** That is correct for one human; `assertStaffVisible` is the right gate. The UI must say so — see Person-level forms below.
- **Roster PII is not equipment.** `operational.staff.manage` does **not** copy the `operational.equipment.manage` default matrix (`practice_manager` / `org_admin` / `org_user`). Default ON is the roles `practice_manager` and `org_admin` only; the `org_user` role and the investor and support_service **org types** stay off. Do not turn Staff on for `org_user` to populate AssigneeSelect. See Feature keys.
- **Operating units are a first-class dimension.** Staff is a non-clinical business surface, so it is row-filtered by `principal.nonclinicalScope` in addition to org scoping, and `staff_employment` carries its own `operating_unit_id` for cost-center attribution. Roster visibility is the location union; compensation, SSN, and classified HR documents key off that cost-center unit only. See the operating-unit section below.
- **Sensitive data:** compensation, SSN/DOB, and classified HR documents (offer letters, I-9s) are **not** protected by feature flags alone. They require an explicit, non-cascading grant row naming a single employing org, issued by a platform operator, and within a practice they are further narrowed by **employment cost center** (`staffCostCenterInNonclinicalScope`), not by assigned locations. Operational staff files (state licenses, certificates, headshots) stay on `operational.staff.manage` and the roster location union. See the dedicated section below. No bank/payroll data. No third document-only grant class.
- **Encryption:** new KMS field-level encryption on a **dedicated app-fields CMK** in AA-Security-Audit, not Secrets Manager per person and not the central workload CMK. Secrets Manager at roughly $0.40/secret/month does not scale to per-head or per-portal secrets, so `external_credential` migrates to the same mechanism as part of this effort. The data (employee SSN, portal passwords) is confidential but not PHI; S3/RDS/existing secrets stay on the central CMK.
- **Roster UX:** new `/operational/staff` behind `operational.staff.manage`. `/users` stays access administration. Both read the same `user` rows but **not the same visibility predicate** — see Users vs Staff below. Do not leave `subjectIsVisibleToCaller`'s “all `none` are visible” rule in place once staff create mints `none` memberships for the whole roster.

## Engineering standards this build must satisfy

[docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) postdates the first draft of this plan and is now a numbered contract. Cite rule numbers in review rather than restating the principle. The ones this module actually collides with:

- **Layering (R3.1–R3.4, R3.6).** This plan was written describing controller behavior, which no longer reflects how the API is built. **R3.2: controllers MUST NOT touch TypeORM** — no `AppDataSource`, `getRepository`, or `createQueryBuilder` in `staffController`. Read the plan's "`/api/staff` controller does X" sentences as "the staff **service** does X, and the controller parses, calls it, and maps the response." Concretely: `staffController` (HTTP only) → `staffService` (spans, one-current-span locking, find-then-mint, invite transitions) → repositories. **R3.4:** the service takes plain arguments and returns plain values, so the one-current-span rule and the attach rules are testable without an Express harness. **R3.3:** every repository helper takes the org id as a **required** argument so an unscoped staff query is not expressible — the "capability object is the first required argument" rule for compensation is the same idea, applied harder. **R3.6:** the document host-type switches must be exhaustive with a `never` check, which this plan already asks for; the same applies to the employment-status and data-class unions.
- **Validation (R4.1, R4.5–R4.7).** Zod is the only validation system and the schemas live in `packages/types/src/schemas/`, applied with `parseBody` / `parseQuery`. Every staff endpoint validates body, query, and params at the edge. Every `PATCH` schema must `.refine` to reject an empty body — that covers `PATCH /api/staff/:userSlug`, the compensation patch, and the locations patch. Errors are RFC 7807 via `sendProblem`, which is what the `/problems/staff-person-exists` and the distinct sensitive-denial problem types already assume.
- **Configuration (R6.1, R6.2, R6.5, R6.7).** The app-fields CMK ARN is read **only** through `config/env.ts`, validated in the boot schema so a missing ARN exits non-zero rather than failing on the first SSN write, and added to `.env.example` with a placeholder. `process.env` must not appear in the encryption service. Region stays the documented `us-east-2` exception.
- **Observability (R7.1, R7.2).** Structured logger only; `console.*` is prohibited in `apps/api/src`. No PHI in logs, and note that this module adds two more categories that are not PHI but must never be logged either — SSN and compensation amounts. See Compliance below on why redaction will not save you.
- **Migrations (R9.10).** Migrations only, `synchronize` stays false, every new table gets a down migration.
- **Testing (R10.1, R10.4, R10.5, R9.3/R10.3).** R10.1 is the blocker: every behavior change ships a test that would have failed without it. R10.5 requires the denial case, which for this module means the whole isolation matrix — wrong unit, wrong practice, no grant, kill switch off, `record_only` bind refused. R10.4 matters here specifically because this plan asks for a large number of cases in one integration file: a case that cannot fail does not count. Coverage target is 90% per package and the floor only ratchets up.
- **Cost (R0.4, R0.5).** The KMS-over-Secrets-Manager switch is a cost decision and belongs in the register with a revisit trigger, not just in this plan. R0.4 is the constraint that binds: cheap must not be silently lossy, so a failed decrypt must surface, never render as an empty SSN field.

Every workstream also has to clear the **implementation done bar** in `AGENTS.md`, not just "the service works": opaque slug in `@quiver/types`, route with the correct guard, a `packages/api-client` method the UI actually imports, UI wired with loading/empty/error, docs updated plus `pnpm updocs` when an operator-docs page changes, `req.audit.log` on PHI read/write, and a test that would have failed without the change. The API-only workstreams (`sensitive-access-control`, `sensitive-grant-lifecycle`) should say so explicitly rather than leaving the UI row ambiguous.

### ADRs this module owes

Two decisions here clear the bar in [docs/adr/README.md](docs/adr/README.md) — an accepted tradeoff with real consequences (R0.5), or a stack/infrastructure deviation (R1.6, R8). Write both **before** the workstream that depends on them, so the ADR is a decision record and not an afterthought.

- **Sensitive-data grant model** — write this alongside `sensitive-access-control`. [ADR-0004](docs/adr/0004-feature-catalog-authorization.md) says the feature catalog *is* authorization and org type is not a permission. This module deliberately introduces a **second** authorization axis that is not the catalog: a per-`(grantee, employing org, data class)` grant row. Without an ADR the two read as contradictions and the next person "fixes" it by collapsing compensation onto a feature key. State the decision, why a catalog key provably cannot express it (resolution is per home org, so one key opens every practice in ops scope), the boundary that keeps it from spreading (two data classes, no third, no cascade), and the operator kill-switch exception recorded above.
- **Application field-level encryption on a dedicated app-fields CMK** — write this alongside `crypto-kms`. It deviates from the central workload CMK, adds `@aws-sdk/client-kms` as the first KMS usage in the repo, and is chosen on cost grounds over the existing Secrets Manager pattern. Cover the region lock, why the central CMK's `kms:ViaService` condition makes it unusable for direct field encrypt/decrypt, the encryption-context binding, and R0.4: a decrypt failure must be visible, never a silently blank SSN.

Add register rows in `docs/dev/engineering-standards.md` for the standing tradeoffs this plan accepts, each with a revisit trigger (R0.5). Four are already decided in the text below and should not be rediscovered later as defects:

- **Person-level SSN resolves through any employing org.** One human, one SSN, so a `sensitive_identity` grant at any org where they hold active employment reveals it. Revisit if a customer requires per-employer identity isolation — the alternative is duplicating an immutable government identifier per employer, which is worse.
- **Grants never expire.** Review is the operator page plus `last_used_at`, not a TTL. Revisit if grant volume outgrows manual review.
- **Name-only duplicate records cannot be merged.** Two `record_only` rows with no email and no NPI are not provably one person; mitigation is the in-scope roster picker, not a merge job. Revisit if bulk import makes collisions routine.
- **Document classification is user-asserted.** The system cannot read PDF contents; the control is a closed type allowlist plus the runbook. Revisit if content inspection becomes available.

## Identity model

```mermaid
flowchart TB
  user["user (person + login identity)"]
  membership["user_org_membership (org_id, is_admin, is_provider, cdr_ehr_user_id)"]
  ehr["cdr_ehr_user (Suno staff roster)"]
  ul["user_location"]
  emp["staff_employment (user_id, org_id, span)"]
  prof["staff_profile (user_id, 1:1)"]
  cred["staff_credential (user_id)"]
  spec["staff_specialty (user_id)"]
  lic["staff_license (user_id, per state)"]
  comp["staff_compensation (user_id, org_id, effective span)"]
  ben["staff_benefit (staff_compensation_id)"]
  sens["staff_sensitive_identity (user_id, SSN ciphertext, DOB)"]
  doc["document (host=staff, org-scoped file)"]
  equip["equipment.assigned_to_user_id"]
  grant["staff_sensitive_grant (grantee_user_id, subject_org_id, data_class)"]

  user --> membership
  membership -.->|"optional link"| ehr
  user --> ul
  user --> emp
  user --> prof
  prof --> cred
  prof --> spec
  user --> lic
  emp --> comp
  comp --> ben
  user --> sens
  user --> doc
  user -.-> equip
  grant ==>|"sole authorization for"| comp
  grant ==>|"sole authorization for"| sens
  grant ==>|"classified types inherit"| doc
```

**Authorization invariant.** Org-scoped tables filter on `org_id IN resolveOpsScopeOrgIds(...)` exactly like [equipmentController.ts](apps/api/src/controllers/equipmentController.ts). Person-level tables have no `org_id`, so every read/write goes through one new helper — `assertStaffVisible(dataSource, principal, userId)` — which requires an active `user_org_membership` or `staff_employment` row for that user inside the caller's ops scope. Writes additionally require `full` access via `resolveOpsWriteTarget`. Both layers are then narrowed by the operating-unit filter below.

Do **not** invent a per-org copy of NPI, licenses, or SSN to make the write look local. The gap is copy, not a second table: person-level forms must state that the fact is shared across every employing org, and list in-scope employing orgs as the blast radius (names **in the caller’s ops scope only** — do not disclose out-of-portfolio employers).

## Operating units (added after this plan was first written)

Migrations `1745645100065`–`1745645100069` introduced a second scoping dimension that is **orthogonal to the org graph** and internal to a practice. Staff is squarely a non-clinical business surface, so it must participate. Next available migration number for this plan is **`1745645100073`** (`…068` through `…072` are taken by the franchise/buying-group retirement, operating-unit group members, the feature-grant freeze, the network clinical template, and the acquisitions retirement).

What exists now:

- **`operating_unit`** — practice-scoped partition (`org_id` FK, `name`, `code` unique per org). A location belongs to **at most one** unit via the nullable `location.operating_unit_id`. Locations with a null unit are "unattributed / needs assignment." Deactivating a unit already nulls those location FKs and drops unit grants; this workstream adds the same null for `staff_employment.operating_unit_id` (see OU deactivate under Data model).
- **`operating_unit_member_unit`** / **`operating_unit_member_location`** — the **group** dimension, added by `1745645100069` after this plan was first written. See below; it changes nothing about the two staff helpers but it does add an open question about cost centers.
- **`location_tag`** / `location_tag_assignment` — overlapping M:N, explicitly **filter-only and never an access boundary**. Staff should support tag-based filtering in the UI but must never use tags for authorization.
- **`user_org_membership.nonclinical_scope`** (0 `none` / 1 `practice` / 2 `units`) plus **`user_operating_unit_grant`** rows, resolved by [resolveNonclinicalScope.ts](apps/api/src/services/authz/resolveNonclinicalScope.ts) into `principal.nonclinicalScope` as `{kind:'unrestricted'} | {kind:'none'} | {kind:'units', operatingUnitIds, operatingUnitSlugs, locationIds}`.

Three behaviors that drive the design below:

- **Default is `none`, fail-closed.** New and JIT users have no business access until granted, so every staff route must gate explicitly or the module silently returns nothing.
- **Cross-org forces unrestricted.** [orgContext.ts](apps/api/src/middleware/orgContext.ts) sets `nonclinicalScope` to unrestricted when `X-Org-Context` switches orgs, as do platform operators who are not impersonating. Unit narrowing is therefore a *within-home-practice* control only.
- **Out-of-scope reads return 404, not 403**, via `sendOutOfUnitScopeNotFound`. Staff must match that convention so the module doesn't disclose the existence of staff in other units.

### Operating-unit groups (postdates the first draft)

`1745645100069-OperatingUnitGroupMembers` added a second kind of operating unit. A **group** unit belongs to a practice-group org (`org.is_practice_group`) and composes units and locations that live at the portfolio practices beneath it:

- **`operating_unit_member_unit`** — `(group_unit_id, leaf_unit_id)`. A leaf belongs to at most one group.
- **`operating_unit_member_location`** — `(group_unit_id, location_id)`, so a location with no leaf unit of its own can still be a direct group member.

A **leaf** unit is the ordinary practice-level unit this plan already assumed everywhere. [`isGroupOperatingUnit` / `memberLeafUnitIdsFor` / `expandOperatingUnitsToLocationIds`](apps/api/src/services/operational/expandOperatingUnit.ts) classify and expand them.

**The good news: neither staff helper changes.** Expansion happens inside `resolveNonclinicalScope`, before any predicate runs — a grant on a group unit resolves into a scope whose `operatingUnitIds` already contains the member leaves and whose `locationIds` already contains their locations:

```ts
const grantedIds = units.map((u) => u.id)
const descendantByGroup = await memberLeafUnitIdsFor(dataSource, grantedIds)
const operatingUnitIds = [...new Set([...grantedIds, ...descendantByGroup.values()].flat())]
const locationIds = await expandOperatingUnitsToLocationIds(dataSource, grantedIds)
```

So `staffVisibleInNonclinicalScope` and `staffCostCenterInNonclinicalScope` keep their exact definitions and get group behavior for free: a regional manager granted the group unit sees staff whose cost center is any member leaf. Do **not** add group traversal to either helper — that would double-expand and would put a query back in a predicate that is meant to be pure.

**Open question for `staff-core`: may `staff_employment.operating_unit_id` name a *group* unit?** Deliberately unresolved; decide before writing the migration, and record the answer here.

- *Leaf-only* keeps the cost center a real place with a payroll owner, matches the existing rule that a unit may be set only when `org_id` is a practice that owns it, and leaves group grants working through expansion. It needs a write-time rejection of group units, symmetric with the network rejection below.
- *Either* lets a practice-group org employ people directly against a group cost center, which is the corporate-staff case one level down. It costs an extra rule everywhere a cost center is compared, since a group id in `employment.operating_unit_id` is in scope for a group grantee but **not** for a grantee holding only one member leaf — the containment test stops being symmetric.

Whichever way it goes, the FK stays `RESTRICT` and the null-on-deactivate rule below applies to both kinds.

### How staff attaches to operating units

`staff_employment` gets a nullable **`operating_unit_id`** (FK → `operating_unit`, RESTRICT), the cost-center the employment is attributed to. This mirrors how `vcp_plan_unit` took its own `operating_unit_id` rather than deriving one, and it is what makes payroll-by-unit rollups possible — the financial-by-unit case this feature exists for. A practice-level employee with no location assignment can still be attributed to a unit.

Roster visibility is the **union** of the direct unit and the units of the person's assigned locations, so a staff member covering a site in another unit is visible to that site's manager. That is the right answer for “who works here.” It is the **wrong** answer for payroll: a Unit A cost-center employee covering a Unit B site must not leak compensation, SSN, or classified HR files to a Unit B manager who happens to hold a practice grant.

Two subject-side helpers. Locations participate only in the first:

```
staffVisibleInNonclinicalScope(scope, employmentOperatingUnitId, assignedLocationIds)
  unrestricted        -> true
  none                -> false
  units               -> employmentOperatingUnitId ∈ scope.operatingUnitIds
                         OR assignedLocationIds ∩ scope.locationIds ≠ ∅

staffCostCenterInNonclinicalScope(scope, employmentOperatingUnitId)
  unrestricted        -> true
  none                -> false
  units               -> employmentOperatingUnitId ≠ null
                         AND employmentOperatingUnitId ∈ scope.operatingUnitIds
```

| Surface | Predicate |
| --- | --- |
| `/api/staff` roster, AssigneeSelect, operational staff docs (license, photo, resume) | `staffVisibleInNonclinicalScope` (location union) |
| Compensation, benefits, SSN reveal, classified HR docs | `staffCostCenterInNonclinicalScope` (employment unit only) |

**Which span** — never a union of historical spans at the org. A transfer (terminate Waterloo span, open AudHQ span) must hide the person from Waterloo managers on the live roster; union-of-spans would not.

- **Live roster / AssigneeSelect / operational staff docs:** the **current** span only — `employment_status` ∈ {`active`, `on_leave`}. Pass that span’s `operating_unit_id` and the person’s **current** `user_location` ids into `staffVisibleInNonclinicalScope`. No current span at that org → not on the default roster.
- **`includeFormer`:** additionally list **terminated** spans (status `terminated`, `ended_on` set). Visibility for a former row uses **that span’s `operating_unit_id` only** — no location union. Leftover `user_location` must not put a former Waterloo employee on the AudHQ roster. `includeFormer` is not “people who used to be in this unit”; a live AudHQ employee who transferred from Waterloo does not appear on Waterloo even with `includeFormer`.
- **Cost-center helper:** the employment row at `capability.subjectOrgId` (the grant’s employing org). Prefer the **current** (active/on_leave) span; if none, the most recent terminated span at that org — termination must not move payroll to whoever still has a leftover `user_location`. Null cost center is practice-wide only: covering a Unit B site does not make unattributed payroll visible to Unit B. SSN already requires an active employment at the grant org; use that span’s unit.

Pin the transfer: Waterloo → AudHQ at the same practice → Waterloo `GET /api/staff` omits them; AudHQ includes them; Waterloo `includeFormer=true` still omits them (not terminated). Terminate at Waterloo → default omits; `includeFormer=true` includes for Waterloo, not AudHQ.

Consistent with equipment and locations, a staff member with **neither** a direct unit nor an in-scope location is hidden from unit-scoped roster viewers and surfaces only to practice-wide ones, where they appear in a "needs unit assignment" filter. That roster rule does not grant them payroll visibility to anyone subset-scoped.

### Network-employed (corporate) staff

`staff_employment.org_id` may name a **network** org, not just a practice — a regional manager or corporate HR person employed by the MSO rather than by any single clinic. Operating units are practice-scoped, so for those rows `operating_unit_id` must be null, and `resolveNonclinicalScope` already returns unrestricted for non-practice org types, so **both** unit helpers are a no-op there (`unrestricted → true`). Enforce this as a write-time rule: `operating_unit_id` may be set only when `org_id` is a practice, and the referenced unit must belong to that same practice.

This case is why the grant rule above is phrased as non-cascading rather than practice-only. An earlier draft required `subject_org_id` to be a practice, which would have made network corporate-staff compensation permanently unreachable — no grant could name their employing org. Covering exactly the named org's own employment rows, with no downward cascade, resolves that without weakening the isolation requirement.

**Nav: do not copy the empty-portfolio gate — and note it lives in two places.** The `operationalScopeOrgCount === 0` rule (a Network with no portfolio practices — documented in [iwms-operations-and-portfolio-scoping.md](docs/iwms-operations-and-portfolio-scoping.md) §4) is correct for facilities, equipment, locations, and directory. It is **wrong for staff**: an “Arrow Corporate” network with no practices still employs people, and `staff_employment.org_id` may name that network.

An earlier draft put this gate entirely in `buildFeatureNavGroups.ts`. It is actually enforced on **both** sides of `/api/me/feature-access`, and staff needs a change in each or the nav will still be empty:

- **Server** — [resolveEffectiveFeatures.ts](apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts) sets `visible = false` with `reason = 'no-operational-scope'` when `operationalScopeOrgCount === 0`, and it names `operational.facilities.manage` and `operational.equipment.manage` explicitly. Leave that condition alone: because it is an allow-list of two keys rather than a category rule, `operational.staff.manage` is already excluded and stays `visible: true` when granted. Add a test pinning that, so a later refactor to "any operational key" does not silently take staff with it.
- **Web** — [buildOperationalGroups](apps/web/src/shells/buildFeatureNavGroups.ts) early-returns `[]` unless facilities **or** equipment is nav-visible, so a staff-only corporate network gets no Operational block at all even with the server saying the key is visible. This is the function that actually has to change: it must also proceed when `operational.staff.manage` is visible.

Explicit rule in `buildOperationalGroups` (and nothing may add `operational.staff.manage` to the server-side facilities/equipment `scopeCount === 0` hide):

| Condition | Staff nav | Facilities / equipment / directory |
| --- | --- | --- |
| `nonclinicalScopeKind === 'none'` | Hidden (business family, unchanged) | Hidden |
| Network, `operationalScopeOrgCount === 0`, staff feature on | **Show** Operational with **only** Staff (corporate roster at the network) | Hidden (existing gate) |
| Practice or network with practices (`count >= 1`), staff on | Staff as its own Operational group alongside the rest | Unchanged |

Do not leave Staff as the sole leftover item by relaxing the early return without also keeping the facilities/equipment groups hidden — those still depend on their own visibility flags. Tests in `buildFeatureNavGroups.test.ts`: empty-portfolio network + staff → Staff present, locations/equipment absent; `count === 0` without staff → still no Operational groups; `none` scope → staff hidden. Plus the server-side pin in `resolveEffectiveFeatures`: `operational.staff.manage` stays `visible: true` at `operationalScopeOrgCount === 0` while the other two go `no-operational-scope`.

### `user_location` is not an access boundary

This rule is easy to misread, and misreading it would open a privilege-escalation path, so state it explicitly in code comments and in the docs workstream.

`user_location` is documented platform-wide as **not** an authorization mechanism ([identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md)), and that stays true here. In the **roster** helper, location assignment appears only on the **subject** side of the decision: it is an attribute of the staff record being looked at, mapping that record into operating units, exactly as `location.operating_unit_id` maps a location or as linked locations map a piece of equipment. It never appears on the **principal** side, and it never appears in `staffCostCenterInNonclinicalScope` at all. A viewer's own `user_location` rows grant them nothing, and `resolveNonclinicalScope` correctly derives its `locationIds` from granted operating units rather than from any location assigned to the viewer.

The practical consequence to keep straight: assigning a staff member to a location can make that person visible **on the roster** to a manager **who already holds a grant on that location's unit**. That is the intended behavior for “who works here” and is not an escalation — it changes which unit the *roster record* belongs to, not who has payroll access. What must never happen is the inverse: assigning a *viewer* to a location must never widen what that viewer can see. Any future code that reads the caller's `user_location` rows to decide visibility is a bug, and the module-boundary tests should assert that the staff read path derives scope only from `principal.nonclinicalScope`.

The location union must also never be reused for sensitive reads. Covering a Unit B site is roster visibility, not cost-center membership. Compensation, SSN, and classified HR documents call `staffCostCenterInNonclinicalScope` and ignore `user_location`.

The matching write-side holes:

- A subset-power admin who can see a person only because `subjectIsVisibleToCaller` treats `none` as visible must **not** be able to `PATCH locationIds` with in-scope sites and pull a Unit B employee onto the Waterloo roster. Location writes for subset callers require the subject to already pass `staffVisibleInNonclinicalScope`, and they merge in-scope sites rather than replacing the join table. See Users vs Staff below.
- **Create/attach is the same hole, earlier.** `POST /api/staff` (mint and `existingUserSlug` attach) must not accept out-of-unit `locationIds`. Reuse `validateLocationIdsBelongToOrg(..., inScopeLocationIds(principal.nonclinicalScope))`. An in-scope cost center plus a Unit B location would mint someone the Unit B manager suddenly sees on the roster.
- A subset-power admin who can see a person **only because they cover an in-scope site** must **not** be able to `PATCH operating_unit_id` onto their own unit and then pass the cost-center predicate. Subset writes of `operating_unit_id` require **both** the current value and the new value to already be in scope; cannot set null; 404 if the current unit is out of scope even when the person is roster-visible.

### Enforcement checklist for every staff surface

- Call `assertNonclinicalAccess` on all staff routes; it returns 403 `/problems/operating-unit-scope-required` when the grant is `none`.
- Filter **roster** list reads with `staffVisibleInNonclinicalScope` on the **current** span (active/on_leave only), following the equipment post-filter pattern in [equipmentController.ts](apps/api/src/controllers/equipmentController.ts). Do not union historical spans’ units. `includeFormer` uses the terminated span’s `operating_unit_id` only.
- Filter **sensitive** reads and writes (compensation, SSN, classified documents) with `staffCostCenterInNonclinicalScope`. Do not pass the roster helper into those repositories.
- On create by a unit-scoped user, require an `operating_unit_id` within their grant, mirroring the location-create rule in [locationController.ts](apps/api/src/controllers/locationController.ts); reject out-of-scope units with 404.
- On create **and attach**, location assignment must reuse [`validateLocationIdsBelongToOrg`](apps/api/src/controllers/userController.ts) with `inScopeLocationIds(principal.nonclinicalScope)` (extract the helper so staff and Users share it). Requiring an in-scope `operating_unit_id` is not enough: attaching a Unit B site would put the person on the Unit B roster via the location union and widen visibility for sibling managers. Out-of-scope location ids → 404, same as Users create. Practice-wide callers still require the locations to belong to the employing org.
- Subset `PATCH operating_unit_id`: current and new values must both be in scope; cannot set null; 404 if the current unit is out of scope (roster-visible via location is not enough).
- **OU deactivate:** [operatingUnitController.remove](apps/api/src/controllers/operatingUnitController.ts) already nulls `code`, nulls `location.operating_unit_id` for leaf units only, unbinds `vcp_plan_unit`, drops unit grants via [`deleteGrantsForOperatingUnit`](apps/api/src/services/authz/nonclinicalGrantService.ts), and deletes group memberships on both sides, **in one transaction**. Add one more clear, outside the `if (!isGroup)` branch: `staff_employment.operating_unit_id = null` where it named that unit. The FK is `RESTRICT`, which does nothing on **soft**-deactivate (`deactivated_at`); leaving the FK pointing at a dead unit is a stale cost center. After the clear, those people are **needs assignment** (null unit, same attention signal as unattributed locations) and disappear from unit-scoped views: cost-center helper requires a unit in scope; roster location union loses those sites because the locations themselves left the unit in the same transaction; managers who only had that unit lose their grant. Audit `clearedStaffEmploymentCount` next to `clearedLocationCount`. Do not terminate employment.
- Gate roster **bulk import**, `GET /api/staff/ehr-candidates`, and `POST /api/staff/from-ehr-user` behind `assertUnrestrictedNonclinical`, matching equipment import. Do **not** add a unit predicate to `cdr_ehr_user`.
- Give the new staff feature keys a `navSection` in the operational category so `productFamilyForFeature` derives `business` and [buildFeatureNavGroups.ts](apps/web/src/shells/buildFeatureNavGroups.ts) hides staff nav when `nonclinicalScopeKind === 'none'`. Do not add a `productFamily` field — it is derived from the nav section on purpose. **Do not** hide staff when `operationalScopeOrgCount === 0`; that gate names facilities and equipment explicitly server-side, and `buildOperationalGroups` needs a matching change so a staff-only corporate network still gets the Operational block. See the nav rule under network-employed staff.
- Document host switch is not “add code 6.” Third `hostFeatureKey` arm (`operational.staff.manage`, never facilities fall-through), third `allowedDocumentHostTypeCodes` `if`, explicit `case 'staff'` in `resolveHost` / `resolveHostById` (`hostId` = `user.id`, `orgId` = employing org), and a `staff` case in `hostVisibleInNonclinicalScope` that takes `document.orgId` (location union on **that org’s** current span). Unknown types stay false. Classified types additionally apply `staffCostCenterInNonclinicalScope`. Do not add staff to `externalCredentialController` or `FACILITIES_DOCUMENT_HOST_KEYS`.
- Compose Users-admin visibility as below so `GET /api/users` is not a second, unfiltered staff roster. Point `AssigneeSelect` at `/api/staff` and drop `useCdrEhrUsersList` from that picker. Subset `PATCH locationIds` merges in-scope sites only and 404s unless the subject is already staff-visible. Subset UserList must not merge `GET /api/cdr/ehr-users`.

## Provisioning status: the "never invited" case

Add a fourth code to [userProvisioningStatuses.ts](packages/types/src/userProvisioningStatuses.ts):

```ts
{ code: 4, key: 'record_only', name: 'Staff record only',
  description: 'Manually created staff record. No platform access and no invitation sent.' }
```

`user.email` is nullable and globally unique, and `first_name` / `last_name` are NOT NULL, so a `record_only` row needs only a name. **Work email without platform access is required.** HR stores `user.email` on `record_only` for attach/dedup and as a contact; that is not an invite. Contact-only addresses that are not the login identifier go on `staff_profile.personal_email`.

Today there is no separate invite bit. [PATCH /api/users/:slug](apps/api/src/controllers/userController.ts) flips `ehr_imported` → `invited` on email add alone. [onAuthSuccess](apps/api/src/services/auth/onAuthSuccess.ts) finds by email and, if `cognito_sub` is null, links the sub and sets `provisioning_status = active` for **any** non-active status. Reusing Users PATCH for `record_only` therefore either auto-invites when HR stores a work email, or leaves `record_only`+email in a state SSO will activate. Neither is acceptable.

**Transitions (only these):**

| From | To | How |
| --- | --- | --- |
| (mint) | `record_only` | `POST /api/staff` create |
| `record_only` | `record_only` | Add/change `user.email` via staff or Users PATCH — **status unchanged** |
| `record_only` | `invited` | **Only** `POST /api/staff/:userSlug/invite` |
| `ehr_imported` | `invited` | Users PATCH email add (unchanged) |
| `invited` | `active` | First Cognito bind in `onAuthSuccess` |

Do **not** treat Users PATCH as an invite shortcut for `record_only`, including for practice-wide admins. Invite is person-level (`provisioning_status` lives on `user`, not membership): once invited they can log in; org memberships stay fail-closed `none` until granted.

### Invite endpoint

`POST /api/staff/:userSlug/invite` is not a thin delegate — there is no separate invite mailer today. Platform “invite” means the status that allows SSO bind.

- Subject must pass `staffVisibleInNonclinicalScope` (404 otherwise). Subset callers can invite in-unit `record_only` people they cannot see on `/api/users`.
- Require `user.email` already set (422 if missing). Optional body email is allowed only when current email is null, then the same `assertEmailMatchesOrgAuthDomain` as Users.
- Current status must be `record_only` (422 otherwise — do not use this to re-invite `invited`/`active`, and do not steal the `ehr_imported` email-add path).
- Flip to `invited`. Do not create Cognito users or send mail. Next successful SSO bind sets `active` as today.
- Audit `STAFF_USER_INVITED` (or reuse the existing user-invite audit if one exists) with subject slug, no tokens.

`PATCH /api/staff/:userSlug` may set `user.email` and must **not** change `provisioning_status`. `PATCH /api/users/:slug` keeps the `ehr_imported` → `invited` flip and must **not** add `record_only` to that branch.

### `onAuthSuccess` must refuse `record_only`

The dangerous path is the **bind**, not JIT create. JIT create only runs when `findOne({ email })` misses. A `record_only` row with work email **hits**, then today’s code links `cognito_sub` and forces `active`.

After the deactivated / sub-conflict checks, if `provisioning_status` is `record_only`: do not write `cognito_sub`, do not change status, emit `LOGIN_FAILURE` with `reason: 'record_only_not_invited'`, throw `UserNotProvisionedError` (or a dedicated error mapped to the same client failure). Do not mint a second user. After invite (`invited`), the existing bind path may set `active`.

JIT create of a *new* row (no matching email) is unchanged.

### Users list

`GET /api/users` and [UserList.tsx](apps/web/src/components/users/UserList.tsx) need a `record_only` badge and filter **for practice-wide (`any`) callers** so HR-only records aren't mistaken for pending invites. Subset-power Users lists do not include `record_only` (those people are invited from the staff page).

Tests (vocab + `onAuthSuccess` unit + staff/users API):

- `record_only` + work email + SSO: failure, `cognito_sub` still null, status still `record_only`.
- Same row after `POST .../invite`: SSO binds, status `active`.
- `PATCH /api/users` email add on `record_only`: stays `record_only`.
- `PATCH /api/staff` email add on `record_only`: stays `record_only`.
- `POST .../invite` with no email: 422; already `invited`/`active`: 422.
- `ehr_imported` email add via Users PATCH still becomes `invited` (regression).

### Creating a staff record must confer nothing

The create-or-attach endpoint writes a `user` (on mint only), a `user_org_membership`, and a `staff_employment` row in one transaction, which means an HR action is now minting membership rows. Pin the membership fields explicitly rather than inheriting whatever a helper defaults to: `is_admin` false, `is_provider` from the staff class only, and **`nonclinical_scope = none` (0)**, matching the fail-closed default. Creating a thousand-person roster must not create a thousand principals with business-data access. Attach uses the same pins on any **new** membership; it must not copy grants from the other practice. Add a test asserting a freshly created **or attached** staff record at the target org resolves to `{kind:'none'}`.

That fail-closed default is also why Users-admin visibility must change in this workstream. Today [subjectIsVisibleToCaller](apps/api/src/services/authz/nonclinicalGrantService.ts) treats every `none` membership as visible to a unit-scoped admin so they can grant Waterloo to people who have “no access yet.” After staff create, `none` means almost the entire workforce. Leaving that helper unchanged would dump the HR roster into `GET /api/users`, into equipment `AssigneeSelect` (which calls `useUsersList`), and into `PATCH /api/users/:slug` `locationIds` — which uses [replaceUserLocations](apps/api/src/controllers/userController.ts) to delete **all** join rows, so a Waterloo admin can strip Unit B sites and pull the person onto the Waterloo staff roster via the location union.

Do **not** flip `none` to always-hidden in `subjectIsVisibleToCaller`. That helper stays grant-admin only (intersecting `units`, plus `practice` as read-only, plus `none` as “pending IWMS grant”). Compose a Users-admin predicate instead.

### This human already exists (attach, don't mint)

`user.email` is globally unique and a staff member *is* a `user` row, so `POST /api/staff` cannot always mint. Second-practice hire or dual employment with the same work email would 409; without email, two `record_only` rows would be the dedup problem this design was meant to avoid.

[ensurePlatformUserForEhrUser](apps/api/src/services/cdr/ensurePlatformUserForEhrUser.ts) only email-matches **inside one org**. `POST /api/users/:slug/memberships` cannot bootstrap this either: it loads the user from the current org (`loadUserInEffectiveOrg`), so a person who only exists at practice A is invisible at B. Do not reuse that route — it is access-admin adding a hat and can set grants.

**Create is find-then-mint, never silent merge.** One `POST /api/staff` body (name, employment, optional email / NPI / locations / `existingUserSlug`):

1. `existingUserSlug` present → attach to that user (must pass the lookup rules below).
2. Else email present → look up `user.email` globally, then **scope** the hit (`findUserByEmailInOpsScope`).
3. Else NPI present → look up `staff_profile.npi_number` (unique where not null). Confirm-only; never auto-attach.
4. Else mint a new `record_only` user + membership + employment. Email on the body is stored and does **not** flip status to `invited`.

First submit never merges. In-scope email/NPI hits return **409** `/problems/staff-person-exists` with slug, display name, and employing org names **in the caller’s ops scope**. The form retries with `existingUserSlug`. Name is never an automatic match; the create UI searches `GET /api/staff?q=` and lets the user pick.

**Usable match.** The existing person’s home org, an active membership org, or an active employment org must be in `resolveOpsScopeOrgIds(caller)`. Network HR covering A and B can attach A’s person onto B. Practice B cannot bind onto someone who only exists outside the portfolio (operators, another network). Out of scope: same generic **409 duplicate email** as `POST /api/users` — no slug, no name.

**What attach writes** (one transaction, same fail-closed pins as mint):

- `user_org_membership` at the target org if missing.
- `staff_employment` span. Active span already at that org → 422, not a second job. Same transaction + `SELECT … FOR UPDATE` on the `user` row as mint (one-current-span race).
- `user_location` only after `validateLocationIdsBelongToOrg(..., inScopeLocationIds(principal.nonclinicalScope))`. “In-scope” is the caller’s unit locations, not every location at the org.
- **Do not** change `user.org_id`, email, Cognito, or `provisioning_status`. Home org stays A; `active` stays `active`.
- **Do not** overwrite an existing `staff_profile`; fill blanks only (NPI). Licenses/credentials already hang off `user_id`.

**`cdr_ehr_user` harvest is independent of attach.** Clinical rows (preferred provider, visits, and so on) key off the per-org vendor staff record, not the platform `user`. Harvest already upserts `cdr_ehr_user` from Suno `/v1/staff/` **before** patients. Attach never skips, deletes, or reuses another practice’s EHR staff row.

| Layer | What happens at practice B |
| --- | --- |
| Harvest | Always upsert `cdr_ehr_user` for B’s Suno staff id. Unchanged if Jane already has a login at A. Not unit-scoped — every vendor staff row is harvested so visits and preferred-provider FKs resolve. |
| Clinical data | Keeps pointing at **B’s** `cdr_ehr_user`. Operating-unit filters do **not** apply: a Unit B patient’s provider who is cost-centered in Unit A still links. Charts do not wait on HR promotion or unit assignment. |
| Attach / `from-ehr-user` | Practice-wide only. Find Jane’s existing `user` (ops-scoped email). Add B membership + employment. Set **B membership** `cdr_ehr_user_id` → **B’s** harvested row. Leave A’s membership pointing at A’s row. |
| HR candidate list | Practice-wide only (`assertUnrestrictedNonclinical`). `cdr_ehr_user` has no unit, so there is no honest unit predicate; listing it for a Waterloo manager is the same dump as Users. |
| Do not | Mint a second `user`, move `user.org_id`, copy A’s `cdr_ehr_user_id` onto B, drop B’s EHR staff row, skip harvest for out-of-unit staff, or invent `operating_unit_id` on `cdr_ehr_user`. |

`from-ehr-user` never creates `cdr_ehr_user`. Gate it (and `GET /api/staff/ehr-candidates`) with `assertUnrestrictedNonclinical` — unit managers mint in-unit staff via `POST /api/staff`; they do not browse or promote the vendor roster. Org-local link first; on miss, the same ops-scoped email lookup; on hit, attach as above. 409 outside the portfolio still **leaves B’s harvested row in place** — charts work; there is just no login/HR link until a practice-wide admin or operator resolves it. Extract `findUserByEmailInOpsScope` so Users `POST /api/users/from-ehr-user` (equipment assignee) does not keep the same unique-email 409. That Users route is the same promotion write: subset callers 403, matching the staff route.

**Name-only residual.** Two `record_only` rows with no email and no NPI cannot be proven to be one person. Mitigation is the in-scope roster picker, not a merge job.

Tests (same `ouAccessSubdivision` suite plus staff create):

- Same email, practices A and B in one network: one `user`, two employments, B membership `{kind:'none'}`.
- Same email outside the portfolio: 409, no slug, no new membership; B’s `cdr_ehr_user` still present.
- NPI in scope: 409 with candidate; retry with `existingUserSlug` succeeds.
- Active employment already at B: 422.
- Attach does not change `user.org_id` or `nonclinical_scope`.
- `from-ehr-user` at B finds A’s user by email: one `user`, two memberships, two different `cdr_ehr_user_id`s; B patients’ preferred provider still resolves to B’s EHR user.
- Name-only create twice: two users.

### Users vs Staff: predicates and surfaces

Users and Staff share `user` rows but not the same question.

| Surface | Question | Predicate |
| --- | --- | --- |
| `/api/users` | Who may I administer **platform access** for? | `userAdminVisibleToCaller` (grant visibility, with `none` narrowed) |
| `/api/staff` | Who **works** in my units? | `staffVisibleInNonclinicalScope` |
| Compensation / SSN / classified HR docs | Whose **cost center** is in my units? | `staffCostCenterInNonclinicalScope` |
| Equipment `AssigneeSelect` | Who can I assign a laptop to? | `/api/staff`, not `/api/users` or `/api/cdr/ehr-users` |
| EHR candidate worklist / `from-ehr-user` | Who in the vendor roster has no HR row? | Practice-wide only (`assertUnrestrictedNonclinical`). No unit predicate. |

Keep `subjectIsVisibleToCaller` about grants. New `userAdminVisibleToCaller(caller, grant, employmentOperatingUnitId, assignedLocationIds, provisioningStatus, hasStaffEmployment)` is what `userController` list/get/patch use.

**For a subset-power (unit) caller, a person is on `/api/users` when:**

1. Their grant is `units` and intersects the caller’s units, or `practice` (still read-only for grant fields), **or**
2. Their grant is `none` **and** they already pass `staffVisibleInNonclinicalScope` (they work in the caller’s units), **or**
3. Their grant is `none`, they have **no** `staff_employment` row, and they have no locations **or** only in-scope locations (pending invite, not on the HR roster).

Everyone else, including Unit B staff with `none`, is 404. Practice-wide (`any`) callers still see the full directory, including `record_only` with the badge.

**`record_only`:** excluded from `/api/users` for subset callers even if they work in-unit. Invite is `POST /api/staff/:userSlug/invite`. Showing in-unit `record_only` on Users would duplicate the roster.

**AssigneeSelect.** Point [AssigneeSelect.tsx](apps/web/src/components/operational/AssigneeSelect.tsx) at `GET /api/staff` so it uses `staffVisibleInNonclinicalScope`. Drop `useCdrEhrUsersList` from that picker — today it loads `GET /api/cdr/ehr-users` with no unit filter, which is the same dump. A Waterloo manager can assign a laptop to a `record_only` person in Waterloo and cannot see Unit B or EHR-only harvest rows. Label `record_only` so it is not mistaken for a login. Preferred provider on a chart is `cdr_ehr_user` on the visit/patient, not this picker. Network `org_user` keeps `operational.equipment.manage` and does **not** get `operational.staff.manage`; the picker staying empty for that role is intentional (same as today’s `/api/users` 403). Do not turn Staff on for `org_user` to populate it. On a practice the case does not arise: practice roles are `practice_manager` / `practice_provider` / `practice_pcc`, and `practice_manager` holds both keys.

**`PATCH /api/users/:slug` locations.** Location assignment is a staff attribute: it changes who appears on the roster. For subset callers:

- Allow `locationIds` only if the subject already passes `staffVisibleInNonclinicalScope`. If you cannot see them on `/api/staff`, 404 here too.
- **Merge in-scope sites only.** Do not call `replaceUserLocations` as written. Out-of-scope assignments stay. Out-of-scope ids in the payload stay 404.
- A `practice`-grant subject stays visible on Users for grant viewing, but subset callers cannot rewrite their locations (remaining pull-in path).

Grant fields (`nonclinicalScope`, `operatingUnitSlugs`) stay on the current grant helper.

**Users create.** Subset create already cannot pick out-of-scope locations. Also require **at least one** in-scope location **or** an in-scope `units` grant (422 otherwise), so a `none` + no-locations invite does not vanish from the creator’s list under rule 3.

Extend [ouAccessSubdivision.api.integration.test.ts](apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts) — but read it first. That file is currently **one** `it` block ("isolates Waterloo from AudHQ on IWMS and blocks grant escalation") that walks a long sequence of assertions, and it is gated on `QUIVER_INTEGRATION_DB=1`, so it does not run in the default PR test pass.

Two consequences for everything this plan adds to that suite:

- **Add focused `it` blocks that share the existing fixture; do not grow the single test.** A twenty-assertion block fails on the first mismatch and hides the rest, and a case appended to a passing giant test is exactly the "cannot fail" pattern R10.4 excludes from coverage. One `it` per rule, named for the rule.
- **Do not treat these as the coverage story.** Because the suite is opt-in, the unit-level rules — both scope helpers, `sensitiveGrantPremise`, `resolveSensitiveDataAccess`, `userAdminVisibleToCaller` — need direct tests that run unguarded in CI (R9.3/R10.3). The integration cases prove the wiring; the unit cases are what actually gate the merge.

Cases to add:

- Waterloo admin: 200 for Waterloo staff with `none`, 404 for Unit B staff with `none`, 200 read-only for a `practice` grant user.
- Staff create of a Unit B `record_only` person does not appear on Waterloo `GET /api/users`.
- Waterloo `PATCH locationIds` on a Unit B employee → 404; their `user_location` rows unchanged.
- Dual-unit person: Waterloo PATCH adds/removes only Waterloo sites; AudHQ sites remain.
- Dual-employed person: setting `is_primary` at practice A does not clear practice B’s primary; two primaries exist, one per `location.org_id`.
- Waterloo → AudHQ transfer (terminate Waterloo span, open AudHQ span): Waterloo `GET /api/staff` omits them; AudHQ includes them; Waterloo `includeFormer=true` still omits them.
- Terminate at Waterloo: default roster omits; `includeFormer=true` includes for Waterloo only (ended span’s unit), not via leftover AudHQ `user_location`.
- One-current-span: second active/on_leave span at the same org → 422; rehire after terminate → new span. No `deactivated_at` on `staff_employment`. Concurrent double-create does not produce two current spans (transaction + user-row lock).
- Waterloo invite with no locations and grant `none` → 422.
- Waterloo `PATCH operating_unit_id` on a Unit B cost-center employee who covers a Waterloo site → 404; unit unchanged.
- Waterloo create with in-scope unit **and** a Unit B `locationId` → 404; no `user_location` row for that site; Unit B roster unchanged.
- Deactivate Waterloo unit: `staff_employment.operating_unit_id` nulled in the same transaction as locations; those people are needs-assignment for practice-wide; remaining Waterloo-only manager 404s them; grants for that unit already gone.
- Waterloo `GET /api/staff/ehr-candidates` → 403; practice-wide → 200. Waterloo `POST from-ehr-user` → 403; harvested row and patient preferred-provider FK unchanged.

## Data model

**`staff_employment`** — org-scoped job record; multiple spans per `(user_id, org_id)` allow rehire. One **current** span per pair (`employment_status` ∈ {`active`, `on_leave`}). MySQL has no partial unique index, so a service-layer “count current spans, then insert” **races**: two concurrent creates both see zero rows. **Required:** wrap create / un-terminate / rehire in a transaction and serialize on the person — `SELECT … FOR UPDATE` the `user` row (it exists before the span on mint and attach), then count current spans, then insert. Map a second current span to 422, not a raw duplicate-key. Related membership and in-scope location writes stay in that same transaction. **Optional belt:** a STORED generated column that is `CONCAT(user_id, ':', org_id)` when status is current and `NULL` when terminated, with a unique index (MySQL unique indexes allow multiple NULLs). Duplicate key still maps to the same 422. The generated column does not replace the transaction: membership + span + locations must commit together, and the lock gives a clean 422 instead of depending on the insert failing.

`org_id` is normally a practice but may be a network for corporate staff, in which case `operating_unit_id` must be null.

Columns: `org_id`, `user_id`, `operating_unit_id` (nullable FK → `operating_unit`, RESTRICT — cost-center attribution and access dimension), `staff_class` (clinical / non_clinical), `job_title`, `employment_type`, `employment_status` (active / on_leave / terminated), `hired_on`, `ended_on`, `termination_reason`, `work_phone` + `work_phone_ext` (work number — `user` has no phone), `manager_user_id` (nullable self-ref, reporting line), `location_schedule_notes` (free text, mirrors the prototype's `locationSchedule`), `notes`, slug, timestamps. **No `deactivated_at`.**

**Employment lifecycle (one, not three).** Do not copy the IWMS `deactivated_at` convention onto spans. Former vs current is `employment_status` + `ended_on` only. `user.deactivated_at` stays the platform-access lifecycle and is never consulted by `includeFormer` or one-current-span.

- `active` / `on_leave`: `ended_on` MUST be null. Both occupy the one-current-span slot (cannot open a second current span at that org while on leave).
- `terminated`: `ended_on` REQUIRED; `termination_reason` optional. Rehire is a **new** span, not clearing `deactivated_at` on the old one.
- Service 422 if a current span already exists at that `(user_id, org_id)` when creating or un-terminating another — **inside the transaction + user-row lock** above, not a check-then-insert outside it.
- Default roster = current spans. `includeFormer=true` adds terminated spans. A row that is both “terminated” and “soft-deleted” must not exist — that is why `deactivated_at` is absent.

**OU deactivate must clear staff cost centers.** [operatingUnitController.remove](apps/api/src/controllers/operatingUnitController.ts) already does all of the following in one transaction: sets `deactivated_at`, nulls `code`, [`deleteGrantsForOperatingUnit`](apps/api/src/services/authz/nonclinicalGrantService.ts), `deleteGroupMembershipsForGroupUnit` and `deleteGroupMembershipsForLeafUnit`, nulls `location.operating_unit_id` **only when the unit is a leaf** (`if (!isGroup)` — a group never owns locations through that column), and unbinds active `vcp_plan_unit`. Add `UPDATE staff_employment SET operating_unit_id = NULL WHERE operating_unit_id = :id` in **that same transaction**. Soft-deactivate does not delete the `operating_unit` row, so `RESTRICT` never fires — leaving the FK is a stale cost center pointing at a dead unit.

The staff clear is **unconditional**, unlike the location clear: run it for group and leaf units alike. If cost centers end up leaf-only, the group branch simply matches no rows and costs one no-op statement; if they may name a group, the clear is required. Either way it must not be nested inside the existing `if (!isGroup)`.

After the clear (matching locations):

- Those people are **needs assignment** (null `operating_unit_id`), the same attention signal as unattributed locations. Do **not** terminate the span.
- They **disappear from unit-scoped views**: cost-center helper requires a unit in scope; roster location union loses those sites because the locations left the unit in the same transaction.
- Managers who only held that unit lose both the unit and the people (`deleteGrantsForOperatingUnit` already dropped the grants). Practice-wide admins still see them on the needs-assignment view.
- Audit `clearedStaffEmploymentCount` next to `clearedLocationCount` / `clearedPlanUnitCount`.

Extend the existing operating-unit deactivate integration test: staff on that unit become null-unit; a remaining Waterloo-only manager 404s them; practice-wide list shows needs-assignment.

**`staff_profile`** — 1:1 on `user_id`, no `org_id`: `preferred_name`, `personal_email`, `personal_phone`, `npi_number` (unique where not null — the confirm-only attach key), `notes`.

**`staff_credential`** and **`staff_specialty`** — normalized child rows on `user_id`, composite PK with the coded value. Replaces the prototype's `multiselect` arrays.

**`staff_license`** — person-level, many per person (state x type): `user_id`, `license_type` (credential vocab), `state`, `license_number`, `issuing_authority`, `issued_on`, `expires_on`, `status`, `notes`. Reuses the existing [LICENSE_STATUSES](packages/types/src/licenseStatuses.ts) — `active` / `pending_renewal` / `expired` already match the prototype exactly.

**`staff_compensation`** — org-scoped, effective-dated history: `org_id`, `user_id`, `effective_on`, `ended_on`, `base_salary_cents`, `hourly_rate_cents`, `commission_notes`. Money as signed integer cents per convention. Access controlled exclusively by `staff_sensitive_grant`.

**`staff_benefit`** — child of `staff_compensation`, one row per enrolled benefit code. Inherits the same access control as its parent comp row.

**`staff_sensitive_identity`** — 1:1 on `user_id`: `ssn_ciphertext` (varbinary), `ssn_last4`, `date_of_birth`. SSN never returned in list or detail payloads; only via an audited reveal endpoint.

**`staff_sensitive_grant`** — the authorization table. See the access control section below.

**Location assignment** reuses `user_location`. Add one additive column, `is_primary`. The join is `(user_id, location_id)` — **not org-scoped** — so uniqueness cannot be “one primary globally.” **At most one `is_primary = true` per user among locations that share the same `location.org_id`** (one primary site per employing org). Dual-employed: practice A’s primary and practice B’s primary are independent; setting A never clears B. Service-enforced on location writes that know the org context (look up `location.org_id`); do not add a global unique index on `is_primary`. Primary is per employer, not per unit — a Waterloo manager marking a Waterloo site primary will clear an AudHQ-site primary **at the same practice** (required for the invariant) and must **not** touch the other practice’s primary. No new join table.

**Create/attach location ids** use the same validator as Users: extract `validateLocationIdsBelongToOrg` from [userController.ts](apps/api/src/controllers/userController.ts) and pass `inScopeLocationIds(principal.nonclinicalScope)`. Belong-to-org alone is not enough for subset callers — every location at the practice would pass, including Unit B. Out-of-scope ids 404. Empty location list remains allowed when the in-scope `operating_unit_id` is set (cost-center-only employee). `from-ehr-user` is practice-wide, so `allowedLocationIds` is null and belong-to-org is the only check.

### Field cuts from the prototype

- `firstName`, `lastName`, `email` — already on `user`. Do not duplicate. **`phone` is not on `user`.** Work phone is `staff_employment.work_phone` + `work_phone_ext`; personal is `staff_profile.personal_phone`.
- `status` — `staff_employment.employment_status` (+ `ended_on` when terminated). Not `user.deactivated_at`, and not a span-level `deactivated_at`.
- `practice` relationship — implicit in `staff_employment.org_id`.
- Two nouns (`clinicalStaff` / `nonClinicalStaff`) collapse into one table with a `staff_class` discriminator; the roster UI still presents two views. This also rejects the prototype's own doc recommendation to keep them separate, because the field sets differ by only three columns.
- `benefits` as a free multiselect becomes the `staff_benefit` child table tied to a comp record, since benefits are an employment fact with an effective date.
- `salary` + `commissionStructure` move out of the main record into gated `staff_compensation`.

### Additions beyond the prototype

`manager_user_id` reporting line, employment spans with `ended_on` / `termination_reason` (no span `deactivated_at`), effective-dated comp history, per-org `user_location.is_primary`, and SSN / DOB.

## Vocabularies (new in `@quiver/types`)

Coded `BY_CODE` / `BY_KEY` vocabularies with type guards, following [licenseStatuses.ts](packages/types/src/licenseStatuses.ts): `STAFF_CLASSES`, `STAFF_EMPLOYMENT_TYPES` (full_time / part_time / contractor), `STAFF_EMPLOYMENT_STATUSES` (active / on_leave / terminated), `STAFF_TERMINATION_REASONS`, `STAFF_CREDENTIALS` (aud / his / hid / ha_tech / intern / other), `STAFF_SPECIALTIES` (pediatric / tinnitus / cochlear / vestibular / hearing_aids), `BENEFIT_TYPES`. Reuse `LICENSE_STATUSES` and `US_STATES` rather than adding staff variants.

## Feature keys

- `operational.staff.manage` — roster, employment, credentials, licenses, assignments (roster PII: NPI, personal phone, licenses, preferred name). Roster routes use [`requireFeature`](apps/api/src/services/authz/featureGuards.ts), same as `/api/users` and `/api/locations`. There is no operator variant of that guard: `requireFeatureOrOperator` and `requireAnyFeatureOrOperator` were deleted, and operators pass the same gate by holding real Platform-org grants ([ADR-0004](docs/adr/0004-feature-catalog-authorization.md)). If an operator is blocked, the fix is a grant row, not a guard — see the seeding recipe below, which must emit `platform_admin` rows for both keys.
- `operational.staff.sensitive.view` — **nav/UI visibility only, plus a per-org kill switch.** It is never sufficient for data access. Default **off for every role**, so enabling it is always a deliberate per-org grant edit. **Do not mount any route guard for this key.** [`FeatureAccessResolver`](apps/api/src/services/featureAccess/FeatureAccessResolver.ts) resolves against `principal.orgId` — the caller's **home** org, not `effectiveOrgId` — so a route guard structurally cannot ask "is the switch on at the org whose payroll is being read." A network grantee drilling into practice B via `X-Org-Context` would be tested against their own network org. Check it in-handler against the subject org (see below). Roster `requireFeature(operational.staff.manage)` is unchanged.

**Roles are per org type, and practices have no `org_user`.** [`roleKeysForOrgType`](packages/types/src/featureAccessDefaults.ts) gives platform `platform_admin` / `platform_user`, practices (org types 2 and 3) `practice_manager` / `practice_provider` / `practice_pcc`, and **every other org type** (network 1, support_service 5, investor 7) `org_admin` / `org_user`. `investor` and `support_service` are **org types, not roles** — a sentence like "not `org_user`, not investor, not support_service" mixes two axes and cannot be implemented as written. The correct statement is: default ON for the roles `practice_manager` and `org_admin`, with the investor and support_service **org-type** branches leaving it off.

**Do not copy the equipment default matrix.** [`defaultFeatureEnabled`](packages/types/src/featureAccessDefaults.ts) turns `operational.equipment.manage` on for `practice_manager` / `org_admin` / `org_user` generically, and again for support_service `org_admin` + `org_user`. That is correct for "who can assign a laptop." It is wrong for the HR roster: every network `org_user` with a nonclinical grant would see NPI, licenses, and personal contact data. Investors get no facilities/equipment (their branch allows only `financial.dashboard.portfolio` and `vcp.*`). Support service gets a narrow ops subset (facilities/equipment, plus `org-admin.users.manage` for **their own** org's `org_admin`). Adding `staff.manage` next to equipment in either the generic line or the support_service block would turn those exceptions into an HR dump.

**Code shape.** Own branch in `defaultFeatureEnabled`, **before** the facilities/equipment catch-all, and **not** in the investor or support_service branches. Both of those return early, so they keep Staff off for free as long as no exception is added:

```ts
if (feature === 'operational.staff.manage') {
  return role === 'practice_manager' || role === 'org_admin'
}
if (feature === 'operational.staff.sensitive.view') {
  return false
}
```

Do not write `facilities.manage || equipment.manage || staff.manage`. Note the `platform_admin` / `platform_user` early return above these branches makes both keys **false** for operators in this function — that is expected, and it is why the grant backfill below has to write operator rows explicitly.

| Org type and role | Users (`org-admin.users.manage`) | Staff (`operational.staff.manage`) | Equipment / facilities |
| --- | --- | --- | --- |
| aud / ENT `practice_manager` | on | **on** | on |
| aud / ENT `practice_provider` / `practice_pcc` | off | **off** | off |
| network `org_admin` | on | **on** | on |
| network `org_user` | off | **off** | on |
| support_service `org_admin` | on (own org) | **off** | on |
| support_service `org_user` | off | **off** | on |
| investor both roles | off | **off** | off |
| platform `platform_admin` | via grant | **via grant** | via grant |

`operational.staff.sensitive.view` is off for every role on every customer org type.

**Who only sees Users:** `org-admin.users.manage` without `staff.manage` — by default that is support_service `org_admin` (manage logins at the vendor org, not the practice HR roster) and anyone granted Users on a specific org without Staff. Network `org_user` sees **neither** Users nor Staff (they may still see equipment), as do practice `practice_provider` / `practice_pcc`. Investors see neither unless an operator enables it per org (and compensation still needs a grant). Enabling Staff for an investor or support_service org is a deliberate per-org grant edit, not a default.

**Do not widen Staff to fix AssigneeSelect.** Pointing the picker at `GET /api/staff` means a network `org_user` still cannot pick assignees. That is already true today: `/api/users` is behind `org-admin.users.manage`, which `org_user` does not have. Leave the picker empty / erroring for that role. Turning `staff.manage` on for `org_user` to make the laptop picker work is how the coarse matrix comes back. On a practice the question does not even arise — `practice_manager` holds both keys, and the other two practice roles hold neither.

Tests in [productFamily.test.ts](packages/types/src/__tests__/productFamily.test.ts) / feature-default posture: aud `practice_manager` staff on; aud `practice_provider` / `practice_pcc` staff off; network `org_admin` on and `org_user` off; investor both roles off; support_service both roles off (equipment still on). Assert `staff.manage` is not listed beside equipment in the support_service or generic equipment branches.

### Seeding the keys (post-freeze — the old recipe no longer works)

An earlier draft of this plan said to seed from `buildFeatureDefaultRows()`. **That would be a no-op today.** [1745645100070-OrgFeatureGrantFreeze.ts](apps/api/src/migrations/1745645100070-OrgFeatureGrantFreeze.ts) changed the model: it materialized every `(org, role, feature)` cell into `org_feature_grant`, **dropped `org_feature_override` entirely**, and forced `platform_admin` all-on so operators hold real grants instead of a guard bypass. `defaultFeatureEnabled()` and `buildFeatureDefaultRows()` are **not called anywhere in `apps/api` at runtime** — they survive only as migration-authoring snapshot helpers and as the subject of `packages/types` tests.

Three tables, three different jobs. Keep them straight or the key will appear to work locally and be invisible in every existing org:

- **`FEATURE_KEYS`** (code) — the catalog. Defines which keys are legal and therefore how wide the per-org checklist is.
- **`feature_default`** (DB) — the per-**org-type** template, stored sparsely: only `enabled = 1` rows exist, absence means off. Read by [`loadFeatureDefaultEnabledSet`](apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts) when an org is created or when an operator applies the template.
- **`org_feature_grant`** (DB) — the per-**org** checklist and the **only** thing `FeatureAccessResolver` reads at runtime.

So adding these two keys takes four steps, and step 3 is the one that is easy to miss:

1. **Catalog** — add both keys to `FEATURE_KEYS`, add a `FeatureDefinition` for each with a `navSection` in the operational category, and add them to the operational `FEATURE_SETS` entry. Do **not** add a `productFamily` field: [`productFamilyForFeature`](packages/types/src/featureCatalog.ts) derives it from the nav section precisely so the two cannot drift, and the operational category already resolves to `business` — which is what makes staff nav hide when `nonclinicalScopeKind === 'none'`.
2. **TypeScript policy** — the `defaultFeatureEnabled` branch above. This drives the snapshot you author the next step from; it does not affect runtime.
3. **Template migration** — `INSERT IGNORE` the enabled rows into `feature_default` for `(org_type, role_key)` pairs that should default on: `practice_manager` at org types 2 and 3, `org_admin` at org type 1. Nothing for `operational.staff.sensitive.view`, and nothing for the roles that stay off — absence is how "off" is stored. [1745645100071-NetworkClinicalTemplate.ts](apps/api/src/migrations/1745645100071-NetworkClinicalTemplate.ts) is the post-freeze pattern to copy. Do **not** copy [1745645100018-OperationalFeatures.ts](apps/api/src/migrations/1745645100018-OperationalFeatures.ts) — it predates the freeze and its snapshot still has investor equipment on.
4. **Grant backfill migration** — template rows alone change nothing for orgs that already exist, because `replaceOrgFeatureGrants` only runs at org creation and on an explicit apply-template. Insert `(org_id, role_key, feature_key, enabled)` into `org_feature_grant` for every active org, using the same policy as step 3, **plus `enabled = 1` rows for `platform_admin` at the Platform org for both keys**.

Step 4 has no precedent to copy: the freeze migration is the only thing that has ever bulk-inserted into `org_feature_grant`, and the only post-freeze catalog change so far ([1745645100072-RetireAcquisitionsFeatures.ts](apps/api/src/migrations/1745645100072-RetireAcquisitionsFeatures.ts)) only *deletes* rows from both tables. Write it against the freeze's insert loop and its `rolesForOrgType` helper. The alternative — telling operators to hit apply-template per org — is destructive, because that path replaces the whole checklist and discards per-org customizations.

The `platform_admin` rows in step 4 are not optional bookkeeping. `defaultFeatureEnabled` returns false for platform roles, so without them an operator gets a 403 from `requireFeature(operational.staff.manage)` on the roster and the module is unreachable from the operator shell. They are also what makes the operator branch of the sensitive path legitimate under ADR-0004: operators hold a real grant, not a bypass.

**Test the seeding, not just the policy.** A `packages/types` posture test proves the matrix; it cannot prove the rows landed. Add an API-level check that a `practice_manager` at a pre-existing org passes `requireFeature(operational.staff.manage)` after migration, and a denial case that `practice_pcc` at the same org does not (R10.1, R10.5).

## Compensation & sensitive identity access control

The requirement: a user in network N covering practices A and B must never see practice B's compensation without being specifically granted it. A feature key cannot deliver that, because feature resolution is per `(org_id, role_key, feature_key)` against the caller's **home** org — [`FeatureAccessResolver.computeFeature`](apps/api/src/services/featureAccess/FeatureAccessResolver.ts) queries `org_feature_grant` on `principal.orgId`, not `effectiveOrgId`. A network `org_admin` with the key enabled at N would pass the gate once and then read whatever the query returns for every practice they drill into. And the query is the real problem: `resolveOpsScopeOrgIds` returns every practice reachable by downward portfolio/holding BFS, so a normal IWMS-style aggregated read would return all of them in one result set.

This is the same fact that decides where the kill switch lives. Because resolution keys off the home org, **no route guard can express "is `operational.staff.sensitive.view` on at the practice whose payroll is being read."** That question is only answerable in-handler, once the subject org is known. It is not a workaround for a missing guard; it is the only layer that has the subject org.

[ADR-0004](docs/adr/0004-feature-catalog-authorization.md) is the governing decision here, and it closed the old operator hole rather than opening a new one: `requireFeatureOrOperator` / `requireAnyFeatureOrOperator` were deleted, and operators now pass `requireFeature` only by holding real Platform-org grants. There is no feature-axis bypass left to reason around.

Two implicit-access paths remain that a feature key still does not close:
- `CrossOrgAccessResolver.forPlatformAdmin` mints synthetic `accessLevel: 'full'` with `canAccessPhi: true` to any active org, with no traversal.
- Impersonation forces `canAccessPhi = true` as a break-glass, so PHI-style guards are not a defense here either. Impersonation also sets `actingAsUserId`, which makes [`isOperator`](apps/api/src/services/authz/operatorAccess.ts) false — that is the intended cut for compensation. Do not “restore” operator payroll access with `isPlatformHomeAdmin`.

### The grant table

`staff_sensitive_grant`: `grantee_user_id` (FK `user`), `subject_org_id` (FK `org` — the **employing** org whose employment rows this covers), `data_class` (`compensation` | `sensitive_identity`), `access_level` (`view` | `manage`), `issued_by_user_id`, `issued_at`, `note`, `revoked_at`, `revoked_by_user_id`, `last_used_at`, timestamps. Unique on `(grantee_user_id, subject_org_id, data_class)`; re-issuing clears `revoked_at`.

Rules:

- **Exactly one employing org, never a wildcard, never cascading.** A grant names one org and covers **only the employment rows owned by that org**. It never cascades downward: a grant naming a network authorizes that network's own corporate-staff employment rows and nothing at the practices beneath it. A network HR person needing 12 practices still gets 12 rows, each independently revocable. The non-cascade rule is what matters here, not the org type — see the network-employed staff note below.
- **No inheritance, no traversal.** Grant resolution is a single indexed row lookup. It never consults `CrossOrgAccessResolver`, `resolveOpsScope`, org relationships, `manager_user_id`, or feature defaults.
- **No expiry.** Grants persist until explicitly revoked. The admin page is the review surface, and `last_used_at` makes stale grants visible.
- **Operators issue grants; customers never can.** Grant administration routes use `requireOperator`, consistent with `/api/orgs` and the auth-domain routes.
- **Operators can read compensation values** as part of platform administration, so the read path admits `isOperator(p)` as an explicit, documented, audited branch rather than an accidental bypass. That predicate is already false while impersonating (`actingAsUserId != null`). The operator branch must use `isOperator`, never `isPlatformHomeAdmin`. See “Impersonation is not the operator branch” below.
- **Two data classes, granted separately.** Payroll access does not imply SSN access. Classified staff documents inherit these same two classes — there is no third `hr_file` grant. An offer letter requires `compensation`; an I-9 requires `sensitive_identity`; a state license requires neither.
- **Person-level data resolves through any employing org.** Compensation is org-scoped, so a grant on practice A shows A's numbers and nothing of B's. `staff_sensitive_identity` has no `org_id` — one human, one SSN — so a `sensitive_identity` grant on *any* org where that person currently holds an active employment row is sufficient to reveal it. Accept this deliberately rather than pretending otherwise: the alternative is duplicating an immutable government identifier per employer, which is worse. The narrowing that still applies is that the person must be employed by the org named on the grant, so a grant on practice A never reveals the SSN of someone who works only at B. **Staff documents are not person-level.** Every `document` row has `org_id` (the employing org's personnel file). An I-9 PDF is that employer's retention record, so a grant on practice A never opens practice B's file, even if both employ the same person and A's grantee can reveal structured SSN. That is stricter than the SSN rule and is the legally cleaner I-9 story.
- **The feature key is checked too, in-handler, and the two failures are distinguishable.** `operational.staff.sensitive.view` is a per-org kill switch in addition to the grant, so an org can turn the customer surface off wholesale without touching grant rows. **Do not enforce it with `requireFeature`.** That guard resolves the key against the caller's **home** org (`principal.orgId`), which is the wrong org: it would let a network grantee whose own org has the key on read payroll at a practice that turned it off, and would block a practice-home grantee whose org has it off from reading their own practice even when the switch there is on. The switch belongs to the **subject** org, and only the handler knows which org that is.

  In-handler, after the grant/capability is resolved, against the **subject org** (`orgSlug` / `capability.subjectOrgId`):

  1. `isOperator(p)` → pass. Operators always pass the kill switch. Document it: same cut as `source: 'operator'`. The switch is a customer-surface kill, not an operator kill. Do not invent a third bypass (`isPlatformHomeAdmin`, `canAccessPhi`).

     This is a **deliberate, narrow exception** and it needs a row in the [ADR-0004](docs/adr/0004-feature-catalog-authorization.md) accepted-tradeoff register rather than a silent code branch. It is not the feature-axis operator bypass that ADR-0004 removed: operators still hold real `platform_admin` grants and still pass `requireFeature(operational.staff.manage)` on the route like everyone else. What they skip is a **per-org customer setting on a different org** — the subject practice's switch — which is not a statement about the operator's own capabilities at all. Record the tradeoff plainly: an operator can read compensation at a practice that has turned the customer surface off, and every such read is audited as `source: 'operator'`. Revisit trigger: if operators ever need to be excluded from a customer's data by configuration rather than by policy, this branch is the thing that has to go.
  2. Else resolve `operational.staff.sensitive.view` for that subject org (org defaults + overrides). Off → distinct feature-disabled problem type. On → continue to the grant check’s no-grant type.

  A granted customer with the key off is therefore debuggable. Neither variant leaks whether the subject has comp data. While impersonating, `isOperator` is false, so the **target’s** feature matrix at the subject org applies — a kill-switched practice stays off under act-as.

  Classified staff documents use this same in-handler check. Roster and operational staff files stay on `requireFeature(operational.staff.manage)`.
- **Relationship premise is a hard block, and it is an allow-list — not “any path.”** Issuance requires `sensitiveGrantPremise(granteeHomeOrgId, subjectOrgId)`. False means 422, not a warning. Compensation **reads** still must not consult `resolveOpsScope` or walk the graph; this function runs at issuance and in `reconcileSensitiveGrants` only.

  The live relationship contexts are `portfolio` (0), `support_service` (2), `stakeholder` (6), and `holding` (7). `franchise` and `buying_group` were **retired** along with the `franchisor` and `buying_group` org types, so they are no longer paths this function has to exclude — and per the hard line in `AGENTS.md`, do not reintroduce them. Treating "any completed path" as a legitimate business relationship would still let an RCM vendor be granted payroll on a practice they cannot see on the staff roster. Stakeholder-as-view is a product choice; a support-service edge is not.

  **Do not implement branch 1 with `resolveOpsScopeOrgIds`.** An earlier draft did, and it contradicted its own exclusion list: [resolveOpsScope.ts](apps/api/src/services/operational/resolveOpsScope.ts) walks `portfolio` + `holding` **and also `support_service`** — when the effective org is a support_service org it descends to its practice targets directly, and through coverage networks into their portfolios. Reusing it would hand an RCM vendor exactly the premise this rule exists to deny, with the denial text sitting three lines below the call. `sensitiveGrantPremise` therefore needs its **own** reachability walk over `portfolio` + `holding` edges only, and must not call `resolveOpsScopeOrgIds` at all.

  Premise holds when **either**:

  1. `subjectOrgId` is the grantee's home org, or is reachable from it by active `portfolio` / `holding` edges (the dedicated walk above). Practice HR on their own practice, network HR on corporate staff at that network, network HR on a portfolio practice.
  2. **Stakeholder exception:** an active `stakeholder` edge from the grantee's home org to `T`, and either `T === subjectOrgId` or `subjectOrgId` is reachable from `T` by the same portfolio/holding walk (an investor related to a network may be granted the network's corporate staff and its portfolio practices). Forced `access_level: view`.

  `support_service` is **never** walked, in either branch. Adding it later is a product change to this allow-list, not a bugfix. The operator subject-org picker only offers orgs that pass the premise for the chosen grantee.

  Because the shared helper is the trap here, make the exclusion executable rather than documentary: a denial test in which a `support_service` org holds an active edge to practice A and issuance for its user is refused with 422, and a module-boundary assertion that the premise module does not import `resolveOpsScopeOrgIds` (R10.5). Without the first test, swapping the walk back to the shared helper is a green build.

- **Stakeholder paths qualify as view-only.** A PE investor’s user can be granted compensation access as above. Two consequences follow. First, the compensation read path must **not** be gated on `canAccessPhi`, which stakeholder edges force to `false` — compensation is sensitive PII but it is not PHI, and gating on that flag would silently block the investor case. Second, compensation responses must therefore never carry PHI alongside them, since a principal reaching this data may be PHI-blocked elsewhere by design.
- **Stakeholder-path grants are read-only.** When the premise holds **only** via the stakeholder branch (no ops-scope hit), `access_level` is forced to `view`; investors can read compensation and download compensation-classified documents but never write them. They cannot see I-9s unless a `sensitive_identity` grant is issued separately (same premise, same view force). An operator cannot issue `manage` on a stakeholder-only path (422).
- **Grantee must be live.** The resolver also requires the grantee `user` to be active and their **default-org** membership (`user.org_id`) active, so deactivating that membership immediately inerts their grants. The reconcile sweep on membership deactivate then revokes the rows. Hat switch (`session.activeOrgId`) does not inert grants.

### Keeping the relationship premise true over time

A hard block at issuance is necessary but not sufficient: the org graph is mutable, and the case that matters in a rollup is **divestiture**. If network N sells practice A, the `portfolio` edge is deactivated but the grant row survives, and N's HR user keeps reading A's payroll. The issuance check cannot see that coming.

The obvious fix — re-run the path check on every read — is the wrong one. It puts a BFS in the hot path of every compensation read, and more importantly it muddies the model: resolution is supposed to be one indexed row lookup precisely so it is auditable and cannot be widened by graph changes.

Instead, close the hole where it actually opens: **re-check grants whenever the org structure changes, and revoke the orphans.**

- **One reconciliation sweep, not per-site logic.** A single `reconcileSensitiveGrants(dataSource, actor, trigger)` re-evaluates **`sensitiveGrantPremise`** (the same allow-list as issuance) for every active grant and revokes those that no longer hold. Call it from:

  - relationship create / update / deactivate
  - **membership create / deactivate**, including **default-org membership loss** (`user_org_membership` at `user.org_id`)

  **`user.org_id` is not a mutation path.** Nothing in the API assigns it after create ([userController](apps/api/src/controllers/userController.ts) / memberships only sync `isAdmin` / `isProvider` when the hat *is* the default org). Hat switching is `session.activeOrgId` ([resolveHomeOrgForUser](apps/api/src/services/users/UserOrgMembershipService.ts)) and does **not** change grants — do not hook it, and do not invent a `user.org_id` write to hang the sweep on. A leftover `support_service` edge must not keep a grant alive if the portfolio/holding and stakeholder branches fail.

  Premise-false also includes **inactive membership at the grantee’s default org** (`user.org_id`). Losing that membership does not rewrite `user.org_id`, but the live resolver already requires home-org membership; the sweep must revoke those rows (`STAFF_SENSITIVE_GRANT_AUTO_REVOKED`) rather than leave them “valid but inert.”
- **Why a sweep rather than targeted revocation at each mutation site:** graph changes have non-local effects. Deactivating one edge high in the tree can orphan grants several levels below it, and re-parenting a mid-level network can change reachability for many practices at once. Working out "which grants does this specific edit affect" requires the same reachability computation as just re-checking them all, so the targeted version is more code and more likely to miss a cascade. Grants number in the hundreds and relationship mutations are rare operator actions, so the sweep is cheap.
- **Attribution.** Revocations are attributed to the system with a `STAFF_SENSITIVE_GRANT_AUTO_REVOKED` audit event naming the triggering change, so a practice losing access is traceable to the structural edit that caused it.
- **Safety net.** The operator admin page independently flags any grant whose premise no longer holds, so if a future mutation path forgets to call the sweep, the result surfaces as a review item rather than silent standing access. A scheduled job is deferred; on-demand computation is enough at this scale.

This keeps resolution a single indexed row lookup, keeps the hard block at issuance, and removes the stale-access window. Note the sweep can only ever *remove* access, so it can never become a way to widen it.

### Enforcement: capability object, not a boolean

`resolveSensitiveDataAccess(dataSource, principal, subjectOrgId, dataClass)` returns either `null` or a `SensitiveDataAccess` capability object carrying `{ subjectOrgId, dataClass, accessLevel, source: 'grant' | 'operator', nonclinicalScope }`. Every function in the compensation and sensitive-identity repository takes that object as its **first required argument** and derives its `WHERE org_id` from `capability.subjectOrgId` rather than from any caller-supplied value. There is no code path that reads these tables without first constructing the capability for that specific practice, and the type system enforces it.

**Composition with operating units.** The grant authorizes the *data class for a practice*; the grantee's `principal.nonclinicalScope` then narrows *which staff within it* they can see. Both must pass, and the capability carries the resolved scope so the repository applies **`staffCostCenterInNonclinicalScope`** to the subject employment before returning anything — **not** `staffVisibleInNonclinicalScope`. An operating-unit manager holding a compensation grant therefore sees payroll only for staff whose `employment.operating_unit_id` is in their units. A Unit A cost-center employee who covers a Unit B site stays on Unit B’s roster and stays off Unit B’s payroll.

This composition is safe against the invariant above for two reasons: `nonclinicalScope` is already resolved onto the principal by middleware, so it adds no query to the read path, and it can only ever *narrow*. It is never an alternative source of authorization — with no grant row there is no capability to narrow in the first place. Locations never participate in this narrowing.

Two consequences to document rather than fix, because both follow deliberately from existing platform behavior:

- A **cross-org network grantee** drilling in via `X-Org-Context` has `nonclinicalScope` forced to unrestricted, so they see the whole practice's compensation. That is correct: their grant is on the practice, and the unit dimension is a within-home-practice control.
- **Platform operators** not impersonating are likewise unrestricted, consistent with the decision that operators can read compensation.

### Impersonation is not the operator branch

[`isOperator`](apps/api/src/services/authz/operatorAccess.ts) requires `actingAsUserId == null`. [Impersonation middleware](apps/api/src/middleware/impersonation.ts) rebuilds `req.principal` onto the target and sets `actingAsUserId`, so `isOperator` is already false for the rest of the request. That is how every other operator-only surface (orgs, auth domains, grant administration via `requireOperator`) already behaves: act-as is the *target's* session.

`resolveSensitiveDataAccess` must follow the same cut:

- Operator branch: `if (isOperator(p))` → `{ source: 'operator', ... }`. Never `isPlatformHomeAdmin` (that stays true while impersonating so the operator can `DELETE /api/me/impersonate`). Never `homeOrgType === platform`. Never `canAccessPhi` (impersonation forces it true as PHI break-glass — a different product decision, and the plan already forbids gating compensation on that flag).
- Otherwise: look up `staff_sensitive_grant` for `p.userId` (the target while impersonating). No row → `null`. A break-glass act-as of a front-desk user with no payroll grant must 404, not silently become full practice payroll.
- Capability `source` while impersonating is `'grant'` when the target has a row, never `'operator'`.
- Audit already records `actingAsUserId` from the principal; `STAFF_COMPENSATION_VIEWED` / `STAFF_SSN_REVEALED` need no extra field.

Tests (resolver unit tests plus one API case): non-impersonating operator, no grant row → 200 and `source: 'operator'`; operator impersonating a user with no grant → 404; operator impersonating a user who holds a grant → 200 and `source: 'grant'`. Assert the resolver file does not import `isPlatformHomeAdmin`.

Supporting constraints:

- **Never aggregate.** Comp reads are always single-subject and require an explicit `orgSlug` query parameter. No comp field appears in any list response, portfolio rollup, dashboard, or export in v1.
- **Separate DTOs.** `StaffResponse` has no compensation fields at all, so a frontend or serializer bug cannot leak them. `StaffCompensationResponse` is a distinct type returned only by the comp endpoints.
- **Module boundary test.** Assert that only the compensation service imports the `StaffCompensation` / `StaffSensitiveIdentity` entities, so no controller can accidentally join them, and assert that `resolveOpsScopeOrgIds` is never referenced in those files.
- **Excluded from bulk import.** The `staff-import` template has no salary or SSN columns and no classified document types; paste import must not become a side door.
- **Integration tests for the exact scenario named in the requirement:** a network user with a grant on practice A gets 200 for A and 404-not-403 for practice B (404 avoids confirming that B has comp data at all), and a grant revoked mid-session takes effect on the next request with no caching.
- **Issuance allow-list tests:** support_service (RCM) user with an active `support_service` edge **direct to practice A** → 422; the same user whose edge runs to a coverage network N that owns A → 422 (this is the case `resolveOpsScopeOrgIds` would have allowed, so it is the regression test for the premise walk). Investor with a stakeholder edge to A → 200 and `access_level` is `view`; issuing `manage` on that path → 422. Investor stakeholder to network N, grant on portfolio practice A → 200 view. Network N user, grant on A via `portfolio` → 200 and manage is allowed. Deactivating the only stakeholder edge revokes; a remaining support_service edge does not resurrect it. Neither the premise module nor the compensation repository may import `resolveOpsScopeOrgIds`.
- **Integration tests for the within-practice case too:** a unit-scoped manager holding a compensation grant on their practice gets 200 for staff whose **cost center** is in their units and 404 for staff in a sibling unit. Pin the covering-site leak: Unit A cost center + Unit B location, Unit B manager with grant → roster 200, compensation / SSN / offer letter 404; Unit A manager with grant → compensation 200. Null `operating_unit_id` + Unit B location → roster 200 for B, compensation 404 for B, 200 for practice-wide. Terminated Unit A with leftover Unit B location → B compensation 404; historical comp still belongs to Unit A / practice-wide. Revoking the operating-unit grant alone (leaving the compensation grant intact) closes that access and must not remain open via location. Subset `PATCH operating_unit_id` from A to B → 404, unit unchanged. Waterloo `GET /api/staff/compensation-access`: practice-wide HR grantee and `none` grantee omitted, Waterloo-unit grantee listed (must not import `subjectIsVisibleToCaller`). Operator impersonating a no-grant user → compensation 404; impersonating a granted user → 200 `source: 'grant'`; non-impersonating operator → `source: 'operator'`. Kill switch: customer with grant + `operational.staff.sensitive.view` off → feature-disabled problem (not no-grant); operator + key off → 200 `source: 'operator'`; impersonating a granted user at a kill-switched practice → feature-disabled. Assert sensitive compensation/SSN handlers mount no route guard at all for that key (the route stack carries only `requireFeature(operational.staff.manage)`). Extend [ouAccessSubdivision.api.integration.test.ts](apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts) rather than starting a new isolation suite — as focused `it` blocks sharing its fixture, not as more assertions inside its single existing test, and with the resolver-level rules also covered by unit tests that run without `QUIVER_INTEGRATION_DB`.

### Audit

Every read is audited, not just reveals: `STAFF_COMPENSATION_VIEWED`, `STAFF_SSN_REVEALED`, `STAFF_SENSITIVE_GRANT_ISSUED`, `STAFF_SENSITIVE_GRANT_REVOKED`, `STAFF_SENSITIVE_GRANT_AUTO_REVOKED`, `STAFF_SENSITIVE_GRANT_LIST_VIEWED`, and a denial action for refused attempts. Details carry subject user slug, subject org slug, and data class — **never amounts, DOB, or SSN**, because the redaction regex in `AuditLogWriter.ts` matches only `password|token|secret` and would not catch `ssn` or `salary`.

### Operator admin page

New page in the operator shell alongside `/admin/feature-access`, backed by operator-only routes. Capabilities: list grants by practice or by user, issue a grant (picking grantee user and subject org **from those that pass `sensitiveGrantPremise` for that grantee**, with a required note), revoke, review `last_used_at` to spot unused grants, and see grants flagged as having lost their relationship premise. This is the only surface with the complete picture. The subject picker must not list a practice solely because a `support_service` edge exists.

### Customer self-audit view (read-only)

Customers get a read-only list of who can see a practice's compensation. The governing principle is **you never see upward**: the point is to stop a practice admin from learning the names of investors and parent-org executives merely because those people can see the practice's payroll.

- **Filter rule (grantee):** show grants whose grantee's **default org** is `user.org_id` — not their active hat, not a practice membership. Include the row when that org is at or below the *viewer's current hat*, computed as `resolveOpsScopeOrgIds(viewerHatOrgId)`. A practice-hat admin therefore sees only people whose default org is that practice; a network-hat admin sees network and portfolio-practice default orgs but never investors above the network.
- **`user.org_id` vs hat — they diverge for multi-hat users.** [resolveHomeOrgForUser](apps/api/src/services/users/UserOrgMembershipService.ts) uses `session.activeOrgId` when it names an active membership, otherwise `user.org_id`. Call that resolved org `viewerHatOrgId` (`principal.orgId`). A network HR person wearing a practice hat has `principal.orgId = practice` and `user.org_id = network`. Self-audit **must** use the hat for the viewer and the default org for the grantee. Using `user.org_id` for the viewer would let that person, while looking like a practice admin, still see other network executives on the list. Using membership or the active hat for the **grantee** would surface network HR who hold a practice membership — exactly the disclosure “you never see upward” is meant to prevent.
- **Access rule (viewer):** the caller must be an admin and the subject practice must be in `resolveOpsScopeOrgIds(viewerHatOrgId)`. Because an org is in its own ops scope, one rule covers both the practice-hat and network-hat cases. Hat switch does not require reconcile.
- **Unit-scoped admins see a stricter subset — do not import `subjectIsVisibleToCaller`.** That helper exists so a Waterloo admin can *grant IWMS units* to people who have `none` (pending) and can *see* `practice` subjects as read-only. Naively reusing it — or pairing `grantAdminPower === 'subset'` with it — lists every practice-home compensation grantee: practice-wide HR (`practice`) and anyone still on `none`. Self-audit is “who can see payroll,” not “who can I grant Waterloo to.” Those names are the unit-axis equivalent of seeing upward.

  New helper `sensitiveAuditGranteeVisibleToCaller(caller, granteeGrantDisplay)`, living next to the compensation-access query (not in [nonclinicalGrantService.ts](apps/api/src/services/authz/nonclinicalGrantService.ts), so the grant-admin helper is hard to import by accident):

  ```
  unrestricted  -> true   (home-org filter already applied)
  none          -> false  (should not reach; assertNonclinicalAccess)
  units         -> grantee.nonclinicalScope === 'units'
                   AND grantee.operatingUnitSlugs ∩ caller.units ≠ ∅
                   NEVER none, NEVER practice
  ```

  Do not reuse `grantAdminPower` as this visibility filter; it classifies IWMS grant-*write* power. Key off `caller.nonclinicalScope.kind`. A module-boundary test: the compensation-access service must not import `subjectIsVisibleToCaller`.

  Pin Waterloo: practice-wide HR grantee omitted; `none` membership grantee omitted; Unit B grantee omitted; Waterloo-unit grantee listed. Practice-wide admin still sees practice-wide and unit grantees (still not investors). Pin multi-hat: network HR (`user.org_id` = N) wearing practice A hat — `GET /api/staff/compensation-access?orgSlug=A` omits other network-default-org grantees; wearing the network hat includes them. Network HR who also holds a practice A membership must not appear as a grantee to a practice-hat viewer (filter is `user.org_id`, not membership).
- **No comp values.** This view lists people, not payroll. It neither requires nor implies any grant.
- **Hidden rows stay fully hidden.** No total counts, no "showing 3 of 12", no pagination metadata computed before filtering, and no static hint that upstream grantees may exist. The response must be built *from* the filtered query rather than filtered from a full one, so the omission cannot be detected.
- Reads emit `STAFF_SENSITIVE_GRANT_LIST_VIEWED`.

Note that this view does use `resolveOpsScope`, which the grant resolver is forbidden from touching. That is not a contradiction: this is a listing filter on a page that displays no compensation values and confers no access. The prohibition applies to the authorization path for the data itself.

State plainly in the operator runbook that no customer-facing view is a complete answer — only the operator page shows every grant on a practice — and that RCM (`support_service`) users are not compensation principals in v1 even though they hold a real relationship edge and can see the practice elsewhere in IWMS. Adding them is an allow-list change, not an “any path” fallback. Also state that impersonation uses the target’s grant: PHI break-glass does not extend to payroll, so to read compensation as an operator stay unimpersonated (`source: 'operator'`). Act-as of a user without a grant is 404, not full payroll. The `operational.staff.sensitive.view` kill switch is a **customer-surface** kill: operators always pass it. Turning the key off hides compensation from granted customers; it does not hide it from an unimpersonated operator. State the reason too, so nobody later "fixes" it by adding a guard: no route guard can enforce this key, because feature resolution keys off the caller's home org while the switch belongs to the subject practice.

## Prerequisite: KMS field-level encryption

The existing sensitive-value pattern stores one Secrets Manager secret per record ([ExternalCredentialSecretWriter.ts](apps/api/src/services/externalCredentials/ExternalCredentialSecretWriter.ts)). That is the wrong shape for per-person and per-portal secrets on cost grounds, so build the replacement first and migrate the existing consumer.

**Do not use the central workload CMK** (`arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`). Its key policy (`AllowHipaaProdWorkloads` in [infra/security-audit/main.tf](infra/security-audit/main.tf)) only allows encrypt/decrypt when `kms:ViaService` is S3, RDS, Secrets Manager, Logs, SNS, SQS, or ECR — that is the blast-radius control for storage encryption. Direct `kms:Encrypt` / `kms:Decrypt` from the API, and even `GenerateDataKey` envelope encryption, are denied by that condition. Punching a ViaService hole in that key would also let the task role touch RDS/S3/secrets material. The workspace S3-bucket CMK rule does not apply here: ciphertext lives in MySQL, not in a bucket.

Create a **dedicated app-fields CMK** in AA-Security-Audit (same account as the other KMS master keys per [AWS_ARCHITECTURE.md](AWS_ARCHITECTURE.md)), alias `alias/quiver-app-fields`, automatic rotation. This key exists only for application field ciphertext (employee SSN, external-credential passwords — confidential, not PHI). Do not use it for S3, Aurora, or Secrets Manager. Do not put it in AA-Standard-App (API is HIPAA-Prod / `us-east-2`) or in HIPAA-Prod (first CMK outside the audit account).

Key policy (new statement in `infra/security-audit`, **no** `kms:ViaService`):

- Principal: HIPAA-Prod account root (`419022575367:root` — IAM in that account still has to grant the actions).
- Actions: `kms:Encrypt`, `kms:Decrypt`, `kms:DescribeKey` only. No `GenerateDataKey` unless envelope encryption is added later.
- Condition: encryption context `purpose` ∈ `{ssn, external_credential}` and `env` ∈ `{dev, test, prod}`.

IAM (separate from the central-CMK statement, which stays `Decrypt` + `GenerateDataKey` for SSE-KMS on S3):

- [api-task-role.policy.json](docs/iam/api-task-role.policy.json) and the Terraform task role: `Encrypt` / `Decrypt` / `DescribeKey` on the **app-fields** key ARN only.
- Developer SSO permission set (out of band, same as the documents bucket): the same three actions on that ARN, or local API encrypt/decrypt fails the same way the key policy would.

New `EncryptedFieldService` using `@aws-sdk/client-kms` (no KMS usage exists in the repo yet) with **direct Encrypt/Decrypt** against the app-fields key ARN from env — SSNs and passwords are far under the 4 KB limit, so no envelope/AES-GCM code is needed. Bind each ciphertext to its record with KMS **encryption context** (`{ env, purpose, subjectId }`) so a ciphertext copied between rows, orgs, or environments fails to decrypt, and every decrypt lands in CloudTrail with that context. Use a stable subject id (`user.id` or the credential row id), not `subjectSlug` — slug rotation must not make ciphertext unreadable. Provide a test fake so unit tests never call KMS.

Then migrate `external_credential`: expand with `password_ciphertext`, backfill from Secrets Manager, contract by dropping `password_secret_arn` and force-deleting the secrets. Keep `password_preview`, the rotation history table, the `EXTERNAL_CREDENTIAL_REVEALED` audit action, and `Cache-Control: no-store`. Leave `org_ehr_connection` and `auth_domain` secrets on Secrets Manager — those are one-per-org and not a cost problem. While in the reveal path, close the documented rate-limiting gap in [external-credentials.md](docs/external-credentials.md); reuse [TypeOrmRateLimitStore](apps/api/src/services/rateLimit/TypeOrmRateLimitStore.ts) keyed by **user id**, not IP.

## Reveal pattern for SSN

Copy the proven external-credential mechanics: `POST /api/staff/:userSlug/ssn/reveal?orgSlug=...`, authorized by a `sensitive_identity` capability for that practice, emitting `STAFF_SSN_REVEALED` with no plaintext in `details` and responding with `Cache-Control: no-store`. Frontend holds the value in local React state via a `useMutation` with no cache write, mirroring [ExternalCredentialRowActions.tsx](apps/web/src/components/operational/ExternalCredentialRowActions.tsx). Lists and detail views show `ssn_last4` only, and only to holders of the capability.

## API surface

`/api/staff` mounted in [app.ts](apps/api/src/app.ts). Roster router: [`requireFeature`](apps/api/src/services/authz/featureGuards.ts)(`operational.staff.manage`). Compensation, SSN reveal, and classified staff-document paths carry that same route guard and **nothing else** — they do not add a guard for `operational.staff.sensitive.view`, because no guard can resolve that key against the subject org. The kill switch is in-handler (operators documented as always passing it).

- `GET /api/staff` — ops-scope-aggregated roster of **current** spans (active/on_leave), then narrowed by `staffVisibleInNonclinicalScope` on that span. Filters: `staffClass`, `employmentStatus`, `locationId`, `operatingUnitSlug`, `locationTagSlug` (filter only, never authorization), `ownerPracticeSlug`, `includeFormer` (adds terminated spans; visibility is the ended span’s `operating_unit_id` only — not a union of historical units), `needsUnitAssignment`, search.
- `GET|POST /api/staff`, `GET|PATCH|DELETE /api/staff/:userSlug` — create is find-then-mint (optional `existingUserSlug`); mint provisions a `record_only` user plus employment; attach adds membership + employment to the existing user. Never silent merge.
- `POST /api/staff/:userSlug/invite` — the only `record_only` → `invited` transition (require email, no Cognito mail). Not a Users PATCH and not a thin delegate to email-add.
- `POST /api/staff/from-ehr-user` — practice-wide only (`assertUnrestrictedNonclinical`). Link **this org’s already-harvested** `cdr_ehr_user` to a platform user (ops-scoped email lookup, then mint), set `membership.cdr_ehr_user_id` to **this** row, then attach employment. Does not create, skip, or unit-filter `cdr_ehr_user`. Subset callers 403 even with a guessed slug.
- `GET /api/staff/ehr-candidates?orgSlug=...` — practice-wide only (`assertUnrestrictedNonclinical`). Active `cdr_ehr_user` rows at the practice with no `staff_employment` row. There is no unit predicate: harvested vendor staff are not unit-scoped, and inventing one would either hide clinicians that charts still need or leak the full roster. Clinical FKs do not use this list.
- `.../licenses`, `.../credentials` sub-resources.

**Bootstrapping the roster.** For a practice already harvesting from Suno, the roster should not start empty and be retyped by hand. Practice-wide admins get an "In the EHR, not on the HR roster" view listing candidates, with one-click promotion into a `staff_employment` row (and a membership link to **this** `cdr_ehr_user`). Do **not** auto-create employment records from harvest — employment is an HR assertion with dates and comp attached to it, and an EHR login is not evidence of one.

That candidate list is an **HR promotion worklist**, not a clinical directory. `cdr_ehr_user` has no operating unit. A unit predicate cannot be honest: filtering by EHR clinic/location would hide providers who still appear on out-of-unit charts, and leaving it unfiltered dumps every vendor staff name to a Waterloo manager — the same disclosure as Users. Gate the list and `from-ehr-user` with `assertUnrestrictedNonclinical`. Unit managers still create in-unit staff via `POST /api/staff` (name/email mint). Practice-wide HR later links the harvested row.

**Do not unit-scope harvest or clinical FKs.** Ingest of `cdr_ehr_user` continues for every vendor staff member, including people who will never be on the HR roster and people whose cost center is another unit. Preferred provider, visits, and other clinical rows keep pointing at that record regardless of operating unit, HR promotion, or whether the caller is unit-scoped. Closing the IWMS dump must not 404 a patient chart’s provider.

The Users page today merges `GET /api/cdr/ehr-users` through `buildUnifiedUserRoster` with no unit filter — close that too for subset callers (do not fetch/merge; practice-wide still merges). Optionally put `assertUnrestrictedNonclinical` on `GET /api/cdr/ehr-users` itself so the list cannot be called around UserList; do **not** apply that gate to by-id clinical resolution on visits/patients.

Tests (same `ouAccessSubdivision` suite):

- Waterloo `GET /api/staff/ehr-candidates` → 403; practice-wide → 200.
- Waterloo `POST /api/staff/from-ehr-user` → 403; that `cdr_ehr_user` still present; a patient’s preferred provider still resolves to it.
- Waterloo UserList / AssigneeSelect does not include EHR-only harvest rows.
- Harvest of an EHR staff member with no unit and no HR row still upserts; clinical FK still resolves.

Sensitive sub-resources are deliberately shaped differently — single-practice, explicit, never aggregated:

- `GET|POST|PATCH /api/staff/:userSlug/compensation?orgSlug=...` — `orgSlug` is **required**, not defaulted from the session, so the practice being accessed is always explicit in the request and the audit record.
- `POST /api/staff/:userSlug/ssn/reveal?orgSlug=...`
- `GET|POST|DELETE /api/admin/staff-sensitive-grants` — operator-only grant administration.
- `GET /api/staff/compensation-access?orgSlug=...` — customer self-audit list, admins only. Viewer filter uses the **active hat** (`principal.orgId`); grantee filter uses **`user.org_id`** (default org). Then narrowed by `sensitiveAuditGranteeVisibleToCaller` (not `subjectIsVisibleToCaller`).

## Web surface

New `/operational/staff` list plus `/operational/staff/:userSlug` detail, using `DataTable` from `@quiver/core-ui`, react-hook-form with `zodResolver`, `OwnerPracticePicker` for network context, and TanStack Query hooks keyed on `xOrgContext` — the [EquipmentManagementView.tsx](apps/web/src/components/operational/EquipmentManagementView.tsx) / [EquipmentForm.tsx](apps/web/src/components/operational/EquipmentForm.tsx) pair is the template.

Roster columns: Name, Class, Job title, Employment, Status, Operating unit, Locations, Credentials, Platform access badge (`record_only` / Invited / Active / EHR-linked). Detail view sections: Person, Employment, Credentials & licenses, Locations, and then Documents and Equipment assigned, which are built as a composable section list so `staff-documents` and `staff-links` each add their panel without reworking the page. `staff-web` ships the first four. Nav lands in the Operational category of [navRegistry.tsx](apps/web/src/shells/navRegistry.tsx) as its own group, not under Directory. Hidden when `nonclinicalScopeKind === 'none'` via the `business` product-family rule. **Not** hidden when `operationalScopeOrgCount === 0` — that early return in `buildOperationalGroups` is facilities/equipment/directory only; a corporate network with no practices still gets a Staff-only Operational group. See the network-employed nav rule.

**Person-level forms must say the write is global.** `assertStaffVisible` is the right API gate; do not change it. Person, Credentials & licenses, and the SSN panel (when the caller has the grant) show a persistent notice: these fields belong to the person, not this job — saving updates them at every employing org. List employing orgs **in the caller’s ops scope** as the blast radius (“Also employed at …”). Do not list out-of-portfolio employers. Employment, work phone, compensation, and this-org locations stay unlabeled as shared — they are org-scoped. Do not add a confirm-modal tax on every keystroke; the notice is enough. NPI change when a value is already set may confirm because it is the attach key.

The roster needs an operating-unit filter and a "needs unit assignment" view for practice-wide admins, mirroring the unattributed-locations treatment. The equipment-assigned panel on the detail view must reuse `equipmentVisibleInNonclinicalScope` so it cannot surface out-of-unit equipment.

Compensation and Sensitive identity are **separate lazily-loaded panels**, not sections of the main detail payload. They fetch only when opened, on their own query keys that include the subject practice slug, and they render an explicit “you don’t have access to this person’s compensation” empty state rather than an error toast. That copy is person-scoped on purpose: a covering-site viewer may hold a grant on the practice and still 404 the cost-center check — do not say “you don’t have a grant on this practice,” and do not confirm that pay data exists. Because a staff member can hold employment at more than one practice in a portfolio, the panel is per-employment-record, so a viewer with a grant on practice A and none on practice B sees exactly one panel populated. Operational licenses on the same detail page stay visible under the roster helper; classified files do not.

Also embed a staff list on the location detail page, filtered by `user_location`, matching how the prototype surfaces staff at a location.

## Documents

Sensitivity is a property of **document type × staff host**, not of the host. Provider licenses are public record; offer letters and I-9s contain the same facts as `staff_compensation` and `staff_sensitive_identity`. Gating every staff attachment on `operational.staff.manage` would punch a hole in the grant model. Gating every staff attachment on a grant would over-protect public-record licenses. There is no third `data_class`.

Add `staff` as code 6 to [documentHostTypes.ts](packages/types/src/documentHostTypes.ts). That vocab row is **not** the wiring. The document host helpers are explicit switches; unknown types 404 or fall through to facilities. Reuse the existing presigned S3 flow and central-CMK bucket unchanged.

### Host switch is not “add code 6”

[documentController.ts](apps/api/src/controllers/documentController.ts) `hostFeatureKey` is `hostType === 'equipment' ? equipment : facilities`. `staff` is not equipment, so it would gate personnel files on `operational.facilities.manage`. Practice `org_user` has facilities and not Staff; a corporate network with Staff and an empty portfolio has the opposite. `assertHostFeature` would be wrong in both directions.

Do **not** add `'staff'` to `FACILITIES_DOCUMENT_HOST_KEYS`. `allowedDocumentHostTypeCodes` would then list staff docs in `/operational/documents` for anyone who can manage a lease.

`resolveHost` / `resolveHostById` (`loadHostsForDocuments` uses the latter) `default: return null`. No `case 'staff'` means uploads and list hydration 404 / drop rows after the vocab exists.

`hostVisibleInNonclinicalScope` ([nonclinicalHostScope.ts](apps/api/src/services/authz/nonclinicalHostScope.ts)) returns **false** for unknown types. Unit-scoped callers would see **no** staff docs. Unrestricted callers skip the helper (`kind === 'unrestricted'`), so practice-wide admins could still see staff rows in a registry if the host-type filter ever included them.

**1. `hostFeatureKey` — third arm, never the ternary fall-through**

```ts
if (hostType === 'equipment') return 'operational.equipment.manage'
if (hostType === 'staff') return 'operational.staff.manage'
return 'operational.facilities.manage'
```

**2. `allowedDocumentHostTypeCodes` — third `if`, not the facilities key list**

Push the staff code only when `operational.staff.manage` is on. Do not put `'staff'` on `FACILITIES_DOCUMENT_HOST_KEYS`.

**3. `resolveHost` / `resolveHostById` — `case 'staff'`**

- `hostId` = `user.id`, `hostSlug` = `user.slug`
- `orgId` = the **employing org** for this personnel file (`document.org_id` / ops write target), **not** `user.org_id`
- User must have `staff_employment` at that org and pass `assertStaffVisible` plus `staffVisibleInNonclinicalScope` (current span, location union) for operational types
- Dual-employed: same `hostId`, different `document.org_id`; `resolveHostById(user.id, orgId)` must require employment **at that org**
- Network hat: pick the employing org the same way other IWMS writes do (`ownerPracticeSlug` / `resolveOpsWriteTarget`), not “any employment in ops scope”

Make the switches exhaustive (drop `default: return null`, or `never`-check) so a future host type is a compile error, not a silent 404.

**4. `hostVisibleInNonclinicalScope` — `staff` case; do not leave unknown → false**

The helper today takes `(hostType, hostId)` and **no `orgId`**. Staff cannot use a global union of `user_location`. Pass `document.orgId` (or `ResolvedHost.orgId`) into the staff case and run the roster helper on **that org’s current span**. Classified types still add `staffCostCenterInNonclinicalScope` as below.

**5. Do not copy this into credentials.** [externalCredentialController.ts](apps/api/src/controllers/externalCredentialController.ts) has the same ternary. Staff is not an external-credential host.

**6. Org-wide upload picker.** [UploadDocumentDialog.tsx](apps/web/src/components/operational/UploadDocumentDialog.tsx) maps all `DOCUMENT_HOST_TYPES`. Adding code 6 would show “Staff” next to Location for facilities users. Filter by allowed host codes, or keep staff uploads on the staff-detail panel only for v1.

**Pin tests:** `hostFeatureKey('staff') === 'operational.staff.manage'` (not facilities); facilities-only `org_user` 403s on staff host and Staff is not in the registry `IN` list; staff-only corporate admin (no facilities) can use the staff host; unit-scoped + `staff.manage` sees operational staff docs via location union; unknown host type still false; `resolveHostById` for a user with no employment at `document.org_id` → null (row omitted).

Do **not** add a catch-all `hr_record` type. Add `requiredDataClass: null | 'compensation' | 'sensitive_identity'` on `DocumentTypeDefinition`; existing facility/equipment types stay `null` and stay ungated on their hosts. Consult that field **only** when `hostType === 'staff'`, so an `ops_license` `license` document remains operational.

Staff host uses a **closed allowlist**. Reuse `license`, `certificate`, and `photo`. Add the types that do not already exist (`credential_copy`, `resume`, and every classified type). Reject every other type on staff, including generic `other`, `contract`, and `invoice`.

| Type key | `requiredDataClass` | Examples |
| --- | --- | --- |
| `license` | `null` | State audiology license (public record) |
| `certificate` | `null` | Board cert, CE |
| `credential_copy` | `null` | Diploma, NPI printout |
| `photo` | `null` | Headshot |
| `resume` | `null` | CV |
| `offer_letter` | `compensation` | Offer, raise letter |
| `compensation_agreement` | `compensation` | Employment agreement with pay, bonus/commission plan |
| `i9` | `sensitive_identity` | I-9, E-Verify |
| `tax_form` | `sensitive_identity` | W-4 |
| `identity_document` | `sensitive_identity` | Passport/DL copies kept for I-9 |
| `background_check` | `sensitive_identity` | Typically DOB/SSN |

When `hostType === 'staff'`, **reject** every type not on this list, including generic `other`, `contract`, and `invoice`. Force classification at upload. A confirm checkbox on operational types (“this file does not contain SSN or pay”) is a compensating control, not authorization. Out of scope for v1 and rejected if attempted via `other`: ADA/medical (would be PHI), disciplinary, investigations.

**Enforcement lives in `documentController`, not only the staff panel.** Today every document path is host-feature + unit visibility, and `GET /api/documents` with no host filter is the org-wide registry. If classified files are only hidden on the staff-detail `DocumentsPanel`, they leak through `/operational/documents`.

On every list / content / upload / patch / delete:

1. Existing host feature + `hostVisibleInNonclinicalScope`, using the **third branch** above (`operational.staff.manage`, not facilities). The staff host case uses the **roster** helper on **that employing org’s** current span (location union) so operational licenses of covering staff remain visible. Do not union the person’s locations across employers.
2. If host is `staff` and the type has a `requiredDataClass`, require `resolveSensitiveDataAccess` for **`document.org_id`** (the employing org that owns the personnel file) **and** `staffCostCenterInNonclinicalScope` on the employment at that org, plus the **in-handler** `operational.staff.sensitive.view` kill switch (same as compensation: no route guard for this key, because resolution keys off the caller's home org rather than `document.org_id`; `isOperator` always passes; customers get the feature-disabled problem type), with the same distinct problem types as the sensitive routes. `view` is enough to list and download; `manage` is required to upload, patch, or delete. A Unit B manager with a compensation grant must not download the offer letter of a Unit A cost-center employee who covers a Unit B site.
3. **List:** omit classified rows the caller cannot see. Do not return filenames or type keys that disclose an I-9. Do not 404 the whole list — operational licenses must still show.
4. **Content/download:** 404, not 403, matching compensation.
5. **Org-wide registry:** apply the same omit filter. Unit-scoped callers already fail `assertUnrestrictedNonclinical` on that registry; this is the extra grant + cost-center filter for unrestricted callers who can see the registry but must not see another practice's (or their own practice's) I-9s without a grant, and for subset callers who must not see classified files of covering-site staff.

**UI.** The staff-detail Documents panel has two groups: **Credentials & operational** (always, if they can manage staff — location union) and **Restricted HR files** (only if the matching capability **and** cost-center check pass; otherwise the same person-scoped “you don’t have access to this person’s …” empty state as compensation). Never show a locked row titled “I-9”. The type picker only lists types the caller can upload. The org-wide `UploadDocumentDialog` host picker must not list `staff` unless the caller has `operational.staff.manage` (prefer: keep staff uploads on this panel for v1).

**Residual (state it; don’t pretend otherwise).** The system cannot read PDF contents. Classification is user-asserted. Closed types + no `other` on staff + runbook is the v1 control. Filename leakage on classified rows is avoided by omitting them from lists the caller cannot access.

Update [operational-documents-storage.md](docs/operational-documents-storage.md): operational staff files remain non-PHI operational; compensation- and identity-classified PDFs are confidential PII in the **same** CMK bucket (HIPAA baseline already on that bucket). Do not call all staff documents sensitive PII, and do not split buckets.

This workstream **lands after `sensitive-access-control`**. It needs the capability resolver (not the compensation tables). Classified uploads must not exist before grants can be issued.

## Plumbing that is easy to forget

- **API client package.** Each resource gets a module in `packages/api-client/src` registered in `client.ts` and `index.ts`, following `equipment.ts`. Web hooks call through it rather than fetching directly. This is done-bar item 3 in `AGENTS.md`: a route with no client method the UI imports is not finished. `sensitive-access-control` and `sensitive-grant-lifecycle` are the two workstreams that legitimately ship no UI — mark them API-only in the progress table rather than leaving the row blank.
- **Zod schemas and DTOs.** Request schemas go in `packages/types/src/schemas/` and are applied with `parseBody` / `parseQuery` (R4.5); domain DTOs go in `@quiver/types` even when only the client uses them (R5.4). `StaffCompensationResponse` staying separate from `StaffResponse` is the load-bearing case.
- **Layering.** New persistence lives behind services and repositories, not in `staffController` (R3.2). Where this plan says "the controller does X," read "the service does X."
- **Sample data purge.** `purgeLib.ts` finds rows generically by `org_id`, `practice_org_id`, `user_id`, and `location_id`, so most staff tables are covered for free. Two are not, and both would surface as foreign-key errors during a sample-org purge rather than as anything obvious: `staff_sensitive_grant` names its columns `grantee_user_id` and `subject_org_id`, and `staff_benefit` carries only a parent FK. Either teach `purgeLib` those columns or make `staff_benefit` cascade from `staff_compensation`. Verify by running a purge against a seeded sample org.
- **Down migrations** for every new table, per repo convention.

## Compliance

Region lock us-east-2/us-west-2. Central workload CMK remains for S3 / Aurora / Secrets Manager / logs (ViaService). Application field ciphertext (SSN, portal passwords) uses the dedicated Security-Audit app-fields CMK; IAM roles only; no `_sandbox` in tests; synthetic fixtures only; KMS calls in unit tests go through a fake. SSN plaintext must never reach `audit_log.details`, application logs, or any client cache; note that the redaction regex in `AuditLogWriter.ts` matches `password|token|secret` and will **not** catch an `ssn` or `salary` key, so these paths must be safe by construction rather than relying on redaction. R7.2 bans PHI in logs; treat SSN, DOB, and compensation amounts as carrying the same prohibition even though they are confidential PII rather than PHI, and use the structured logger throughout (R7.1 — `console.*` is prohibited in `apps/api/src`).

The grant model is also the HITRUST story for this data: least privilege by explicit named authorization covering both structured fields and the classified PDFs that contain the same facts, separation of the grant-administration surface from the customer surface, full read accountability rather than write-only auditing, and a queryable answer to "who could see this practice's compensation, and when did they last look." Operational staff files (licenses, certificates) are not in that story — they stay on the roster feature key because they are public record or credentialing artifacts.

## Sequencing

1. `crypto-kms` — **ADR for app-fields CMK / field-level encryption first**, then the dedicated CMK in `infra/security-audit` + `EncryptedFieldService` (ARN via `config/env.ts`, boot-validated, in `.env.example`) + task-role/SSO IAM on that ARN + migrate `external_credential` off Secrets Manager. Independently valuable; good candidate for its own session first. Central CMK and its ViaService policy are untouched.
2. `staff-vocab` — vocabularies, Zod schemas, DTOs, `record_only` provisioning status, work email without access, `onAuthSuccess` refuse-to-bind, Users PATCH must not auto-invite `record_only`.
3. `staff-core` — employment/profile/credential/specialty entities, migration, `/api/staff`, find-then-mint attach, `POST /api/staff/:userSlug/invite` (only `record_only` → `invited` path), EHR candidates / `from-ehr-user` behind `assertUnrestrictedNonclinical` (harvest and clinical FKs unfiltered), `assertStaffVisible`, ops-scope wiring, both unit helpers (`staffVisibleInNonclinicalScope` + `staffCostCenterInNonclinicalScope`), **current-span-only** roster visibility (transfer hides from the old unit), one-current-span in a **transaction + `SELECT … FOR UPDATE` on `user`** (service 422 is a race without it), no `deactivated_at` on employment (former = terminated), `work_phone` on the span not on `user`, `is_primary` per employing org, subset cost-center write rule, create/attach locations via `validateLocationIdsBelongToOrg` + `inScopeLocationIds` (in-scope unit is not enough), `operatingUnitController.remove` nulls `staff_employment.operating_unit_id` in the same transaction as locations (needs-assignment; `deleteGrantsForOperatingUnit` already drops the grants), and `userAdminVisibleToCaller` so staff create cannot dump `none` rows into `/api/users`. Location PATCH merge lives here; AssigneeSelect switch is `staff-web`.
4. `staff-licenses` — `staff_license` entity + API.
5. `staff-web` — roster, detail, forms (409 attach confirm + existing-person picker; work email without auto-invite; explicit Invite action; person-level panels state that NPI/licenses/SSN are shared across employers), EHR candidate tab hidden for unit-scoped callers, nav (Staff still shows on empty-portfolio networks; facilities/equipment stay hidden), post-freeze feature seeding in two migrations — `feature_default` template rows plus an `org_feature_grant` backfill for existing orgs including `platform_admin` (`staff.manage` = `practice_manager` + `org_admin` only; the investor and support_service org-type branches keep it off; do not copy the pre-freeze OperationalFeatures snapshot), location-detail embed, AssigneeSelect on `/api/staff` with no `useCdrEhrUsersList` (empty picker for `org_user` is intentional; do not widen Staff to fill it).
6. `sensitive-access-control` — **ADR for the sensitive-data grant model first** (it stands beside ADR-0004, not against it), then `staff_sensitive_grant`, the `resolveSensitiveDataAccess` capability resolver composed with **`staffCostCenterInNonclinicalScope`**, operator-only grant API with `sensitiveGrantPremise` (its **own** portfolio/holding walk **or** stakeholder-as-view; never `support_service`, and never `resolveOpsScopeOrgIds` — that helper walks support_service edges). Operator read branch is `isOperator` only; impersonation uses the target's grant. **Lands before any sensitive data exists**, so there is never a window where comp rows are readable under weaker rules.
7. `sensitive-grant-lifecycle` — auto-revoke on graph change **and membership create/deactivate** (not `user.org_id`; hat switch is `session.activeOrgId`), plus the reconciliation view.
8. `sensitive-grant-surfaces` — operator admin page, customer self-audit via `sensitiveAuditGranteeVisibleToCaller` (not `subjectIsVisibleToCaller`), audit actions, cross-practice isolation suite.
9. `staff-sensitive` — compensation + benefits + SSN/DOB tables and endpoints, built strictly on top of the capability resolver.
10. `staff-documents` — staff host type (third feature/`allowedHost`/`resolveHost`/`hostVisible` branch — not “add code 6” and not facilities fall-through), closed staff allowlist, classified types inheriting the two grants. **Requires `sensitive-access-control`** so classified uploads cannot exist before grants. Does not require the compensation tables.
11. `staff-links` — equipment-assigned panel on staff detail, and the deferred `vendor_contract_staff` applies-to-staff join.
12. `staff-import` — optional bulk paste roster import following [locationImportService.ts](apps/api/src/services/operational/locationImportService.ts); high value for onboarding acquired practices. No compensation or SSN columns and no classified document types.
13. `staff-docs` — new `docs/staff-and-employment.md`, plus updates to `persona-capabilities.md` (flip the planned HR row; roster PII is `practice_manager` / `org_admin`, not `org_user`), `external-credentials.md`, `operational-documents-storage.md` (mixed classification, not a blanket PII reclass), identity-and-auth docs for the Users vs Staff predicate, the roster vs cost-center helpers, the location merge rule **and create-time `validateLocationIdsBelongToOrg` + `inScopeLocationIds`**, `record_only`+email vs invite, impersonation vs `source: 'operator'` (target's grant), self-audit `sensitiveAuditGranteeVisibleToCaller` (viewer = active hat / `principal.orgId`; grantee = `user.org_id`), empty-portfolio Staff nav, IWMS ops for OU deactivate also nulling `staff_employment.operating_unit_id` (needs-assignment, same transaction as locations), and CDR ops for per-org `cdr_ehr_user` on attach (harvest/clinical FKs unfiltered by unit; HR candidate list practice-wide).
