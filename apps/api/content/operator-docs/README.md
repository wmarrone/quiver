# Operator docs content

Markdown copies of allowlisted repo docs, served by `GET /api/operator-docs/:slug`.

Do not edit these files by hand. Update the source under repo `docs/`, ensure the
slug is listed in `src/operatorDocs/manifest.ts`, then run:

```bash
pnpm docs:sync
```

(from `apps/api`). A unit test fails CI if these copies drift from their sources.
