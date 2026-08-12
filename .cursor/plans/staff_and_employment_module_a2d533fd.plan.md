---
name: Staff and employment module
overview: "Add a user-centric staff/employment module to Quiver's IWMS: platform `user` rows remain the single person identity, with new normalized employment, credential, and license tables layered on top. Compensation and SSN sit behind an explicit per-practice grant model with no inheritance, issued only by platform operators. Includes a prerequisite switch from Secrets Manager to KMS field-level encryption to make per-person secrets affordable."
todos:
  - id: crypto-kms
    content: "Build EncryptedFieldService using @aws-sdk/client-kms with direct Encrypt/Decrypt against the central CMK and per-record encryption context. Add kms:Encrypt to docs/iam/api-task-role.policy.json and the Terraform task role. Then migrate external_credential off Secrets Manager: expand with password_ciphertext, backfill from SM, contract by dropping password_secret_arn and force-deleting secrets. Keep password_preview, rotation history, EXTERNAL_CREDENTIAL_REVEALED audit, and Cache-Control: no-store. Add rate limiting to the reveal route. Leave org_ehr_connection and auth_domain secrets on Secrets Manager."
    status: pending
  - id: staff-vocab
    content: Add staff vocabularies to @quiver/types (STAFF_CLASSES, STAFF_EMPLOYMENT_TYPES, STAFF_EMPLOYMENT_STATUSES, STAFF_TERMINATION_REASONS, STAFF_CREDENTIALS, STAFF_SPECIALTIES, BENEFIT_TYPES) as coded BY_CODE/BY_KEY maps with type guards; reuse LICENSE_STATUSES and US_STATES. Add api/ DTOs and schemas/ Zod files. Add record_only (code 4) to USER_PROVISIONING_STATUSES, harden the onAuthSuccess JIT path so record_only cannot silently become active, and add the badge/filter to UserList.
    status: pending
  - id: staff-core
    content: Create staff_employment (org-scoped spans with one-active-span service enforcement), staff_profile (1:1 on user_id), staff_credential and staff_specialty child tables, plus user_location.is_primary. Migration, entity registration in entities/index.ts and db/data-source.ts. Build /api/staff controller and routes behind a new operational.staff.manage feature key, with resolveOpsScopeOrgIds reads, resolveOpsWriteTarget writes, and a new assertStaffVisible helper for person-level tables. Create endpoint provisions a record_only user plus employment span in one transaction; invite and from-ehr-user endpoints delegate to the existing user flows.
    status: pending
  - id: staff-licenses
    content: Create staff_license (person-level, many per person by state and type, reusing LICENSE_STATUSES and US_STATES) with migration, sub-resource API under /api/staff/:userSlug/licenses, and expiration-aware list filtering.
    status: pending
  - id: staff-web
    content: "Build the /operational/staff roster and /operational/staff/:userSlug detail using DataTable, react-hook-form with zodResolver, OwnerPracticePicker, and TanStack Query hooks keyed on xOrgContext. Roster columns include the platform-access badge. Detail sections: Person, Employment, Credentials & licenses, Locations, Documents, Equipment assigned. Add the Operational nav group, seed feature defaults via migration, and embed a location-filtered staff list on the location detail page."
    status: pending
  - id: sensitive-access-control
    content: "Build the compensation/SSN authorization layer BEFORE any sensitive data exists. Create staff_sensitive_grant (grantee_user_id, subject_org_id must be a practice, data_class compensation|sensitive_identity, access_level, issued_by_user_id, note, revoked_at, revoked_by_user_id, last_used_at; unique on the triple, no expiry). Build resolveSensitiveDataAccess returning a SensitiveDataAccess capability object (never a boolean) whose subjectOrgId is the only source of the WHERE clause; it does a single row lookup plus a grantee-is-active check, and must never consult CrossOrgAccessResolver, resolveOpsScope, org relationships, manager_user_id, or feature defaults. Operators pass as source: 'operator'. Add operator-only /api/admin/staff-sensitive-grants CRUD using requireOperator; issuance hard-blocks with 422 unless subject_org_id is a practice and an active relationship path of any kind exists from the grantee's home org to it. Stakeholder (investor) paths qualify, but force access_level to view. Do NOT gate the compensation read path on canAccessPhi, since stakeholder edges set it false and that would silently block the investor case; correspondingly, never return PHI alongside compensation."
    status: pending
  - id: sensitive-grant-lifecycle
    content: "Keep the relationship premise true over time without putting a BFS in the read path. Build a single reconcileSensitiveGrants(dataSource, actor, trigger) sweep that re-evaluates the premise for every active grant and revokes the orphans, and call it from every org-graph mutation path: relationship create/update/deactivate and user.org_id changes. Use a sweep rather than targeted per-site revocation because graph changes have non-local effects \u2014 deactivating one high edge can orphan grants several levels below, and identifying affected grants requires the same reachability computation anyway. Attribute revocations to the system with STAFF_SENSITIVE_GRANT_AUTO_REVOKED naming the trigger. Add an independent reconciliation flag on the operator admin page as a safety net for future mutation paths that forget to call the sweep. Scheduled job deferred. Test the divestiture case end to end: deactivating the portfolio edge from network N to practice A revokes N's users' grants on A, including grants orphaned several levels down."
    status: pending
  - id: sensitive-grant-surfaces
    content: "Build the grant UI surfaces. Operator admin page next to /admin/feature-access: list by practice, list by user, issue with required note, revoke, last_used_at review, and orphaned-grant flags. Customer self-audit at GET /api/staff/compensation-access?orgSlug=... plus its page: read-only, no comp values, no grant required. Caller must be an admin and the subject practice must be in resolveOpsScopeOrgIds(callerHomeOrgId). Grantees are filtered to those whose home org is also in that set, implementing 'you never see upward' \u2014 a practice admin sees only practice people, a network admin sees network plus portfolio-practice people, and neither sees investors above them. Use home org rather than membership so a network user holding a practice membership is not surfaced. Build the response from the filtered query with no totals, no pagination metadata derived from the unfiltered set, and no static hint that upstream grantees exist; test that the omission cannot be detected. Emit STAFF_SENSITIVE_GRANT_LIST_VIEWED. Write the isolation suite: network user granted practice A gets 200 for A and 404 for practice B, and revocation takes effect on the next request with no caching."
    status: pending
  - id: staff-sensitive
    content: "Create staff_compensation (org-scoped, effective-dated, cents) and staff_benefit child rows, plus staff_sensitive_identity (ssn_ciphertext via EncryptedFieldService, ssn_last4, date_of_birth). Every repository function takes the SensitiveDataAccess capability as its first required argument and derives WHERE org_id from capability.subjectOrgId. Endpoints require an explicit orgSlug query param and are never aggregated: GET|POST|PATCH /api/staff/:userSlug/compensation and POST /api/staff/:userSlug/ssn/reveal with Cache-Control: no-store. Add a distinct StaffCompensationResponse DTO so StaffResponse carries no comp fields. Emit STAFF_COMPENSATION_VIEWED on every read and STAFF_SSN_REVEALED on reveal, with no amounts, DOB, or SSN in audit details. Build lazily-loaded per-employment frontend panels holding plaintext only in local React state. Add the module boundary test asserting only the compensation service imports these entities and that resolveOpsScopeOrgIds is never referenced there. Add operational.staff.sensitive.view as a nav-visibility and per-org kill switch only, defaulting off for every role."
    status: pending
  - id: staff-documents
    content: Add staff (code 6) to DOCUMENT_HOST_TYPES and hr_record to DOCUMENT_TYPES, wire host resolution in documentController, gate staff-hosted documents behind operational.staff.manage, add DocumentsPanel to the staff detail view, and correct the non-PHI classification statement in docs/operational-documents-storage.md.
    status: pending
  - id: staff-links
    content: Add an Equipment assigned panel to the staff detail view reading equipment.assigned_to_user_id, and build the deferred vendor_contract_staff applies-to-staff join table with API and UI so vendor contracts can target specific staff.
    status: pending
  - id: staff-import
    content: "Optional: bulk paste roster import following the locationImportService and PasteImportPage pattern, with a staff TSV template, generated JSON schema, dry-run review with changedFields, and reuse of the phone/state/date normalizers. No compensation or SSN columns \u2014 paste import must not become a side door around the grant model."
    status: pending
  - id: staff-docs
    content: "Write docs/staff-and-employment.md covering the identity model, the two independent lifecycles, the person-level vs org-level split and its authorization invariant, and the compensation grant model (why a feature key is insufficient, the per-practice no-inheritance rule, operator-only issuance, the hard-blocked relationship premise and its lifecycle revocation, stakeholder/investor eligibility, and the operator read branch). Add an operator runbook section for issuing and reviewing grants that states plainly that no customer-facing view is a complete answer, so 'who else can see our compensation' remains an operator function. Update persona-capabilities.md to flip the planned HR records row, external-credentials.md for the KMS change, operational-documents-storage.md for the PII reclassification, and link this plan from the operations_data_capture progress table."
    status: pending
