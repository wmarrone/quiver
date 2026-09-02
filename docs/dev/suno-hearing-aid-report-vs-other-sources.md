# Suno `hearing_aid_report` versus other ingest sources

> Audience: engineering. This is a **column comparison**, not an ingest contract and not operator
> documentation; do not add it to the operator-docs manifest.
>
> Companion: [suno-nightly-export-questions.md](suno-nightly-export-questions.md) (§5b answered),
> [suno-file-feed-architecture.md](../suno-file-feed-architecture.md) (devices stay API-only; file
> parked), [suno-api-documentation.md](suno-api-documentation.md) (`GET /v1/devices/`).
>
> **Do not implement a hearing-aid file importer from this page.** The file is parked: Phase 2
> recognizes the kind so it is not an unknown nightly object; it is not split and not applied.
>
> Headers from a 2026-09-01 sample (`hearing_aid_report_09_01_2026_02_00_58.csv`, header row only).
> Do not copy sandbox bytes into tests.

## What the file is

Header row (Title Case, spaces):

`Product Id, Patient Id, Patient Name, Hearing Aid, Hearing Aid Type, Ear, Serial Number, Status, Is In Use, Is Active, Delivered At, Returned At, Exchanged At, Due Date, Created At, Updated At, Discarded At, Manufacturer Warranty, L&D Warranty, Has Sale, Purchase Date, Sale Id, Sale Item Id`

The nightly SFTP dump includes `hearing_aid_report_MM_DD_YYYY_HH_MM_SS.csv` alongside the seven
bulk kinds. Headers use Title Case with spaces, not the snake_case dialect of `patient.csv` and
friends. There is no `practice_id` or `clinic_id`, so the file cannot be tenant-split the same way.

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
3. **Is Active / Is In Use** — Partner v1 documents both as always `true` on `/v1/devices/`. If
   that holds, only this CSV can mark a device inactive or not in use. Header-only sample: suspected,
   not proven.
4. **Exchanged At on the device** — not listed on the devices API. `line_item.item_exchanged_at` is
   the line, not `cdr_patient_device`. Same event, different entity; only unique if we need it on
   the device row.

## Decision

Park the file. Unique yield is too small to dual-write devices or to add a Phase 5b importer.
Devices stay API-only. Revisit only if we later want the sale FKs / device discards **and** the
file gains a `practice_id` so it can be tenant-split. Do not ask Suno for `practice_id` unless that
reopen happens.
