# ADR-0016 — NOAH ES is the primary source for diagnostic and fitting data, captured whole and projected incrementally

**Status:** Proposed  
**Date:** 2026-10-02  
**Deciders:** mark.gidman@aa

## Context

Quiver reached NOAH clinical data in three steps, and each one left code and documents behind.

1. **NOAH Knowledge Base XML exports.** Straight from NOAH, so structurally reliable, and the best map of the HIMSA data standards Quiver has. But the export tool has hard size limits, it is a manual point-in-time file, and it omits each action's private data slot entirely. It is not a long-term ingest path for anything.
2. **The Suno Partner API pass-through.** Suno reads the same NOAH data and re-serves it per patient. Its decode of the public HIMSA XML is often incomplete — whole audiogram subtrees go missing — so Quiver learned to recover detail from Suno's `privateBlob`, which is NOAH's private data for the action passed through. Nothing Suno serves for diagnostics originates with Suno. It is a throttled, lossy copy of NOAH.
3. **The direct NOAH ES connection** (FEAT-50). The authoritative source, with stable action GUIDs, change notifications ([ADR-0015](0015-noah-es-webhook-event-receiver.md)), and no third party in between.

The code was built in that order, and the third source was attached to a pipeline designed around the first two. Agents extend what they find, so the assumptions keep propagating:

- **NOAH-format code lives under `cdr/adapters/suno/`.** The NOAH ES projector imports four Suno modules to function ([`noahEsActionProject.ts:1-5`](../../apps/api/src/cdr/adapters/noahEs/noahEsActionProject.ts)). Bullseye and ASI take their measure schemas from `sunoNoahHimsaProjections`. Most of that code parses HIMSA standards, not Suno.
- **The three sources are steady-state peers.** `mergeNoahMeasureByRank` lets a lower-ranked source fill any missing top-level key on a row a higher-ranked source owns ([`noahMeasureSourceRank.ts:92-111`](../../apps/api/src/services/cdr/noahMeasureSourceRank.ts)), so a Suno harvest can still add to a NOAH ES measure.
- **Matching built for sources without shared ids runs on the source that has them.** The ±60-second identity window and KB-row relabeling exist because Suno and KB rows had no common id. NOAH ES actions do, yet `persistAction` still relabels KB rows ([`NoahEsHarvestService.ts:477`](../../apps/api/src/services/noahEs/NoahEsHarvestService.ts)), and patient resolution reuses `NoahKbExportPatientResolver` (`:187`).
- **NOAH-native enrichment is keyed on a Suno field.** Audiogram private-data enrichment runs only when the clinical action carries `rawSunoAction` ([`sunoPatientMeasureProjections.ts:97`](../../apps/api/src/cdr/adapters/suno/sunoPatientMeasureProjections.ts)), which only the Suno adapter sets.
- **Active code reads raw payloads in a Suno-only shape.** Bullseye and ASI get the NOAH session id from `raw_payload._session.session_id` ([`bullseyeComputeLoad.ts:127-136`](../../apps/api/src/services/bullseye/bullseyeComputeLoad.ts), [`asiComputeLoad.ts:86`](../../apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts)). That wrapper is built by the Suno slim capture. For NOAH ES-sourced REM measures the lookup likely returns null and Bullseye skips its session filter.
- **Defaults point at Suno.** `cdr_patient_measure.noah_source` defaults to `'suno_api'` ([`CdrPatientMeasure.ts:55`](../../apps/api/src/entities/CdrPatientMeasure.ts)), and NOAH ES measures are filed under the practice's `ehr_system`.

Two findings from the KB sample exports correct earlier assumptions, recorded in the documents as accepted losses:

- **Masking levels and bone conduction are in NOAH's public data.** `HIMSAAudiometricStandard` carries `MaskingLevel` and `MaskingFrequency`, and the public parser already reads them ([`audgSectionMap.ts`](../../apps/api/src/cdr/adapters/suno/audgSectionMap.ts) tone-point mapping). Suno's private-blob enrichment compensated for Suno's lossy decode. It was never the only place that detail existed. How the stored `masked` flag is derived from those fields is recorded in [`noah-clinical-measures.md`](../noah-clinical-measures.md) §6.1.
- **Manufacturer private data is decodable and valuable.** `PrivateFittingData`, nested inside the public `HearingInstrumentFitting` element, is base64 of a small binary envelope with an uncompressed XML header (for example `Starkey.Inspire.OfficeSystem.OfficeSystemInfo`), followed by a bzip2 stream that decompresses to readable XML — 320 KB to 720 KB per fitting in the samples. It carries the device's usage data log, real-ear values, fitting formula, firmware, serial number, and clinician comments. The existing decoder rejects that envelope, because it accepts only Suno's `<compression>` header ([`sunoNoahBlobDecode.ts:61-74`](../../apps/api/src/cdr/adapters/suno/sunoNoahBlobDecode.ts)). No manufacturer publishes these formats.

