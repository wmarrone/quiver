# Access control audit

> Audience: engineering. Internal map of every mechanism that grants, denies, hides, or
> redirects a capability. Not operator documentation — do not add to the operator-docs
> manifest.
>
> Related: [Features, roles, and shells](../features-roles-and-shells.md),
> [Identity & Authentication — Architecture](../identity-and-auth-architecture.md),
> [Organization multi-capacity, collections, and lifecycle](../org-multi-capacity-and-lifecycle.md).
>
> Snapshot of the repository as of 2026-08-20, re-verified against the live tree on that
> date. If the code disagrees with this file, the code wins and this file is stale.

This document does not recommend a fix. It maps every gate to a concern, catalogues
the places those concerns disagree with each other, and lists the product decisions
that have to be settled before any of them can be changed.

**Convention — this is a live document.** Contradictions and decisions confirmed resolved
are **deleted**, not marked resolved in place. The full historical record — the original
C1–C10 write-ups with their reproduction steps, and the D1/D2/D4/D5 option tables — lives
in git history (`git log --follow docs/dev/access-control-audit.md`). A contradiction that
reappears is filed under a **new** ID rather than resurrected, so IDs are never reused.
The gate inventory in §2 is maintained as a description of current behaviour, not as a
snapshot of any past state.

**Verification (2026-08-20).** The remediation claimed on 2026-08-19 was independently
re-verified. Capability is the acting user's own-org grant checklist in
`org_feature_grant`; `org_feature_override` was dropped by migration `1745645100070`.
`/api/me/feature-access` and every route guard share `resolveEffectiveFeatures`. Operators
hold real Platform grants and the grant-axis operator bypass is gone —
`requireFeatureOrOperator` and `requireAnyFeatureOrOperator` no longer exist. Shells are
cosmetic and cannot remove reachability. **C1–C10 were all confirmed resolved and have
been removed** (§4). **D1, D2-A, D4-A, and D5-A were confirmed implemented and have been
removed.** **D3 was never claimed and remains partially open** — it is the only decision
left in §6, and the drift inventory it depends on is preserved in §3.2.

Two operator bypasses remain by design and are **not** contradictions: an operator still
receives unconditional cross-org access with PHI via `platformGrant`, and `unrestricted`
nonclinical row scope. So "operators hold real grants" closed the grant axis only; see
§2.7.

**Related:** [craftsmanship-audit.md](craftsmanship-audit.md) ·
[audit.md](audit.md) · [audit-ui.md](audit-ui.md) ·
[engineering-standards.md](engineering-standards.md)

---

## Table of contents

