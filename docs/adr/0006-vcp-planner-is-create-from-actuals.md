# ADR-0006: VCP Planner is create-from-actuals on Plan Details

**Status:** Accepted  
**Date:** 2026-08-25

## Context

The standalone `/vcp/planner` page showed a read-only hierarchy breakout of hydrated clinic actuals. Plan Details already provides the Projection dashboard, mutable breakout tree, and per-site scenario modeling. Maintaining two surfaces duplicated product behavior and left the planner without the Projection card users expected after “save.”

The `vcp.planner` feature grants access to clinic actuals reads and plan creation from that breakout. Operators and practice users with the grant need a single working surface: **Plan Details**.

## Decision

1. **Retire `/vcp/planner` as a destination.** Routes redirect to the Plans list. Remove the standalone planner nav item and web views (`ArchimedesPlannerView`, breakout panel, tree-only hooks used only there).

2. **Creating a plan from clinic actuals is the planner workflow.**  
   `POST /api/vcp/plans/from-breakout` (`requireFeature('vcp.planner')`) materializes **ops-scope** location and unattributed leaves (and the groups that parent them) into a persisted plan (`kind: 'planner'`) and returns Plan Details. Practices not in directed `resolveOpsScope` are omitted (hanging under Total is arrangement only — Support Service clients in ops scope are saved). The Plans list offers an explicit **From clinic actuals** vs **Empty plan** choice.

3. **Refresh in place on Plan Details.**  
   `POST /api/vcp/plans/:slug/refresh-from-actuals` (planner kind only) re-hydrates bound units’ `model.base` and updates the seeded `max-utilization` scenario’s `usedHours`. It does not add or remove units.

4. **Unattributed is a first-class unit bind**, not `locationId: 0`.  
   API exposes `unattributed: true`; persistence uses `scopeKey = org:{id}:unattributed` with null location/OU ids.

5. **Parent math change on save.** Breakout parent rows each ran Archimedes on folded primitives. Saved plans sum child unit projections in groups. Plan Details notes this for `kind === 'planner'`.

## Accepted losses (R0.5)

| Loss                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Revisit when                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **No rollup lever modeling** on a flat org total in the old planner workspace. Plans are site-level models; bulk “apply scenario to all units” is deferred.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Product asks for org-wide lever edits without opening each site in Calculator. |
| **Unit-scoped nonclinical users** lose the only actuals UI they had (the live tree). Plans remain practice-wide artifacts; `vcp.planner` still gates from-breakout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A read-only actuals dashboard scoped to granted locations is specified.        |
| **Practices outside `resolvePracticeOrgs`** are not planner membership. That helper is the caller's authorized financial tree: forward portfolio, forward holding, and stakeholder targets the caller sources, then those targets' descendants. It fails closed on a deactivated org, has no numeric hop cap, and stops at a support-service organization. Support-service clients stay in IWMS operational scope and are not breakout leaves. A stakeholder edge the caller does not source stays out. From a child network, a sibling practice is outside the set. A holding parent's forward walk still includes each child region's practices. | A product ask to put support-service clients back into planner membership.     |

Unattributed revenue is **not** an accepted loss **for practices in operational scope**. Plans created from actuals include an unattributed unit when that in-scope practice’s breakout bucket has activity. Unattributed hanging off a practice that is out of operational scope is omitted with that practice.

## Consequences

- `vcp.planner` feature copy: create a plan from hydrated clinic actuals (Plans → From clinic actuals).
- Planner GET endpoints (`/archimedes/planner/breakout`, hydrate, actuals) remain for server-side use and Calculator-adjacent reads.
- Calculator-only users see **Empty plan** only; they cannot call from-breakout.
- Plan `org_id` is the effective hat. Unit `targetOrgId` is ops-scope **attribution**, not a CrossOrg session switch and not IWMS ownership transfer. See [VCP Planner data and attribution](../vcp-planner-data-and-attribution.md).
- Docs: [VCP Planner data and attribution](../vcp-planner-data-and-attribution.md), [VCP Planner performance](../vcp-planner-performance.md), [Persona capabilities](../persona-capabilities.md).

## Related

- [ADR-0004](./0004-feature-catalog-authorization.md) — feature gating
- Implementation plan: unify VCP Planner into Plan Details (2026-08)
