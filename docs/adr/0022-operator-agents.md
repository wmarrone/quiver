# ADR-0022: Operator agents over MCP

- **Status:** Accepted
- **Date:** 2026-11-28
- **Ticket:** QVR-171

## Context

Quiver's Assistant MCP surface originally refused Platform-home accounts at connect and on every bearer call (`operator_not_allowed`). Platform operators still had to perform daily monitoring (scheduled jobs, background work, Suno file feed, NOAH ES connections, auth-domain health, security events) and routine customer-org administration (provisioning, user invitations, memberships, feature access, mapping maintenance, reporting hours) manually across dozens of screens.

Extending MCP to Platform operator accounts introduces a distinct blast radius compared to single-practice customer users: an operator can reach Platform monitoring and every active customer organization, and an operator agent can open sign-in or data-sharing paths (creating auth domains, adding auth-domain memberships, creating org relationships, inviting users, or adjusting customer feature access).

## Decision

1. **Separate kill switch (`platform.assistant_mcp_operator`), default off, fail-closed.** Platform-home users may connect and call MCP only when both `platform.assistant_mcp` and `platform.assistant_mcp_operator` are on. Setting read failures fail closed. Turning `platform.assistant_mcp_operator` off immediately blocks existing operator grants on the next bearer call.
2. **Sticky, un-overridable PHI refusal on every assistant bearer call.** `canPrincipalAccessPhi(principal)` returns `false` whenever `principal.authn?.method === 'assistant_bearer'`, regardless of `orgContext` cross-org resolution or operator status. Every read and write allowlist route is verified by test never to mount `requirePhiAccess`, and every MCP response passes through a named `@quiver/types` projection mapper that strips PHI, secrets, raw errors, and numeric IDs.
3. **Strict server-side content check + two-tier write catalog (`routine` vs `confirm`).**
   - `platform_protected` blocks any agent write touching the Platform organization, Platform-home users, Platform default feature rows, Platform auth domains, or Platform org relationships (browser-only).
   - `field_not_agent` blocks org slug renames and OIDC client secret writes.
   - `confirm_required` requires a single-use, 5-minute, state-fingerprinted, payload-hashed confirmation token (`preview_admin_change` -> `apply_admin_change`, sharing `platform.assistant_mcp_deactivate_per_hour`) for high-impact changes (org type/practice-group/EHR changes, deactivations, relationship/membership removals, global feature defaults, template apply, full resync, VCP precompute, location EHR links, batch invites, and access copies).
   - Never-agent routes (impersonation, platform settings, external credentials, CSV/XML imports, clinical-measure sync, location merge, NOAH ES connection/harvest, patient-cohort recompute, Sage export allowlist, questionnaires, document bytes) stay blocked at the allowlist gate.
4. **Cross-channel safety guards and automatic grant revocation.** Self-deactivation, self-demotion, removing the last active Platform admin, and managing memberships in an org the caller does not administer are enforced in controllers across both browser and assistant channels. Demoting, deactivating, or changing the home org of an active Platform operator revokes their assistant grants inside the same database transaction and revokes the Cognito refresh token after commit.
5. **Accepted tradeoff — agent-opened customer sign-in and data-sharing paths.** An operator agent with write access can create customer org relationships, invite customer users, add customer auth-domain memberships (without OIDC secrets), and adjust customer feature overrides/defaults (excluding Platform rows). Rather than forbidding all customer onboarding/directory operations from MCP (which would defeat daily operator utility), we accept this surface with five compensating controls:
   - explicit `platform.assistant_mcp_operator` + `platform.assistant_mcp_write` dual kill switches,
   - preview + fingerprint confirmation on destructive/wide-impact changes and shared hourly cap,
   - `platform_protected` isolation so no agent can escalate into Platform or touch Platform auth/settings,
   - lossless audit diffs (`details.assistant` + `details.confirmed`/`stateFingerprint`/`payloadHash`), and
   - the `assistant_access_path_change` platform status finding alerting operators whenever an assistant opens a sign-in or org-relationship path in the last 7 days.

## Consequences

- Operators gain one `/admin/status` dashboard and a complete non-PHI MCP surface for daily monitoring and routine customer administration.
- All monitoring endpoints (`/api/operator/status`, `/api/operator/orgs/:slug/status`, `/api/operator/security-events/*`, `/api/operator/orgs`, `/api/operator/users`) and mapping-impact metadata (`GET /api/cdr/mapping-impact`) serve both the web UI and MCP from one codebase without a parallel agent-only API.

## Revisit triggers

- If an operator-agent session ever needs scoped customer-org delegation (restricting an operator's assistant grant to a subset of customer orgs rather than all active customer orgs), introduce per-grant org allowlists rather than weakening `platform_protected`.
- If `assistant_access_path_change` alerts prove noisy or insufficient for HITRUST access-control review, promote auth-domain creation and org-relationship creation from `routine` to `confirm` or web-only.
