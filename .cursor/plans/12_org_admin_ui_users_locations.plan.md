---
name: Org Admin UI - Users and Locations
overview: Org-admin SPA screens for managing users and locations. Org admins see only their own org; platform admins can act on any org via X-Org-Context. Domain-match validation surfaces inline errors when adding users.
todos:
  - id: user-list-view
    content: User list with filters, deactivated toggle, role badges, and admin actions
    status: completed
  - id: user-invite-form
    content: Add User form with email + role + locations and inline domain-match errors
    status: completed
  - id: user-edit-deactivate
    content: Edit dialog and deactivate flow with warning copy and audit feedback
    status: completed
  - id: location-list-view
    content: Location list with type filter (physical/virtual) and activate/deactivate toggle
    status: completed
  - id: location-create-edit
    content: Create and edit dialogs for locations with metadata fields
    status: completed
isProject: false
---

# Org Admin UI: Users and Locations

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 6.2 — Org Admin UI (User Management, Location Management)

## Scope

- Routes:
  - `/users` (org admin's own org) — list / add / edit.
  - `/locations` (org admin's own org) — list / add / edit.
  - Same routes available to platform admins under `/admin/orgs/:slug/users` and `/admin/orgs/:slug/locations`, with `X-Org-Context: <slug>` header forwarded by the SPA.
- Permission gating in routing:
  - Org admin (in any org type) sees their own org's screens.
  - Platform admin (SOFTWARE org + `is_admin`) can navigate to any org's screens via the org detail page (Plan 10) or via direct URL with `:slug`.
- User list:
  - Columns: Name, Email, Role (Admin badge), Locations, Status (Active/Deactivated), Last Login (if surfaced — optional v1).
  - Filters: role, status, location, free-text search on email.
  - "Add User" button opens form.
- Add User form:
  - Fields: email, is_admin (checkbox), location_ids (multi-select).
  - Inline domain-match validation: as user types email, on blur, call a debounced check (or rely on submit error from the API) — display "This email's domain is not configured for this organization" if 422.
  - Submit creates the row (Cognito user is created on first login; UI shows "User pre-provisioned. They will complete sign-in via SSO.").
- Edit dialog:
  - Fields editable: is_admin, location_ids. Email is not editable in v1 (Cognito identity is keyed on `cognito_sub`; changing email is a separate flow).
  - "Deactivate" action with warning copy: "Deactivated users will be denied on their next request. Active sessions remain until expiration."
- Location list:
  - Columns: Name, Type (Physical/Virtual badge), Status, Created.
  - Filters: type, status.
  - "Add Location" button.
- Location create/edit dialog:
  - Fields: name, type (radio), metadata (key-value editor), description (optional).

## Out of scope

- Email invitation flow (sending an invite email with one-time link). Plan 01 §10 ADR — deferred. UI just says "User pre-provisioned" for v1.
- The user/location API itself — Plan 08.

## Implementation steps

1. **Route + nav** — add "Users" and "Locations" to org-admin navigation. Hide for non-admins.
2. **`useOrgContext` hook** — for platform admins, reads `:slug` from URL and forwards `X-Org-Context` to `apiClient` for all calls.
3. **User list** with React Query + filters. Empty state component.
4. **Add User form**:
   - `react-hook-form` + Zod (mirrors Plan 08 schema).
   - On submit, catch 422 with `type === '/problems/domain-not-allowed'` and surface inline error on email field.
   - Success toast + close.
5. **Edit dialog** — same form minus email.
6. **Deactivate flow** — confirm dialog + warning copy + DELETE call.
7. **Location list** + create/edit — symmetric to users but simpler (no domain validation).
8. **Loading / empty / error** states throughout, using shared components from Plan 10.
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/web/src/routes/users/index.tsx` (org-admin own org)
- `apps/web/src/routes/locations/index.tsx`
- `apps/web/src/routes/admin/orgs/[slug]/users.tsx` (platform-admin variant)
- `apps/web/src/routes/admin/orgs/[slug]/locations.tsx`
- `apps/web/src/components/users/UserList.tsx`
- `apps/web/src/components/users/AddUserForm.tsx`
- `apps/web/src/components/users/EditUserDialog.tsx`
- `apps/web/src/components/users/DeactivateUserDialog.tsx`
- `apps/web/src/components/locations/LocationList.tsx`
- `apps/web/src/components/locations/LocationForm.tsx`
- `apps/web/src/hooks/useOrgContext.ts`
- `apps/web/src/hooks/useUsers.ts`
- `apps/web/src/hooks/useLocations.ts`
- `apps/web/src/__tests__/users/*.test.tsx`
- `apps/web/src/__tests__/locations/*.test.tsx`

Modified:

- App nav component (org-admin section)

## Tests

- **UserList:** filters work, deactivated toggle hides/shows deactivated users.
- **AddUserForm:**
  - Valid email matching org domain → 201, success toast.
  - Email outside org domain → 422 mapped to inline error on email field.
  - Platform-admin scenario: with `X-Org-Context` set, request includes header.
- **EditUserDialog:** updates is_admin and locations, email field disabled.
- **DeactivateUserDialog:** confirms before submitting; warning copy present.
- **LocationList / Form:** type radio limits to physical/virtual; create + edit happy paths.
