# Org Network Graph — Requirements

> Status: requirements only (no implementation plan yet)
>
> Audience: engineers / designers who will scope and build the interactive org-relationship visualization in a follow-up effort. Pair with this doc when drafting the implementation plan.
>
> Related: [identity-and-auth-architecture.md](identity-and-auth-architecture.md), [identity-and-auth-operations.md](identity-and-auth-operations.md), the `identity-multitenancy-evolution` plan in `.cursor/plans/`.

This document captures functional, UX, technical, and accessibility requirements for an interactive **Org Network Graph** in the admin SPA. It is the deferred follow-up referenced in the identity-multitenancy plan: with Phase 1 of that plan, Network -> Network ("holding") relationships become legal, and the existing flat relationships table per org stops being sufficient for users to reason about ecosystem structure. The Org Network Graph is the answer.

---

## 1. Goals

- Let a platform operator or org admin **see the shape** of the relationships incident to a chosen org (and the broader subgraph) at a glance.
- Make **cross-org access** intuitions visible: an operator can tell why they can or cannot reach another org, including PHI blocking via stakeholder edges.
- Make the **holding-cycle guard** intuitive: when an attempted edge would close a cycle, the rejected chain is highlighted in the graph.
- Support both **per-org views** ("what's incident to and reachable from this org?") and a **whole-network view** ("show me everything I can administer or visit").

### Non-goals

- Editing relationships from inside the graph (creation/removal stays in the existing forms). The graph may _deep-link_ into the existing dialogs but does not host them inline.
- Replacing the flat relationships table on the org detail page. The two views coexist; the graph is an additional surface.
- Real-time updates (Phase 1 of this work can rely on tanstack-query invalidation; live subscriptions are a separate problem).

---

## 2. Where it lives

- **New admin route:** `/admin/org-network` for the whole-network view.
- **Embedded panel** on the org detail page (`[apps/web/src/routes/admin/orgs/[slug].tsx](apps/web/src/routes/admin/orgs/[slug].tsx)`) showing a smaller graph centered on the current org, with a "Open full view" link to the route above.
- **Library home:** the reusable `OrgNetworkGraph` component lives in `@quiver/core-ui` ([packages/core-ui/src/components/](packages/core-ui/src/components/)) so it can be consumed by both the admin shell and any future customer-facing surfaces.

---

## 3. Functional requirements

### 3.1 Nodes

- One node per org, drawn from the data the API already exposes (`OrgResponse`).
- Each node displays: org name, short org-type label, org-type icon, and badges for:
  - `HIPAA covered entity` (existing `org.is_hipaa_ce` field).
  - `Represents practice business` (new flag in Phase 1).
  - `Deactivated` (`org.deactivated_at` non-null).
- The **focused / current** org is visually distinguished (border or pill).
- Nodes are clickable; click opens the existing org detail page in the same tab (or a side drawer for in-graph preview — see §4.4).

### 3.2 Edges

- One edge per active `OrgRelationship`, drawn in the **leading -> receiving** direction (matches existing semantics in [packages/types/src/relationshipContexts.ts](packages/types/src/relationshipContexts.ts)).
- Edge style encodes:
  - **Context** (`portfolio`, `holding`, `franchise`, `support_service`, `buying_group`, `stakeholder`) via line color and a small chip label.
  - **HIPAA BA** via a secondary chip on the edge.
  - **Cross-org access level** computed by the resolver (`full` / `read` / `restricted`) as an optional overlay when the view is "from the perspective of" a specific org (§3.5).
  - **Stakeholder-only path** (where `canAccessPhi = false`) rendered with a distinct dashed style so users can see PHI-blocked paths.

### 3.3 Layout

- **Hierarchical layout** (top-to-bottom) when the visible subgraph is acyclic — owner / parent nodes at the top, descendants flowing downward. Use the existing `dagre` integration recipe from ReactFlow, or a similar utility.
- **Force-directed fallback** when non-hierarchical edges (support_service, stakeholder, buying_group, franchise) dominate or when the user toggles layout.
- Stable seed positions across re-renders so unchanged graphs do not "shuffle" between visits.