## Decision

**NOAH ES is the only go-forward source for diagnostic and fitting data. Quiver captures everything NOAH ES returns, losslessly and as delivered, and adds projections against those captures over time.** The specific rules:

**Sources.**

- **Suno** supplies patients, visits, and billing, plus the link between a Suno patient id and a NOAH patient GUID. A limited read of a patient's NOAH sessions through Suno is allowed for that link only. It writes no measure. Suno measure harvest is off everywhere.
- **No measures without a NOAH ES connection** — with one named exception: **KB-imported rows may feed Bullseye and ASI for a practice that has no NOAH ES connection.** The KB import stays a supported one-off historical import. It may later be frozen and removed.
- **Once a practice is connected to NOAH ES, no other source writes or fills that practice's measures.** Rows NOAH ES confirms are taken over by it. Suno- and KB-sourced rows it does not confirm are soft-deactivated. The rank merge and the identity window become a one-time migration tool, not steady-state logic, and are never extended for the NOAH ES path.

**Capture.**

- **Capture everything NOAH ES returns, losslessly.** The raw capture is the action or chart body as HIMSA delivered it — compressed blobs stay compressed. The per-string capture cap is 6 MiB and the whole raw capture stops at 16 MiB. A drop records the path and a rejection reason with the byte size. XML parse, base64 decode, and inflate have their own caps, and a rejection is stored the same way. Capturing data Quiver cannot yet interpret is the point, not a cost to minimize.
- **Never store decompressed copies.** A projector decompresses in memory and keeps only the fields it uses.
- **One current raw payload per NOAH record.** NOAH is the system of record and keeps its own history. Superseded payload bytes are released once the newer version is captured and projected (the ADR-0015 amendment). History of Quiver's own outputs is a journey snapshot at compute time (FEAT-50 §6), not a trail of raw versions.

**Projection.**

- **Raw capture is ingest input only.** Compute, display, and journey code read projected columns. A field active code needs becomes a projected column; it is not looked up in `raw_payload`.
- **Projection runs in the same transaction as the capture write.** A capture and its projections never disagree.
- **A new projector runs over existing captures.** Adding a projector never requires a re-fetch from NOAH. Measures carry the projector version that wrote them, so stale rows are identifiable.
- **Each action records what it is.** NOAH data type, standard root element, private-format signature (read from the uncompressed envelope header, never by decompressing), and projection status. That census — formats by manufacturer, count, and status — is the map that decides which projector to build next.

**Code ownership.** HIMSA-format parsing and private-format decoding live in a NOAH-owned module, not under `cdr/adapters/suno/`. The Suno adapter keeps only what unwraps Suno's own envelope. Private-format readers are added one manufacturer at a time.

## Conditions this decision must meet

