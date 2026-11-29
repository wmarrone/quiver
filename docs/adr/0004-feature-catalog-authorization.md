# ADR-0004 — Feature catalog is authorization; org type is not

**Status:** Accepted  
**Date:** 2026-08-20  
**Deciders:** mark.gidman@aa

## Context

Quiver is multi-tenant and multi-capacity. An organization has a **type** (Platform, Network, Audiology Practice, ENT Practice, Support Service, Investor). Types drive relationship rules, default grants, and which **shell** frames the UI. People also wear hats across orgs. That graph makes it tempting to write `if (org.type === 'audiology_practice')` on a route and call it authorization.

Three further temptations sit next to that one:

1. **A second flag system** — product families (clinical vs business), an "Apps" layer, or role names treated as permissions — each of which will drift from the catalog.
2. **Org-type-as-permission** as a shortcut when a new surface should be "practices only."
3. **Operator bypass** — a special case that skips the grant checklist because the caller is Quiver staff.

The live contract already forbids those, in more than one place, without a single decision record: [`AGENTS.md`](../../AGENTS.md) guard tree and hard lines; [`docs/identity-and-auth-architecture.md`](../identity-and-auth-architecture.md) §6.1 and §6.5; [`docs/features-roles-and-shells.md`](../features-roles-and-shells.md) §1–5; [`docs/org-multi-capacity-and-lifecycle.md`](../org-multi-capacity-and-lifecycle.md) §8 and §14. `requireOrgType` still exists in code and is **not currently mounted** (identity §6.1). That leftover is how a future change reintroduces the anti-pattern.

## Decision

**Customer capability authorization is the feature catalog in `@quiver/types`, enforced by `requireFeature` / `requireAnyFeature`.** Exact keys live in [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts) (`FEATURE_KEYS`, `FEATURE_SETS`). Live grants live in `org_feature_grant`. Type templates (`feature_default`) seed defaults; they are not the gate.

The guard tree ([`AGENTS.md`](../../AGENTS.md), identity §6.1) is the rest of the decision:

- **Customer capability** → `requireFeature` (or `requireAnyFeature`). There is no operator variant; see Alternatives.
- **Platform-only** (orgs, relationships, feature-access admin, internal) → `requireOperator`.
- **PHI in the response or side effect** → also `requirePhiAccess()`.
- **Never invent a third guard.** Never trust the SPA.
- **Do not use `requireOrgType` as authz.** Features and the relationship graph win. Org type is not a permission.

**R1.2** in [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md) is why the catalog cannot grow a sibling in an app or a package. **R1.5** is why we do not stand up a separate policy service. Operators hold **real Platform-org grants** and pass the same feature gates; there is no feature-axis operator bypass (identity §6.1).

Org type still matters. It seeds templates, chooses shells, and constrains relationship pairing. Shells **frame** the UI; they do not veto reachability. If the UI shows a door, the API opens it ([`docs/features-roles-and-shells.md`](../features-roles-and-shells.md)).

## Conditions this decision must meet

1. **The catalog remains the single source of truth in `@quiver/types`** (**R1.2**). No app or package defines a competing list of capabilities. **Status: met.**

2. **Guards read `granted` only, never advisory `visible`.** Nav may hide; the API must still deny. Identity §6.1 / §6.5. **Status: met.**

3. **Operators are not a feature bypass.** Platform staff administer customer resources via `X-Org-Context` only when their Platform checklist grants the key. `requireOperator` is for platform-only routes, not a stamp on every customer handler. **Status: met.**

4. **`requireOrgType` stays unmounted as route authz.** Write-time config invariants that mention org type (for example CDR eligibility, Support Service clinical + BA pairing) are not a principal feature list and MUST NOT be reintroduced as "this route is practices only." **Status: met** for mounts; the helper remaining in tree is a footgun, not a second policy.

