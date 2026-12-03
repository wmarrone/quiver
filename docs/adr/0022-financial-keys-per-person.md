# ADR-0022 — Per-person assignment for the financial and VCP keys

**Status:** Accepted  
**Date:** 2026-12-03  
**Deciders:** Thomas O'Brien (approved the QVR-281 audit proposal)  
**Linear:** QVR-281

## Context

[ADR-0021](0021-network-per-person-feature-assignment.md) requires a `user_feature_assignment` row only for IWMS keys, and only on a regular Network. The practice dashboard, the portfolio dashboard, VCP Calculator, and VCP Planner stayed on the role checklist. A person who received IWMS therefore also kept those four keys whenever their role had them, and a practice or practice-group role change applied to every peer.

## Decision

1. `financial.dashboard.practice`, `financial.dashboard.portfolio`, `vcp.calculator`, and `vcp.planner` require an active per-person assignment on every home org type. The role row in `org_feature_grant` remains the ceiling.
2. IWMS keys stay per-person only on a regular Network. Practices, practice groups, Support Services, Investors, and Platform still resolve facilities, equipment, and staff from the role alone.
3. A Network or practice group assignment may name all practices or a selected list. A practice, Support Service, Investor, or Platform assignment covers the whole organization.
4. The migration backfills one all-practices row for every active member who already holds the key through the role ceiling, and only when that key applies to the home org type. That is the opposite of the IWMS cutover, which created no rows. Current access does not drop on ship. An administrator revokes one person afterward.
5. What each key returns does not change. Equipment and contract amounts, and clinical invoice and payment amounts, stay on their current keys. Stakeholder per-relationship grants stay on QVR-119.

## Consequences

- Withholding financials from one person means revoking each of the four keys that person holds. That withholds dashboards, KPI history, and VCP. Equipment values, contract amounts, and clinical review amounts still show. Calculator and planner still open historical revenue and private-pay versus TPA figures. Saved plans contain clinic actuals and stay readable under either VCP key.
- Revoking the practice dashboard or the portfolio dashboard also removes Operational Triage worklists.
- A person added after ship, a reactivated member, and the first admin of a new org have none of the four keys until someone else assigns them. Nobody can assign their own.
- Any holder of `org-admin.users.manage`, and operators, can assign. Whether that should be operator-only is still open.
- Turning a role ceiling off still denies everyone in that role, including someone with an assignment row. The plain reason is "role not eligible".
- Changing organization type revokes a person row the new hat cannot keep. A selected-practice row does not silently become the whole organization. A practice group still prunes selected practices when a child practice leaves.

## Alternatives considered

- New keys for revenue, patient-pay, and payer mix. Declined for this card. Those splits remain open questions.
- The IWMS no-backfill cutover. Declined. It would remove financials from everyone until an administrator reassigned them.