### 3.4 Filtering and controls

The graph toolbar exposes:

- **Context filter** — multi-select for which relationship contexts are visible.
- **Depth control** — slider from 1 to `MAX_HIERARCHICAL_DEPTH` (5 after Phase 1) limiting BFS distance from the focused org. Applies only to the per-org view; whole-network view ignores it.
- **HIPAA BA only** — toggle to show only HIPAA-BA edges (useful for compliance review).
- **Hide deactivated** — on by default; toggle to reveal soft-deleted nodes / edges.
- **Layout** — switch hierarchical / force-directed.

### 3.5 Perspective ("view as")

- Default perspective: the currently signed-in principal (cross-org access overlays reflect what _they_ can see).
- Platform operators may switch perspective via a dropdown to "view as another org" — affects only the access-level overlay on edges, not which nodes are loaded.
- Perspective changes are read-only; they do not call `POST /api/me/active-org` or otherwise mutate session state.

### 3.6 Cycle preview

- When the user is in `AddRelationshipDialog` and types a candidate `holding` edge, the embedded mini-graph (or a dedicated preview pane) highlights the **would-be cycle** in red and disables submit. The cycle guard on the API (Phase 1) remains the authoritative check.

---

## 4. UX / interaction

### 4.1 Reading order

- Most users approach the graph with a question like "where does X sit?" — the focused-org view is the default mode. The whole-network view is a secondary entry point for operators reviewing system shape.

### 4.2 Empty / sparse states

- Single-org case (no incident edges): render the focused org alone with a tip pointing to the relationships panel to create one.
- Disconnected subgraph: render each connected component with a clear separator; do not artificially draw edges to bridge them.

### 4.3 Density control

- Soft cap of ~200 visible nodes. Beyond that, ask the user to narrow filters or use the per-org view instead of the full-network view. Hard ceiling of ~1000 nodes; render a non-blocking warning if exceeded.

### 4.4 Detail on hover / click

- Hover: tooltip with org name, slug, type, key flags.
- Click: opens a side drawer with the same content as `OrgOverviewPanel`, with a "Open full org page" CTA that navigates to `/admin/orgs/:slug`. Keyboard accessible.

### 4.5 Deep links

- The route accepts query params: `?focus=<orgSlug>&depth=N&contexts=portfolio,holding&perspective=<orgSlug>&phiOnly=false`. State round-trips through the URL so views are shareable.

---

## 5. Data + API

### 5.1 New endpoint

- `GET /api/orgs/:slug/network?depth=N&contexts=...&perspective=...` returns the nodes and edges in the subgraph rooted at the org, after applying server-side filters and the perspective's cross-org-access decisions.
- Whole-network view: `GET /api/orgs/network` (operator-only) — returns every org and relationship visible to the caller.
- Both endpoints return `{ orgs: OrgResponse[]; relationships: OrgRelationshipResponse[]; access?: Map<orgSlug, { accessLevel, canAccessPhi }> }`.
- Both endpoints honor the existing org-context resolver semantics; nothing the caller cannot reach is returned.

### 5.2 Caching

- The SPA uses tanstack-query with a 30-second `staleTime` (matches the directory query already in `[slug].tsx`). Cache invalidation on relationship create / remove triggers a refetch.

### 5.3 Pagination / cursoring

- Not in scope for the initial build. If a future customer has so many orgs that the response is unreasonable, address with cursoring then; for now, the depth control and context filters are the throttle.

---

## 6. Visual design

- Reuse `@quiver/core-ui` tokens for colors, spacing, typography. **Do not** hardcode hex values — the chart must work in both light and dark mode out of the box.
- Node shape: rounded rectangle with the org type icon on the left, name + slug in the body, badges row on the bottom.
- Edge style: solid line for non-stakeholder contexts, dashed line for stakeholder; chip on the midpoint shows the context label. Color cues map to the org-type / context palette already defined in `@quiver/types` consumer code where applicable.
- Animation: minimal — only highlight transitions on hover / select. No idle animation; respects `prefers-reduced-motion`.

