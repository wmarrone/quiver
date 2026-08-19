# Access control audit

> Audience: engineering. Internal map of every mechanism that grants, denies, hides, or
> redirects a capability. Not operator documentation — do not add to the operator-docs
> manifest.
>
> Related: [Features, roles, and shells](features-roles-and-shells.md),
> [Identity & Authentication — Architecture](identity-and-auth-architecture.md),
> [Organization multi-capacity, collections, and lifecycle](org-multi-capacity-and-lifecycle.md).
>
> Snapshot of the repository as of 2026-08-19. If the code disagrees with this file, the
> code wins and this file is stale.

This document does not recommend a fix. It maps every gate to a concern, catalogues
the places those concerns disagree with each other, and lists the product decisions
that have to be settled before any of them can be changed.

**Remediation (2026-08-19).** Decisions D1, D2-A, D4-A, and D5-A are implemented.
Capability is the acting user's own-org grant checklist (`org_feature_grant`).
`/api/me/feature-access` and every route guard share `resolveEffectiveFeatures`.
Operators hold real Platform grants. Shells are cosmetic. C1–C10 below are
**resolved**; the inventory in §2 is the pre-remediation snapshot.

---

## Table of contents

1. [Taxonomy](#1-taxonomy)
2. [Gate inventory](#2-gate-inventory)
3. [Grant creation pipeline](#3-grant-creation-pipeline)
4. [Contradiction catalogue](#4-contradiction-catalogue)
5. [Presentation masquerading as policy](#5-presentation-masquerading-as-policy)
6. [Open decisions](#6-open-decisions)

---

## 1. Taxonomy

Every mechanism in this audit belongs to one of six concerns. The ones that do not
fit, or that claim one concern while enforcing another, are the problem.

| Concern | Question it answers | Should be authoritative? |
|---|---|---|
| **Capability grant** | May this capability exist for this org and role? | Yes — one answer, used by API and UI |
| **PHI permission** | May this person see patient data in this context? | Yes — independent of grant |
| **Row scope** | Which rows of a granted capability? | Yes — a filter on top of grant, not a grant |
| **Identity precondition** | Is there a valid session at all? | Yes — not an access axis |
| **Configuration invariant** | May this grant or relationship even be saved? | Yes — write-time only |
| **Presentation** | How is a granted, permitted, in-scope capability labeled and grouped? | No — must not remove reachability |

A seventh category appears in the inventory because it exists today: **operator
identity**. It is not one of the six. It is the signed-in actor being a
non-impersonating platform admin. Several API gates treat that identity as a
universal bypass of the grant axis.

---

## 2. Gate inventory

Grouped by concern. Each entry lists the input it keys off and the failure mode it
produces. File paths are relative to the repository root.

### 2.1 Capability grant

These decide whether a feature key is on for the current principal.

| Gate | File | Keys off | Failure |
|---|---|---|---|
| Type defaults lookup | [`apps/api/src/services/featureAccess/FeatureAccessResolver.ts`](../apps/api/src/services/featureAccess/FeatureAccessResolver.ts) 89–97 | `feature_default` rows for `orgType` + principal `roleKeys` with `enabled = true` | Absence = denied |
| Per-org overrides | same file, 75–87 and 104–120 | `org_feature_override` for home/effective org; role-specific beats `*`; any role-specific `enabled = true` wins over denies | Override `false` denies; override `true` grants |
| Cross-org deny-only kill switch | same file, 59–72 | When `isCrossOrg`, a target-org override that merges to `false` | Feature denied even if home org grants it. Target-org `true` does **not** grant |
| Operator truncation in `getAccess` | same file, 26–29 | `isOperator(p)` | `/api/me/feature-access` returns only `platformStandalone` keys |
| Operator short-circuit in `isFeatureEnabled` | same file, 39–42 | `isOperator && !isPlatformStandaloneFeature` | Returns `false` without a DB lookup |
| `requireFeature` | [`apps/api/src/services/authz/featureGuards.ts`](../apps/api/src/services/authz/featureGuards.ts) 31–51 | Resolver result | 403 `/problems/forbidden`. Operators fail here on every non-standalone key, by design |
| `requireFeatureOrOperator` | same file, 60–75 | `isOperator && !platformStandalone` → pass; else `requireFeature` | 403 `/problems/forbidden` for customers; operators bypass non-standalone keys with no grant |
| `requireAnyFeatureOrOperator` | same file, 81–110 | Operator bypasses only when **none** of the listed keys is `platformStandalone` | 403 `/problems/forbidden` |
| `isFeatureEnabledForOrg` | [`apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts`](../apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts) | Owner-org grant, no principal | Used on guest claim: 400 `/problems/guest-link-invalid` if `guest-workflow-access` is off |
| Feature Access admin UI (platform column filter) | [`apps/web/src/routes/admin/feature-access/platformFeatureAccessUi.ts`](../apps/web/src/routes/admin/feature-access/platformFeatureAccessUi.ts) 4–20 | `isPlatformStandaloneFeature` when column org type is Platform | Hides non-standalone toggles in the matrix. Presentation of the grant editor, not a runtime gate |
| Wizard skip list | [`packages/types/src/orgWizard.ts`](../packages/types/src/orgWizard.ts) 96–102 | Hardcoded skip of `org-admin.users.manage` and `bullseye.simulator`, plus any `admin`-family key | Those keys never get `*` override rows at org create; they fall through to type defaults |

`platformStandalone` keys, from [`packages/types/src/featureCatalog.ts`](../packages/types/src/featureCatalog.ts) 186–251:

- `acquisitions.summary`
- `acquisitions.pnl-summary`
- `acquisitions.parameters`
- `vcp.calculator`
- `bullseye.simulator`

Runtime precedence in `FeatureAccessResolver.computeFeature` (54–98):

1. If cross-org, a target-org override that merges to `false` → deny (kill switch).
2. Home/effective-org overrides for the principal's role keys plus `*`.
3. Type defaults: any matching `feature_default` row with `enabled = true`.
4. Otherwise denied.

`mergeOverrides` (104–121): role-specific rows beat `*`, and among role-specific rows
**enabled wins** — one `enabled = true` for any applicable role grants access before
any deny is considered. The `*` row is consulted only when no role-specific row exists.

**`feature_default` is allow-only.** The defaults query filters `enabled: true`
(89–96), so an `enabled = false` row in `feature_default` is not a deny — it is
indistinguishable from no row. Only `org_feature_override` can express a deny, and
the only writer of deny rows is the org wizard (§3.3); neither admin editor can
produce one (C10).

`isOperator` is `homeIsAdmin && homeOrgType === platform && actingAsUserId == null`
([`apps/api/src/services/authz/operatorAccess.ts`](../apps/api/src/services/authz/operatorAccess.ts) 12–14).
Impersonation makes `isOperator` false, so the resolver then uses the target user's
identity.

### 2.2 PHI permission

These decide whether the current context may see patient data. Independent of whether
a clinical feature is granted.

| Gate | File | Keys off | Failure |
|---|---|---|---|
| Home-org default | [`apps/api/src/middleware/principal.ts`](../apps/api/src/middleware/principal.ts) 94 | Always `true` for the home org | None |
| Cross-org from graph | [`apps/api/src/middleware/orgContext.ts`](../apps/api/src/middleware/orgContext.ts) 92; [`apps/api/src/services/authz/CrossOrgAccessResolver.ts`](../apps/api/src/services/authz/CrossOrgAccessResolver.ts) 36–37, 128–130 | `true` iff at least one completed path of depth ≤ 5 (`MAX_HIERARCHICAL_DEPTH`, 27) avoids a stakeholder edge | Sets `canAccessPhi` on the principal |
| Operator cross-org grant | `CrossOrgAccessResolver.ts` `platformGrant` 52–53, 180–195 | `isOperator` (passed as `isPlatformAdmin` from `orgContext.ts` 67) | Short-circuits the graph entirely: returns `accessLevel: 'full'`, `canAccessPhi: true`, `relationshipContext: -1` for **any** active org. See §2.7 |
| Impersonation break-glass | [`apps/api/src/middleware/impersonation.ts`](../apps/api/src/middleware/impersonation.ts) 124–128 | Impersonation success | Force-sets `canAccessPhi = true` regardless of the graph |
| `requirePhiAccess` | [`apps/api/src/services/authz/withinOrg.ts`](../apps/api/src/services/authz/withinOrg.ts) 55–74 | `p.canAccessPhi` | 403 `/problems/phi-restricted-context`; audit `PHI_ACCESS_DENIED` |
| Inline PHI checks | [`apps/api/src/controllers/bullseyeController.ts`](../apps/api/src/controllers/bullseyeController.ts) 104–112, 163–171; [`apps/api/src/controllers/arrowSpeechIndexController.ts`](../apps/api/src/controllers/arrowSpeechIndexController.ts) 78–82 | `canAccessPhi !== true` | 403 `/problems/forbidden` (not the phi-restricted type) |
| Workflow / questionnaire PHI | [`apps/api/src/controllers/workflowsController.ts`](../apps/api/src/controllers/workflowsController.ts) 563–571; [`apps/api/src/routes/questionnaires.ts`](../apps/api/src/routes/questionnaires.ts) 234–236 | `isPhi && !canAccessPhi` | 403 `/problems/phi-restricted-context` |
| CDR field redaction | [`apps/api/src/controllers/cdrInvoiceSerialize.ts`](../apps/api/src/controllers/cdrInvoiceSerialize.ts) and [`cdrPaymentSerialize.ts`](../apps/api/src/controllers/cdrPaymentSerialize.ts) `patientSummaryRef`; patient get in `cdrPatientController` | Per-request `canPhi` | Demographics, notes, measure `data`, captures redacted; `rawPayloadAccess: 'denied'` |
| `RequirePhiAccess` (web) | [`apps/web/src/routes/RequirePhiAccess.tsx`](../apps/web/src/routes/RequirePhiAccess.tsx) 10–34 | `sessionCanAccessPhi` = `principal.canAccessPhi !== false` | In-page "Not available in this organization context" panel |
| PHI nav filter | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts) 129–131 | `isPhiFeatureKey && !canAccessPhi` | Hides nav item. Combined with `isShellPathAllowed`, also removes reachability |
| In-page `rawPayloadAccess` | Bullseye and clinical-review components | Per-record API field | Hides measure pickers, compute, raw JSON, notes. Presentational within an already-reachable route |

PHI feature keys on the client
([`apps/web/src/lib/phiFeatures.ts`](../apps/web/src/lib/phiFeatures.ts) 4–8):
`cdr.clinical-review.read`, `bullseye.viewer`, `bullseye.simulator`,
`guest-workflow-access`.

Stakeholder edges never produce `canAccessPhi = true`. The rule lives in
[`CrossOrgAccessResolver.ts`](../apps/api/src/services/authz/CrossOrgAccessResolver.ts):
BFS carries `pathContainsStakeholder` (116–117, seeded false at 81), and
`bestCanAccessPhi` is set only when a path reaches the target without one (128–130),
then returned at 173. `isStakeholderContextCode` is
[`relationshipTypeRules.ts`](../packages/types/src/relationshipTypeRules.ts) 46–48.
`crossOrgPolicy.ts` holds only the access-level lattice (`rankAccess`,
`morePermissive`, `leastPermissive`, `accessAlongEdge`) and has no PHI logic.

A Network user looking into a practice through a stakeholder path can therefore have
clinical features granted from the Network and still be PHI-denied.

### 2.3 Row scope

These filter which rows a granted capability returns. They must not be confused with
the grant itself.

| Gate | File | Keys off | Failure |
|---|---|---|---|
| Nonclinical scope attach | [`apps/api/src/services/authz/resolveNonclinicalScope.ts`](../apps/api/src/services/authz/resolveNonclinicalScope.ts) `resolveNonclinicalScopeForIdentity` 71–131, `attachNonclinicalScope` 180–185 | `orgUsesNonclinicalGrants`, membership `nonclinical_scope`, `user_operating_unit_grant` | Sets `unrestricted` / `none` / `units{…}` on the principal |
| Operator scope override | [`apps/api/src/middleware/orgContext.ts`](../apps/api/src/middleware/orgContext.ts) 93–94 | `isOperator` on a cross-org request | Replaces whatever scope was attached with `unrestricted`. See §2.7 |
| Cross-org scope intersect | `resolveNonclinicalScope.ts` `intersectNonclinicalScopeWithOrg` 135–160, called from `orgContext.ts` 95–100 | Non-operator principal whose scope `kind` is `units` | Narrows unit grants to those belonging to the target org |
| Empty grant | same file, `assertNonclinicalAccess` 204–218 | `kind === 'none'` | 403 `/problems/operating-unit-scope-required` |
| Practice-wide required | same file, `assertUnrestrictedNonclinical` 222–239 | `kind === 'units'` on an org-wide write (VCP plans) | 403 `/problems/forbidden` |
| Out-of-unit concealment | same file, `sendOutOfUnitScopeNotFound` 268–269 | Location / unit / equipment / contract / license / document / credential / RPT outside the grant | **404** `/problems/not-found` (deliberate; do not confirm the other unit exists) |
| List filtering | equipment, vendor contracts, ops licenses, documents, credentials, locations, RPT controllers | `inScopeLocationIds` and `rowVisibleByLocationAndCoverage` (`resolveNonclinicalScope.ts` 53, 282); `equipmentVisibleInNonclinicalScope` and `hostVisibleInNonclinicalScope` ([`nonclinicalHostScope.ts`](../apps/api/src/services/authz/nonclinicalHostScope.ts)) | Silent omission from lists |
| Grant-admin visibility | [`apps/api/src/services/authz/nonclinicalGrantService.ts`](../apps/api/src/services/authz/nonclinicalGrantService.ts) `subjectIsVisibleToCaller` 140–149 | Unit-scoped admin seeing a practice-wide subject | Silent omit from user list; **404** on direct get/patch/delete |
| Grant-admin write power | same file, `grantAdminPower` 123–137, `grantWriteAllowed` 183–214, `forbidGrantWrite` 248–266 | `grantAdminPower` = `any` / `subset` / `none` | 403 `/problems/forbidden` |
| Ops-scope / master-data org boundary | `resolveOpsScopeOrgIds`, `resolveMasterDataScopeOrgIds` | Effective org's operational graph | Slug outside the graph → 404 |
| Cross-org IWMS write | [`apps/api/src/services/operational/opsScopeWriteTarget.ts`](../apps/api/src/services/operational/opsScopeWriteTarget.ts) 124–152 | `isOperator` bypass; else grant `accessLevel === 'full'` and support-service effective type | 403 `/problems/cross-org-denied`; out-of-portfolio slug → 404 |
| VCP plan unit binding | [`apps/api/src/services/vcp/vcpPlanService.ts`](../apps/api/src/services/vcp/vcpPlanService.ts) 919–939 | Cross-org `full` grant, ops-scope org ids, `isOperator` | `VcpPlanForbiddenError` → 403 `/problems/cross-org-denied` |
| Client nonclinical nav | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts) 102–112, 234–236 | `nonclinicalScopeKind` | `none` hides all business-family nav except `vcp.calculator`; `units` hides `acquisitions.*`; operational groups vanish when `none` |
| Client operational scope count | same file, 116–122, 237–240 | `operationalScopeOrgCount === 0` | Hides facilities and equipment nav |

Clinical / CDR / Bullseye / guest-workflow routes are documented as practice-wide and
must ignore `nonclinicalScope`. That is true of the API route guards. The **client**
still hides clinical nav for other reasons (see §5).

### 2.4 Identity precondition

Not an access axis. Listed so they are not confused with grants.

| Gate | File | Keys off | Failure |
|---|---|---|---|
| Session auth | [`apps/api/src/middleware/principal.ts`](../apps/api/src/middleware/principal.ts) 22–29 | Passport session | 401 `/problems/auth-required` |
| Deactivated user | same file, 38–45 | `user.deactivatedAt` | 401 `/problems/auth-required` |
| Missing / deactivated home org | same file, 49–56 | `resolveHomeOrgForUser` | 401 `/problems/auth-required` |
| Impersonation validity | [`apps/api/src/middleware/impersonation.ts`](../apps/api/src/middleware/impersonation.ts) 63–110 | Target exists, active, not a platform admin | Does not HTTP-deny. Silently terminates impersonation and continues as the operator |
| Cross-org header denied | [`apps/api/src/middleware/orgContext.ts`](../apps/api/src/middleware/orgContext.ts) 51–85 | Unknown slug or no graph grant | 403 `/problems/cross-org-denied` |
| Active-org membership | [`apps/api/src/controllers/meController.ts`](../apps/api/src/controllers/meController.ts) 161–189 | `userHasActiveMembership` | 403 `/problems/forbidden` or 404 |
| Guest session | [`apps/api/src/middleware/guestPrincipal.ts`](../apps/api/src/middleware/guestPrincipal.ts) 7–67 | Grant revoked/expired, assignment status | 401 `/problems/auth-required` |
| Guest claim / verification | [`apps/api/src/routes/guest.ts`](../apps/api/src/routes/guest.ts) | Token, OTP, knowledge lockout | 400 guest-link-invalid; 403 guest-verification-required / guest-verification-failed |
| `ProtectedRoute` | [`apps/web/src/routes/ProtectedRoute.tsx`](../apps/web/src/routes/ProtectedRoute.tsx) 6–33 | Session query, `needsOrgSelection` | Redirect `/auth/initiate` or `/auth/select-org` |
| Invite email domain | [`apps/api/src/services/users/DomainMatchValidator.ts`](../apps/api/src/services/users/DomainMatchValidator.ts) | Auth-domain membership (skipped for Platform) | 422 `/problems/domain-not-allowed` |
| Provider flag on non-practice | user / membership controllers | Org type | 422 `/problems/invalid-role` |
| CDR org eligibility | [`apps/api/src/services/cdrAccess.ts`](../apps/api/src/services/cdrAccess.ts) 26–33 | Org type eligible for CDR writes | 422 `/problems/cdr-org-not-eligible` |

The guest surface is a separate stack. It is mounted at **`/guest`**, not `/api/guest`,
with its own session cookie and its own principal middleware
([`apps/api/src/app.ts`](../apps/api/src/app.ts) 299), so none of the `/api` principal
stack, org-context middleware, or feature guards in this audit apply to it. Its only
grant check is `isFeatureEnabledForOrg` on claim
([`apps/api/src/routes/guest.ts`](../apps/api/src/routes/guest.ts) 84).

Unused helpers, defined but not mounted on any route:
`requireAdmin` and `requireOrgType` in
[`apps/api/src/services/authz/withinOrg.ts`](../apps/api/src/services/authz/withinOrg.ts)
29–48 and 77–99.

### 2.5 Configuration invariant

Write-time only. A request that would leave the data model in a forbidden state is
rejected before it is saved. These do not evaluate a principal's feature list.

| Gate | File | Keys off | Failure |
|---|---|---|---|
| Support Service clinical + all-BA | [`apps/api/src/services/featureAccess/supportServiceClinicalBa.ts`](../apps/api/src/services/featureAccess/supportServiceClinicalBa.ts) 41–54, 106–139 | Org type 5, clinical effectively enabled, every outgoing `support_service` edge `isHipaaBa` | 400 `/problems/bad-request` with `SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE` |
| Type-default PUT | [`apps/api/src/controllers/featureAccessInternalController.ts`](../apps/api/src/controllers/featureAccessInternalController.ts) 42–57 | Enabling a clinical default for org type 5 | Same 400 |
| Org-override PUT | [`apps/api/src/controllers/orgFeatureAccessController.ts`](../apps/api/src/controllers/orgFeatureAccessController.ts) 71–92 | Enabling clinical on a support-service org without all-BA edges | Same 400 |
| Wizard create | [`apps/api/src/services/orgs/createOrgFromScenario.ts`](../apps/api/src/services/orgs/createOrgFromScenario.ts) 412–436 | Clinical family on + missing BA or missing `support_client` | Rejected at create |
| Relationship create / patch / delete | [`apps/api/src/controllers/orgRelationshipController.ts`](../apps/api/src/controllers/orgRelationshipController.ts) | New or remaining support edges would break all-BA while clinical is on | 400 |
| Org type transition into support service | [`apps/api/src/controllers/orgController.ts`](../apps/api/src/controllers/orgController.ts) 447–458 | Clinical already enabled | 400 |
| Platform org mutations | same controller, 347–358, 529–536 | Type change or deactivate of the Platform org | 403 `/problems/forbidden` |

The BA invariant is a constraint on **what may be stored**, not on **what a user may
request**. Once clinical is granted and the edges are valid, runtime request gates
do not re-check BA.

### 2.6 Presentation (and presentation that has become policy)

These should only label, group, and order. Today several of them also decide whether
a URL is reachable. Section 5 lists each policy re-derivation. This table is the
full presentation surface.

| Gate | File | Keys off | Effect today |
|---|---|---|---|
| `pickShell` | [`apps/web/src/shells/pickShell.ts`](../apps/web/src/shells/pickShell.ts) 15–27 | `homeOrgType`, `orgType`, impersonation | Chooses operator / practice / portfolio. Not a gate by itself; every later nav rule keys off it |
| `NAV_SECTIONS.shells` | [`packages/types/src/featureCatalog.ts`](../packages/types/src/featureCatalog.ts) 81–112, 345–348 | Section `shells: ['operator']` | Organizations, Identity, Access, Docs omitted from practice/portfolio nav |
| `shouldIncludeFeature` | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts) 91–142 | Grant list plus org shape (see §5) | Hides nav items. Because of `isShellPathAllowed`, also removes reachability |
| `isShellPathAllowed` | [`apps/web/src/shells/buildShellNav.tsx`](../apps/web/src/shells/buildShellNav.tsx) 71–93 | Built nav URLs + `/reporting-hours` extra + operator `/admin/*` blanket | **Reachability derived from nav** |
| `shellDefaultPath` | same file, 38–54 | First nav URL; operator admin → `/admin/orgs`; empty nav → `/bullseye/simulator` | Landing and bounce target |
| `shellExtraAllowedPaths` | same file, 61–67 | `org-admin.locations.manage` | Adds `/reporting-hours` to the allowlist without putting it in nav. Evidence that nav ≠ grant |
| `ShellSelector` bounce | [`apps/web/src/shells/ShellSelector.tsx`](../apps/web/src/shells/ShellSelector.tsx) 174–178 (features from `scope: 'shell'`, 49) | `isShellPathAllowed` | Redirects disallowed paths to `shellDefaultPath` |
| `HomeRedirect` | [`apps/web/src/routes/HomeRedirect.tsx`](../apps/web/src/routes/HomeRedirect.tsx) 25–28 | `pickShell` + `shellDefaultPath` only (no allowlist check), features from `scope: 'shell'` | Resolves `/` and the catch-all `*` to the first nav item |
| `RequireFeatureLayout` / `RequireAnyFeatureLayout` | [`apps/web/src/routes/RequireFeatureLayout.tsx`](../apps/web/src/routes/RequireFeatureLayout.tsx), [`RequireAnyFeatureLayout.tsx`](../apps/web/src/routes/RequireAnyFeatureLayout.tsx) | `useFeatureAccessQuery({ scope: 'route' })` | In-page "Access denied" panel. Honest grant check — but can disagree with the shell allowlist |
| `AdminGate` | [`apps/web/src/routes/admin/AdminGate.tsx`](../apps/web/src/routes/admin/AdminGate.tsx) | `isOperatorSession` | Blocks `/admin/*` for non-operators |
| `PracticeOnlyGuard` | [`apps/web/src/routes/admin/orgs/[slug]/orgDetailUtils.tsx`](../apps/web/src/routes/admin/orgs/[slug]/orgDetailUtils.tsx) 17–34 | Fetched org `type` is practice | Redirects EHR / data-imports / cohort-cache for non-practice orgs |
| `buildOrgDetailNav` | [`apps/web/src/shells/buildOrgDetailNav.tsx`](../apps/web/src/shells/buildOrgDetailNav.tsx) 32–175 | Org type; feature checks only on Analytics | Nav only, on `/admin/orgs/:slug/…` |
| `buildOperationalGroups` | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts) 232–299 | Shell, `isPracticeGroup`, scope count | Relabels Practice vs Practices; adds Practice profile for practice-group CEs. Also feeds the allowlist |
| Feature Access query scope split | [`apps/web/src/hooks/useFeatureAccess.ts`](../apps/web/src/hooks/useFeatureAccess.ts) 6–23 | `scope: 'route'` sends `X-Org-Context`; `scope: 'shell'` does not | Nav and route guards can resolve against different orgs |

`RequirePlatformStaffLayout` exists
([`apps/web/src/routes/RequirePlatformStaffLayout.tsx`](../apps/web/src/routes/RequirePlatformStaffLayout.tsx))
but is unwired. Legacy VCP routes that would have used it are commented out in
[`apps/web/src/App.tsx`](../apps/web/src/App.tsx).

### 2.7 Operator identity (not one of the six)

These treat "non-impersonating platform admin" as a bypass. Most bypass the grant axis,
which is why `/api/me/feature-access` and the API can disagree for the same person — but
note that the bypass is not limited to grants: it also covers **PHI** and **row scope**,
so an operator is exempt on three of the six concerns at once. `isOperator` requires
`actingAsUserId == null`, so every row here stops applying the moment impersonation
starts (at which point C9 takes over on the PHI axis).

| Gate | File | Behavior |
|---|---|---|
| `requireOperator` | [`apps/api/src/services/authz/operatorAccess.ts`](../apps/api/src/services/authz/operatorAccess.ts) 40–59 | Whole routers: orgs, relationships, auth-domains, questionnaires, operator-docs, internal. 403 `/problems/forbidden` |
| `requireFeatureOrOperator` | see §2.1 | Passes without a grant for every non-standalone key |
| `requireAnyFeatureOrOperator` | see §2.1 | Passes without a grant only when the list contains no standalone key |
| `assertHostFeature` | [`documentController.ts`](../apps/api/src/controllers/documentController.ts) 95–104; same helper in [`externalCredentialController.ts`](../apps/api/src/controllers/externalCredentialController.ts) | `isOperator` returns true before the per-host feature key is resolved |
| Cross-org grant short-circuit | `CrossOrgAccessResolver.resolveAccess` 52–53 → `platformGrant` 180–195 | Skips the relationship graph for any active target org and hands back `full` + `canAccessPhi: true`. This, not a grant row, is what lets an operator set `X-Org-Context` to an org they have no edge to |
| Nonclinical scope override | [`orgContext.ts`](../apps/api/src/middleware/orgContext.ts) 93–94 | Forces `unrestricted`, discarding any unit scoping the operator's own memberships imply |
| `assertCrossOrgWriteAccess` | `opsScopeWriteTarget.ts` 130–131 | `isOperator` bypass |
| VCP plan bind | `vcpPlanService.ts` 919 | `isOperator` bypass |
| Document host-type filter | `documentController` `allowedDocumentHostTypeCodes` 75–93 | Returns `null` (no filter) for operators, so they see all host types |
| Impersonation start / candidates | `impersonationController` | `isOperator` required; cannot target a platform admin |
| Operator `/admin/*` blanket | `buildShellNav.tsx` 77–80 | Any `/admin` path allowed for `homeIsAdmin` in the operator shell, independent of nav and of feature grants |
| Operator default path | `buildShellNav.tsx` 43–44 | Always `/admin/orgs` for operator admins |

`requireFeature` (no operator bypass) is used on:

- `/api/bullseye` compute / preview (`bullseye.viewer`) and simulate (`bullseye.simulator`)
- `/api/arrow-speech-index` compute (`bullseye.viewer`) and simulate (`bullseye.simulator`)
- `/api/vcp` planner actuals (`vcp.planner`)
- `/api/archimedes/simulate` (`vcp.calculator`)
- `/api/archimedes` planner routes (`vcp.planner`)

So the same operator is admitted to `/api/locations` with no grant and blocked on
`/api/vcp` planner actuals. That is contradiction C4.

---

## 3. Grant creation pipeline

Four things write grant rows — the seeding migrations, the org wizard, and the two
replace-all operator PUTs — and a fifth, `defaultFeatureEnabled`, describes what the
defaults *should* be without ever writing them except through one manual button. None
of them were wired together.

```mermaid
flowchart TD
  tsPolicy["defaultFeatureEnabled<br/>featureAccessDefaults.ts"]
  seedButton["Advanced dialog<br/>Reset editor to catalog seed<br/>browser state only"]
  saveButton["Save defaults<br/>replace-all PUT"]
  migrations["Frozen migrations<br/>INSERT into feature_default"]
  featureDefault[("feature_default")]
  wizard["Org wizard star overrides<br/>orgWizard.ts"]
  overrides[("org_feature_override")]
  resolver["FeatureAccessResolver"]
  api["API route guards"]
  client["Web nav and shells"]

  tsPolicy -.->|"only runtime path"| seedButton
  seedButton --> saveButton
  saveButton --> featureDefault
  migrations --> featureDefault
  wizard --> overrides
  featureDefault --> resolver
  overrides --> resolver
  featureDefault -->|"loaded into the Defaults grid"| saveButton
  resolver --> api
  resolver --> client
  client -->|"can still hide a granted feature"| client
```

There is no startup job and no migration that calls `buildFeatureDefaultRows()` at
runtime. Several migrations cite it as their *snapshot source* in a header comment
(`004`, `013`, `017`, `018`, `021`, `058`), but each pasted a frozen literal array; none
imports it.

The Defaults grid does **not** render TypeScript. `DefaultsEditor`
([`apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx`](../apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx)
130–144) loads `GET /api/internal/feature-access/defaults` and shows the `feature_default`
table. `buildFeatureDefaultRows()` reaches the browser only through
`seedDefaultsMatrixPayload()`
([`buildDefaultsState.ts`](../apps/web/src/routes/admin/feature-access/buildDefaultsState.ts) 63–67),
which is wired to one control: **Advanced → "Reset editor to catalog seed"** (161–167,
209–235). That is browser state only. It reaches the database only if the operator then
clicks **Save defaults**, which is a replace-all PUT.

So the grid is honest about what is stored. The hazard is the reverse of a stale grid:
because the catalog seed has drifted from what the migrations inserted (§3.2), that one
button followed by Save **silently revokes** live grants that no one edited. See C5.

Both editors are also allow-only. `matrixToDefaultsPayload`
([`buildDefaultsState.ts`](../apps/web/src/routes/admin/feature-access/buildDefaultsState.ts) 37–61)
and `matrixToOverridesPayload`
([`buildOverridesState.ts`](../apps/web/src/routes/admin/feature-access/buildOverridesState.ts) 41–59)
emit a row only when a cell is `enabled`; the switch itself only ever produces
`enabled` or `inherit`
([`AppFeatureAccessAccordion.tsx`](../apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx) 244–246).
"Off" in either grid means *inherit*, not *deny*. Consequences in C10.

### 3.1 What the catalog seed would grant

This is the policy in TypeScript — the baseline the "Reset editor to catalog seed" button
loads, and nothing else. From
[`packages/types/src/featureAccessDefaults.ts`](../packages/types/src/featureAccessDefaults.ts)
`defaultFeatureEnabled` (34–95) and `buildFeatureDefaultRows` (105–117). Only
`enabled: true` rows are emitted; absence means denied.

Roles per org type (`roleKeysForOrgType`, 15–23):

| Org type | Code | Role columns |
|---|---|---|
| Platform | 0 | `platform_admin`, `platform_user` |
| Audiology / ENT practice | 2, 3 | `practice_manager`, `practice_provider`, `practice_pcc` |
| Network, Support Service, Investor | 1, 5, 7 | `org_admin`, `org_user` |

Evaluation order in `defaultFeatureEnabled` (earlier branch wins):

1. `bullseye.simulator` → true only for `platform_admin` / `platform_user`.
2. Those two platform roles → false for every other feature.
3. Investor (7) → financial portfolio + acquisitions + VCP for both roles; everything else off, including clinical and operational.
4. Support Service (5) → `org-admin.users.manage` for admin; operational and financial portfolio for both roles; clinical off; acquisitions and VCP off.
5. Default (Network and practices):

| Feature | Network `org_admin` | Network `org_user` | Practice manager | Practice provider / PCC |
|---|---|---|---|---|
| `acquisitions.*` | on | on | on | on |
| `vcp.*` | on | on | on | on |
| `org-admin.users.manage` | on | off | on | off |
| `org-admin.locations.manage` | off | off | on | off |
| `cdr.clinical-review.read` | off | off | on | on |
| `bullseye.viewer` | off | off | on | on |
| `bullseye.simulator` | off | off | off | off |
| `financial.dashboard.practice` | off | off | on | on |
| `financial.dashboard.portfolio` | on | on | off | off |
| `operational.facilities.manage` | on | on | on | off |
| `operational.equipment.manage` | on | on | on | off |
| `guest-workflow-access` | off | off | off | off |

Platform, in current TypeScript: `bullseye.simulator` only.

### 3.2 What the migrations actually seeded

All under [`apps/api/src/migrations/`](../apps/api/src/migrations/). Listed in
timestamp order. Snapshots are frozen at authoring time and must not import live
catalog code (comment in `1745644800004`).

| Migration | What it wrote |
|---|---|
| `1745644800004-FeatureAccessTables` | Creates both tables. Seeds acquisitions + org-admin for types 0–7 (including retired 4 and 6). Platform also had `platform-admin.*` |
| `1745644800007-CollapseAppLayerAndImpersonation` | Deletes `platform-admin.%` keys. Leaves platform acquisitions in place |
| `1745644800013-VcpCalculatorFeature` | `vcp.calculator` for types 1–7, including support service and investor |
| `1745645100005-CdrClinicalReviewFeature` | `cdr.clinical-review.read` for practice roles on types 2, 3 |
| `1745645100012-BullseyeViewerFeature` | `bullseye.viewer` for practice roles on types 2, 3 |
| `1745645100013-BullseyeSimulatorFeature` | `bullseye.simulator` for platform roles |
| `1745645100017-FinancialDashboardFeatures` | Portfolio dashboard for types 1, 4, 5, 6, 7; practice dashboard for 2, 3 |
| `1745645100018-OperationalFeatures` | Operational for types 1, 4, 5, 6, 7 (both roles) and `practice_manager` on 2, 3 |
| `1745645100021-VcpPlannerFeature` | `vcp.planner` for types 1–7, same breadth as calculator |
| `1745645100032-GuestWorkflowAccessFeature` | Adds the key to the catalog path; no default rows. Off until override |
| `1745645100036-ArrowSpeechIndexViewerFeature` | `arrow-speech-index.viewer` for practice roles (later retired) |
| `1745645100037-RetireArrowSpeechIndexFeature` | Deletes that key from both tables |
| `1745645100058-LocationsManagePortfolioDefaults` | `org-admin.locations.manage` for `org_admin` on types 1, 4, 6 |
| `1745645100059-RevertLocationsManagePortfolioDefaults` | Deletes those rows. Aligns with current TypeScript |
| `1745645100068-RetireFranchiseAndBuyingGroup` | Deletes all `feature_default` for retired types 4 and 6 |

A database that ran every migration and was never overwritten by a Save from the
Defaults grid therefore disagrees with `buildFeatureDefaultRows()` in these surviving
cases. In every case the table grants something the catalog seed does not, so a
seed-reset-and-save would drop the row:

| Divergence | Rows the table has | Migration | Current TypeScript | Live? |
|---|---|---|---|---|
| Platform acquisitions | all three `acquisitions.*` for `platform_admin` and `platform_user` | `004` 46–48, 80–82 (`007` removed only `platform-admin.%`) | Platform gets only `bullseye.simulator` | `platform_user` yes; `platform_admin` no |
| Platform `org-admin.users.manage` | `platform_admin` | `004` 49 | Platform gets only `bullseye.simulator` | No — dead |
| Platform `org-admin.locations.manage` | `platform_admin` | `004` 50–55 | Platform gets only `bullseye.simulator` | No — dead |
| Support Service acquisitions | all three, `org_admin` and `org_user` | `004` 159–165 | Support branch returns false | Yes |
| Support Service VCP | `vcp.calculator` and `vcp.planner`, both roles | `013` 18–19, `021` 18–19 | Support branch returns false | Yes |
| Investor `org-admin.users.manage` | `org_admin` | `004` 176 | Investor branch returns false | Yes |
| Investor operational | facilities and equipment, both roles | `018` 8–11 | Investor branch returns false | Yes |

"Live?" is whether the row can actually resolve for a real session; see the note below
on why the `platform_admin` rows cannot.

Most of the Platform drift is **dead data**, and it is worth being precise about why.
`roleKeys` and `homeIsAdmin` are derived from the same `home.isAdmin` flag
([`principal.ts`](../apps/api/src/middleware/principal.ts) 81, 99;
[`roleKeysForUser`](../packages/types/src/userRoles.ts) 62–64), so on a
non-impersonating platform session the `platform_admin` role key and `isOperator` are
equivalent. That means:

- Every `platform_admin`-keyed non-standalone row is unreachable. `isFeatureEnabled`
  short-circuits to `false` before any lookup (§2.1), so the `004` rows for platform
  acquisitions (46–48), `org-admin.users.manage` (49), and `org-admin.locations.manage`
  (50–55) can never resolve. Platform admins reach those routes through the operator
  bypass instead (C3), not through these rows.
- The `platform_user` acquisitions rows (80–82) **are** live, because a platform user
  without the admin flag is not an operator. They resolve normally and do appear in
  `/api/me/feature-access`.

`DefaultsEditor` says exactly this in the UI (238–241): "Non-impersonating platform org
admins use operator APIs, not this matrix, for their own session. Platform columns apply
to platform users without the admin flag." So of the Platform drift, only
`platform_user` acquisitions is a live grant that a seed reset would revoke; the rest is
misleading rather than load-bearing. It still shows as **on** in the Defaults grid,
which is its own small lie — the grid renders stored rows without knowing the resolver
will ignore them.

Everything else lines up. Matching for surviving types: CDR (`005`), Bullseye viewer
(`012`) and simulator (`013`), both financial dashboards (`017`), Network and practice
operational (`018`), VCP for Network / practices / Investor (`013`, `021`),
guest-workflow (`032`, which seeds no default rows), Support Service
`org-admin.users.manage` (`004`, which TypeScript also grants), and the
`locations.manage` portfolio add-then-revert pair (`058` / `059`).

### 3.3 Wizard `*` overrides

[`packages/types/src/orgWizard.ts`](../packages/types/src/orgWizard.ts)
`featureOverridesForAccessFamilies` (91–106) writes one `roleKey: '*'` row per
non-skipped feature, flattening the three access families onto the catalog.

Skipped keys (never written, fall through to type defaults):

- `org-admin.users.manage` — "type defaults"
- `bullseye.simulator` — "operator-only"
- Anything whose `accessFamilyForFeature` is `admin`, except `org-admin.locations.manage`, which is remapped to operational

Family presets:

| Constant | clinical | financial | operational | Used for |
|---|---|---|---|---|
| `ALL_ACCESS_FAMILIES` | on | on | on | Practices; practice-group Networks |
| `NETWORK_DEFAULT_FAMILIES` | **off** | on | on | Ownership Networks (`network_region`) |
| `SUPPORT_SERVICE_DEFAULT_FAMILIES` | off | **off** | on | Support Service |
| `INVESTOR_ACCESS_FAMILIES` | off | on | off | Investor (forced server-side) |

`defaultAccessFamiliesForScenario` (63–84) picks the preset. Persistence is
[`apps/api/src/services/orgs/createOrgFromScenario.ts`](../apps/api/src/services/orgs/createOrgFromScenario.ts)
`applyFamilies` (397–410). Investor families are forced and ignore the request body
(438–449). Plain `POST /api/orgs` (non-scenario) writes no overrides.

Families are not stored; they are derived from each feature's nav-section category
([`featureCatalog.ts`](../packages/types/src/featureCatalog.ts) `accessFamilyForFeature`
416–423, over `NAV_SECTIONS` 81–112). That resolves to:

| Family | Sections | Keys the wizard writes |
|---|---|---|
| clinical | `bullseye`, `clinical-data`, `workflows` | `bullseye.viewer`, `cdr.clinical-review.read`, `guest-workflow-access` (`bullseye.simulator` skipped) |
| financial | `acquisitions`, `vcp`, `dashboard` | all three `acquisitions.*`, `vcp.calculator`, `vcp.planner`, both `financial.dashboard.*` |
| operational | `facilities`, `equipment` | both `operational.*`, plus `org-admin.locations.manage` by remap |
| admin | `org-admin`, plus operator-only sections | none — skipped |

Consequence: a wizard-created ownership Network gets org-wide `*` **disables** for
`cdr.clinical-review.read`, `bullseye.viewer`, and `guest-workflow-access`. Those
disables outrank type defaults for every role. `bullseye.simulator` is not in that list
— it was skipped — so it still falls through to type defaults (off for Network roles).
Turning Clinical on in the wizard still does not write a simulator row.

A Support Service created by the wizard gets `*` **disables** for the whole financial
family — not just `financial.dashboard.portfolio` but `acquisitions.*` and `vcp.*` as
well — even though type defaults (and migrations `017`, and for acquisitions and VCP the
drifted rows in `004` / `013` / `021`) would grant them. The override wins.

That last point bounds C5. The Support Service acquisitions and VCP grants that a seed
reset would delete are already neutralized by `*` denies on every wizard-created
Support Service, so the revocation would only bite Support Service orgs created some
other way — or orgs whose denies were destroyed by C10.

### 3.4 Operator PUT

Both endpoints are operator-only and replace-all.

- `PUT /api/internal/feature-access/defaults` — replaces every row in `feature_default`.
  Mounted in
  [`apps/api/src/routes/authDomains.ts`](../apps/api/src/routes/authDomains.ts) 74–76
  (`createInternalAuthDomainsRouter`), handled by
  [`featureAccessInternalController.ts`](../apps/api/src/controllers/featureAccessInternalController.ts)
  36–57. Zod plus the Support Service clinical ban on type defaults.
- `PUT /api/orgs/:slug/feature-access/overrides` — replaces that org's overrides
  ([`orgs.ts`](../apps/api/src/routes/orgs.ts) 61–63). Zod plus the Support Service BA
  check.
- `DELETE` on either endpoint clears the table (defaults) or that org's overrides.

After a PUT the database is whatever the grid held. Because the grid was loaded from the
database and cells are allow-only, a save normally preserves what was there — the two
ways it does not are a seed reset (C5) and the silent loss of deny rows (C10).

### 3.5 Which layer is truth when

| Question | Authoritative source |
|---|---|
| What is the *intended* type-default policy? | `defaultFeatureEnabled` — but nothing enforces it, and it is behind the migrations |
| What does a running DB have for type defaults? | `feature_default` (migrations + any Save from the grid) |
| What does the Defaults grid show? | `feature_default`, loaded from the server — the DB, not the catalog seed |
| What does a wizard-created org get beyond types? | `org_feature_override` `*` rows from the family preset, including denies |
| What does a user actually have at request time? | `FeatureAccessResolver` merge, plus an operator bypass on many routes (§2.7) |
| Can a Support Service hold clinical? | Write-time BA invariant; not expressible in `defaultFeatureEnabled` |

---

## 4. Contradiction catalogue

Each entry is a case where two layers that claim to describe the same fact disagree.
Reproduction is the minimum session that surfaces it.

### C1. Granted but hidden — ownership Network clinical nav

**Status: resolved.** Nav reads `decisions[key].visible`. Networks may hold
`cdr.clinical-review.read` and `bullseye.viewer` (D1). No client org-shape veto.

**What.** `shouldIncludeFeature` hides every clinical-family feature in the
portfolio shell unless the org is a practice-group CE or a Support Service
([`buildFeatureNavGroups.ts`](../apps/web/src/shells/buildFeatureNavGroups.ts) 132–139).

**Layers that disagree.** Resolver (grant on) versus sidebar (item omitted) versus
`isShellPathAllowed` (URL bounced).

**Reproduce.**

1. Ownership Network (`isPracticeGroup` false). Org override or type default enables
   `bullseye.viewer` or `bullseye.simulator` for `org_admin` / `org_user`.
2. Sign in as that Network user, or impersonate them (lands on the Network default
   org, portfolio shell).
3. `GET /api/me/feature-access` includes the key.
4. Sidebar has no Clinical section. `/bullseye` and `/bullseye/simulator` redirect
   to `shellDefaultPath`.

This is the original Bullseye report. The grant is real. The UI is the thing
overriding it.

### C2. Granted but unreachable — nav-derived allowlist

**Status: resolved.** `isShellPathAllowed` and the ShellSelector bounce are deleted
(D4-A). Reachability is `App.tsx` + `RequireFeatureLayout` (`granted` only).

**What.** `isShellPathAllowed` ( [`buildShellNav.tsx`](../apps/web/src/shells/buildShellNav.tsx)
71–93) allows a path only if it appears in the built nav tree, plus a hand-maintained
escape list.

**Layers that disagree.** `App.tsx` route + `RequireFeatureLayout` (would render)
versus `ShellSelector` (redirects before the route guard runs).

**Reproduce.**

1. Practice user with `org-admin.locations.manage`.
2. `/locations` is in nav and reachable. `/reporting-hours` is also granted and
   routed in `App.tsx` 173–176, but is not a top-level nav item.
3. It is reachable only because `shellExtraAllowedPaths` 61–67 special-cases it.
   Any similarly granted-but-not-naved route without an entry on that list bounces.

The existence of `shellExtraAllowedPaths` is the proof that the authors already
knew nav ≠ grant.

### C3. Not granted but allowed — operator bypass

**Status: resolved.** `requireFeatureOrOperator` is an alias of `requireFeature`.
Operators hold real Platform grants (D2-A). Grant-axis controller bypasses removed.

**What.** `requireFeatureOrOperator` ( [`featureGuards.ts`](../apps/api/src/services/authz/featureGuards.ts)
60–75) admits a non-impersonating platform admin to every non-standalone feature
with no row in `feature_default` or `org_feature_override`. Same bypass in
`assertHostFeature`, `assertCrossOrgWriteAccess`, and `vcpPlanService`.

**Layers that disagree.** `/api/me/feature-access` (omits the key, because
`getAccess` truncates to `platformStandalone`) versus the API (200).

**Reproduce.**

1. Sign in as a platform admin. Do not impersonate.
2. `GET /api/me/feature-access` does not include `org-admin.users.manage`.
3. `GET /api/users` with `X-Org-Context` of a customer org returns 200.

### C4. Inconsistent operator handling

**Status: resolved.** One guard, one grant lookup. No operator short-circuit in
the resolver.

**What.** Three different operator policies exist on neighboring routes.

| Guard | Operator, non-standalone key | Operator, standalone key |
|---|---|---|
| `requireFeature` | Denied (resolver short-circuit) | Granted only if the platform type default / override is on |
| `requireFeatureOrOperator` | Allowed, no grant | Resolver consulted (same as a customer) |
| `requireAnyFeatureOrOperator` | Allowed if **no** listed key is standalone | Resolver consulted for the whole list |

**Reproduce.**

1. Platform admin, not impersonating. Platform type defaults do not grant
   `vcp.calculator` — neither the catalog seed nor the migrations ever seeded it for
   org type 0.
2. `GET /api/locations` → 200 (`requireAnyFeatureOrOperator` with no standalone key
   in the list).
3. `GET` of VCP planner actuals → 403 (`requireFeature('vcp.planner')`).
4. `GET /api/vcp/plans` uses `requireAnyFeatureOrOperator([vcp.calculator, vcp.planner])`.
   Because the list includes a standalone key, the operator bypass does **not** fire
   and the resolver is consulted. Behavior then depends on C5.

### C5. Catalog seed versus database drift — a destructive button

**Status: resolved.** "Reset editor to catalog seed" is removed. Template apply is
an explicit, previewed operator action that names every key it turns off.

**What.** `buildFeatureDefaultRows()` (the "catalog seed") and the `feature_default`
table describe different policies (§3.2). The grid shows the table, so nothing looks
wrong. But **Advanced → "Reset editor to catalog seed"** replaces the editor's state
with the seed, and **Save defaults** is a replace-all PUT. Since the table grants more
than the seed does in every surviving divergence, that sequence revokes grants the
operator did not select and the dialog does not name: Support Service acquisitions and
VCP, Investor operational and `org-admin.users.manage`, and `platform_user`
acquisitions. (The three `platform_admin` rows also disappear, but they were already
unreachable — see §3.2.)

The dialog copy is accurate about the mechanism ("loads Quiver's built-in default
policy… does not change the database until you click Save defaults") but describes the
seed as a *baseline*, which reads as safe. It does not say the baseline is older than
the database.

**Layers that disagree.** `defaultFeatureEnabled` (the code's stated intent) versus
`feature_default` (what every migrated environment actually has).

**Reproduce** (on any database that has not had Defaults saved since the migrations):

1. Query `feature_default` where `org_type = 5`. Rows exist for all three
   `acquisitions.*` keys and both `vcp.*` keys, for `org_admin` and `org_user`, from
   migrations `004` and `013` / `021`.
2. Open Feature Access → Defaults. The Support Service columns show those cells **on** —
   the grid agrees with the table.
3. Open Advanced and click **Reset editor to catalog seed**. Those cells go off, because
   the Support Service branch of `defaultFeatureEnabled` grants only
   `org-admin.users.manage`, operational, and the portfolio dashboard.
4. Click **Save defaults**. The rows are gone, and every Support Service org without a
   compensating override loses VCP and acquisitions. The same save drops Investor
   operational and `org-admin.users.manage`, and `platform_user` acquisitions.

Because cells are allow-only there is no undo from this screen: nothing records which
cells were on before, and `DELETE` on the endpoint only clears more.

### C6. Defaults versus wizard

**Status: resolved.** Grants are materialized at create. Template edits do not
cascade. Wizard family presets write an explicit per-role checklist, not `*`
overrides that outrank defaults.

**What.** Wizard `*` rows outrank role-specific type defaults
(`FeatureAccessResolver.mergeOverrides` 104–120). The defaults grid and a
wizard-created org's effective access disagree by construction.

**Reproduce.**

1. Type defaults grant `financial.dashboard.portfolio` to Support Service
   `org_admin` / `org_user` (TypeScript and migration `017`).
2. Create a Support Service via the `partner_vendor` scenario. Wizard writes
   `financial: false` → `*` disables for every financial key, including
   `financial.dashboard.portfolio`.
3. That org's users do not get the dashboard. The defaults grid still shows it on for
   the type, and the overrides grid shows the cell off without indicating that the off
   is an explicit deny rather than inherit (C10).

Symmetric case: an ownership Network created as `network_region` gets `*` clinical
disables. Enabling a clinical type default later does not help that org; the `*`
row still wins until an operator edits that org's overrides.

### C7. Nav versus route disagreement on operator org-detail

**Status: resolved.** One `useFeatureAccessQuery()` — no `scope: 'shell' | 'route'`
split. Capability is the home org, so operator Tools stay visible on org-detail
routes.

**What.** `useFeatureAccessQuery({ scope: 'shell' })` omits `X-Org-Context`.
`scope: 'route'` (the default) sends it from `/admin/orgs/:slug/…`
([`useFeatureAccess.ts`](../apps/web/src/hooks/useFeatureAccess.ts) 8–17,
[`useOrgContext.ts`](../apps/web/src/hooks/useOrgContext.ts) 13–29).

**Layers that disagree.** Sidebar (home / platform standalone features) versus
route guard (target-org features, deny-only kill switch applied).

**Reproduce.**

1. Platform admin, not impersonating, on `/admin/orgs/{practice}/bullseye`.
2. Shell query: platform standalone list. Nav still shows operator Tools.
3. Route query: `X-Org-Context = {practice}`. Resolver uses home grants with the
   practice as a deny-only kill switch. `RequireFeatureLayout` for
   `bullseye.viewer` can 403 on the page while the shell still considers the
   operator's own tools available.

`/admin/orgs/:slug/clinical-review/*` does not even have a feature guard (C8),
so this split is easy to miss there.

### C8. PHI without a feature check

**Status: resolved.** `/admin/orgs/:slug/clinical-review/*` is wrapped in
`RequireFeatureLayout feature="cdr.clinical-review.read"`.

**What.** [`App.tsx`](../apps/web/src/App.tsx) 332–347 wraps
`/admin/orgs/:slug/clinical-review/*` in `RequirePhiAccess` only. There is no
`RequireFeatureLayout` for `cdr.clinical-review.read`. The customer tree at
279–296 has both.

**Reproduce.**

1. Platform admin, not impersonating (PHI is true at home; org-context middleware
   may flip it for the target).
2. Open `/admin/orgs/{any-org}/clinical-review`.
3. The page renders if `canAccessPhi` is true, whether or not anyone granted
   `cdr.clinical-review.read` to anyone. Contrast `/admin/orgs/:slug/bullseye` on
   the next lines, which does check `bullseye.viewer`.

### C9. Impersonation break-glass

**Status: resolved (surfaced, not removed).** Session `phiElevated` is true for the
impersonation break-glass and the operator `platformGrant` PHI elevation. Behavior
unchanged; the UI can say PHI was elevated.

**What.** [`impersonation.ts`](../apps/api/src/middleware/impersonation.ts) 124–128
force-sets `canAccessPhi = true` for the target org. `/api/me/feature-access` does
not mention PHI. A stakeholder-only target user would themselves be PHI-denied;
the operator acting as them is not.

**Reproduce.**

1. Create a user whose only path to a practice is a stakeholder edge
   (`canAccessPhi` would be false if they set `X-Org-Context` themselves).
2. Impersonate that user. Principal `canAccessPhi` is true.
3. Clinical routes that check `requirePhiAccess` succeed. Audit rows carry
   `acting_as_user_id`. The feature payload looks like the target's grants and
   says nothing about the PHI override.

### C10. Deny rows are invisible and lossy in the admin UI

**Status: resolved.** Both grids are binary (granted / not granted). Saves emit
`enabled: false` for deny cells. The `*` column and inherit are retired.

**What.** `org_feature_override` rows can carry `enabled = false`, and the resolver
honors them (§2.1). The org wizard is the only writer that creates them
([`orgWizard.ts`](../packages/types/src/orgWizard.ts) 103, `enabled: families[family]`).
The Overrides editor can neither author nor preserve them:

- `overridesPayloadToMatrix`
  ([`buildOverridesState.ts`](../apps/web/src/routes/admin/feature-access/buildOverridesState.ts) 26–39)
  maps `enabled: false` to the `'disabled'` tri-state, but the switch renders
  `checked = state === 'enabled'`, so a deny looks identical to inherit.
- The switch emits only `'enabled'` or `'inherit'`
  ([`AppFeatureAccessAccordion.tsx`](../apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx) 244–246),
  so there is no gesture that produces a deny.
- `matrixToOverridesPayload` (41–59) emits rows only for `'enabled'`, so any
  `'disabled'` cell is **dropped on save**.

**Reproduce.**

1. Create an ownership Network via the `network_region` scenario. The wizard writes
   `*` deny rows for `cdr.clinical-review.read`, `bullseye.viewer`, and
   `guest-workflow-access` (§3.3).
2. Open Feature Access → Overrides for that org. Those cells show off, the same as
   every never-configured cell. The operator has no way to see that three explicit
   denies exist.
3. Toggle any unrelated cell on and click **Save overrides**. The three deny rows are
   deleted, and those keys silently fall through to type defaults.

Note the latency: `overridesMatricesEqual` compares matrices *after* running them
through `matrixToOverridesPayload`, so a freshly loaded deny does not mark the form
dirty and Save stays disabled. The loss only fires once the operator edits something
else on that org — which makes it look unrelated to the deny.

For a wizard-created ownership Network, the clinical denies are therefore real,
invisible, and destroyed by an unrelated save. Combined with C1 (the client hides
clinical nav for that org type regardless of grant), an operator has no reliable way to
either read or set clinical access for a Network from this screen.

---

## 5. Presentation masquerading as policy

Every place the web client re-derives a policy decision from org shape instead of
consuming a grant. "Removes reachability" means `ShellSelector` will bounce the
URL, or a guard renders Access denied. "Nav only" means a determined URL still
hits the route guard.

| Mechanism | Inputs (not a grant) | File | Removes reachability? |
|---|---|---|---|
| Shell pick | `homeOrgType`, `orgType`, impersonation | `pickShell.ts` 19–26 | No by itself; selects the rule set below |
| Clinical family hide | `shell`, `isPracticeGroup`, `orgType === support_service` | `buildFeatureNavGroups.ts` 132–139 | **Yes**, via `isShellPathAllowed` |
| Financial dashboard split | `shell !== 'practice'` / `!== 'portfolio'` | same, 123–128 | **Yes** |
| Locations nav | `includeLocations` (= practice shell) | `buildShellNav.tsx` 33; `buildFeatureNavGroups.ts` 113–115 | **Yes** for `/locations` in portfolio |
| Operational features, zero scope | `operationalScopeOrgCount === 0` | `buildFeatureNavGroups.ts` 116–122 | **Yes** |
| Nonclinical `none` hides business | `nonclinicalScopeKind` | same, 102–108 | **Yes** (except `vcp.calculator`) |
| Nonclinical `units` hides acquisitions | `nonclinicalScopeKind` | same, 110–112 | **Yes** |
| PHI nav filter | `canAccessPhi` | same, 129–131 | **Yes**, and `RequirePhiAccess` also blocks the route |
| Operator admin blanket | `homeIsAdmin` | `buildShellNav.tsx` 43–44, 77–80 | Inverse: **adds** reachability the nav does not list |
| Practice-only admin routes | fetched `org.type` | `orgDetailUtils.tsx` 31–32 | **Yes** (redirect) |
| Practice org-detail nav | `orgType` | `buildOrgDetailNav.tsx` 32–35, 93–175 | Nav only |
| Practice profile picker | `shell === 'portfolio' && !isPracticeGroup` | `org-profile/index.tsx` 27–28 | Presentational (forces a practice pick before the form) |
| `NAV_SECTIONS.shells` | catalog `shells: ['operator']` | `featureCatalog.ts` 81–112 | Nav only |
| Empty-nav fallback | no remaining URLs | `buildShellNav.tsx` 53 | Redirects to `/bullseye/simulator`, a PHI clinical tool, as the universal landing page |

Legitimate presentation (labels and grouping only; do not hide a granted key):

- `FLAT_SECTIONS` collapsing facilities / equipment to flat links.
- `buildOperationalGroups` renaming Practice vs Practices and inserting
  Agreements / Equipment / Directory headings.
- Adding Practice profile when `isPracticeGroup`.
- Injecting `/vcp/plans`, appointment types, and fee mappings as extra links
  under an already-granted section.

The clinical hide is the one that made the Feature Access matrix feel like a lie:
an operator can check Clinical on for an ownership Network, the resolver will
grant the keys, and the sidebar will still refuse to render a door. Combined
with `NETWORK_DEFAULT_FAMILIES.clinical = false` (wizard `*` disables) it is
denied in two independent places, only one of which the matrix shows.

---

## 6. Open decisions

Product calls. Each option changes live customer access. This section does not
recommend.

### D1. Ownership Network clinical posture

Stated during this audit: most ownership Networks should have access to clinical
tools; withholding it is the exception.

What the code does today, in three independent places:

1. Type defaults (`defaultFeatureEnabled`): Network roles do not get
   `cdr.clinical-review.read` or `bullseye.viewer`.
2. Wizard (`NETWORK_DEFAULT_FAMILIES.clinical = false`): every wizard-created
   ownership Network also gets `*` disables for those keys, so even a later type-
   default change would not help that org.
3. Client (`shouldIncludeFeature` clinical branch): even a deliberate per-org
   enable is hidden and unreachable in the portfolio shell.

What each option would change:

| Option | Type defaults | Wizard `*` | Client hide |
|---|---|---|---|
| A. Networks have clinical unless an operator turns it off | Grant viewer / CDR (and decide simulator separately) for Network roles | `NETWORK_DEFAULT_FAMILIES.clinical = true`, or stop writing clinical `*` disables | Drop the portfolio clinical deny |
| B. Networks do not have clinical unless an operator turns it on | Keep type defaults off | Keep wizard `*` disables, or stop writing them so a type-default flip works | Drop the client hide so a deliberate override is visible |
| C. Status quo | Off | Off via `*` | Hidden even when overridden |

A and B both require dropping the client hide. Leaving it in place means the
matrix can never tell the truth for an ownership Network, regardless of defaults.

`bullseye.simulator` is a separate sub-decision. It is `platformStandalone`,
skipped by the wizard, defaulted only for platform roles, and treated as
operator-only in comments. If Network staff should simulate fittings, it has to
leave that bucket. If it is a Quiver-internal tool, the Feature Access grid
should not offer it as a Network checkbox.

### D2. Operator bypasses

The single largest source of "the API says yes but the matrix says no."

| Option | Consequence |
|---|---|
| A. Operators hold real grants, like everyone else | Delete `requireFeatureOrOperator` / the operator branch of `requireAnyFeatureOrOperator`. Give platform roles the standalone (and, if wanted, customer-admin) keys in `feature_default`. `/api/me/feature-access` becomes the whole truth |
| B. Keep a bypass, make it complete and visible | One guard. `/api/me/feature-access` for operators either lists a synthetic "operator" grant or includes a `bypass: true` flag so the UI can say why a checkbox is irrelevant |
| C. Status quo | Three guards, two bypass helpers in services, `/api/me` truncated, C3 and C4 remain |

Whichever option is chosen, note that the bypass is wider than the grant axis. An
operator also gets unconditional cross-org access and PHI (`platformGrant`) and
`unrestricted` nonclinical scope (§2.7), so "operators hold real grants" (A) does not by
itself make `/api/me/feature-access` the whole truth — the PHI and scope bypasses would
have to be decided too.

Related: impersonation break-glass (C9) is the PHI analogue of the same question.
Either "acting as this user" includes their PHI restriction, or the UI must say
that PHI was elevated.

### D3. Which way to reconcile `feature_default` drift

Both directions change live access. The divergence list in §3.2 has to be reviewed row
by row against production (and every other environment that has never had Defaults
saved). Until it is settled, the "Reset editor to catalog seed" control is a live
revocation hazard (C5) that no confirmation step describes.

| Option | Consequence |
|---|---|
| A. Database wins; change TypeScript to match the migrations | Investor keeps operational and `org-admin.users.manage`; Support Service keeps acquisitions and VCP; `platform_user` keeps acquisitions. `defaultFeatureEnabled` is rewritten and the seed button becomes safe. The dead `platform_admin` rows should be dropped either way rather than codified — they cannot resolve (§3.2) |
| B. TypeScript wins; write a migration that deletes the drifted rows | Those capabilities turn off for every org of that type with no overriding role row. Deliberate and reviewable, unlike doing the same thing by accident through the seed button. Wizard-created orgs may hold `*` rows that mask the change — inventory them first (C10 means some may already have been destroyed) |
| C. Stop pretending they are the same source | One named, versioned snapshot that both the migrations and the seed button apply. One function, one table, one way to update both |

C is compatible with A or B. A or B without C leaves the next catalog change to drift
again. Independently of all three: the seed button should name what it is about to turn
off, or be removed.

### D4. Shell authority over reachability

| Option | Consequence |
|---|---|
| A. Shells become cosmetic | `isShellPathAllowed` dies. Reachability comes from the `App.tsx` route → feature map (the same map `RequireFeatureLayout` already uses). Shells choose labels, grouping, and order. `shellExtraAllowedPaths` and the `/bullseye/simulator` fallback go away |
| B. Shells keep a veto | Then every veto has to be a grant-time fact, returned by the resolver with a reason, so the matrix can render "unavailable: ownership Network" instead of an inviting checkbox. The client must not invent new vetoes from `orgType` / `isPracticeGroup` |
| C. Status quo | Nav-derived allowlist, hand-maintained extras, PHI clinical tool as empty-nav landing page, C1 and C2 remain |

A and B both make the matrix stop lying. They differ on whether "this org type
does not get this capability" is a resolver concern (B) or is not a concern at
all because the grant is the whole story (A). D1 decides which of those is true
for clinical-on-Network; D4 is the same question for every other client veto in
the §5 table.

### D5. Can operators express a deny?

Surfaced by C10. Today `feature_default` is allow-only by construction, both editors
are allow-only, and the org wizard is the only writer of deny rows — rows an operator
can neither see nor recreate, and which an unrelated save destroys.

| Option | Consequence |
|---|---|
| A. Denies are a real, first-class state | Both grids get a true tri-state (allow / inherit / deny), the payload carries `enabled: false`, and saves round-trip losslessly. Operators can finally read what the wizard did |
| B. Denies do not exist | The wizard stops writing `enabled: false` and instead writes nothing, so family presets only ever *add*. Type defaults become the whole baseline, and turning a family off at create time requires the defaults to have been off already. Removes C10 and half of C6 |
| C. Status quo | Wizard denies stay invisible and get destroyed by unrelated saves |

B is the smaller change and makes the wizard consistent with the editors. A is required
if "this org specifically may not have this" needs to outlive a later type-default
change. D1 depends on this: option A there ("Networks have clinical unless an operator
turns it off") is only expressible if a deny is expressible.

---

## Appendix. Route-guard map (API)

Quick reference for which grant guard is mounted where. Operator-only routers
(`requireOperator` on the whole router) are omitted; they are listed in §2.7.

| Router | Guard | Keys |
|---|---|---|
| `/api/users` most routes | `requireFeature` | `org-admin.users.manage` |
| `/api/users` `POST /from-ehr-user` | `requireAnyFeature` | equipment manage **or** users manage |
| `/api/users` `POST /grant-practice-wide` | `requireOperator` | — |
| `/api/locations` read | `requireAnyFeature` | locations manage, facilities manage, or `vcp.planner` |
| `/api/locations` write | `requireAnyFeature` | locations manage or facilities manage |
| `/api/operating-units`, `/api/location-tags` read | `requireAnyFeature` | facilities manage, equipment manage, or `vcp.planner` (**not** locations manage) |
| `/api/operating-units`, `/api/location-tags` write | `requireFeature` | facilities manage only |
| `/api/contacts`, `/api/vendors`, `/api/ops-scope` | `requireAnyFeature` | facilities or equipment manage |
| `/api/org-profile`, `/api/vendor-contracts`, `/api/ops-licenses` | `requireFeature` | facilities manage |
| `/api/equipment` | `requireFeature` | equipment manage |
| `/api/documents`, `/api/external-credentials` | `requireAnyFeature` | facilities or equipment manage |
| `/api/operational/import` | `requireAnyFeature` | locations, facilities, or equipment manage |
| `/api/workflows` | `requireFeature` | `guest-workflow-access` |
| `/api/rpt` | `requireFeature` | `org-admin.locations.manage` |
| `/api/cdr` read | `requireAnyFeature` | `cdr.clinical-review.read` or `bullseye.viewer` |
| `/api/cdr` patient routes | plus `requirePhiAccess` | — |
| `/api/cdr` invoice / payment / line-item routes | `read` only, **deliberately no PHI guard** | reachable for financial rollups; patient refs redacted via `patientSummaryRef` ([`cdr.ts`](../apps/api/src/routes/cdr.ts) 39–48) |
| `/api/cdr` admin sub-routes | `requireAnyFeature` | users manage or locations manage |
| `/api/cdr` sync | `requireOperator` + `requirePhiAccess` | — |
| `/api/bullseye` | `requireFeature`; compute / preview also `requirePhiAccess` | `bullseye.viewer`; simulate is `bullseye.simulator` with **no** PHI guard (client-supplied measurements, no patient read) |
| `/api/arrow-speech-index` | same shape, compute + simulate only (no preview) | keyed on `bullseye.viewer` / `bullseye.simulator` — its own `arrow-speech-index.viewer` key was retired by migration `037` |
| `/api/vcp` planner actuals | `requireFeature('vcp.planner')` | no operator bypass |
| `/api/vcp` plans | `requireAnyFeature` | calculator or planner |
| `/api/archimedes/meta` | `requireAnyFeature` | calculator or planner |
| `/api/archimedes/simulate` | `requireFeature('vcp.calculator')` | no operator bypass |
| `/api/archimedes` planner | `requireFeature('vcp.planner')` | no operator bypass |
| `/api/me/feature-access` | principal stack only | `resolveEffectiveFeatures` |

---

## Appendix. Customer route-guard map (web)

All of these also sit under `ProtectedRoute` → `ShellSelector`. Shells do not
bounce paths; `RequireFeatureLayout` reads `granted`.

| Path | Guards |
|---|---|
| `/valuation`, `/valuation/pnl-summary`, `/valuation/parameters` | `RequireFeatureLayout` per sub-route |
| `/vcp` | `vcp.calculator` |
| `/vcp/planner` | `vcp.planner` |
| `/vcp/plans`, `/vcp/plans/:slug` | any of calculator, planner |
| `/financial/practice` | `financial.dashboard.practice` |
| `/financial/portfolio` | `financial.dashboard.portfolio` |
| `/bullseye` | `RequirePhiAccess` → `bullseye.viewer` |
| `/bullseye/simulator` | `RequirePhiAccess` → `bullseye.simulator` |
| `/users`, `/users/:userSlug` | `org-admin.users.manage` |
| `/locations`, `/reporting-hours` | `org-admin.locations.manage` |
| `/appointment-types`, `/fee-mappings` | any of users manage, locations manage |
| `/operational/facilities/*`, practices, locations, documents, org-profile | `operational.facilities.manage` |
| `/operational/facilities/contacts`, vendors, external-credentials | any of facilities, equipment |
| `/operational/equipment/*` | `operational.equipment.manage` |
| `/clinical-review/*` | `RequirePhiAccess` → `cdr.clinical-review.read` |
| `/workflows/*` | `RequirePhiAccess` → `guest-workflow-access` |
| `/admin/*` | `AdminGate` (operator session) |
| `/admin/orgs/:slug/clinical-review/*` | `RequirePhiAccess` → `cdr.clinical-review.read` |
| `/admin/orgs/:slug/bullseye` | `RequirePhiAccess` → `bullseye.viewer` |
| `/admin/orgs/:slug/vcp/planner` | `vcp.planner` |
| `/admin/orgs/:slug/ehr`, `data-imports`, `cohort-cache` | `PracticeOnlyGuard` only |
