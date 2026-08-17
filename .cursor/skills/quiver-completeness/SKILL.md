---
name: quiver-completeness
description: >
  Review or finish a Quiver feature against the implementation done bar.
  Use when closing a change, reviewing a PR, or when the agent is about to
  say the work is done. Walks types → route+guard → api-client → UI →
  docs/updocs → PHI audit → denial test.
---

# Quiver completeness

Use this when reviewing or finishing a feature. The contract is [AGENTS.md](../../../AGENTS.md). Do not invent a second architecture.

Work the list in order. Stop and fix gaps; do not call the change done until each step is true or explicitly out of scope (API-only, no UI).

1. **Types** — `@quiver/types` exposes an opaque public slug. No numeric id as the client handle. New customer capabilities are feature keys here, not org-type checks.
2. **Route + guard** — API route exists with the correct guard (`requireFeature` for customer capability; `requireFeatureOrOperator` only when a non-impersonating operator must administer via `X-Org-Context`; `requireOperator` for platform-only; `requirePhiAccess()` when the response or side effect includes PHI). See identity §6.1.
3. **api-client** — `packages/api-client` has a method the UI actually imports, or the change is marked API-only with no UI.
4. **UI import** — the screen or hook calls that client method. Loading / empty / error are wired for user-visible flows.
5. **Docs / updocs** — operator or feature doc updated if behavior changed. Run `pnpm updocs` when the edited file is copied into `apps/api/content/operator-docs/`.
6. **Audit on PHI** — every PHI read or write emits `req.audit.log` (actor home user, effective org, resource, action, timestamp). No PHI in `details`.
7. **Denial test** — a test that would fail if the guard, client, or UI call were missing, plus a denial case (missing feature, wrong org, `canAccessPhi=false`, retired type rejected) where relevant.

Guest work stays on `quiver.guest.sid` and `/guest`. Do not implement from `docs/identity-and-auth-operations.md` or `docs/audit.md`.
