---
trigger: glob
description: Public identifiers and feature catalog when editing @quiver/types
globs: '**/packages/types/**'
---

# Shared types

Canonical rule: [`.cursor/rules/quiver-types.mdc`](../../.cursor/rules/quiver-types.mdc). Read it along with **Public identifiers** in [`docs/architecture/system-architecture.md`](../../docs/architecture/system-architecture.md), [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts), [ADR-0004](../../docs/adr/0004-feature-catalog-authorization.md), and [`AGENTS.md`](../../AGENTS.md) before changing `@quiver/types`.

- Client handles are opaque lowercase alphanumeric slugs (never numeric primary keys).
- Customer capabilities are feature keys (`FEATURE_KEYS`, `FEATURE_SETS`), not org types. Do not reintroduce retired org-type codes.
