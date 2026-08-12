---
name: quiver-import-prep
description: >
  Prepare messy clinic / facilities spreadsheets for Quiver IWMS bulk paste import
  (Locations and Equipment). Maps arbitrary columns into the official TSV templates,
  applies the same format rules as Quiver normalizers (phone E.164, US state/ZIP,
  dollar→cents, ISO dates), and emits paste-ready tab-separated files. Use when the
  user has Excel/CSV clinic data to load into Operational Locations or Equipment import.
---

# Quiver IWMS import prep

Turn a messy spreadsheet into **paste-ready TSV** that matches Quiver’s Locations or
Equipment import templates. Do **not** invent columns; the column contract lives in the
repo under `docs/skills/iwms-bulk-import/`.

## Assumed workflow

1. User has a clinic export (Excel, CSV, Google Sheet) with uneven headers and formats.
2. You map columns → official template headers, normalize values, fill required fields.
3. You write `locations.import.tsv` and/or `equipment.import.tsv` (or paste blocks) the
   user can paste into Operational → Locations/Equipment → Import.
4. User runs **dry-run** in the UI, reviews normalization badges and duplicate candidates,
   then **commits** with per-row create/skip/update.

## Step 1 — Load the column contract

Resolve `repoPath` if available (user `CLAUDE.md` or project config). Then read:

| Path                                                              | Use                                            |
| ----------------------------------------------------------------- | ---------------------------------------------- |
| `repoPath/docs/skills/iwms-bulk-import/README.md`                 | Formats, dedup, dry-run/commit, worked example |
| `…/locations.template.tsv` / `equipment.template.tsv`             | Exact headers + example row                    |
| `…/locations.import.schema.json` / `equipment.import.schema.json` | Machine-readable field shapes                  |

If `repoPath` is unavailable (Cowork skill installed without the clone), use the copies under
this skill’s `reference/` (templates + `PATHS.md`) and follow the format rules in this file —
treat the repo README as authoritative when both exist.

## Step 2 — Map columns

1. List source headers; fuzzy-match to template columns (aliases: Clinic→`name`, Street→`addressLine1`,
   St/State→`state`, Zip→`postalCode`, Phone→`phone`, Serial→`serialNumber`, Cost→`purchaseCost`, etc.).
2. Ask once for any **required** field you cannot infer (`name`/`type` for locations;
   `category`/`equipmentType` for equipment).
3. Drop columns Quiver does not import. **Never invent weekly hours** — hours are out of v1;
   tell the user to edit hours after import.

## Step 3 — Normalize values (same rules as the API)

Apply these before emitting TSV (leave a short note of coercions for the user):

| Field family          | Rule                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| Phone / fax           | Digits + optional `+1`; strip punctuation; extract `x`/`ext`/`#` → `phoneExt`; prefer E.164 `+1…`            |
| US state              | Full name or code → 2-letter uppercase (`Ohio`→`OH`) when country is US                                      |
| ZIP                   | `43215`, `432151234`, or `43215-1234` → ZIP5 or ZIP+4                                                        |
| Email                 | Trim + lowercase                                                                                             |
| Website               | Bare host OK; prefer `https://`                                                                              |
| Tax ID / EIN          | Digits or `XX-XXXXXXX` → 9 digits                                                                            |
| Equipment money       | Keep dollar form for paste (`$12,450.00` or `12450`); API converts to cents                                  |
| Dates                 | Prefer `YYYY-MM-DD`                                                                                          |
| Booleans              | `yes`/`no`/`true`/`false`/`1`/`0`                                                                            |
| Vocab keys            | Use API keys (`physical`/`virtual`, `audiology`/`audiometer`, `leased`, `full_time`, …) — not display labels |
| Equipment `locations` | Comma- or semicolon-separated refs: slug, site `internalCode`, or exact location name                        |

Fake/demo data only in examples — **no real patient PHI** in sample rows you invent.

## Step 4 — Dedup awareness (advise the user)

- **Locations:** `internalCode` is the upsert key when present. Without it, dry-run may flag
  name or address+ZIP candidates — user picks create/skip/update.
- **Equipment:** matching `serialNumber` is a soft duplicate warning only.
- Emit stable `internalCode` values when the source sheet has site codes.

## Step 5 — Emit TSV

1. Header row **exactly** matching the template (tab-separated, no BOM).
2. One data row per record; empty cell = omit / leave unchanged on update
   (exceptions: location `operatingUnit` / `locationTags` **clear** when the column is present
   and empty; equipment `locations` is only replaced when the cell has ≥1 ref — empty does not
   clear links).
3. Cap guidance: API accepts ≤ 500 rows per batch — split larger files.
4. Remind: paste → dry-run → review → commit with actions.

## Hard rules

- Column truth = `docs/skills/iwms-bulk-import/` (or `reference/` templates if offline).
- No `hours` columns.
- No technical redesign of Quiver APIs — prep data only.
- Prefer asking one clarifying question at a time when required fields are missing.
