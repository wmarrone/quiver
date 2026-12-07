---
trigger: glob
description: Shells, personas, and api-client wiring for product UIs
globs: '**/apps/web/src/**, **/apps/care/src/**, **/apps/apex/src/**, **/packages/api-client/**'
---

# Web, Care, Apex, and api-client

Canonical rule: [`.cursor/rules/quiver-web.mdc`](../../.cursor/rules/quiver-web.mdc). Read it along with [`docs/features-roles-and-shells.md`](../../docs/features-roles-and-shells.md), [`docs/persona-capabilities.md`](../../docs/persona-capabilities.md), and [`AGENTS.md`](../../AGENTS.md) before changing product UI or `packages/api-client`.

- Route API calls through `packages/api-client`; wire loading, empty, and error states for user-visible flows.
- Clear React Query on org switch and logout (`resetAllQueries` / existing reset path) — stale cache is a PHI display bug.
- Send `X-Org-Context` only via the existing `useOrgContext` pattern; keep guest apps (`apps/care`, `apps/apex`) on the guest cookie and `/guest`, never `/api`.