isProject: false
---


# Staff & employment (IWMS people layer)

> **Umbrella plan.** Like [operations_data_capture](operations_data_capture_29dd907a.plan.md), this is larger than one session. Each workstream below gets its own focused sub-plan. Link this plan from the `staff` row of the operations plan's progress table when work starts.

## Progress

Update the Notes column as each workstream ships — migration numbers, feature keys, route paths, and any decision that changed during implementation. This table is the durable record; the frontmatter todos only track status.

| Workstream | Status | Notes |
| --- | --- | --- |
| KMS field-level encryption (`crypto-kms`) | Not started | `EncryptedFieldService` + `kms:Encrypt` IAM; migrate `external_credential` off Secrets Manager. Prerequisite for SSN. |
| Vocabularies + `record_only` status (`staff-vocab`) | Not started | Staff vocabs in `@quiver/types`; `USER_PROVISIONING_STATUSES` code 4; JIT hardening. |
| Staff core (`staff-core`) | Not started | `staff_employment` / `staff_profile` / `staff_credential` / `staff_specialty`; `/api/staff`; `assertStaffVisible`. |
| Staff licenses (`staff-licenses`) | Not started | `staff_license`, person-level, reuses `LICENSE_STATUSES`. |
| Staff web (`staff-web`) | Not started | `/operational/staff` roster + detail; nav; feature seeding; location embed. |
| Sensitive access control (`sensitive-access-control`) | Not started | `staff_sensitive_grant` + `resolveSensitiveDataAccess` capability + operator grant API. **Must land before `staff-sensitive`.** |
| Grant lifecycle (`sensitive-grant-lifecycle`) | Not started | `reconcileSensitiveGrants` sweep on org-graph mutation; auto-revoke orphans. |
| Grant surfaces (`sensitive-grant-surfaces`) | Not started | Operator admin page; customer self-audit view; isolation test suite. |
| Compensation & sensitive identity (`staff-sensitive`) | Not started | `staff_compensation` / `staff_benefit` / `staff_sensitive_identity`; audited reveal. |
| Staff documents (`staff-documents`) | Not started | `DOCUMENT_HOST_TYPES` code 6 + `hr_record` type; PII reclassification. |
| Cross-entity links (`staff-links`) | Not started | Equipment-assigned panel; `vendor_contract_staff` applies-to-staff join. |
| Roster bulk import (`staff-import`) | Not started | Optional. No compensation or SSN columns. |
| Docs (`staff-docs`) | Not started | New `docs/staff-and-employment.md` + operator runbook; update three existing docs. |

