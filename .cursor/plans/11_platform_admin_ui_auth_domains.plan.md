---
name: Platform Admin UI - Auth Domain Management
overview: Most UX-heavy admin screen. List, create, verify (DNS TXT), edit, and delete auth domains with provider-conditional config fields and a Cognito sync status indicator.
todos:
  - id: auth-domain-list-view
    content: List view filterable by org and sync_status with badges for sync state and verification state
    status: completed
  - id: auth-domain-create-dialog
    content: Create dialog with provider-type-conditional fields for OIDC, SAML, and Cognito-native
    status: completed
  - id: dns-verification-step-ui
    content: Verification step with displayed TXT record, copy-to-clipboard, "I've added it - verify" button, and progress feedback
    status: completed
  - id: cognito-sync-status-badge
    content: Sync status badge with color coding and a "Reconcile" action for platform admins
    status: completed
  - id: auth-domain-edit-delete
    content: Edit dialog with diff preview and delete confirmation that surfaces Cognito-side consequences
    status: completed
isProject: false
---

# Platform Admin UI: Auth Domain Management

## Source of truth

This plan implements the following sections of [01_principals_and_auth_plan_c6d09f92.plan.md](.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md):

- Section 6.1, third subsection — Auth Domain Management UI

## Scope

- Routes:
  - `/admin/auth-domains` — list across all orgs (filterable by org, status, provider type).
  - `/admin/auth-domains/new` (or modal) — create.
  - `/admin/auth-domains/:slug` — detail page with verification step + edit + delete actions.
- List columns: Domain, Org, Provider Type, Verification State, Sync Status, Last Synced.
- Create dialog with multi-step UX:
  1. **Org + domain + provider type**.
  2. **Provider config** (fields appear based on provider type):
     - **OIDC**: `client_id`, `client_secret` (write-only, masked), `oidc_issuer`, `authorize_scopes`.
     - **SAML**: `metadata_url` or paste-in `metadata_xml`, `idp_signout` toggle.
     - **Cognito-native**: no IdP fields; just confirms the domain will use the user pool's built-in directory.
  3. **Submit** → server returns the row with `verification_record` payload.
  4. **Verification step** (also reachable from detail page): show:
     - DNS host: `_quiver-verify.<domain>`
     - DNS value: `quiver-verify=<token>` (copy button)
     - "I've added it — verify" button → calls `POST /api/auth-domains/:slug/verify`.
     - Pending → spinning state. Success → green check + auto-advance to "Provisioning…" then "Active".
     - Failure → display server's error message (no exact reason about why it failed beyond the generic copy).
- Detail page shows:
  - Provider config (secrets masked, "Rotate secret" button).
  - Cognito sync status badge: `unverified` / `verifying` / `verified` / `provisioning` / `active` / `deprovisioning` / `inactive` (color-coded).
  - "Reconcile" button (calls `POST /api/internal/auth-domains/reconcile` — platform admin only) for diagnosing drift.
- Edit dialog:
  - Same provider-conditional fields, pre-filled.
  - Diff preview before submit highlights changed fields.
  - Submit calls `PATCH /api/auth-domains/:slug` and triggers Cognito update.
- Delete dialog:
  - Confirmation explicitly says: "This will deprovision the Cognito identity provider and prevent users with `@<domain>` emails from signing in via this provider. Existing sessions remain valid until expiration."
  - On submit, soft-deletes locally and deprovisions in Cognito.

## Out of scope

- The auth-domain API itself — Plan 07.
- DNS automation (Route53 etc.) — out of scope for v1; admin manually adds TXT.

## Implementation steps

1. **Route registration** under `/admin/auth-domains/*`.
2. **List view** with React Query against `apiClient.authDomains.list(...)`. Filters wired to query params.
3. **Create wizard** with `react-hook-form` + Zod schema (mirrors API schema from Plan 07). Provider-type field controls which sub-fieldset renders.
4. **Verification step component** (`DnsVerificationStep`) accepts `{ verificationRecord, onVerified }`:
   - Shows the host/value with copy buttons.
   - "Verify" button calls `apiClient.authDomains.verify(slug)`.
   - Polls / single-shot — chosen synchronous (matches Plan 07 ADR), so just show spinner during the call.
   - On success, auto-fetches the row and advances badge state.
5. **Sync status badge component** (`SyncStatusBadge`) — color map:
   - `unverified` (gray), `verifying` (blue spin), `verified` (yellow), `provisioning` (blue spin), `active` (green), `deprovisioning` (orange spin), `inactive` (gray strikethrough), `error` (red).
6. **Reconcile button** — wired to internal endpoint, shows the resulting drift list in a modal.
7. **Edit dialog** with diff preview using a simple `DiffList` component.
8. **Delete dialog** with explicit consequence copy.
9. **Tests** — see Tests section.

## Files touched

Created:

- `apps/web/src/routes/admin/auth-domains/index.tsx`
- `apps/web/src/routes/admin/auth-domains/[slug].tsx`
- `apps/web/src/components/admin/authDomains/AuthDomainList.tsx`
- `apps/web/src/components/admin/authDomains/AuthDomainCreateWizard.tsx`
- `apps/web/src/components/admin/authDomains/AuthDomainEditDialog.tsx`
- `apps/web/src/components/admin/authDomains/AuthDomainDeleteDialog.tsx`
- `apps/web/src/components/admin/authDomains/DnsVerificationStep.tsx`
- `apps/web/src/components/admin/authDomains/SyncStatusBadge.tsx`
- `apps/web/src/components/admin/authDomains/ProviderConfigFields.tsx`
- `apps/web/src/components/common/DiffList.tsx`
- `apps/web/src/hooks/useAuthDomain.ts`
- `apps/web/src/__tests__/admin/authDomains/*.test.tsx`

Modified:

- Admin nav to include "Auth Domains" link.

## Tests

- **List filters:** changing org filter refetches with right query string.
- **Create wizard:** OIDC vs SAML vs Cognito-native shows correct field sets; submit posts the right body.
- **Verification step:** copy buttons populate clipboard, "Verify" click calls API; success advances badge.
- **Sync status badge:** all eight states render with right color/icon.
- **Edit:** diff preview reflects only changed fields; submit calls PATCH.
- **Delete:** confirm dialog surfaces consequence copy; submit calls DELETE; cancel does nothing.
