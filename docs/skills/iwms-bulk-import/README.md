# IWMS bulk paste import — agent & implementer guide

> Last reviewed against code: 2026-08-07
>
> Audience: agents and implementers preparing clinic spreadsheets for Locations / Equipment paste import.
>
> Related: [IWMS operations & portfolio scoping](../../iwms-operations-and-portfolio-scoping.md) (§ bulk paste import), [String data standards](../../iwms-operations-and-portfolio-scoping.md#8-string-data-standards), Zod row schemas in [`packages/types/src/schemas/import.ts`](../../../packages/types/src/schemas/import.ts), Cowork skill [`.claude/skills/quiver-import-prep/`](../../../.claude/skills/quiver-import-prep/).

This folder is the **column contract** for IWMS bulk import. Prefer these files over guessing from UI forms.

| Asset                                                           | Purpose                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `locations.template.tsv` / `equipment.template.tsv`             | Header + one fake example row (tab-separated; Excel/Sheets paste)              |
| `locations.import.schema.json` / `equipment.import.schema.json` | JSON Schema generated from Zod import-row schemas (`pnpm import-schemas:sync`) |
| This README                                                     | Formats, normalization, dedup, dry-run/commit flow                             |

**Not imported:** location weekly `hours[]`. Edit hours after import under Admin → Locations & scheduling.

---

## 1. Column reference — locations

Required: `name`, `type` (`physical` \| `virtual`).

| Column                                        | Notes                                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                        | Display name (required)                                                                                                               |
| `type`                                        | `physical` or `virtual`                                                                                                               |
| `addressLine1` / `addressLine2`               | Street address                                                                                                                        |
| `city`                                        | City                                                                                                                                  |
| `state`                                       | US: code or full name → 2-letter; non-US: free text when `country` ≠ `US`                                                             |
| `postalCode`                                  | US: ZIP5 or ZIP+4                                                                                                                     |
| `country`                                     | Default treated as `US` when empty; drives state/postal rules                                                                         |
| `phone`                                       | US phone; stored E.164. Inline `x` / `ext` / `#` extensions promote into `phoneExt` when that cell is empty                           |
| `phoneExt`                                    | Extension digits (max 10)                                                                                                             |
| `phoneType`                                   | Vocab key: `mobile` \| `landline` \| `work`                                                                                           |
| `email`                                       | Lowercased on normalize                                                                                                               |
| `fax`                                         | Same phone normalizer family as location fax                                                                                          |
| `website`                                     | Bare host OK; normalized to `https://…`                                                                                               |
| `taxId`                                       | EIN digits or `XX-XXXXXXX` → 9 digits                                                                                                 |
| `openedOn` / `occupiedSince` / `acquiredDate` | `YYYY-MM-DD`                                                                                                                          |
| `clinicType`                                  | `primary` \| `satellite` \| `mobile`                                                                                                  |
| `squareFootage`                               | Non-negative integer                                                                                                                  |
| `treatmentRoomCount`                          | Non-negative integer (≤ 999)                                                                                                          |
| `internalCode`                                | Practice-unique upsert key when present                                                                                               |
| `timeZone`                                    | US IANA id (e.g. `America/New_York`)                                                                                                  |
| `tenure`                                      | `leased` \| `owned`                                                                                                                   |
| `hasMortgage`                                 | Boolean cell: `true`/`false`/`yes`/`no`/`1`/`0`                                                                                       |
| `operatingSchedule`                           | `full_time` \| `part_time`                                                                                                            |
| `operationalStatus`                           | `onboarding` \| `active` \| `closed`                                                                                                  |
| `operatingUnit`                               | Operating unit **slug**, **code**, or **name** in the practice. Empty cell when the column is present **clears** assignment on update |
| `locationTags`                                | Comma- or semicolon-separated tag **slugs** or **names**. Empty cell when the column is present **clears** all tags on update         |
| `practice`                                    | Optional per-row practice **slug** when the batch spans practices                                                                     |

---

## 2. Column reference — equipment

Required: `category`, `equipmentType`.

| Column                                                                           | Notes                                                                                                       |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `category`                                                                       | `audiology` \| `business`                                                                                   |
| `equipmentType`                                                                  | Vocab key for that category (e.g. `audiometer`, `sound_booth`)                                              |
| `make` / `model` / `serialNumber`                                                | Identifiers; serial is trim-only                                                                            |
| `purchaseCost` / `currentValue`                                                  | **Dollar** strings (`$12,450.00` or `12450`); API stores USD **cents**                                      |
| `purchaseDate` / `warrantyExpiration` / `calibrationDate` / `calibrationDueDate` | `YYYY-MM-DD`                                                                                                |
| `condition`                                                                      | e.g. `new` \| `good` \| `fair` \| `poor`                                                                    |
| `isSpare`                                                                        | Boolean cell                                                                                                |
| `notes`                                                                          | Free text                                                                                                   |
| `calibrationDate` / `calibrationDueDate`                                         | Audiology only; reject on `business`                                                                        |
| `assignedToUserSlug`                                                             | User slug in the owner org                                                                                  |
| `locations`                                                                      | Comma- or semicolon-separated refs: location **slug**, **internalCode**, or case-insensitive exact **name** |
| `practice`                                                                       | Optional per-row practice slug                                                                              |

---

## 3. Accepted formats & auto-normalization

Import services run the same pure normalizers as regular IWMS writes ([`packages/types/src/normalize/`](../../../packages/types/src/normalize/)). Dry-run returns `changedFields: [{ field, original, normalized }]` so the review grid can badge coercions.

| Kind                                         | Accepted input                                             | Stored / normalized                      |
| -------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------- |
| Phone                                        | National / `+1` / punctuation; `x123` / `ext 123` / `#123` | E.164 (`+16145551234`); ext → `phoneExt` |
| US state                                     | `OH`, `oh`, `Ohio`                                         | `OH` (when country is US)                |
| Postal                                       | `43215`, `43215-1234`, `432151234`                         | ZIP5 or ZIP+4                            |
| Email                                        | Mixed case                                                 | Lowercase trimmed                        |
| URL                                          | Bare host or `http(s)`                                     | Absolute `https://…`                     |
| Tax ID                                       | Digits or `XX-XXXXXXX`                                     | 9 digits                                 |
| Money (equipment)                            | `$1,234.56`, `1234.56`                                     | Integer cents **string**                 |
| Dates                                        | Prefer `YYYY-MM-DD`                                        | ISO date string                          |
| Booleans                                     | `true`/`yes`/`1`/`y`, `false`/`no`/`0`/`n`                 | boolean                                  |
| Names / addresses                            | Extra spaces                                               | Trim + collapse internal whitespace      |
| Identifiers (`internalCode`, `serialNumber`) | —                                                          | Trim only                                |

---

## 4. Dedup rules

### Locations

1. If `internalCode` is present → match existing row with that code in the owner practice (**upsert key**; unique per org). Dry-run reports `duplicateCandidates` with reason `internalCode`. Commit with `action: update` + `targetSlug`, or `create` / `skip`.
2. Else dry-run flags soft candidates on:
   - normalized **name** (case-insensitive), and/or
   - normalized **addressLine1** + **postalCode**
     Reasons: `name` / `address`. User chooses create / skip / update per row.

### Equipment

- Soft duplicate when an active row in the owner org shares the same **serialNumber** (dry-run `status: duplicate`, reason `serialNumber`). Not a hard unique constraint — reviewer decides create / skip / update.
- Within-batch duplicate serials are also flagged (candidate name points at the earlier row).

---

## 5. Dry-run / commit flow

```text
Paste TSV → map columns → POST …/import { dryRun: true, rows }
       → review errors, changedFields, duplicateCandidates
       → POST …/import { dryRun: false, rows, actions: [{ rowIndex, action, targetSlug? }] }
```

- Endpoints: `POST /api/locations/import`, `POST /api/equipment/import` (≤ 500 rows).
- `actions` required when `dryRun` is false; each row: `create` \| `skip` \| `update` (`targetSlug` required for update).
- Per-row results (not all-or-nothing); each committed row is its own transaction.
- Batch `ownerPracticeSlug` for network sessions; optional per-row `practice` overrides.
- **Update:** only non-empty pasted cells are applied (empty = leave unchanged), with two exceptions: location `operatingUnit` and `locationTags` **clear** when those columns are present and the cell is empty. Equipment `locations` is replaced only when the column has at least one ref; an empty locations cell does **not** clear links.

---

## 6. Worked example

1. Clinic sends an Excel export with columns `Clinic`, `Street`, `St`, `Zip`, `Phone`.
2. Agent (or human) maps to the location template: `name`, `addressLine1`, `state`, `postalCode`, `phone`; sets `type=physical`, adds `internalCode` if the practice uses site codes.
3. Save as TSV (or copy from Sheets — clipboard is TSV), paste into Operational → Locations → Import.
4. Dry-run: `(614) 555-1234` → `+16145551234`, `Ohio` → `OH`, `432151234` → `43215-1234`; rows with matching `internalCode` show as duplicates.
5. Commit: `update` matched codes, `create` new sites. Set weekly hours later in Admin → Locations.

Equipment example: `purchaseCost=$12,450.00` → cents `1245000`; `locations=L-MAIN` resolves by internal code to the site from step 5.

---

## 7. Regenerating JSON Schema

```bash
pnpm import-schemas:sync
```

Writes `*.import.schema.json` here and syncs downloadable copies under `apps/api/content/iwms-import/`. CI drift test fails if committed schemas diverge from Zod.

---

_End of IWMS bulk import skill docs._
