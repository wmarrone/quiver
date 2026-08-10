# Canonical paths (repo clone)

When `repoPath` is set, prefer these over the copies in this `reference/` folder:

| Asset | Repo-relative path |
| ----- | ------------------ |
| Column guide | `docs/skills/iwms-bulk-import/README.md` |
| Location template | `docs/skills/iwms-bulk-import/locations.template.tsv` |
| Equipment template | `docs/skills/iwms-bulk-import/equipment.template.tsv` |
| Location JSON Schema | `docs/skills/iwms-bulk-import/locations.import.schema.json` |
| Equipment JSON Schema | `docs/skills/iwms-bulk-import/equipment.import.schema.json` |
| IWMS ops (bulk import section) | `docs/iwms-operations-and-portfolio-scoping.md` |
| Zod import-row schemas | `packages/types/src/schemas/import.ts` |

This skill’s `reference/*.template.tsv` files are copies for Cowork installs without a local clone.
After changing templates in `docs/skills/`, re-copy them here and run `./build-skill.sh` (or
`pnpm import-schemas:sync`, which refreshes API content copies).