1. **No live practice silently loses Bullseye.** Before Suno measure harvest is turned off, confirm which practices depend on Suno-sourced measures. Each is either connected to NOAH ES first or accepted as a loss by name.
2. **Retirement waits for the manifest.** Suno and KB rows are not deactivated until Quiver can tell "NOAH does not list this action" from "Quiver could not fetch it" — the per-action manifest in FEAT-50 Increment-005. Without it a narrow grant or an interrupted backfill deactivates real history.
3. **Private data is assumed present, processed when present, and counted.** NOAH ES has it: Suno's only source of NOAH data is NOAH ES, and Suno's action fields (`legacyData.base64EncodedData`, `dataFmt`, `privateBlob`) are NOAH ES's, passed through. Manufacturer fitting data (`PrivateFittingData`) is nested in the public fitting XML, so Quiver's `dataFmt=500` request carries it. The action-level private slot is likely in the same response, beside `data`. Projection looks for both on every NOAH ES action, and each harvest counts how many actions carry each, by format signature. Only if a QA harvest shows no action-level private slot on audiogram actions does Quiver ask HIMSA and add a second fetch in another format (Suno's private-blob actions are labeled `dataFmt: 100`).
4. **Public audiogram detail is verified before a replace.** The same QA capture confirms `MaskingLevel` and bone-conduction tone points arrive in the public XML. A NOAH ES row does not replace a Suno-enriched audiogram until that holds.
5. **Lower-rank fill into NOAH ES rows is removed** before any practice is cut over.
6. **Bullseye and ASI read projections only.** The NOAH session id is a projected measure column, and neither compute path loads `cdr_source_capture`.
7. **No new HIMSA-format code lands under `cdr/adapters/suno/`.**
8. **Decoded private content is PHI.** Clinician comments are free text and a device serial number is a HIPAA identifier. Neither appears in logs, `last_error`, or audit `details`. A format census reports element paths and counts, never values, and runs against captures inside the HIPAA environment.
9. **Decoder tests use synthetic blobs** — a fake envelope header plus bzip2 of fake XML — never sample exports (`.cursor/rules/no-sandbox-in-tests.mdc`).

## Consequences

- A practice without a NOAH ES connection and without a KB import has no measures, and Bullseye does not run for it.
- KB rows feeding Bullseye for unconnected practices is a second, older data path that stays alive until the KB import is frozen. It is bounded: it never merges into NOAH ES rows, and connecting the practice ends it.
- The rank merge, identity window, and KB relabeling become migration code with a removal date, not shared infrastructure.
- Moving HIMSA parsers out of the Suno folder is a broad, mechanical rename. It is worth it because the folder name is what agents infer ownership from.
- Capture volume is bounded by NOAH's current state, not its history: one compressed payload per record. If private data needs a second fetch per action, harvest and event calls to HIMSA roughly double for those actions.
- Private manufacturer formats are reverse-engineered, so a projector may break when a manufacturer changes its software. The raw capture survives that, which is why capture is lossless and projection is separate.

## Not decided / parked

- Whether NOAH ES measures should be filed under the `noah_es` EHR system rather than the practice's.
- Which manufacturer reader follows Starkey, and how unknown or encrypted private formats are surfaced to operators.
- Deletion when NOAH deletes a record, and data removal on agreement termination (FEAT-50 §6).
- Journey snapshot cadence and retention (FEAT-50 §6).

## Alternatives considered

- **Keep three peer sources with rank merge as steady state.** Rejected. It lets a lossy copy add to authoritative rows, and time-window identity can attach a measure to the wrong action when stable GUIDs are available.
- **Project only what Quiver understands and discard the rest.** Rejected. Proprietary formats are mapped over time; anything discarded before it is understood is gone (**R0.4**).
- **Store decompressed private XML for convenience.** Rejected. About ten times the compressed size, for content a projector reads once.
- **Remove the KB import now.** Deferred by decision; it remains useful for historical one-offs.
- **Keep Suno measures as a fallback for practices without NOAH ES.** Rejected for now. Suno is a lossy copy and a second steady-state source is the pattern this ADR exists to end.

## Revisit triggers

- No NOAH ES request Quiver can make returns an action's private data, and HIMSA offers no way to get it.
- A major manufacturer's private format is encrypted.
- A granted field we need is larger than the 6 MiB string cap, the 16 MiB capture cap, or the 4 MiB parse cap.
- Raw capture volume grows faster than practice count.
- The KB import is used for anything other than history.
- Suno exposes clinical data NOAH ES does not.

## Related

- [ADR-0015](0015-noah-es-webhook-event-receiver.md) — the event path that feeds these captures, and the capture supersession amendment.
- [ADR-0014](0014-noah-es-operator-approval.md) — how a practice connects.
- [ADR-0007](0007-suno-ingest-channels.md) — Suno ingest channels, which keep patients, visits, and billing.
- [`noah-es-architecture.md`](../noah-es-architecture.md) — NOAH ES architecture.
- [`clinical-data-repository-architecture.md`](../clinical-data-repository-architecture.md) — measure schema and `noah_source`.
- [`noah-kb-export-import.md`](../noah-kb-export-import.md) — the retained historical import.
- [`dev/noah-suno-data-fidelity.md`](../dev/noah-suno-data-fidelity.md) — the KB-versus-Suno research record.