## Goal & scope boundary

Capture and manage practice **people** data — who works where, in what role, with what credentials and licenses, at what compensation — as the permanent operational source of truth. This closes the staff gap the IWMS build deliberately left open.

- **In scope:** operations stage only. Roster, employment lifecycle, credentials/licenses, location assignment, gated compensation and sensitive identity, staff documents, and the deferred `applies_to_staff` / equipment-assignment links.
- **Out of scope:** acquisition and integration stages (no `acqStaffOverview` equivalent, no diligence snapshots), the `ops_task` worklist module (confirmed deferred to its own plan), structured per-location scheduling, provider productivity / wRVU, onboarding-offboarding workflow engines, payroll and bank data.
- **Not adopted:** the prototype's noun/attribute engine. Normal normalized TypeORM entities throughout.

## Decisions (settled)

- **Identity: user-centric.** A staff member *is* a `user` row. No third person type. This preserves the existing `user_org_membership` → `cdr_ehr_user` EHR link, `user_location` assignment, and `equipment.assigned_to_user_id`, and avoids a staff/user/EHR-user dedup problem.
- **Two independent lifecycles.** Platform access (`user.provisioning_status`, `user.deactivated_at`) and employment (`staff_employment.employment_status`, `ended_on`) never cascade into each other. This is what makes "never used the system" and "former user, former staff" both representable.
- **Person-level vs org-level split.** Facts that follow the human across portfolio practices (NPI, credentials, specialties, state licenses, SSN, DOB) hang off `user_id` with no `org_id`. Facts that belong to a job (title, class, employment type, dates, comp) hang off `(user_id, org_id)`.
- **Sensitive data:** compensation and SSN/DOB are **not** protected by feature flags alone. They require an explicit, non-inheritable, per-practice grant row issued by a platform operator. See the dedicated section below. No bank/payroll data.
- **Encryption:** new KMS field-level encryption, not Secrets Manager per person. Secrets Manager at roughly $0.40/secret/month does not scale to per-head or per-portal secrets, so `external_credential` migrates to the same mechanism as part of this effort.
- **Roster UX:** new `/operational/staff` behind `operational.staff.manage`. `/users` stays access administration. Both read the same `user` rows.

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
  user -.-> equip
  grant ==>|"sole authorization for"| comp
  grant ==>|"sole authorization for"| sens
