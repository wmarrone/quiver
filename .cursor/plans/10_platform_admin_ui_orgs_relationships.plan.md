---
name: Platform Admin UI - Orgs and Relationships
overview: Build the Platform Admin SPA screens for managing orgs and org_relationships using packages/api-client. Org list, detail page with tabs, create/edit form, and the relationships subtab with hierarchical/partnership grouping.
todos:
  - id: org-list-view
    content: Org list page - filterable by type, status; columns include name, slug, type, BA badge, deactivated state
    status: completed
  - id: org-detail-view
    content: Org detail page with tabs (Overview, Relationships, Auth Domains placeholder, Users placeholder)
    status: completed
  - id: org-create-edit-form
    content: Create and edit dialogs/forms with validation tied to the same Zod schemas as the API
    status: completed
  - id: relationships-subtab
    content: Relationships subtab grouping inbound/outbound by hierarchical vs partnership, with add/remove dialogs
    status: completed
isProject: false
---

# Platform Admin UI: Orgs and Relationships

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 6.1 — Platform Admin UI, first two subsections only (Org Management, Org Relationships)

## Scope

- `apps/web` routes (assuming React Router or TanStack Router):
  - `/admin/orgs` — list view with filters (`type`, `includeDeactivated`, full-text search on `name`/`slug`).
  - `/admin/orgs/new` or modal — create form.
  - `/admin/orgs/:slug` — detail page with tabs:
    - **Overview**: name, slug, type, metadata, deactivated state, "Edit" and "Deactivate"/"Reactivate" actions.
    - **Relationships**: incoming + outgoing groupings.
    - **Auth Domains**: placeholder ("Manage in Auth Domain admin" linking to Plan 11 screen).
    - **Users**: placeholder ("Manage as org admin" linking to Plan 12 screen with `X-Org-Context` set).
- shadcn/ui components (Table, Dialog, Form, Tabs, Badge, Button).
- Tailwind for spacing/colors.
- React Query (or SWR) wrapping `packages/api-client` for fetching/mutating.
- Loading, empty, and error states for every screen.
- HIPAA BA badge surfaces when the org has any inbound or outbound `ba` relationship.

## Out of scope

- Auth Domain management UI — Plan 11.
- Users / Locations admin UI — Plan 12.
- Login / session UI for the SPA — assumed to be a thin shell that already exists or is bootstrapped in a foundational web-app plan; this plan only adds the admin routes.

## Implementation steps

1. **App scaffold sanity** — confirm `apps/web` has the SPA shell, router, layout, and auth-bouncer (redirects to `/auth/initiate` flow if no session). If not present, file follow-up.
2. **`AdminLayout`** with left-nav for "Organizations", "Auth Domains" (Plan 11), etc. Show platform-admin gate (hide nav if `principal.orgType !== SOFTWARE` or `!isAdmin`).
3. **Org list** screen:
   - Table columns: Name, Slug, Type, Status (active/deactivated), BA flag.
   - Filters in the header.
   - Row click → `/admin/orgs/:slug`.
   - "New Organization" button opens create dialog.
4. **Org create/edit form**:
   - Fields: name, slug (auto-generated, editable), type (dropdown from `ORG_TYPES`), metadata (key-value editor).
   - Validation matches API Zod schema (Plan 06) — share the schema via `packages/types` if practical.
5. **Org detail page** with `Tabs`:
   - Overview pane shows fields + "Edit" + "Deactivate".
   - Relationships pane (see step 6).
   - Auth Domains pane = placeholder card linking to `/admin/auth-domains?org=:slug`.
   - Users pane = placeholder card linking to `/admin/users?org=:slug`.
6. **Relationships subtab**:
   - Two sections: **Hierarchical** (parent/child of, division of, location of) and **Partnership/Other** (partner, vendor, BA, custodian, etc.).
   - Each row shows: counterpart org (linked), context badge, direction (incoming/outgoing), created_at, "Remove".
   - "Add Relationship" dialog: pick context, pick counterpart org (autocomplete on `/api/orgs?search=`), submit.
7. **HIPAA BA badge** on org header: query relationships once on detail load, render badge if any `ba` context found.
8. **Error/empty states** — every list shows an `EmptyState` component when zero rows, an inline error toast on mutation failure, and a skeleton on initial load.
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/web/src/routes/admin/orgs/index.tsx` (list)
- `apps/web/src/routes/admin/orgs/new.tsx` (or use modal — choose based on existing routing convention)
- `apps/web/src/routes/admin/orgs/[slug].tsx` (detail with tabs)
- `apps/web/src/components/admin/orgs/OrgList.tsx`
- `apps/web/src/components/admin/orgs/OrgForm.tsx`
- `apps/web/src/components/admin/orgs/OrgOverviewPanel.tsx`
- `apps/web/src/components/admin/orgs/RelationshipsPanel.tsx`
- `apps/web/src/components/admin/orgs/AddRelationshipDialog.tsx`
- `apps/web/src/components/common/HipaaBaBadge.tsx`
- `apps/web/src/components/common/EmptyState.tsx`
- `apps/web/src/hooks/useOrg.ts`
- `apps/web/src/hooks/useOrgRelationships.ts`
- `apps/web/src/__tests__/admin/orgs/*.test.tsx`

Modified:

- Admin nav component to include "Organizations" route
- App router config to register the admin/orgs subtree

## Tests

- **OrgList:** renders rows, filter changes refetch, empty state shows zero-row component.
- **OrgForm:** required-field validation matches schema, submit calls `apiClient.orgs.create`.
- **OrgDetail:** tabs switch, overview shows correct fields, deactivate action calls API and refreshes.
- **RelationshipsPanel:** hierarchical and partnership grouping correct, add dialog submits, remove confirms.
- **HipaaBaBadge:** shown when any `ba` relationship exists, hidden otherwise.