5. **Product families stay derived, not a second gate** (org-multi §8 / §14). `productFamilyForFeature()` groups the Feature Access admin UI and default-seeding lens. **Status: met.**

6. **Guests stay outside this model.** A guest resolves against the invited org + guest role and never through the staff principal resolver (identity §6.5; ADR-0003). `guest-workflow-access` is a staff-org grant for issuing work, not a guest permission. **Status: met.**

## Consequences

**Adding a capability is a catalog change first.** New key in `FEATURE_KEYS`, template / grant rows, `requireFeature` on the route, client method, UI. The done bar in [`AGENTS.md`](../../AGENTS.md) is the checklist. Skipping the catalog and gating on org type is a defect even if the first customer happens to be a practice.

**A practice-shaped org without the grant cannot use the feature.** That is the point. Type templates make the common case easy; per-org grants make exceptions first-class. "This org is an Audiology Practice" is not an access decision.

**`requireOrgType` will look useful in review.** It is the one-line way to say "practices only." The correct translation is a feature key those practices are granted by template. If the helper is mounted again, this ADR is the reason to reject the PR.

**Shells can disagree with grants without being a security boundary.** Portfolio vs practice framing is UX. Cross-org tenancy, row scope, and PHI stay on the relationship graph and `canAccessPhi` (identity §6.4). Those are not feature keys and are not org-type checks on the handler.

**AUDIT-003 / access-control-audit notes that `requireOrgType` is dead.** That is a findings-log observation, not a license to delete the helper without checking tests. Removing it is compatible with this ADR; remounting it is not.

## Alternatives considered

**`requireOrgType` as the customer gate.** Declined: multi-capacity orgs, hats, and per-org exceptions make type a lie about capability. A Support Service or Network that should see a business tool would need a fake type or a side door. Features already express that without lying.

**A separate RBAC permission table.** Declined: it would be a second catalog. Roles already union feature grants ([`docs/features-roles-and-shells.md`](../features-roles-and-shells.md) §3). Operating-unit grants are a row filter on top of features, not a new key. On regular Networks, business features marked `networkAssigned: true` in the same catalog add a per-person, per-practice assignment check within the `org_feature_grant` role ceiling — see [ADR-0021](0021-network-per-person-feature-assignment.md).

**Product families or an "Apps" layer as a second gate.** Declined in org-multi §8 and §14. Families are a grouping for admin UX and default seeding. A stored family field is a third taxonomy that will drift from `navSection` on every new feature.

**Trust the SPA.** Declined by the guard tree. Hiding a nav item is not authorization. Stale React Query after org switch is a PHI display bug; it is not a substitute for `requireFeature`.

**Operator bypass on the feature axis (`requireFeatureOrOperator`).** Declined, and already removed: `requireFeatureOrOperator` and `requireAnyFeatureOrOperator` **no longer exist** ([`docs/dev/access-control-audit.md`](../dev/access-control-audit.md) — C3 / D2-A). A guard that says "granted, or you are staff" is a bypass wearing a feature key's name. Operators instead hold real Platform-org grant rows and pass `requireFeature` like everyone else; a non-impersonating operator administers a customer resource via `X-Org-Context` only when their own Platform checklist grants that key. If an operator cannot do something they should be able to do, the fix is a grant, not a guard.

## Revisit triggers

Reopen this decision when any of these is observably true:

- **A capability cannot be expressed as a feature grant without lying** — the thing we need to allow is not "this org may use this product," and stuffing it into `FEATURE_KEYS` would confuse Feature Access.
- **Relationship-graph authz needs a new primitive that features cannot cover.** Document that primitive (and guard it). Do not revive org-type-as-permission as a stand-in.
- **The catalog itself becomes the sprawl** — so many keys that operators cannot administer grants, and a coarser gate is genuinely required. That would be a catalog redesign, still features-only, not a return to `requireOrgType`.

Until then, permissions live in `@quiver/types`, and org type is taxonomy and pairing, not a permission.
