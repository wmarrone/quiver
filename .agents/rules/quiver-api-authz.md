---
trigger: glob
description: Authz, session, org context, and PHI audit when editing API guards and middleware
globs: '**/apps/api/src/routes/**, **/apps/api/src/middleware/**, **/apps/api/src/services/authz/**, **/apps/api/src/services/featureAccess/**, **/apps/api/src/services/cdr/**, **/apps/api/src/services/audit/**, **/apps/api/src/services/documents/**, **/apps/api/src/services/questionnaires/**, **/apps/api/src/services/workflows/**'
---

@[API authorization](../../.cursor/rules/quiver-api-authz.mdc)
