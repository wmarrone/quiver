# Suno `hearing_aid_report` versus other ingest sources

> Audience: engineering. This is a **column comparison**, not an ingest contract and not operator
> documentation; do not add it to the operator-docs manifest.
>
> Companion: [suno-nightly-export-questions.md](suno-nightly-export-questions.md) (§5b),
> [suno-file-feed-architecture.md](../suno-file-feed-architecture.md) (unique columns Live in 5b;
> serial/model/ear stay API-owned), [suno-api-documentation.md](suno-api-documentation.md)
> (`GET /v1/devices/`).
>
> **Implemented in 5b.** Unique columns overlay `cdr_patient_device`; this page remains a
> column comparison, not the ingest contract. Do not add it to the operator-docs manifest.

Live SFTP basenames use a space (`hearing aid_report_MM_DD_YYYY_HH_MM_SS.csv`); the underscore
form still parses. Internal kind stays `hearing_aid`. Do not copy sandbox or `_localdata` bytes
into tests.

## Headers

**Current (2026-09-04 drop).** Title Case, spaces, including tenant columns:

`Product Id, Patient Id, Patient Name, Hearing Aid, Hearing Aid Type, Ear, Serial Number, Status, Is In Use, Is Active, Delivered At, Returned At, Exchanged At, Due Date, Created At, Updated At, Discarded At, Manufacturer Warranty, L&D Warranty, Has Sale, Purchase Date, Sale Id, Sale Item Id, Practice Id, Practice Name, Clinic Id, Clinic Name`

Required for kind resolve: exact `Product Id`, `Patient Id`, `Hearing Aid`, `Practice Id`.
`Clinic Id` is present and is **not** a split key. Snake-case `practice_id` does not satisfy
the required subset.

**Superseded (2026-09-01 header-only sample).** Same device columns, **no** Practice/Clinic.
That sample is not current. Do not treat it as the live contract.

The nightly SFTP dump includes `hearing aid_report_MM_DD_YYYY_HH_MM_SS.csv` alongside the seven
bulk kinds. Headers use Title Case with spaces, not the snake_case dialect of `patient.csv` and
friends.

Field overlap with `GET /v1/devices/` is decisive: these are hearing-aid **device instances**, not a
new entity and not a billing line. `Product Id` and `Sale Item Id` on the same row are different id
spaces. Treat `Product Id` as `/v1/devices/` `id` under the existing identity-equality rule (do not
build a mapping layer). The file is named hearing-aid — do not assume accessories, chargers, or
other product types are in it.

## Already available elsewhere

Do not ingest this file to get these.

| This file | Already from |
| --- | --- |
| Patient Id, Patient Name | Patients CSV/API, `line_item.csv`, devices API nested patient |
| Hearing Aid, Hearing Aid Type, Ear, Serial Number, Status, Delivered At, Returned At, Due Date, Purchase Date, Created At, Updated At, Manufacturer Warranty, L&D Warranty | `GET /v1/devices/` |
| Serial, warranties, delivered / returned / exchanged | `line_item.csv` — on the **sold line**, and only when there was a sale |
| Last HA purchase / L-R manufacturer displays | `patient.csv` (already not projected as fact columns) |

`cdr_patient_device` today is a thin API projection (serial, model, ear, type/subtype, observedAt,
deactivatedAt). Extra API fields we do not store are an importer choice, not a missing source.

## Only facts this file uniquely carries

1. **Sale Id / Sale Item Id / Has Sale** — join from device instance to invoice/line. The devices
   API has no sale FK. `line_item.csv` has `sale_item_id` but no device `Product Id`. Without this
   file the join is a serial-number heuristic. `Has Sale` exists because a device can exist with no
   sale (demo / inventory); those rows never appear as line items.
2. **Discarded At on the device** — Partner devices list has no `discarded_at`.
   `line_item.item_discarded_at` is a different row. API harvest cannot tombstone a discarded device.
3. **Is Active / Is In Use** — Partner v1 documents both as always `true` on `/v1/devices/`. The
   2026-09-04 drop proves they are **not** always true (~25k / ~23k True of ~147k rows). Only this
   CSV can mark a device inactive or not in use.
4. **Exchanged At on the device** — not listed on the devices API. `line_item.item_exchanged_at` is
   the line, not `cdr_patient_device`. Same event, different entity; only unique if we need it on
   the device row.

`Practice Id` / `Clinic Id` make tenant-split possible. They are not unique facts versus the
devices API’s practice scoping.

## Decision

**Implemented in 5b.** Phase 2 still writes `cdr/suno/split/<id>/hearing_aid/…`. Unique columns overlay `cdr_patient_device`; thin-insert when the API never listed that `Product Id`. Do not ingest model, serial, name, or warranties from this file. Identity remains `Product Id` = `/v1/devices/` `id`. CSV `Is Active` is a CSV-owned boolean; `deactivated_at` comes only from API `returned_at`.
