# quiver-import-prep (Cowork skill)

Agent-led prep of messy clinic / facilities spreadsheets into Quiver IWMS **Locations** and
**Equipment** paste-import TSV. Column truth lives in `docs/skills/iwms-bulk-import/`; this skill
packages instructions plus template copies for Cowork.

## Contents

- `SKILL.md` — instructions the agent follows.
- `reference/PATHS.md` — repo-relative pointers to the canonical docs.
- `reference/locations.template.tsv` / `equipment.template.tsv` — copies of the import templates.
- `build-skill.sh` — zips this folder into `quiver-import-prep.skill` for install.

## Where this lives

**Inside the app repo at `.claude/skills/quiver-import-prep/`**, next to `quiver-requirement`.
Canonical column docs stay under `docs/skills/iwms-bulk-import/` (single source of truth).

## Install / update in Cowork

1. Run `./build-skill.sh` to produce `quiver-import-prep.skill`.
2. In Cowork, use **Save skill** on that file → it installs under **Settings → Capabilities**
   (account-level: available in every project).
3. To update after editing `SKILL.md`/`reference/`, rebuild and re-install.

Staff with Locations or Equipment import rights can also download the same `.skill` zip from the
in-app import page (or `GET /api/operational/import/cowork-skill`).

## Regenerating templates / schemas

From the repo root:

```bash
pnpm import-schemas:sync
```

That regenerates JSON Schema from Zod, refreshes `apps/api/content/iwms-import/` for API downloads,
and expects templates under `docs/skills/iwms-bulk-import/`. Re-copy templates into `reference/`
when those change, then rebuild the skill.

## Versioning notes

- Plain text → review changes via normal PRs.
- `quiver-import-prep.skill` is a build artifact — gitignored; do not commit it.