```

**Authorization invariant.** Org-scoped tables filter on `org_id IN resolveOpsScopeOrgIds(...)` exactly like [equipmentController.ts](apps/api/src/controllers/equipmentController.ts). Person-level tables have no `org_id`, so every read/write goes through one new helper — `assertStaffVisible(dataSource, principal, userId)` — which requires an active `user_org_membership` or `staff_employment` row for that user inside the caller's ops scope. Writes additionally require `full` access via `resolveOpsWriteTarget`.

## Provisioning status: the "never invited" case

Add a fourth code to [userProvisioningStatuses.ts](packages/types/src/userProvisioningStatuses.ts):

```ts
{ code: 4, key: 'record_only', name: 'Staff record only',
  description: 'Manually created staff record. No platform access and no invitation sent.' }
```

`user.email` is nullable and globally unique, and `first_name` / `last_name` are NOT NULL, so a `record_only` row needs only a name. Transitions: `record_only` → `invited` when an email is added and an invite is issued (reuse `PATCH /api/users/:slug`, which already does this for `ehr_imported`), then → `active` on first Cognito bind.

Two safety items that must be explicit tasks:
- Audit the JIT path in `onAuthSuccess.ts` so a `record_only` user whose work email happens to match an active auth domain cannot silently become `active` without a deliberate invite.
- `GET /api/users` and [UserList.tsx](apps/web/src/components/users/UserList.tsx) need a `record_only` badge and filter so HR-only records aren't mistaken for pending invites.

## Data model

**`staff_employment`** — org-scoped job record; multiple spans per `(user_id, org_id)` allow rehire. One active span per pair, enforced in the service layer (MySQL has no partial unique index).
`org_id`, `user_id`, `staff_class` (clinical / non_clinical), `job_title`, `employment_type`, `employment_status` (active / on_leave / terminated), `hired_on`, `ended_on`, `termination_reason`, `work_phone` + `work_phone_ext`, `manager_user_id` (nullable self-ref, reporting line), `location_schedule_notes` (free text, mirrors the prototype's `locationSchedule`), `notes`, plus slug / `deactivated_at` / timestamps.

**`staff_profile`** — 1:1 on `user_id`, no `org_id`: `preferred_name`, `personal_email`, `personal_phone`, `npi_number`, `notes`.

**`staff_credential`** and **`staff_specialty`** — normalized child rows on `user_id`, composite PK with the coded value. Replaces the prototype's `multiselect` arrays.

**`staff_license`** — person-level, many per person (state x type): `user_id`, `license_type` (credential vocab), `state`, `license_number`, `issuing_authority`, `issued_on`, `expires_on`, `status`, `notes`. Reuses the existing [LICENSE_STATUSES](packages/types/src/licenseStatuses.ts) — `active` / `pending_renewal` / `expired` already match the prototype exactly.

**`staff_compensation`** — org-scoped, effective-dated history: `org_id`, `user_id`, `effective_on`, `ended_on`, `base_salary_cents`, `hourly_rate_cents`, `commission_notes`. Money as signed integer cents per convention. Access controlled exclusively by `staff_sensitive_grant`.

**`staff_benefit`** — child of `staff_compensation`, one row per enrolled benefit code. Inherits the same access control as its parent comp row.

**`staff_sensitive_identity`** — 1:1 on `user_id`: `ssn_ciphertext` (varbinary), `ssn_last4`, `date_of_birth`. SSN never returned in list or detail payloads; only via an audited reveal endpoint.

**`staff_sensitive_grant`** — the authorization table. See the access control section below.

**Location assignment** reuses `user_location`. Add one additive column, `is_primary`, so primary-site reporting works. No new join table.

### Field cuts from the prototype

- `firstName`, `lastName`, `email`, `phone`, `status` — already on `user` / handled by `employment_status`. Do not duplicate.
- `practice` relationship — implicit in `staff_employment.org_id`.
- Two nouns (`clinicalStaff` / `nonClinicalStaff`) collapse into one table with a `staff_class` discriminator; the roster UI still presents two views. This also rejects the prototype's own doc recommendation to keep them separate, because the field sets differ by only three columns.
- `benefits` as a free multiselect becomes the `staff_benefit` child table tied to a comp record, since benefits are an employment fact with an effective date.
- `salary` + `commissionStructure` move out of the main record into gated `staff_compensation`.

### Additions beyond the prototype

`manager_user_id` reporting line, employment spans with `ended_on` / `termination_reason`, effective-dated comp history, `user_location.is_primary`, and SSN / DOB.

## Vocabularies (new in `@quiver/types`)

Coded `BY_CODE` / `BY_KEY` vocabularies with type guards, following [licenseStatuses.ts](packages/types/src/licenseStatuses.ts): `STAFF_CLASSES`, `STAFF_EMPLOYMENT_TYPES` (full_time / part_time / contractor), `STAFF_EMPLOYMENT_STATUSES` (active / on_leave / terminated), `STAFF_TERMINATION_REASONS`, `STAFF_CREDENTIALS` (aud / his / hid / ha_tech / intern / other), `STAFF_SPECIALTIES` (pediatric / tinnitus / cochlear / vestibular / hearing_aids), `BENEFIT_TYPES`. Reuse `LICENSE_STATUSES` and `US_STATES` rather than adding staff variants.

## Feature keys

- `operational.staff.manage` — roster, employment, credentials, licenses, assignments. Default on for `practice_manager`, `org_admin`, `org_user`, matching the other `operational.*` keys in [featureAccessDefaults.ts](packages/types/src/featureAccessDefaults.ts).
- `operational.staff.sensitive.view` — **nav/UI visibility only, plus a per-org kill switch.** It is never sufficient for data access. Default **off for every role**, so enabling it is always a deliberate per-org override.

Seed both via a `feature_default` migration following the [1745645100018-OperationalFeatures.ts](apps/api/src/migrations/1745645100018-OperationalFeatures.ts) snapshot pattern.

## Compensation & sensitive identity access control

The requirement: a user in network N covering practices A and B must never see practice B's compensation without being specifically granted it. A feature key cannot deliver that, because feature resolution is per `(org_type, role_key, feature_key)` against the **effective org** — a network `org_admin` with the key enabled would pass the gate once and then read whatever the query returns. And the query is the real problem: `resolveOpsScopeOrgIds` returns every practice reachable by downward portfolio/holding BFS, so a normal IWMS-style aggregated read would return all of them in one result set.

There are three more implicit-access paths that a feature key does not close:

- `requireFeatureOrOperator` and `requireAnyFeatureOrOperator` let platform operators skip the resolver entirely for non-standalone features ([featureGuards.ts](apps/api/src/services/authz/featureGuards.ts) lines 70-73, 91-94).
- `CrossOrgAccessResolver.forPlatformAdmin` mints synthetic `accessLevel: 'full'` with `canAccessPhi: true` to any active org, with no traversal.
- Impersonation forces `canAccessPhi = true` as a break-glass, so PHI-style guards are not a defense here either.

### The grant table

`staff_sensitive_grant`: `grantee_user_id` (FK `user`), `subject_org_id` (FK `org`, **must be a practice org**), `data_class` (`compensation` | `sensitive_identity`), `access_level` (`view` | `manage`), `issued_by_user_id`, `issued_at`, `note`, `revoked_at`, `revoked_by_user_id`, `last_used_at`, timestamps. Unique on `(grantee_user_id, subject_org_id, data_class)`; re-issuing clears `revoked_at`.

Rules:

- **Per practice, never wildcard.** A grant names exactly one practice org. A network HR person needing 12 practices gets 12 rows, each independently revocable. `subject_org_id` pointing at a network is rejected at write time.
- **No inheritance, no traversal.** Grant resolution is a single indexed row lookup. It never consults `CrossOrgAccessResolver`, `resolveOpsScope`, org relationships, `manager_user_id`, or feature defaults.
- **No expiry.** Grants persist until explicitly revoked. The admin page is the review surface, and `last_used_at` makes stale grants visible.
- **Operators issue grants; customers never can.** Grant administration routes use `requireOperator`, consistent with `/api/orgs` and the auth-domain routes.
- **Operators can read compensation values** as part of platform administration, so the read path admits `isOperator(p)` as an explicit, documented, audited branch rather than an accidental bypass.
- **Two data classes, granted separately.** Payroll access does not imply SSN access.
- **Relationship premise is a hard block.** Issuance requires an active relationship path from the grantee's home org to the subject practice; no path means a 422, not a warning. The check asks only "is there a legitimate business relationship," so **any** completed path satisfies it regardless of access level — the grant itself is the authorization.
- **Stakeholder paths qualify.** A PE investor's user can be granted compensation access to practices within their portfolio. Two consequences follow. First, the compensation read path must **not** be gated on `canAccessPhi`, which stakeholder edges force to `false` — compensation is sensitive PII but it is not PHI, and gating on that flag would silently block the investor case. Second, compensation responses must therefore never carry PHI alongside them, since a principal reaching this data may be PHI-blocked elsewhere by design.
- **Stakeholder-path grants are read-only.** When the only qualifying path is a stakeholder edge, `access_level` is forced to `view`; investors can read compensation but never write it, preserving the read-only posture those orgs have everywhere else.
- **Grantee must be live.** The resolver also requires the grantee `user` to be active and their home-org membership active, so deactivating a user immediately inerts their grants without a separate revocation step.

### Keeping the relationship premise true over time

A hard block at issuance is necessary but not sufficient: the org graph is mutable, and the case that matters in a rollup is **divestiture**. If network N sells practice A, the `portfolio` edge is deactivated but the grant row survives, and N's HR user keeps reading A's payroll. The issuance check cannot see that coming.

The obvious fix — re-run the path check on every read — is the wrong one. It puts a BFS in the hot path of every compensation read, and more importantly it muddies the model: resolution is supposed to be one indexed row lookup precisely so it is auditable and cannot be widened by graph changes.

Instead, close the hole where it actually opens: **re-check grants whenever the org structure changes, and revoke the orphans.**

- **One reconciliation sweep, not per-site logic.** A single `reconcileSensitiveGrants(dataSource, actor, trigger)` re-evaluates the relationship premise for every active grant and revokes those that no longer hold. Call it from every org-graph mutation path — relationship create / update / deactivate, and `user.org_id` changes.
- **Why a sweep rather than targeted revocation at each mutation site:** graph changes have non-local effects. Deactivating one edge high in the tree can orphan grants several levels below it, and re-parenting a mid-level network can change reachability for many practices at once. Working out "which grants does this specific edit affect" requires the same reachability computation as just re-checking them all, so the targeted version is more code and more likely to miss a cascade. Grants number in the hundreds and relationship mutations are rare operator actions, so the sweep is cheap.
- **Attribution.** Revocations are attributed to the system with a `STAFF_SENSITIVE_GRANT_AUTO_REVOKED` audit event naming the triggering change, so a practice losing access is traceable to the structural edit that caused it.
- **Safety net.** The operator admin page independently flags any grant whose premise no longer holds, so if a future mutation path forgets to call the sweep, the result surfaces as a review item rather than silent standing access. A scheduled job is deferred; on-demand computation is enough at this scale.

This keeps resolution a single indexed row lookup, keeps the hard block at issuance, and removes the stale-access window. Note the sweep can only ever *remove* access, so it can never become a way to widen it.

### Enforcement: capability object, not a boolean

`resolveSensitiveDataAccess(dataSource, principal, subjectOrgId, dataClass)` returns either `null` or a `SensitiveDataAccess` capability object carrying `{ subjectOrgId, dataClass, accessLevel, source: 'grant' | 'operator' }`. Every function in the compensation and sensitive-identity repository takes that object as its **first required argument** and derives its `WHERE org_id` from `capability.subjectOrgId` rather than from any caller-supplied value. There is no code path that reads these tables without first constructing the capability for that specific practice, and the type system enforces it.

Supporting constraints:

- **Never aggregate.** Comp reads are always single-subject and require an explicit `orgSlug` query parameter. No comp field appears in any list response, portfolio rollup, dashboard, or export in v1.
- **Separate DTOs.** `StaffResponse` has no compensation fields at all, so a frontend or serializer bug cannot leak them. `StaffCompensationResponse` is a distinct type returned only by the comp endpoints.
- **Module boundary test.** Assert that only the compensation service imports the `StaffCompensation` / `StaffSensitiveIdentity` entities, so no controller can accidentally join them, and assert that `resolveOpsScopeOrgIds` is never referenced in those files.
- **Excluded from bulk import.** The `staff-import` template has no salary or SSN columns; paste import must not become a side door.
- **Integration tests for the exact scenario named in the requirement:** a network user with a grant on practice A gets 200 for A and 404-not-403 for practice B (404 avoids confirming that B has comp data at all), and a grant revoked mid-session takes effect on the next request with no caching.

### Audit

Every read is audited, not just reveals: `STAFF_COMPENSATION_VIEWED`, `STAFF_SSN_REVEALED`, `STAFF_SENSITIVE_GRANT_ISSUED`, `STAFF_SENSITIVE_GRANT_REVOKED`, `STAFF_SENSITIVE_GRANT_AUTO_REVOKED`, `STAFF_SENSITIVE_GRANT_LIST_VIEWED`, and a denial action for refused attempts. Details carry subject user slug, subject org slug, and data class — **never amounts, DOB, or SSN**, because the redaction regex in `AuditLogWriter.ts` matches only `password|token|secret` and would not catch `ssn` or `salary`.

### Operator admin page

New page in the operator shell alongside `/admin/feature-access`, backed by operator-only routes. Capabilities: list grants by practice or by user, issue a grant (picking grantee user and subject practice, with a required note), revoke, review `last_used_at` to spot unused grants, and see grants flagged as having lost their relationship premise. This is the only surface with the complete picture.

### Customer self-audit view (read-only)

Customers get a read-only list of who can see a practice's compensation. The governing principle is **you never see upward**: the point is to stop a practice admin from learning the names of investors and parent-org executives merely because those people can see the practice's payroll.

- **Filter rule:** show grants whose grantee's **home org** (`user.org_id`) is at or below the *viewer's own home org*, computed as `resolveOpsScopeOrgIds(viewerHomeOrgId)`. A practice admin therefore sees only their own practice's people; a network admin sees network and portfolio-practice people but never investors above the network.
- Home org rather than membership is deliberate. A network HR person may well hold a membership at the practice, and a membership-based filter would surface them — exactly the disclosure this is meant to prevent.
- **Access rule:** the caller must be an admin and the subject practice must be in `resolveOpsScopeOrgIds(viewerHomeOrgId)`. Because an org is in its own ops scope, one rule covers both the practice admin and the network admin case.
- **No comp values.** This view lists people, not payroll. It neither requires nor implies any grant.
- **Hidden rows stay fully hidden.** No total counts, no "showing 3 of 12", no pagination metadata computed before filtering, and no static hint that upstream grantees may exist. The response must be built *from* the filtered query rather than filtered from a full one, so the omission cannot be detected.
- Reads emit `STAFF_SENSITIVE_GRANT_LIST_VIEWED`.

Note that this view does use `resolveOpsScope`, which the grant resolver is forbidden from touching. That is not a contradiction: this is a listing filter on a page that displays no compensation values and confers no access. The prohibition applies to the authorization path for the data itself.

State plainly in the operator runbook that no customer-facing view is a complete answer — only the operator page shows every grant on a practice.

## Prerequisite: KMS field-level encryption

The existing sensitive-value pattern stores one Secrets Manager secret per record ([ExternalCredentialSecretWriter.ts](apps/api/src/services/externalCredentials/ExternalCredentialSecretWriter.ts)). That is the wrong shape for per-person and per-portal secrets on cost grounds, so build the replacement first and migrate the existing consumer.

New `EncryptedFieldService` using `@aws-sdk/client-kms` (no KMS usage exists in the repo yet) with **direct Encrypt/Decrypt** against the central CMK — SSNs and passwords are far under the 4 KB limit, so no envelope/AES-GCM code is needed. Bind each ciphertext to its record with a KMS **encryption context** (`{ env, purpose, subjectSlug }`) so a ciphertext copied between rows or orgs fails to decrypt, and every decrypt lands in CloudTrail with that context. Add `kms:Encrypt` to [api-task-role.policy.json](docs/iam/api-task-role.policy.json), which currently grants only `Decrypt` and `GenerateDataKey`.

Then migrate `external_credential`: expand with `password_ciphertext`, backfill from Secrets Manager, contract by dropping `password_secret_arn` and force-deleting the secrets. Keep `password_preview`, the rotation history table, the `EXTERNAL_CREDENTIAL_REVEALED` audit action, and `Cache-Control: no-store`. Leave `org_ehr_connection` and `auth_domain` secrets on Secrets Manager — those are one-per-org and not a cost problem. While in the reveal path, close the documented rate-limiting gap in [external-credentials.md](docs/external-credentials.md).

## Reveal pattern for SSN

Copy the proven external-credential mechanics: `POST /api/staff/:userSlug/ssn/reveal?orgSlug=...`, authorized by a `sensitive_identity` capability for that practice, emitting `STAFF_SSN_REVEALED` with no plaintext in `details` and responding with `Cache-Control: no-store`. Frontend holds the value in local React state via a `useMutation` with no cache write, mirroring [ExternalCredentialRowActions.tsx](apps/web/src/components/operational/ExternalCredentialRowActions.tsx). Lists and detail views show `ssn_last4` only, and only to holders of the capability.

## API surface

`/api/staff` mounted in [app.ts](apps/api/src/app.ts), router gated per the [featureGuards.ts](apps/api/src/services/authz/featureGuards.ts) helpers:

- `GET /api/staff` — ops-scope-aggregated roster. Filters: `staffClass`, `employmentStatus`, `locationId`, `ownerPracticeSlug`, `includeFormer`, search.
- `GET|POST /api/staff`, `GET|PATCH|DELETE /api/staff/:userSlug` — create provisions a `record_only` user plus employment span in one transaction.
- `POST /api/staff/:userSlug/invite` — thin delegate to the existing user invite flow; no duplicate invite logic.
- `POST /api/staff/from-ehr-user` — delegate to `ensurePlatformUserForEhrUser`, then attach an employment record.
- `.../licenses`, `.../credentials` sub-resources.

Sensitive sub-resources are deliberately shaped differently — single-practice, explicit, never aggregated:

- `GET|POST|PATCH /api/staff/:userSlug/compensation?orgSlug=...` — `orgSlug` is **required**, not defaulted from the session, so the practice being accessed is always explicit in the request and the audit record.
- `POST /api/staff/:userSlug/ssn/reveal?orgSlug=...`
- `GET|POST|DELETE /api/admin/staff-sensitive-grants` — operator-only grant administration.
- `GET /api/staff/compensation-access?orgSlug=...` — customer self-audit list, admins only, filtered so grantees above the viewer's own org are invisible.

## Web surface

New `/operational/staff` list plus `/operational/staff/:userSlug` detail, using `DataTable` from `@quiver/core-ui`, react-hook-form with `zodResolver`, `OwnerPracticePicker` for network context, and TanStack Query hooks keyed on `xOrgContext` — the [EquipmentManagementView.tsx](apps/web/src/components/operational/EquipmentManagementView.tsx) / [EquipmentForm.tsx](apps/web/src/components/operational/EquipmentForm.tsx) pair is the template.

Roster columns: Name, Class, Job title, Employment, Status, Locations, Credentials, Platform access badge (`record_only` / Invited / Active / EHR-linked). Detail view sections: Person, Employment, Credentials & licenses, Locations, Documents, Equipment assigned. Nav lands in the Operational category of [navRegistry.tsx](apps/web/src/shells/navRegistry.tsx) as its own group, not under Directory.

Compensation and Sensitive identity are **separate lazily-loaded panels**, not sections of the main detail payload. They fetch only when opened, on their own query keys that include the subject practice slug, and they render an explicit "no access to this practice's compensation" state rather than an error toast. Because a staff member can hold employment at more than one practice in a portfolio, the panel is per-employment-record, so a viewer with a grant on practice A and none on practice B sees exactly one panel populated.

Also embed a staff list on the location detail page, filtered by `user_location`, matching how the prototype surfaces staff at a location.

## Documents

Add `staff` as code 6 to [documentHostTypes.ts](packages/types/src/documentHostTypes.ts) plus host resolution in `documentController.ts`, and add an `hr_record` type to [documentTypes.ts](packages/types/src/documentTypes.ts). Reuse the existing presigned S3 flow and CMK bucket unchanged — but staff documents (offer letters, I-9s, credential copies) are sensitive PII, so gate staff-hosted documents behind the staff feature key and correct the blanket "non-PHI operational" classification in [operational-documents-storage.md](docs/operational-documents-storage.md).

## Compliance

Region lock us-east-2/us-west-2, central CMK for both S3 and the new KMS encryption, IAM roles only, no `_sandbox` in tests, synthetic fixtures only. SSN plaintext must never reach `audit_log.details`, application logs, or any client cache; note that the redaction regex in `AuditLogWriter.ts` matches `password|token|secret` and will **not** catch an `ssn` or `salary` key, so these paths must be safe by construction rather than relying on redaction.

The grant model is also the HITRUST story for this data: least privilege by explicit named authorization, separation of the grant-administration surface from the customer surface, full read accountability rather than write-only auditing, and a queryable answer to "who could see this practice's compensation, and when did they last look."

## Sequencing

1. `crypto-kms` — `EncryptedFieldService` + IAM/infra + migrate `external_credential` off Secrets Manager. Independently valuable; good candidate for its own session first.
2. `staff-vocab` — vocabularies, Zod schemas, DTOs, `record_only` provisioning status and its JIT/Users-page hardening.
3. `staff-core` — employment/profile/credential/specialty entities, migration, `/api/staff`, `assertStaffVisible`, ops-scope wiring.
4. `staff-licenses` — `staff_license` entity + API.
5. `staff-web` — roster, detail, forms, nav, feature seeding, location-detail embed.
6. `sensitive-access-control` — `staff_sensitive_grant`, the `resolveSensitiveDataAccess` capability resolver, operator-only grant API with the hard-blocked issuance rule. **Lands before any sensitive data exists**, so there is never a window where comp rows are readable under weaker rules.
7. `sensitive-grant-lifecycle` — auto-revoke on graph change plus the reconciliation view.
8. `sensitive-grant-surfaces` — operator admin page, practice self-audit view, audit actions, cross-practice isolation suite.
9. `staff-sensitive` — compensation + benefits + SSN/DOB tables and endpoints, built strictly on top of the capability resolver.
10. `staff-documents` — staff host type and HR document types.
11. `staff-links` — equipment-assigned panel on staff detail, and the deferred `vendor_contract_staff` applies-to-staff join.
12. `staff-import` — optional bulk paste roster import following [locationImportService.ts](apps/api/src/services/operational/locationImportService.ts); high value for onboarding acquired practices. No compensation or SSN columns.
13. `staff-docs` — new `docs/staff-and-employment.md`, plus updates to `persona-capabilities.md` (flip the planned HR row), `external-credentials.md`, and `operational-documents-storage.md`.
