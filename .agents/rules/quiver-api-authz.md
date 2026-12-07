---
trigger: glob
description: Authz, session, org context, and PHI audit when editing API guards and middleware
globs: '**/apps/api/src/routes/**, **/apps/api/src/middleware/**, **/apps/api/src/services/authz/**, **/apps/api/src/services/featureAccess/**, **/apps/api/src/services/cdr/**, **/apps/api/src/services/audit/**, **/apps/api/src/services/documents/**, **/apps/api/src/services/questionnaires/**, **/apps/api/src/services/workflows/**'
---

# API authorization

Canonical rule: [`.cursor/rules/quiver-api-authz.mdc`](../../.cursor/rules/quiver-api-authz.mdc). Read it along with [`docs/identity-and-auth-architecture.md`](../../docs/identity-and-auth-architecture.md) (§4, §6.1, §8), [ADR-0004](../../docs/adr/0004-feature-catalog-authorization.md), and [`AGENTS.md`](../../AGENTS.md) before changing routes, middleware, or authz/PHI services.

- **Guards:** `requireFeature` / `requireAnyFeature` for customer capabilities (no `*OrOperator` variant), `requireOperator` for platform-only, plus `requirePhiAccess()` whenever PHI is read or written. Never use `requireOrgType` as authz.
- **Hard lines:** Bind `effectiveOrgId` only via `CrossOrgAccessResolver` (never read `X-Org-Context` in controllers); emit `req.audit.log` on every PHI read/write with no PHI in `details`; enforce `canAccessPhi === false` in responses; keep `/guest` (`quiver.guest.sid`) isolated from `/api`; soft-delete org graph, grants, and audit-adjacent rows.
