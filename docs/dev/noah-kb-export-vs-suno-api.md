# NOAH Knowledge Base export versus the Suno noah-sessions API

> Audience: engineering, and shareable with Suno as-is. This is a **gap inventory** — what a NOAH ES
> Knowledge Base XML export contains that `GET /v1/patients/{id}/noah-sessions/` does not, and the
> reverse. It is **not** the ingest contract and not operator documentation; do not add it to the
> operator-docs manifest.
>
> **Do not implement new ingest behavior from this file.** The full field-level comparison is
> [noah-suno-data-fidelity.md](noah-suno-data-fidelity.md), the measure reference is
> [noah-clinical-measures.md](../noah-clinical-measures.md), and the import behavior is
> [noah-kb-export-import.md](../noah-kb-export-import.md). NOAH ES is now the primary clinical
> source ([ADR-0016](../adr/0016-noah-es-primary-clinical-source.md)); this inventory describes the
> two channels it replaces.
>
> Companion: [suno-billing-csv-vs-api.md](suno-billing-csv-vs-api.md), which covers the two Suno
> billing report CSVs. Nothing here applies to those.
>
> Counts below come from a single-patient comparison re-verified 2026-05-28, plus a practice-wide
> import spike. If the code disagrees with this file, the code wins and this file is stale.

## Scope, and one clarification up front

The NOAH KB export is **not a Suno file**. It is an XML export produced by NOAH ES, the clinical
system that sits upstream of Suno. Quiver accepts it as a bulk upload in the same admin screen as
the Suno billing CSVs, which makes it easy to mistake for a third Suno report, but it comes from a
different vendor and a different system of record.

It exists as an ingest path for one reason: the per-patient Suno clinical harvest is rate-limited to
roughly seven hours for eight hundred patients, and the export contains the same HIMSA XML without
per-patient pagination. Coverage turned out to be the more interesting difference.

## Volume, on the one patient compared in depth

| Source                                      | Sessions or blocks               | Actions |
| ------------------------------------------- | -------------------------------- | ------- |
| NOAH KB export                              | 55 `pt:Patient` blocks, 18 empty | 663     |
| Suno `noah-sessions`                        | 15 sessions                      | 103     |
| Export, restricted to the API's date window | —                                | 334     |

Restricting the export to the window the API actually covers still leaves it with roughly 3.2 times
as many actions. The difference is overwhelmingly fitting and selection: the export holds 261 fitting
and 249 selection actions against 75 on the API.

This is one patient. It is enough to show that the API is not returning everything NOAH holds, and
not enough to characterize the shape of the loss across a practice.

## What the export has that the API does not

**Entire categories absent from the API response.** The export contains journal entries,
questionnaire information, and a remote-control selection — small counts, but no corresponding
`data_type` appeared on the API for this patient, so Quiver has no way to map them even if it wanted
to.

**Patient demographics.** The export carries a full `pt:Patient` block per patient: names, date of
birth, gender, address, phone, email, insurance, physician, referral, and chart metadata. The
noah-sessions response carries only the patient identifier and a legacy patient id. This matters less
than it sounds, because Quiver takes demographics from the Suno patient API rather than from either
of these, but it is the reason the export can bootstrap a patient match at all.

**Depth within a category.** The export holds 62 impedance actions for this patient against a single
impedance session on the API.

**Cleartext rather than wrapped payloads.** All clinical XML sits inline in `pt:PublicData`. The API
never returns it inline: it is base64 in `detail_data.data.legacyData`, or a `privateBlob`, or both.

**HIMSA subtrees that Suno's own decoder drops.** Speech discrimination, speech reception threshold,
uncomfortable level, and the tone-average frequency lists frequently appear in the export while being
absent from `decoded_detail_data` — sometimes on actions whose description explicitly mentions speech
audiometry. They may still be present in the base64 payload on the same action, which is why Quiver
decodes and merges every available source rather than trusting the pre-decoded JSON.

## What the API has that the export does not

The export is not a superset either.

- **Instrument usage logging** (`data_type` 137) appears only on the API. It arrived with no payload
  on all seven occurrences in the sample, so Quiver stores it as metadata only and the usage hours
  and percentages are lost — but the export does not carry the category at all.