---

## 7. Accessibility

- All graph nodes and edges must be reachable via keyboard. Provide a parallel **table view toggle** that renders the same data as an accessible data table when graph navigation is not appropriate.
- Each node and edge has an `aria-label` describing its content (e.g. "Acme Audiology, Audiology Practice; HIPAA covered entity; click to open details").
- Color is never the sole carrier of information — context, BA, PHI state, and access level each have a non-color cue (label, dash style, icon).
- Focus rings on nodes when keyboard-focused.

---

## 8. Technical notes

### 8.1 Library

- **ReactFlow** (the v11+ MIT distribution) as the renderer. Add to `@quiver/core-ui` `dependencies` in [packages/core-ui/package.json](packages/core-ui/package.json) when the build phase begins; do not pre-add. Pair with `@dagrejs/dagre` (or `elkjs`) for hierarchical layout.
- All ReactFlow imports happen inside the new `OrgNetworkGraph` component module so consumers that do not use the graph do not pay the bundle cost (consider a dynamic `import()` if bundle budgets demand).

### 8.2 Component shape

```
packages/core-ui/src/components/org-network-graph/
  OrgNetworkGraph.tsx       # main exported component
  OrgNetworkNode.tsx        # custom ReactFlow node
  OrgNetworkEdge.tsx        # custom ReactFlow edge (with context chip)
  layoutHierarchical.ts     # dagre wrapper
  layoutForce.ts            # alternative layout
  types.ts                  # graph-facing types translated from @quiver/types
  __tests__/                # rtl / interaction tests
```

- Component accepts `{ orgs, relationships, focusOrgSlug?, perspectiveOrgSlug?, depth?, contexts?, onSelectOrg?, layout? }`.
- No data fetching inside the component; the consumer wires the new API endpoints from §5.

### 8.3 Performance budget

- Initial render of a 100-node / 200-edge graph: < 250 ms on a typical operator machine.
- Layout recomputation only on filter / depth change, not on hover / select.
- Avoid re-running dagre on every render; memoize positions keyed by the input shape.

### 8.4 Testing

- Unit tests for layout utilities (deterministic positions for a fixed input).
- React Testing Library tests for filter interactions, perspective switching, cycle highlighting.
- Visual regression via Playwright snapshot for at least three canonical graphs:
  - A two-tier holding chain (Mega -> National -> Regional -> Wrapper -> Practice).
  - A stakeholder-only path (verifies dashed style + PHI block).
  - A cycle preview in the create dialog.

---

## 9. Out of scope (record explicitly so it does not creep back in)

- Editing relationships from the graph canvas (creation/removal/edit).
- Real-time collaborative cursors or live presence.
- Exporting the graph to image / PDF (record as a candidate enhancement; not a launch requirement).
- Drawing edges between memberships (auth_domain_org_membership, user_org_membership) — those are separate visualizations.

---

## 10. Open questions for the implementation plan

- Should the whole-network view query be operator-only, or should org admins see the subgraph reachable from their home org with the same endpoint? (Default assumption: operator-only for the full graph; org admins use the per-org view rooted at their home org.)
- How should the side drawer interact with active-org switching (Phase 3 of the identity plan)? Specifically, when an org is clicked, does the action depend on whether the user has membership in it?
- Where does feature gating sit? Probably a new feature key like `org-network.view` so customer admins can be opted in piecemeal.
- Choice of `dagre` vs `elkjs` for hierarchical layout. `dagre` is simpler; `elkjs` handles cycles and complex graphs better but is much larger.

---

_End of requirements. When this is picked up, draft an implementation plan that cites this document, resolves the §10 questions, and sequences the API endpoint, the core-ui component, the SPA route, and the embedded panel as separately shippable pieces._