1. [Taxonomy](#1-taxonomy)
2. [Gate inventory](#2-gate-inventory)
3. [Grant creation pipeline](#3-grant-creation-pipeline)
4. [Contradiction catalogue](#4-contradiction-catalogue) — empty; C1–C10 resolved
5. [Presentation](#5-presentation)
6. [Open decisions](#6-open-decisions) — D3 only

---

## 1. Taxonomy

Every mechanism in this audit belongs to one of six concerns. The ones that do not
fit, or that claim one concern while enforcing another, are the problem.

| Concern                     | Question it answers                                                   | Should be authoritative?                    |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------- |
| **Capability grant**        | May this capability exist for this org and role?                      | Yes — one answer, used by API and UI        |
| **PHI permission**          | May this person see patient data in this context?                     | Yes — independent of grant                  |
| **Row scope**               | Which rows of a granted capability?                                   | Yes — a filter on top of grant, not a grant |
| **Identity precondition**   | Is there a valid session at all?                                      | Yes — not an access axis                    |
| **Configuration invariant** | May this grant or relationship even be saved?                         | Yes — write-time only                       |
| **Presentation**            | How is a granted, permitted, in-scope capability labeled and grouped? | No — must not remove reachability           |

A seventh category appears in the inventory because it exists today: **operator
identity**. It is not one of the six. It is the signed-in actor being a
non-impersonating platform admin. Several API gates treat that identity as a
universal bypass of the grant axis.

---

## 2. Gate inventory

Grouped by concern. Each entry lists the input it keys off and the failure mode it
produces. File paths are relative to the repository root.

### 2.1 Capability grant

These decide whether a feature key is on for the current principal. Runtime capability is
a single lookup against `org_feature_grant` for the acting user's **home** org — there is
no longer a defaults-plus-overrides merge, and no operator short-circuit.

| Gate                                   | File                                                                                                                                                   | Keys off                                                                                              | Failure                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Per-org grant lookup                   | [`apps/api/src/services/featureAccess/FeatureAccessResolver.ts`](../../apps/api/src/services/featureAccess/FeatureAccessResolver.ts) 39–49             | `org_feature_grant` rows for `principal.orgId` + `roleKeys` with `enabled = true`                     | Absence = denied                                                                          |
| Effective features                     | [`apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts`](../../apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts) 30–87       | Grant lookup, then PHI, org-type, and advisory-visibility passes                                      | Populates `decisions[key].granted` and `.visible`                                         |
| `requireFeature` / `requireAnyFeature` | [`apps/api/src/services/authz/featureGuards.ts`](../../apps/api/src/services/authz/featureGuards.ts) 32–83                                             | `isGrantedInAccess(access, key)` — **`granted` only, never `visible`**                                | 403 `/problems/forbidden`                                                                 |
| `isFeatureEnabledForOrg`               | [`apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts`](../../apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts) 10–23           | Any role with `enabled = true` on the owner org; no principal                                         | Used on guest claim: 400 `/problems/guest-link-invalid` if `guest-workflow-access` is off |
| Grant materialization (write-time)     | [`apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts`](../../apps/api/src/services/featureAccess/materializeOrgFeatureGrants.ts) 25–89 | `feature_default` enabled set for the org type, plus an optional family overlay                       | Writes the org's complete `org_feature_grant` checklist at create or template-apply       |
| Platform standalone keys               | [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts) 252–259                                                           | `platformStandalone: true` on the feature definition                                                  | `vcp.calculator`, `bullseye.simulator`. `isPlatformStandaloneFeature` lives here now      |
| Wizard family overlay                  | [`packages/types/src/orgWizard.ts`](../../packages/types/src/orgWizard.ts) 91–105                                                                      | Skips `bullseye.simulator` and the `admin` family; remaps `org-admin.locations.manage` to operational | Applies at org create only; see §3.3                                                      |

**Runtime precedence** in the current resolver, for a signed-in session:

1. An `org_feature_grant` row for the **home** org, one of the acting role keys, and
   `enabled = true` → granted (`FeatureAccessResolver.ts` 39–49).
2. `resolveEffectiveFeatures` then forces `granted: false` with reason `phi-restricted`
   for a PHI key when `canAccessPhi !== true` (52–57).
3. Org-type gates deny the wrong dashboard variant (60–67).
4. Advisory `visible: false` is set for scope and ops-count reasons (69–80). **This is
   nav-only.** Route guards read `granted`, so an advisory hide never removes reachability.

Capability resolves against the **home** org, not the cross-org target. Setting
`X-Org-Context` changes PHI (§2.2) and row scope (§2.3) but does not change which features
the acting user holds. The old cross-org deny-only kill switch is gone with
`org_feature_override`.

`feature_default` is now a **template table only** — read by the Feature Access admin UI
and by org create / template-apply, never at request time. It remains allow-only in
practice: only `enabled = true` rows become grants during materialization. Denies are
expressed in `org_feature_grant` as explicit `enabled = false` rows in a complete
per-role checklist, which is what made D5-A implementable.

The `acquisitions.*` suite was retired (catalog and grants deleted by migration
`1745645100072`). Historical seed and freeze migrations still mention those keys; they are
no longer live catalog members. The `platform_admin` drift rows described in §3.2 are
likewise historical.

`isOperator` is `homeIsAdmin && homeOrgType === platform && actingAsUserId == null`
([`apps/api/src/services/authz/operatorAccess.ts`](../../apps/api/src/services/authz/operatorAccess.ts) 12–14).
Impersonation makes `isOperator` false, so the resolver then uses the target user's
identity. Operators pass `requireFeature` because migration `1745645100070` gave
`platform_admin` real grant rows for every key — not because a guard exempts them.

One latent gap: `buildPlatformAdminGrantRows()`
([`packages/types/src/featureAccessGrants.ts`](../../packages/types/src/featureAccessGrants.ts) 59–66)
and the `platformAdminAllFeatures` option on `materializeOrgFeatureGrants` (65–75) exist
but have **zero call sites** — `orgController.ts` 275 never passes the flag. A second
Platform org created through the normal path would therefore get no platform-admin grants.
Creating one is currently blocked (`orgController.ts` 349–361 restricts Platform type
mutation), so this is unreachable rather than broken, but it is a trap for whoever lifts
that restriction.

### 2.2 PHI permission

These decide whether the current context may see patient data. Independent of whether
a clinical feature is granted.

| Gate                         | File                                                                                                                                                                                                                                                          | Keys off                                                                                                     | Failure                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home-org default             | [`apps/api/src/middleware/principal.ts`](../../apps/api/src/middleware/principal.ts) 94                                                                                                                                                                       | Always `true` for the home org                                                                               | None                                                                                                                                               |
| Cross-org from graph         | [`apps/api/src/middleware/orgContext.ts`](../../apps/api/src/middleware/orgContext.ts) 92; [`apps/api/src/services/authz/CrossOrgAccessResolver.ts`](../../apps/api/src/services/authz/CrossOrgAccessResolver.ts) 36–37, 128–130                              | `true` iff at least one completed path of depth ≤ 5 (`MAX_HIERARCHICAL_DEPTH`, 27) avoids a stakeholder edge | Sets `canAccessPhi` on the principal                                                                                                               |
| Operator cross-org grant     | `CrossOrgAccessResolver.ts` `platformGrant` 52–53, 180–195                                                                                                                                                                                                    | `isOperator` (passed as `isPlatformAdmin` from `orgContext.ts` 67)                                           | Short-circuits the graph entirely: returns `accessLevel: 'full'`, `canAccessPhi: true`, `relationshipContext: -1` for **any** active org. See §2.7 |
| Impersonation break-glass    | [`apps/api/src/middleware/impersonation.ts`](../../apps/api/src/middleware/impersonation.ts) 124–128                                                                                                                                                          | Impersonation success                                                                                        | Force-sets `canAccessPhi = true` regardless of the graph                                                                                           |
| `requirePhiAccess`           | [`apps/api/src/services/authz/withinOrg.ts`](../../apps/api/src/services/authz/withinOrg.ts) 55–74                                                                                                                                                            | `p.canAccessPhi`                                                                                             | 403 `/problems/phi-restricted-context`; audit `PHI_ACCESS_DENIED`                                                                                  |
| — mounted on                 | [`routes/cdr.ts`](../../apps/api/src/routes/cdr.ts) 42–43, 55–56 (patient routes); [`routes/bullseye.ts`](../../apps/api/src/routes/bullseye.ts) 9–11 (compute / preview); [`routes/arrowSpeechIndex.ts`](../../apps/api/src/routes/arrowSpeechIndex.ts) 9–11 | Router-level middleware                                                                                      | Structural — a new route on these routers inherits the guard                                                                                       |
| — **not** mounted on         | workflows and questionnaires routers; `bullseye.simulator`                                                                                                                                                                                                    | Inline handler checks instead                                                                                | See AUDIT-003 in [audit.md](audit.md); a new PHI route on those routers inherits nothing                                                           |
| Inline PHI checks            | [`apps/api/src/controllers/bullseyeController.ts`](../../apps/api/src/controllers/bullseyeController.ts) 104–112, 163–171; [`apps/api/src/controllers/arrowSpeechIndexController.ts`](../../apps/api/src/controllers/arrowSpeechIndexController.ts) 78–82     | `canAccessPhi !== true`                                                                                      | 403 `/problems/forbidden` (not the phi-restricted type)                                                                                            |
| Workflow / questionnaire PHI | [`apps/api/src/controllers/workflowsController.ts`](../../apps/api/src/controllers/workflowsController.ts) 563–571; [`apps/api/src/routes/questionnaires.ts`](../../apps/api/src/routes/questionnaires.ts) 234–236                                            | `isPhi && !canAccessPhi`                                                                                     | 403 `/problems/phi-restricted-context`                                                                                                             |
| CDR field redaction          | [`apps/api/src/controllers/cdrInvoiceSerialize.ts`](../../apps/api/src/controllers/cdrInvoiceSerialize.ts) and [`cdrPaymentSerialize.ts`](../../apps/api/src/controllers/cdrPaymentSerialize.ts) `patientSummaryRef`; patient get in `cdrPatientController`   | Per-request `canPhi`                                                                                         | Demographics, notes, measure `data`, captures redacted; `rawPayloadAccess: 'denied'`                                                               |
| `RequirePhiAccess` (web)     | [`apps/web/src/routes/RequirePhiAccess.tsx`](../../apps/web/src/routes/RequirePhiAccess.tsx) 10–34                                                                                                                                                            | `sessionCanAccessPhi` = `principal.canAccessPhi !== false`                                                   | In-page "Not available in this organization context" panel                                                                                         |
| PHI nav filter               | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../../apps/web/src/shells/buildFeatureNavGroups.ts) 129–131                                                                                                                                                  | `isPhiFeatureKey && !canAccessPhi`                                                                           | Hides the nav item only. `RequirePhiAccess` is what blocks the route                                                                               |
| In-page `rawPayloadAccess`   | Bullseye and clinical-review components                                                                                                                                                                                                                       | Per-record API field                                                                                         | Hides measure pickers, compute, raw JSON, notes. Presentational within an already-reachable route                                                  |

PHI feature keys on the client
([`apps/web/src/lib/phiFeatures.ts`](../../apps/web/src/lib/phiFeatures.ts) 4–8):
`cdr.clinical-review.read`, `bullseye.viewer`, `bullseye.simulator`,
`guest-workflow-access`.

Stakeholder edges never produce `canAccessPhi = true`. The rule lives in
[`CrossOrgAccessResolver.ts`](../../apps/api/src/services/authz/CrossOrgAccessResolver.ts):
BFS carries `pathContainsStakeholder` (116–117, seeded false at 81), and
`bestCanAccessPhi` is set only when a path reaches the target without one (128–130),
then returned at 173. `isStakeholderContextCode` is
[`relationshipTypeRules.ts`](../../packages/types/src/relationshipTypeRules.ts) 46–48.
`crossOrgPolicy.ts` holds only the access-level lattice (`rankAccess`,
`morePermissive`, `leastPermissive`, `accessAlongEdge`) and has no PHI logic.

A Network user looking into a practice through a stakeholder path can therefore have
clinical features granted from the Network and still be PHI-denied.

### 2.3 Row scope

These filter which rows a granted capability returns. They must not be confused with
the grant itself.

| Gate                                 | File                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Keys off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Failure                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Nonclinical scope attach             | [`apps/api/src/services/authz/resolveNonclinicalScope.ts`](../../apps/api/src/services/authz/resolveNonclinicalScope.ts) `resolveNonclinicalScopeForIdentity` 71–131, `attachNonclinicalScope` 180–185                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `orgUsesNonclinicalGrants`, membership `nonclinical_scope`, `user_operating_unit_grant`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Sets `unrestricted` / `none` / `units{…}` on the principal                                          |
| Operator scope override              | [`apps/api/src/middleware/orgContext.ts`](../../apps/api/src/middleware/orgContext.ts) 93–94                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `isOperator` on a cross-org request                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Replaces whatever scope was attached with `unrestricted`. See §2.7                                  |
| Cross-org scope intersect            | `resolveNonclinicalScope.ts` `intersectNonclinicalScopeWithOrg` 135–160, called from `orgContext.ts` 95–100                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Non-operator principal whose scope `kind` is `units`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Narrows unit grants to those belonging to the target org                                            |
| Empty grant                          | same file, `assertNonclinicalAccess` 204–218                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `kind === 'none'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 403 `/problems/operating-unit-scope-required`                                                       |
| Practice-wide required               | same file, `assertUnrestrictedNonclinical` 222–239                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `kind === 'units'` on an org-wide write (VCP plans)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 403 `/problems/forbidden`                                                                           |
| Out-of-unit concealment              | same file, `sendOutOfUnitScopeNotFound` 268–269                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Location / unit / equipment / contract / license / document / credential / RPT outside the grant                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **404** `/problems/not-found` (deliberate; do not confirm the other unit exists)                    |
| List filtering                       | equipment, vendor contracts, ops licenses, documents, credentials, locations, RPT controllers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `inScopeLocationIds` and `rowVisibleByLocationAndCoverage` (`resolveNonclinicalScope.ts` 53, 282); `equipmentVisibleInNonclinicalScope` and `hostVisibleInNonclinicalScope` ([`nonclinicalHostScope.ts`](../../apps/api/src/services/authz/nonclinicalHostScope.ts))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Silent omission from lists                                                                          |
| Grant-admin visibility               | [`apps/api/src/services/authz/nonclinicalGrantService.ts`](../../apps/api/src/services/authz/nonclinicalGrantService.ts) `subjectIsVisibleToCaller` 140–149                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Unit-scoped admin seeing a practice-wide subject                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Silent omit from user list; **404** on direct get/patch/delete                                      |
| Grant-admin write power              | same file, `grantAdminPower` 123–137, `grantWriteAllowed` 183–214, `forbidGrantWrite` 248–266                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `grantAdminPower` = `any` / `subset` / `none`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 403 `/problems/forbidden`                                                                           |
| Ops-scope / master-data org boundary | `resolveOpsScopeOrgIds`, `resolveMasterDataScopeOrgIds`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Effective org's operational graph                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Slug outside the graph → 404                                                                        |
| Cross-org IWMS write                 | [`apps/api/src/services/operational/opsScopeWriteTarget.ts`](../../apps/api/src/services/operational/opsScopeWriteTarget.ts) `assertEffectiveOrgWriteAccess` 149–159 and `assertCrossOrgWriteAccess` 162–174, both through `assertWriteEdge` 177–196 and `allowOperationalWrite` 238. Callers: `resolveOpsWriteTarget` 61; contact create/update/delete [`contactController.ts`](../../apps/api/src/controllers/contactController.ts) 60, 130, 206; vendor create/update/delete [`vendorController.ts`](../../apps/api/src/controllers/vendorController.ts) 87, 173, 277; org profile [`orgProfileController.ts`](../../apps/api/src/controllers/orgProfileController.ts) `resolveProfileTargetOrgIdForWrite` 103; document create, confirm, update, and delete call `assertEffectiveOrgWriteAccess` at [`documentController.ts`](../../apps/api/src/controllers/documentController.ts) 203, 329, 492, 561 and `assertCrossOrgWriteAccess` after the host or document loads at 239, 349, 515, 576 | When `X-Org-Context` has switched orgs, `resolveMergedOrgAdmission` admits the effective org from the depth-capped grant or the uncapped home financial tree. The write needs `full` and a path that is not stakeholder-reached. A support-service caller needs any depth-capped grant that can access patient detail. An owner-practice write uses that same admission: the grant is from the effective org, and the financial node is the home tree sliced to that org. There is no hop cap. Document writes also run the host-org check when the loaded org differs from the effective org, including a request with no `X-Org-Context`. A same-org document skips that call. An operator passes because `isOperator` returns before the helper. Impersonation does not. | 403 `/problems/cross-org-denied`; out-of-portfolio slug → 404                                       |
| VCP plan unit binding                | [`apps/api/src/services/vcp/vcpPlanService.ts`](../../apps/api/src/services/vcp/vcpPlanService.ts) 919–939                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Cross-org `full` grant, ops-scope org ids, `isOperator`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `VcpPlanForbiddenError` → 403 `/problems/cross-org-denied`                                          |
| Client nonclinical nav               | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../../apps/web/src/shells/buildFeatureNavGroups.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `nonclinicalScopeKind`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `none` hides all business-family nav except `vcp.calculator`; operational groups vanish when `none` |
| Client operational scope count       | same file, 116–122, 237–240                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `operationalScopeOrgCount === 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Hides facilities and equipment nav                                                                  |

Clinical / CDR / Bullseye / guest-workflow routes are documented as practice-wide and
must ignore `nonclinicalScope`. That is true of the API route guards. The client's
scope-derived nav filtering is now **advisory only** — it sets `visible: false` with a
reason, and the route remains reachable because guards read `granted` (§5).

### 2.4 Identity precondition

Not an access axis. Listed so they are not confused with grants.

| Gate                           | File                                                                                                               | Keys off                                      | Failure                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| Session auth                   | [`apps/api/src/middleware/principal.ts`](../../apps/api/src/middleware/principal.ts) 22–29                         | Passport session                              | 401 `/problems/auth-required`                                                       |
| Deactivated user               | same file, 38–45                                                                                                   | `user.deactivatedAt`                          | 401 `/problems/auth-required`                                                       |
| Missing / deactivated home org | same file, 49–56                                                                                                   | `resolveHomeOrgForUser`                       | 401 `/problems/auth-required`                                                       |
| Impersonation validity         | [`apps/api/src/middleware/impersonation.ts`](../../apps/api/src/middleware/impersonation.ts) 63–110                | Target exists, active, not a platform admin   | Does not HTTP-deny. Silently terminates impersonation and continues as the operator |
| Cross-org header denied        | [`apps/api/src/middleware/orgContext.ts`](../../apps/api/src/middleware/orgContext.ts) 51–85                       | Unknown slug or no graph grant                | 403 `/problems/cross-org-denied`                                                    |
| Active-org membership          | [`apps/api/src/controllers/meController.ts`](../../apps/api/src/controllers/meController.ts) 161–189               | `userHasActiveMembership`                     | 403 `/problems/forbidden` or 404                                                    |
| Guest session                  | [`apps/api/src/middleware/guestPrincipal.ts`](../../apps/api/src/middleware/guestPrincipal.ts) 7–67                | Grant revoked/expired, assignment status      | 401 `/problems/auth-required`                                                       |
| Guest claim / verification     | [`apps/api/src/routes/guest.ts`](../../apps/api/src/routes/guest.ts)                                               | Token, OTP, knowledge lockout                 | 400 guest-link-invalid; 403 guest-verification-required / guest-verification-failed |
| `ProtectedRoute`               | [`apps/web/src/routes/ProtectedRoute.tsx`](../../apps/web/src/routes/ProtectedRoute.tsx) 6–33                      | Session query, `needsOrgSelection`            | Redirect `/auth/initiate` or `/auth/select-org`                                     |
| Invite email domain            | [`apps/api/src/services/users/DomainMatchValidator.ts`](../../apps/api/src/services/users/DomainMatchValidator.ts) | Auth-domain membership (skipped for Platform) | 422 `/problems/domain-not-allowed`                                                  |
| Provider flag on non-practice  | user / membership controllers                                                                                      | Org type                                      | 422 `/problems/invalid-role`                                                        |
| CDR org eligibility            | [`apps/api/src/services/cdrAccess.ts`](../../apps/api/src/services/cdrAccess.ts) 26–33                             | Org type eligible for CDR writes              | 422 `/problems/cdr-org-not-eligible`                                                |

The guest surface is a separate stack. It is mounted at **`/guest`**, not `/api/guest`,
with its own session cookie and its own principal middleware
([`apps/api/src/app.ts`](../../apps/api/src/app.ts) 299), so none of the `/api` principal
stack, org-context middleware, or feature guards in this audit apply to it. Its only
grant check is `isFeatureEnabledForOrg` on claim
([`apps/api/src/routes/guest.ts`](../../apps/api/src/routes/guest.ts) 84).

Unused helpers, defined but not mounted on any route:
`requireAdmin` and `requireOrgType` in
[`apps/api/src/services/authz/withinOrg.ts`](../../apps/api/src/services/authz/withinOrg.ts)
29–48 and 77–99.

### 2.5 Configuration invariant

Write-time only. A request that would leave the data model in a forbidden state is
rejected before it is saved. These do not evaluate a principal's feature list.

| Gate                                     | File                                                                                                                                                      | Keys off                                                                                    | Failure                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Support Service clinical + all-BA        | [`apps/api/src/services/featureAccess/supportServiceClinicalBa.ts`](../../apps/api/src/services/featureAccess/supportServiceClinicalBa.ts) 41–54, 106–139 | Org type 5, clinical effectively enabled, every outgoing `support_service` edge `isHipaaBa` | 400 `/problems/bad-request` with `SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE` |
| Type-default PUT                         | [`apps/api/src/controllers/featureAccessInternalController.ts`](../../apps/api/src/controllers/featureAccessInternalController.ts) 42–57                  | Enabling a clinical default for org type 5                                                  | Same 400                                                                        |
| Org-override PUT                         | [`apps/api/src/controllers/orgFeatureAccessController.ts`](../../apps/api/src/controllers/orgFeatureAccessController.ts) 71–92                            | Enabling clinical on a support-service org without all-BA edges                             | Same 400                                                                        |
| Wizard create                            | [`apps/api/src/services/orgs/createOrgFromScenario.ts`](../../apps/api/src/services/orgs/createOrgFromScenario.ts) 412–436                                | Clinical family on + missing BA or missing `support_client`                                 | Rejected at create                                                              |
| Relationship create / patch / delete     | [`apps/api/src/controllers/orgRelationshipController.ts`](../../apps/api/src/controllers/orgRelationshipController.ts)                                    | New or remaining support edges would break all-BA while clinical is on                      | 400                                                                             |
| Org type transition into support service | [`apps/api/src/controllers/orgController.ts`](../../apps/api/src/controllers/orgController.ts) 447–458                                                    | Clinical already enabled                                                                    | 400                                                                             |
| Platform org mutations                   | same controller, 347–358, 529–536                                                                                                                         | Type change or deactivate of the Platform org                                               | 403 `/problems/forbidden`                                                       |

The BA invariant is a constraint on **what may be stored**, not on **what a user may
request**. Once clinical is granted and the edges are valid, runtime request gates
do not re-check BA.

### 2.6 Presentation

These label, group, and order. **None of them removes reachability.** The nav-derived
allowlist (`isShellPathAllowed`), the hand-maintained escape list
(`shellExtraAllowedPaths`), the `ShellSelector` path bounce, and the `scope: 'shell' |
'route'` query split have all been deleted. Reachability now comes from one place: the
`App.tsx` route tree plus `RequireFeatureLayout` reading `granted`.

| Gate                                               | File                                                                                                                               | Keys off                                                              | Effect today                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pickShell`                                        | [`apps/web/src/shells/pickShell.ts`](../../apps/web/src/shells/pickShell.ts)                                                       | `homeOrgType`, `orgType`, impersonation                               | Chooses operator / practice / portfolio. Selects a nav rule set; not a gate                                        |
| `NAV_SECTIONS.shells`                              | [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts) 76–106                                        | Section `shells: ['operator']`                                        | Omits operator sections from practice/portfolio nav. Nav only                                                      |
| `shouldIncludeFeature`                             | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../../apps/web/src/shells/buildFeatureNavGroups.ts) 75–77                         | `decisions[key].visible` from the shared resolver — **not** org shape | Hides nav items. Nav only                                                                                          |
| `shellDefaultPath`                                 | [`apps/web/src/shells/buildShellNav.tsx`](../../apps/web/src/shells/buildShellNav.tsx) 28–44                                       | First nav URL; operator → `/admin/orgs`; empty nav → `/no-access`     | Landing only. The old `/bullseye/simulator` fallback — a PHI clinical tool as the universal landing page — is gone |
| `HomeRedirect`                                     | [`apps/web/src/routes/HomeRedirect.tsx`](../../apps/web/src/routes/HomeRedirect.tsx) 25–28                                         | `shellDefaultPath`                                                    | Resolves `/` and the catch-all. No allowlist bounce                                                                |
| `RequireFeatureLayout` / `RequireAnyFeatureLayout` | [`apps/web/src/routes/RequireFeatureLayout.tsx`](../../apps/web/src/routes/RequireFeatureLayout.tsx) 22                            | `canAccessFeature` → `granted`                                        | In-page "Access denied". **Authoritative for routes**                                                              |
| `RequirePhiAccess`                                 | [`apps/web/src/routes/RequirePhiAccess.tsx`](../../apps/web/src/routes/RequirePhiAccess.tsx) 10–34                                 | `sessionCanAccessPhi`                                                 | In-page panel. Authoritative for PHI routes                                                                        |
| `AdminGate`                                        | [`apps/web/src/routes/admin/AdminGate.tsx`](../../apps/web/src/routes/admin/AdminGate.tsx)                                         | `isOperatorSession`                                                   | Blocks `/admin/*` for non-operators                                                                                |
| `PracticeOnlyGuard`                                | [`apps/web/src/routes/admin/orgs/[slug]/orgDetailUtils.tsx`](../../apps/web/src/routes/admin/orgs/[slug]/orgDetailUtils.tsx) 17–34 | Fetched org `type` is practice                                        | Redirects EHR / data-imports / cohort-cache. Applied inside the route components, not as an `App.tsx` layout       |
| `buildOrgDetailNav`                                | [`apps/web/src/shells/buildOrgDetailNav.tsx`](../../apps/web/src/shells/buildOrgDetailNav.tsx) 53–175                              | Org type; `canAccessFeature` on Analytics                             | Nav only, on `/admin/orgs/:slug/…`                                                                                 |
| `buildOperationalGroups`                           | [`apps/web/src/shells/buildFeatureNavGroups.ts`](../../apps/web/src/shells/buildFeatureNavGroups.ts) 140–199                       | Shell, `isPracticeGroup`, scope count                                 | Relabels Practice vs Practices; adds Practice profile for practice-group CEs. Nav only                             |
| `useFeatureAccessQuery`                            | [`apps/web/src/hooks/useFeatureAccess.ts`](../../apps/web/src/hooks/useFeatureAccess.ts) 5–15                                      | One query, no scope parameter                                         | Nav and route guards read the same payload. The split that produced C7 is gone                                     |

One nuance worth keeping in view: `buildOrgDetailNav` receives a plain `features: string[]`
of granted keys ([`ShellSelector.tsx`](../../apps/web/src/shells/ShellSelector.tsx) 82) and
tests it with `canAccessFeature`, so it keys off `granted` while the main shell nav keys off
`visible`. An org-detail analytics link can therefore appear when the main nav would hide
it. Both are nav; routes still enforce `granted`, so this is a cosmetic inconsistency
rather than a reachability bug.

### 2.7 Operator identity (not one of the six)

These treat "non-impersonating platform admin" as a bypass. **The grant-axis bypass is
gone** — operators hold real `org_feature_grant` rows and pass `requireFeature` the same
way a customer does. What remains are bypasses on **PHI** and **row scope**, which is why
"operators hold real grants" did not by itself make `/api/me/feature-access` the whole
story. `isOperator` requires `actingAsUserId == null`, so every row here stops applying
the moment impersonation starts — at which point the impersonation break-glass takes over
on the PHI axis (§2.2).

| Gate                             | File                                                                                                                                                                     | Behavior                                                                                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requireOperator`                | [`apps/api/src/services/authz/operatorAccess.ts`](../../apps/api/src/services/authz/operatorAccess.ts) 40–59                                                             | Whole routers: orgs, relationships, auth-domains, questionnaires, operator-docs, internal. 403 `/problems/forbidden`                                                                                                            |
| Grant axis                       | `featureGuards.ts`                                                                                                                                                       | **No bypass.** Operators need grant rows; migration `1745645100070` gave `platform_admin` every key                                                                                                                             |
| `assertHostFeature`              | [`documentController.ts`](../../apps/api/src/controllers/documentController.ts) 93–104                                                                                   | Resolver only — the `isOperator` early return was removed                                                                                                                                                                       |
| Cross-org grant short-circuit    | `CrossOrgAccessResolver.resolveAccess` 52–53 → `platformGrant` 180–194                                                                                                   | Skips the relationship graph for any active target org and returns `full` + `canAccessPhi: true`, `relationshipContext: -1`. This, not a grant row, is what lets an operator set `X-Org-Context` to an org they have no edge to |
| Nonclinical scope override       | [`orgContext.ts`](../../apps/api/src/middleware/orgContext.ts) 93–94; [`resolveNonclinicalScope.ts`](../../apps/api/src/services/authz/resolveNonclinicalScope.ts) 75–76 | Forces `unrestricted`, discarding any unit scoping the operator's own memberships imply                                                                                                                                         |
| `assertCrossOrgWriteAccess`      | `opsScopeWriteTarget.ts` 130–134                                                                                                                                         | No explicit operator branch; admitted via `platformGrant` returning `full`                                                                                                                                                      |
| VCP plan bind                    | [`vcpPlanService.ts`](../../apps/api/src/services/vcp/vcpPlanService.ts) 934                                                                                             | Explicit `isOperator` ops-scope bypass — the last remaining hardcoded operator check in a service                                                                                                                               |
| Document host-type filter        | `documentController` `allowedDocumentHostTypeCodes`                                                                                                                      | Returns `null` (no filter) for operators, so they see all host types                                                                                                                                                            |
| Impersonation start / candidates | `impersonationController`                                                                                                                                                | `isOperator` required; cannot target a platform admin                                                                                                                                                                           |
| Web `/admin/*`                   | `AdminGate` + operator shell nav                                                                                                                                         | Operator session required. The old `buildShellNav` `/admin/*` blanket allowlist is gone with `isShellPathAllowed`                                                                                                               |

Because the grant axis is uniform, the C4 symptom — the same operator admitted to
`/api/locations` with no grant and blocked on `/api/vcp` planner actuals — no longer
occurs. Every route resolves the operator's real Platform grants.

---

## 3. Grant creation pipeline

Runtime capability lives in **`org_feature_grant`**: a complete per-role checklist
materialized per org, carrying explicit `enabled: false` rows for denies.
`org_feature_override` was dropped by migration `1745645100070` (the "grant freeze"), and
with it the defaults-plus-overrides merge that produced most of the old contradictions.

`feature_default` survives as a **template**, not a runtime source. It is read when an org
is created and when an operator explicitly applies a template to an existing org. It is
never consulted on a request.

```mermaid
flowchart TD
  tsPolicy["defaultFeatureEnabled<br/>featureAccessDefaults.ts<br/>(intended policy, TypeScript)"]
  migrations["Frozen migrations<br/>INSERT into feature_default"]
  featureDefault[("feature_default<br/>template only")]
  saveDefaults["Save defaults<br/>replace-all PUT + audit diff"]
  wizard["Org wizard family overlay<br/>orgWizard.ts"]
  materialize["materializeOrgFeatureGrants<br/>complete per-role checklist"]
  applyTemplate["Apply template<br/>previewed, per-org, operator action"]
  grants[("org_feature_grant<br/>runtime source of truth")]
  resolver["FeatureAccessResolver<br/>resolveEffectiveFeatures"]
  api["API route guards<br/>granted"]
  client["Web nav<br/>granted + advisory visible"]

  tsPolicy -.->|"no runtime path; D3"| featureDefault
  migrations --> featureDefault
  saveDefaults --> featureDefault
  featureDefault --> materialize
  wizard --> materialize
  materialize --> grants
  featureDefault --> applyTemplate
  applyTemplate --> grants
  grants --> resolver
  resolver --> api
  resolver --> client
```

Two properties of this shape closed most of §4:

- **Template edits do not cascade.** Changing `feature_default` does not alter any existing
  org's access. Propagating a template change is an explicit, previewed, per-org operator
  action (`GET`/`POST /api/internal/feature-access/apply-template`, handled at
  [`featureAccessInternalController.ts`](../../apps/api/src/controllers/featureAccessInternalController.ts)
  147–191, with the diff rendered by
  [`TemplateDiffList.tsx`](../../apps/web/src/routes/admin/feature-access/TemplateDiffList.tsx) 35–47).
  `DefaultsEditor` states this in the UI (157–159).
- **The destructive seed button is gone.** "Reset editor to catalog seed" no longer exists
  in `DefaultsEditor`, so the sequence that silently revoked live grants is unreachable.
  Saving defaults still replaces every row, but it now writes an audit diff
  (`featureAccessInternalController.ts` 74–111) and only affects the template.

Both grids are now **binary** rather than tri-state. The switch emits `'enabled' |
'disabled'` ([`AppFeatureAccessAccordion.tsx`](../../apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx) 235–237),
and saves emit a **complete** checklist including explicit `enabled: false`
([`buildOverridesState.ts`](../../apps/web/src/routes/admin/feature-access/buildOverridesState.ts) 40–55,
`completeGrantChecklist` at [`orgFeatureAccessController.ts`](../../apps/api/src/controllers/orgFeatureAccessController.ts) 76).
The `*` role column and the "inherit" state are retired, so "off" means denied and
round-trips losslessly.

What is still unreconciled is the relationship between `defaultFeatureEnabled` in
TypeScript and the `feature_default` rows the migrations inserted. There is no startup job,
no migration, and no CI check that calls `buildFeatureDefaultRows()` and compares. Several
migrations cite it as their _snapshot source_ in a header comment (`004`, `013`, `017`,
`018`, `021`, `058`), but each pasted a frozen literal array; none imports it. That is D3,
and §3.1 and §3.2 below are preserved as its evidence base.

### 3.1 What the catalog seed would grant

Preserved as evidence for D3. This is the intended policy as expressed in TypeScript. It
has **no runtime path at all** now that the seed button is gone — nothing reads it except
tests. Retained because settling D3 requires comparing it row by row against what the
migrations actually inserted (§3.2). Note that the `acquisitions.*` rows below are
historical: the suite was retired from the catalog and from both tables by migration
`1745645100072`. From
[`packages/types/src/featureAccessDefaults.ts`](../../packages/types/src/featureAccessDefaults.ts)
`defaultFeatureEnabled` (34–95) and `buildFeatureDefaultRows` (105–117). Only
`enabled: true` rows are emitted; absence means denied.

Roles per org type (`roleKeysForOrgType`, 15–23):

| Org type                           | Code    | Role columns                                            |
| ---------------------------------- | ------- | ------------------------------------------------------- |
| Platform                           | 0       | `platform_admin`, `platform_user`                       |
| Audiology / ENT practice           | 2, 3    | `practice_manager`, `practice_provider`, `practice_pcc` |
| Network, Support Service, Investor | 1, 5, 7 | `org_admin`, `org_user`                                 |

Evaluation order in `defaultFeatureEnabled` (earlier branch wins):

1. `bullseye.simulator` → true only for `platform_admin` / `platform_user`.
2. Those two platform roles → false for every other feature.
3. Investor (7) → financial portfolio + acquisitions + VCP for both roles; everything else off, including clinical and operational.
4. Support Service (5) → `org-admin.users.manage` for admin; operational and financial portfolio for both roles; clinical off; acquisitions and VCP off.
5. Default (Network and practices):

| Feature                         | Network `org_admin` | Network `org_user` | Practice manager | Practice provider / PCC |
| ------------------------------- | ------------------- | ------------------ | ---------------- | ----------------------- |
| `acquisitions.*`                | on                  | on                 | on               | on                      |
| `vcp.*`                         | on                  | on                 | on               | on                      |
| `org-admin.users.manage`        | on                  | off                | on               | off                     |
| `org-admin.locations.manage`    | off                 | off                | on               | off                     |
| `cdr.clinical-review.read`      | off                 | off                | on               | on                      |
| `bullseye.viewer`               | off                 | off                | on               | on                      |
| `bullseye.simulator`            | off                 | off                | off              | off                     |
| `financial.dashboard.practice`  | off                 | off                | on               | on                      |
| `financial.dashboard.portfolio` | on                  | on                 | off              | off                     |
| `operational.facilities.manage` | on                  | on                 | on               | off                     |
| `operational.equipment.manage`  | on                  | on                 | on               | off                     |
| `guest-workflow-access`         | off                 | off                | off              | off                     |

Platform, in current TypeScript: `bullseye.simulator` only.

### 3.2 What the migrations actually seeded

All under [`apps/api/src/migrations/`](../../apps/api/src/migrations/). Listed in
timestamp order. Snapshots are frozen at authoring time and must not import live
catalog code (comment in `1745644800004`).

| Migration                                              | What it wrote                                                                                                                       |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `1745644800004-FeatureAccessTables`                    | Creates both tables. Seeds acquisitions + org-admin for types 0–7 (including retired 4 and 6). Platform also had `platform-admin.*` |
| `1745644800007-CollapseAppLayerAndImpersonation`       | Deletes `platform-admin.%` keys. Leaves platform acquisitions in place                                                              |
| `1745644800013-VcpCalculatorFeature`                   | `vcp.calculator` for types 1–7, including support service and investor                                                              |
| `1745645100005-CdrClinicalReviewFeature`               | `cdr.clinical-review.read` for practice roles on types 2, 3                                                                         |
| `1745645100012-BullseyeViewerFeature`                  | `bullseye.viewer` for practice roles on types 2, 3                                                                                  |
| `1745645100013-BullseyeSimulatorFeature`               | `bullseye.simulator` for platform roles                                                                                             |
| `1745645100017-FinancialDashboardFeatures`             | Portfolio dashboard for types 1, 4, 5, 6, 7; practice dashboard for 2, 3                                                            |
| `1745645100018-OperationalFeatures`                    | Operational for types 1, 4, 5, 6, 7 (both roles) and `practice_manager` on 2, 3                                                     |
| `1745645100021-VcpPlannerFeature`                      | `vcp.planner` for types 1–7, same breadth as calculator                                                                             |
| `1745645100032-GuestWorkflowAccessFeature`             | Adds the key to the catalog path; no default rows. Off until override                                                               |
| `1745645100036-ArrowSpeechIndexViewerFeature`          | `arrow-speech-index.viewer` for practice roles (later retired)                                                                      |
| `1745645100037-RetireArrowSpeechIndexFeature`          | Deletes that key from both tables                                                                                                   |
| `1745645100058-LocationsManagePortfolioDefaults`       | `org-admin.locations.manage` for `org_admin` on types 1, 4, 6                                                                       |
| `1745645100059-RevertLocationsManagePortfolioDefaults` | Deletes those rows. Aligns with current TypeScript                                                                                  |
| `1745645100068-RetireFranchiseAndBuyingGroup`          | Deletes all `feature_default` for retired types 4 and 6                                                                             |

A database that ran every migration and was never overwritten by a Save from the
Defaults grid therefore disagrees with `buildFeatureDefaultRows()` in these surviving
cases. In every case the table grants something the catalog seed does not.

**What changed since this table was written:** the drift is no longer a live revocation
hazard, because the seed-reset button that could apply it in one click is gone, and because
`feature_default` is now only a template — a divergent row affects an org at create or
template-apply time, not at request time. The `acquisitions.*` divergences are moot
entirely, since the keys were retired. What survives is the D3 question: two files claim to
describe the same policy and nothing keeps them honest.

| Divergence                            | Rows the table has                                                  | Migration                                                  | Current TypeScript                      | Live?                                    |
| ------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------- | ---------------------------------------- |
| Platform acquisitions                 | all three `acquisitions.*` for `platform_admin` and `platform_user` | `004` 46–48, 80–82 (`007` removed only `platform-admin.%`) | Platform gets only `bullseye.simulator` | `platform_user` yes; `platform_admin` no |
| Platform `org-admin.users.manage`     | `platform_admin`                                                    | `004` 49                                                   | Platform gets only `bullseye.simulator` | No — dead                                |
| Platform `org-admin.locations.manage` | `platform_admin`                                                    | `004` 50–55                                                | Platform gets only `bullseye.simulator` | No — dead                                |
| Support Service acquisitions          | all three, `org_admin` and `org_user`                               | `004` 159–165                                              | Support branch returns false            | Yes                                      |
| Support Service VCP                   | `vcp.calculator` and `vcp.planner`, both roles                      | `013` 18–19, `021` 18–19                                   | Support branch returns false            | Yes                                      |
| Investor `org-admin.users.manage`     | `org_admin`                                                         | `004` 176                                                  | Investor branch returns false           | Yes                                      |
| Investor operational                  | facilities and equipment, both roles                                | `018` 8–11                                                 | Investor branch returns false           | Yes                                      |

"Live?" was written against the **old** resolver, and the remediation inverted it. It is
kept here because the migration history is unchanged, but the reasoning below replaces the
original "dead data" analysis.

Previously, `platform_admin`-keyed rows for non-standalone keys could never resolve: the
resolver short-circuited operators to `false` before any lookup, so platform admins reached
those routes through the operator bypass rather than through a grant. Both halves of that
are gone. There is no operator short-circuit, and there is no operator bypass. A
`platform_admin` row now resolves like any other role's row.

That makes the Platform drift **moot rather than dead**: migration `1745645100070` granted
`platform_admin` every catalog key directly in `org_feature_grant`, so whatever the
`feature_default` template says for the Platform org type no longer determines what a
platform admin can do. The `acquisitions.*` rows in this table are gone entirely with the
key retirement in `1745645100072`.

`roleKeys` and `homeIsAdmin` are still derived from the same `home.isAdmin` flag
([`principal.ts`](../../apps/api/src/middleware/principal.ts) 81, 99;
[`roleKeysForUser`](../../packages/types/src/userRoles.ts) 62–64), so on a
non-impersonating platform session the `platform_admin` role key and `isOperator` remain
equivalent — that equivalence is now just a fact about identity rather than a reason a
lookup is skipped.

The rows that still matter for D3 are the customer-type divergences: Support Service VCP,
Investor operational, and Investor `org-admin.users.manage`. Those are template rows that
will be applied to the next org created of that type, which is exactly why the A-versus-B
call still has to be made.

Everything else lines up. Matching for surviving types: CDR (`005`), Bullseye viewer
(`012`) and simulator (`013`), both financial dashboards (`017`), Network and practice
operational (`018`), VCP for Network / practices / Investor (`013`, `021`),
guest-workflow (`032`, which seeds no default rows), Support Service
`org-admin.users.manage` (`004`, which TypeScript also grants), and the
`locations.manage` portfolio add-then-revert pair (`058` / `059`).

### 3.3 Wizard family overlay

The wizard no longer writes `roleKey: '*'` override rows. It materializes a **complete
per-role grant checklist** into `org_feature_grant` at create time, via
`applyFamilies` → `replaceOrgFeatureGrants`
([`createOrgFromScenario.ts`](../../apps/api/src/services/orgs/createOrgFromScenario.ts) 396–402).
The family presets below still select _what_ is enabled; they simply no longer produce a
wildcard row that outranks role-specific policy. That removed the C6 mechanism: there is
now exactly one grant row per (org, role, feature), so nothing can outrank anything.

[`packages/types/src/orgWizard.ts`](../../packages/types/src/orgWizard.ts)
`featureOverridesForAccessFamilies` (91–105) computes the overlay, flattening the three
access families onto the catalog.

Skipped keys (never written, fall through to type defaults):

- `org-admin.users.manage` — "type defaults"
- `bullseye.simulator` — "operator-only"
- Anything whose `accessFamilyForFeature` is `admin`, except `org-admin.locations.manage`, which is remapped to operational

Family presets:

| Constant                           | clinical | financial | operational | Used for                              |
| ---------------------------------- | -------- | --------- | ----------- | ------------------------------------- |
| `ALL_ACCESS_FAMILIES`              | on       | on        | on          | Practices; practice-group Networks    |
| `NETWORK_DEFAULT_FAMILIES`         | **off**  | on        | on          | Ownership Networks (`network_region`) |
| `SUPPORT_SERVICE_DEFAULT_FAMILIES` | off      | **off**   | on          | Support Service                       |
| `INVESTOR_ACCESS_FAMILIES`         | off      | on        | off         | Investor (forced server-side)         |

`defaultAccessFamiliesForScenario` (63–84) picks the preset. Persistence is
[`apps/api/src/services/orgs/createOrgFromScenario.ts`](../../apps/api/src/services/orgs/createOrgFromScenario.ts)
`applyFamilies` (397–410). Investor families are forced and ignore the request body
(438–449). Plain `POST /api/orgs` (non-scenario) writes no overrides.

Families are not stored; they are derived from each feature's nav-section category
([`featureCatalog.ts`](../../packages/types/src/featureCatalog.ts) `accessFamilyForFeature`
416–423, over `NAV_SECTIONS` 81–112). That resolves to:

| Family      | Sections                                 | Keys the wizard writes                                                                                |
| ----------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| clinical    | `bullseye`, `clinical-data`, `workflows` | `bullseye.viewer`, `cdr.clinical-review.read`, `guest-workflow-access` (`bullseye.simulator` skipped) |
| financial   | `acquisitions`, `vcp`, `dashboard`       | all three `acquisitions.*`, `vcp.calculator`, `vcp.planner`, both `financial.dashboard.*`             |
| operational | `facilities`, `equipment`                | both `operational.*`, plus `org-admin.locations.manage` by remap                                      |
| admin       | `org-admin`, plus operator-only sections | none — skipped                                                                                        |

Two notes on the current behaviour. `NETWORK_DEFAULT_FAMILIES.clinical` is now **`true`**
(`orgWizard.ts` 56–60) — that was D1, and it means a wizard-created ownership Network gets
clinical grants rather than clinical denies. And `bullseye.simulator` is still skipped, so
turning Clinical on in the wizard does not write a simulator row; it remains a
`platformStandalone` key that falls through to whatever the template holds for the type
(off for Network roles).

A Support Service created by the wizard still gets the whole financial family disabled,
including `vcp.*`. Because grants are now materialized once at create rather than layered,
that is a plain `enabled: false` row an operator can see and change in the Overrides grid —
which is the difference D5-A made.

### 3.4 Operator writes

All endpoints are operator-only and replace-all, and all now emit complete checklists.

- `PUT /api/internal/feature-access/defaults` — replaces every row in the
  `feature_default` **template**. Mounted in
  [`apps/api/src/routes/authDomains.ts`](../../apps/api/src/routes/authDomains.ts) 77–78,
  handled by
  [`featureAccessInternalController.ts`](../../apps/api/src/controllers/featureAccessInternalController.ts)
  74–98. Zod, the Support Service clinical ban, and an audit diff of what changed
  (97–111). Affects no existing org.
- `PUT /api/orgs/:slug/feature-access/overrides` — replaces that org's
  `org_feature_grant` rows ([`orgs.ts`](../../apps/api/src/routes/orgs.ts) 61–63), passed
  through `completeGrantChecklist` so every (role, feature) pair is written explicitly.
  Zod plus the Support Service BA check.
- `GET`/`POST /api/internal/feature-access/apply-template` — previews then applies the
  template to one org's grants, naming every key it would turn on or off.
- `DELETE` on either endpoint clears the template or that org's grants.

Because saves are complete rather than allow-only, a round trip through either grid
preserves exactly what was displayed. Deny rows survive an unrelated edit.

### 3.5 Which layer is truth when

| Question                                         | Authoritative source                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| What does a user actually have at request time?  | `org_feature_grant` for their home org and role keys, read through `resolveEffectiveFeatures`. No operator grant bypass |
| What is the _intended_ template policy?          | `defaultFeatureEnabled` in TypeScript — but nothing enforces it and nothing reads it at runtime (D3)                    |
| What template does a running DB have?            | `feature_default` (migrations plus any Save from the Defaults grid)                                                     |
| What does the Defaults grid show?                | `feature_default`, loaded from the server                                                                               |
| What does the Overrides grid show?               | That org's `org_feature_grant` checklist, including explicit denies                                                     |
| What does a new org get?                         | Template rows for its type, overlaid with the wizard family preset, materialized once at create                         |
| Does changing the template change existing orgs? | No. Only an explicit, previewed apply-template does                                                                     |
| Can a Support Service hold clinical?             | Write-time BA invariant; not expressible in `defaultFeatureEnabled`                                                     |
| May this person see PHI here?                    | Independent of grants — the relationship graph, plus the operator and impersonation break-glasses (§2.2)                |
| Which rows may they see?                         | Independent of grants — nonclinical scope, with an operator bypass (§2.3)                                               |

---

## 4. Contradiction catalogue

**Empty as of 2026-08-20.** All ten contradictions (C1–C10) were independently verified
resolved and removed per the delete-when-fixed convention. Their full write-ups, including
the reproduction steps that made each one demonstrable, are in git history.

What closed them, in one line each:

| Was                                                   | Closed by                                                                                                                                           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 granted but hidden (Network clinical nav)          | Nav reads `decisions[key].visible` from the shared resolver instead of vetoing on org shape; `NETWORK_DEFAULT_FAMILIES.clinical` is now `true` (D1) |
| C2 granted but unreachable (nav-derived allowlist)    | `isShellPathAllowed`, `shellExtraAllowedPaths`, and the `ShellSelector` bounce deleted (D4-A)                                                       |
| C3 not granted but allowed (operator bypass)          | `requireFeatureOrOperator` / `requireAnyFeatureOrOperator` deleted; operators hold real Platform grant rows (D2-A)                                  |
| C4 inconsistent operator handling                     | One guard family, one grant lookup, no resolver short-circuit                                                                                       |
| C5 seed-versus-database drift as a destructive button | "Reset editor to catalog seed" removed; template apply is previewed and names every key it changes                                                  |
| C6 defaults versus wizard                             | Grants materialized once at create; no `*` rows to outrank role-specific policy; template edits do not cascade                                      |
| C7 nav versus route on operator org-detail            | The `scope: 'shell' \| 'route'` query split deleted; capability resolves against the home org                                                       |
| C8 PHI without a feature check                        | `/admin/orgs/:slug/clinical-review/*` wrapped in `RequireFeatureLayout feature="cdr.clinical-review.read"`                                          |
| C9 impersonation break-glass                          | Behaviour unchanged but surfaced as session `phiElevated` and shown in the impersonation banner; PHI reads audited                                  |
| C10 deny rows invisible and lossy                     | Both grids binary; saves emit complete checklists with explicit `enabled: false`; `*` column and inherit retired                                    |

Three of these were structural deletions rather than added logic — C2, C3, and C7 were
fixed by removing the mechanism that produced the disagreement. That is the most durable
kind of fix available here, and it is why those three are the least likely to regress.

The remaining known disagreements are deliberate and documented rather than
contradictions: the operator PHI and row-scope bypasses (§2.7), the impersonation
break-glass (§2.2), the advisory `visible: false` that hides nav without blocking a route
(§2.1), and the `buildOrgDetailNav` use of `granted` where the main shell nav uses
`visible` (§2.6).

---

## 5. Presentation

The web client no longer re-derives policy from org shape. Every mechanism that used to
remove reachability has been deleted, and the ones that remain are either nav-only or
authoritative-by-design.

**Deleted.** `isShellPathAllowed` (nav-derived reachability), `shellExtraAllowedPaths`
(the hand-maintained escape list that proved nav ≠ grant), the `ShellSelector` path
bounce, the `scope: 'shell' | 'route'` query split, the clinical-family hide keyed on
`isPracticeGroup` / org type, and the `/bullseye/simulator` empty-nav fallback — a PHI
clinical tool serving as the universal landing page, replaced by a neutral `/no-access`.

**What remains, and what it can do:**

| Mechanism                                          | Inputs                                             | File                                | Removes reachability?                                                                                                                                                      |
| -------------------------------------------------- | -------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell pick                                         | `homeOrgType`, `orgType`, impersonation            | `pickShell.ts`                      | No — selects labels and grouping                                                                                                                                           |
| `shouldIncludeFeature`                             | `decisions[key].visible` **from the resolver**     | `buildFeatureNavGroups.ts` 75–77    | No — nav only                                                                                                                                                              |
| Advisory scope hides                               | `nonclinicalScopeKind`, `operationalScopeOrgCount` | `resolveEffectiveFeatures.ts` 69–80 | No — server-supplied `visible: false` with a reason; route guards read `granted`                                                                                           |
| PHI nav filter                                     | `canAccessPhi`                                     | `buildFeatureNavGroups.ts` 129–131  | No — but `RequirePhiAccess` blocks the route independently                                                                                                                 |
| `NAV_SECTIONS.shells`                              | catalog `shells: ['operator']`                     | `featureCatalog.ts` 76–106          | No — nav only                                                                                                                                                              |
| Practice org-detail nav                            | `orgType`, `canAccessFeature`                      | `buildOrgDetailNav.tsx`             | No — nav only                                                                                                                                                              |
| Practice profile picker                            | `shell === 'portfolio' && !isPracticeGroup`        | `org-profile/index.tsx`             | No — forces a practice pick before the form                                                                                                                                |
| `RequireFeatureLayout` / `RequireAnyFeatureLayout` | `granted`                                          | `RequireFeatureLayout.tsx` 22       | **Yes — authoritative and intended**                                                                                                                                       |
| `RequirePhiAccess`                                 | `canAccessPhi`                                     | `RequirePhiAccess.tsx`              | **Yes — authoritative and intended**                                                                                                                                       |
| `AdminGate`                                        | `isOperatorSession`                                | `AdminGate.tsx`                     | **Yes — authoritative and intended**                                                                                                                                       |
| `PracticeOnlyGuard`                                | fetched `org.type`                                 | `orgDetailUtils.tsx` 17–34          | **Yes** (redirect). The one surviving org-shape reachability rule; it guards EHR / data-imports / cohort-cache, which are practice-only by data model rather than by grant |

The important structural change is that **advisory hiding moved to the server**. When the
client hides a granted-but-unusable feature — a business capability for a user with no
operating-unit scope, say — it is rendering a `visible: false` decision the resolver made
and attached a reason to, not inventing a veto from org shape. The matrix and the sidebar
therefore cannot disagree about why something is missing, which is what made C1 feel like
the matrix was lying.

Legitimate presentation, unchanged: `FLAT_SECTIONS` collapsing facilities and equipment to
flat links; `buildOperationalGroups` renaming Practice versus Practices and inserting
Agreements / Equipment / Directory headings; adding Practice profile when `isPracticeGroup`;
injecting `/vcp/plans`, appointment types, and fee mappings under an already-granted
section.

---

## 6. Open decisions

Product calls. Each option changes live customer access. This section does not
recommend.

**Settled and removed:** D1 (ownership Network clinical posture — option A implemented:
`NETWORK_DEFAULT_FAMILIES.clinical = true`, clinical type defaults granted to Network
roles, client hide dropped). D2-A (operators hold real grants — the grant-axis bypass
helpers are deleted). D4-A (shells are cosmetic — `isShellPathAllowed` and its escape list
are deleted). D5-A (denies are first-class — complete checklists with explicit
`enabled: false` round-trip losslessly). Their option tables are in git history.

D2 carries a **residual** that was never in scope for D2-A and is worth restating rather
than filing as new: the operator bypass was always wider than the grant axis. Operators
still get unconditional cross-org access with PHI via `platformGrant`, and `unrestricted`
nonclinical row scope (§2.7). So `/api/me/feature-access` is now the whole truth about
_grants_ and still says nothing about PHI or scope. Whether that should change is a live
question; it is deliberately not filed as a contradiction because no two layers disagree —
the code and this document both say the same thing.

### D3. Which way to reconcile `feature_default` drift

**Status: partially implemented.** This decision was not mentioned in the 2026-08-19
remediation note and was confirmed still open on 2026-08-20. The urgency dropped sharply —
it is no longer a live revocation hazard — but the underlying duplication is intact.

What landed:

- **Per-org reconciliation exists and is safe.** `GET`/`POST
/api/internal/feature-access/apply-template` previews a diff and names every key it would
  change ([`featureAccessInternalController.ts`](../../apps/api/src/controllers/featureAccessInternalController.ts)
  147–191, [`TemplateDiffList.tsx`](../../apps/web/src/routes/admin/feature-access/TemplateDiffList.tsx) 35–47).
- **The one-click revocation path is gone.** "Reset editor to catalog seed" was removed, and
  saving defaults now writes an audit diff (74–111).
- **Targeted drift was fixed by migration** where policy changed: `1745645100071-NetworkClinicalTemplate`
  added the Network clinical rows for D1, and `1745645100072-RetireAcquisitionsFeatures`
  deleted the retired keys, which erases several rows from the §3.2 divergence table
  outright.
- **Blast radius shrank structurally.** `feature_default` is a template now, so a divergent
  row can only affect an org at create or apply-template time — never mid-session.

What is still open:

- **Two files still claim to describe the same policy.** `defaultFeatureEnabled` /
  `buildFeatureDefaultRows()` in [`featureAccessDefaults.ts`](../../packages/types/src/featureAccessDefaults.ts)
  34–122 versus the live `feature_default` rows. Nothing reads the TypeScript at runtime;
  org materialization reads the DB template (`materializeOrgFeatureGrants.ts` 25–29).
- **No CI drift check.** Nothing compares `buildFeatureDefaultRows()` to `feature_default`.
  The existing unit tests assert the TypeScript posture only, so TypeScript can be correct
  and green while every environment's table disagrees with it.
- **No single sync path.** A catalog change still requires remembering to write a migration,
  and nothing fails if you don't. This is the D3 option C that was never built.

| Option                                                       | Consequence                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Database wins; rewrite TypeScript to match the migrations | The remaining divergences (Support Service VCP, Investor operational and `org-admin.users.manage`) become the stated policy. `defaultFeatureEnabled` is rewritten once. The dead `platform_admin` rows should be dropped rather than codified — they could never resolve (§3.2) |
| B. TypeScript wins; migrate the drifted rows away            | Those template capabilities turn off for newly created orgs of that type. Existing orgs are unaffected, because grants are already materialized — which makes B far cheaper than it was when this decision was first written                                                    |
| C. Stop pretending they are the same source                  | One named, versioned snapshot that both the migrations and the admin UI apply, plus a CI check that fails when TypeScript and the shipped template diverge. One function, one table, one way to update both                                                                     |

C remains compatible with A or B, and is the only option that prevents the next catalog
change from drifting again. The cheapest useful step is the CI check on its own: it converts
a silent divergence into a failing build without requiring the A-versus-B call to be made
first.

---

## Appendix. Route-guard map (API)

Quick reference for which grant guard is mounted where. Operator-only routers
(`requireOperator` on the whole router) are omitted; they are listed in §2.7.

| Router                                                           | Guard                                                       | Keys                                                                                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `/api/users` most routes                                         | `requireFeature`                                            | `org-admin.users.manage`                                                                                                            |
| `/api/users` `POST /invite-from-ehr`                             | `requireFeature`                                            | `org-admin.users.manage`                                                                                                            |
| `/api/users` `POST /from-ehr-user`                               | `requireAnyFeature`                                         | equipment manage **or** users manage                                                                                                |
| `/api/users` `POST /grant-practice-wide`                         | `requireOperator`                                           | —                                                                                                                                   |
| `/api/locations` read                                            | `requireAnyFeature`                                         | locations manage, facilities manage, or `vcp.planner`                                                                               |
| `/api/locations` write                                           | `requireAnyFeature`                                         | locations manage or facilities manage                                                                                               |
| `/api/operating-units`, `/api/location-tags` read                | `requireAnyFeature`                                         | facilities manage, equipment manage, or `vcp.planner` (**not** locations manage)                                                    |
| `/api/operating-units`, `/api/location-tags` write               | `requireFeature`                                            | facilities manage only                                                                                                              |
| `/api/contacts`, `/api/vendors`, `/api/ops-scope`                | `requireAnyFeature`                                         | facilities or equipment manage                                                                                                      |
| `/api/org-profile`, `/api/vendor-contracts`, `/api/ops-licenses` | `requireFeature`                                            | facilities manage                                                                                                                   |
| `/api/equipment`                                                 | `requireFeature`                                            | equipment manage                                                                                                                    |
| `/api/documents`, `/api/external-credentials`                    | `requireAnyFeature`                                         | facilities or equipment manage                                                                                                      |
| `/api/operational/import`                                        | `requireAnyFeature`                                         | locations, facilities, or equipment manage                                                                                          |
| `/api/workflows`                                                 | `requireFeature`                                            | `guest-workflow-access`                                                                                                             |
| `/api/rpt`                                                       | `requireFeature`                                            | `org-admin.locations.manage`                                                                                                        |
| `/api/cdr` read                                                  | `requireAnyFeature`                                         | `cdr.clinical-review.read` or `bullseye.viewer`                                                                                     |
| `/api/cdr` patient routes                                        | plus `requirePhiAccess`                                     | —                                                                                                                                   |
| `/api/cdr` invoice / payment / line-item routes                  | `read` only, **deliberately no PHI guard**                  | reachable for financial rollups; patient refs redacted via `patientSummaryRef` ([`cdr.ts`](../../apps/api/src/routes/cdr.ts) 39–48) |
| `/api/cdr` admin sub-routes                                      | `requireAnyFeature`                                         | users manage or locations manage                                                                                                    |
| `/api/cdr` sync                                                  | `requireOperator` + `requirePhiAccess`                      | —                                                                                                                                   |
| `/api/bullseye`                                                  | `requireFeature`; compute / preview also `requirePhiAccess` | `bullseye.viewer`; simulate is `bullseye.simulator` with **no** PHI guard (client-supplied measurements, no patient read)           |
| `/api/arrow-speech-index`                                        | same shape, compute + simulate only (no preview)            | keyed on `bullseye.viewer` / `bullseye.simulator` — its own `arrow-speech-index.viewer` key was retired by migration `037`          |
| `/api/vcp` planner actuals                                       | `requireFeature('vcp.planner')`                             | no operator bypass                                                                                                                  |
| `/api/vcp` plans                                                 | `requireAnyFeature`                                         | calculator or planner                                                                                                               |
| `/api/archimedes/meta`                                           | `requireAnyFeature`                                         | calculator or planner                                                                                                               |
| `/api/archimedes/simulate`                                       | `requireFeature('vcp.calculator')`                          | no operator bypass                                                                                                                  |
| `/api/archimedes` planner                                        | `requireFeature('vcp.planner')`                             | no operator bypass                                                                                                                  |
| `/api/me/feature-access`                                         | principal stack only                                        | `resolveEffectiveFeatures`, including `decisions`                                                                                   |

Verified against the current routers on 2026-08-20. Two notes:

- Guard names are `requireFeature` / `requireAnyFeature` throughout. The
  `...OrOperator` variants no longer exist, so no row here carries an operator grant
  bypass.
- `bullseye.simulator` has **no** API-side PHI guard while the web route wraps it in
  `RequirePhiAccess`. The API is the weaker of the two enforcement points; see AUDIT-003
  in [audit.md](audit.md).

---

## Appendix. Customer route-guard map (web)

All of these also sit under `ProtectedRoute` → `ShellSelector`. Shells do not
bounce paths; `RequireFeatureLayout` reads `granted`.

| Path                                                                      | Guards                                                                                             |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/no-access`                                                              | None — neutral landing when a user's nav resolves empty                                            |
| `/vcp`                                                                    | `vcp.calculator`                                                                                   |
| `/vcp/planner`                                                            | `vcp.planner`                                                                                      |
| `/vcp/plans`, `/vcp/plans/:slug`                                          | any of calculator, planner                                                                         |
| `/financial/practice`                                                     | `financial.dashboard.practice`                                                                     |
| `/financial/portfolio`                                                    | `financial.dashboard.portfolio`                                                                    |
| `/bullseye`                                                               | `RequirePhiAccess` → `bullseye.viewer`                                                             |
| `/bullseye/simulator`                                                     | `RequirePhiAccess` → `bullseye.simulator`                                                          |
| `/users`, `/users/:userSlug`                                              | `org-admin.users.manage`                                                                           |
| `/locations`, `/reporting-hours`                                          | `org-admin.locations.manage`                                                                       |
| `/appointment-types`, `/fee-mappings`, `/adjustment-type-mappings`        | any of users manage, locations manage                                                              |
| `/operational/facilities/*`, practices, locations, documents, org-profile | `operational.facilities.manage`                                                                    |
| `/operational/facilities/contacts`, vendors, external-credentials         | any of facilities, equipment                                                                       |
| `/operational/equipment/*`                                                | `operational.equipment.manage`                                                                     |
| `/clinical-review/*`                                                      | `RequirePhiAccess` → `cdr.clinical-review.read`                                                    |
| `/workflows/*`                                                            | `RequirePhiAccess` → `guest-workflow-access`                                                       |
| `/admin/*`                                                                | `AdminGate` (operator session)                                                                     |
| `/admin/orgs/:slug/clinical-review/*`                                     | `RequirePhiAccess` → `cdr.clinical-review.read`                                                    |
| `/admin/orgs/:slug/bullseye`                                              | `RequirePhiAccess` → `bullseye.viewer`                                                             |
| `/admin/orgs/:slug/vcp/planner`                                           | `vcp.planner`                                                                                      |
| `/admin/orgs/:slug/ehr`, `data-imports`, `cohort-cache`                   | `PracticeOnlyGuard` only — applied inside each route component, not as an `App.tsx` layout wrapper |

Verified against `App.tsx` on 2026-08-20. No PHI-bearing customer route was found without
either `requirePhiAccess` on the API side or `RequirePhiAccess` plus a feature layout on the
web side, apart from the deliberately ungated CDR financial rollup routes, which redact
patient identity in their serializers instead.