- **System and non-clinical types** 256, 257, and 259 have no equivalent in the export taxonomy.
- **`privateBlob` content.** This export contained **zero** `PrivateData` elements. Legacy private
  audiometry and fitting content that exists in the live NOAH stack reaches Quiver only through the
  API's `privateBlob`, which Quiver decompresses itself.
- **Stable action identifiers.** Every API action carries a NOAH action GUID. The export envelope
  has none, so KB-imported measures are keyed as `noah-kb:{hash}` and cross-source deduplication
  falls back to comparing projected content.

## What Quiver actually imports from the export

Worth stating explicitly, because the volume figures above suggest more is captured than really is.

| Category                                  | Imported from the export  |
| ----------------------------------------- | ------------------------- |
| Audiogram, real-ear, tympanometry, speech | Yes                       |
| Fitting and selection, device enrichment  | **No** — skipped in v1    |
| Journal, questionnaire, remote control    | No — unmapped             |
| Usage logging                             | Not present in the export |

The second row is the significant one. Fitting and selection are exactly where the export's coverage
advantage is largest, and it is the category the importer currently skips. Practices needing fitting
history still depend on the API harvest, where only a fraction of those actions exist.

## The export does not replace the API

Nothing here is an argument for switching to file imports. The KB path depends on the API path in
three concrete ways:

1. **Patients must already exist.** Import matches on the NOAH patient GUID first, then falls back
   to a normalized name and date-of-birth bootstrap that requires **exactly one** candidate. In a
   practice-wide spike, 745 of 879 export patients matched on that bootstrap; 89 lacked a date of
   birth in the export and 3 were ambiguous. Roughly 5% do not match on a first import.
2. **Timestamps need a timezone the export does not carry.** `ActionDate` is practice-local wall
   time with no offset. The importer resolves it from the practice timezone recorded on a Suno
   patient capture, and falls back to UTC with a warning when that is unavailable — which silently
   shifts every measure by the practice's offset.
3. **Three things are API-only**, as above: usage logging, `privateBlob` enrichment, and stable
   action GUIDs.

The two paths are complements. The export is for bulk hydration during onboarding; the API is for
deltas, and for everything the export cannot express.

## Questions for Suno

1. **Coverage.** Why does `noah-sessions` return substantially fewer actions than the NOAH KB export
   for the same patient, including within the API's own date window? The gap is concentrated in
   fitting and selection.
2. **Filtering and pagination.** Is the endpoint paginated or filtered — by retention, practice
   scope, action type, or soft-deletion? What parameters return the complete history?
3. **Retention and lag.** What is the retention window, and the expected sync lag from NOAH ES into
   Suno for clinical actions?
4. **Session model.** How should a client reconcile the export's flat per-patient action list with
   the API's session grouping? Are empty export blocks expected, or stale duplicates?
5. **Decoder parity.** When both `decoded_detail_data` and the base64 `legacyData` are present,
   should they be equivalent? We observe richer HIMSA subtrees in the base64 payload — speech,
   uncomfortable level, and tone averages — than in the decoded JSON. Is `decoded_detail_data`
   guaranteed parity, or best-effort?
6. **Compressed blobs.** A substantial share of actions arrive with a compressed `privateBlob` and no
   `decoded_detail_data` — 39 of the sampled patient's actions, mostly fitting and selection. Will
   Suno decode these server-side, or is client-side decompression the supported path?
7. **Usage logging.** Why do `data_type` 137 actions arrive with no payload? Can usage hours and
   percentages be exposed?
8. **Type mapping.** What are the numeric `data_type` codes for journal entries, questionnaires, and
   remote-control selection, and will they appear on `noah-sessions`? Is there a documented mapping
   from the export's `TypeOfData` strings to `data_type` for all clinical categories?
9. **Canonical payload path.** Please confirm `detail_data` rather than `action_data` is canonical.
   We see `action_data` carrying a placeholder with a null base64 payload on more than half of
   sampled actions.
10. **Identifier stability.** Will the module identifier, action grouping, and legacy action id stay
    stable for deduplication and session grouping?
11. **Blob format catalog.** Please document the `privateBlobFormat` values and which of them Suno
    decodes versus returns raw.
12. **Real-ear specifics.** Real-ear actions often omit the ear side within the HIMSA payload — is
    the numeric `data_type` authoritative for ear side? And does the decoder preserve every target
    block and aided curve when a session contains several at different signal levels, or only one?
