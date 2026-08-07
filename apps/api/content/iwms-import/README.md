# IWMS import download content

TSV templates, JSON Schema copies, and the Cowork skill tree (`skill/`) served by:

- `GET /api/operational/import/template/:entity`
- `GET /api/operational/import/cowork-skill`

Do not edit these files by hand. Update sources under repo `docs/skills/iwms-bulk-import/` and
`.claude/skills/quiver-import-prep/`, then run:

```bash
pnpm import-schemas:sync
```

A unit test fails CI if the JSON Schemas or templates drift from their sources.
