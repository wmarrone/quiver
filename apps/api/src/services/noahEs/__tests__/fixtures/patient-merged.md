# PatientMerged QA Fixture Provenance & §4 Outcome Mapping (QVR-73)

- **Provenance:** Scrubbed copy of `arrow-audiology/noah-tools` (`fixtures/webhooks/patient-merged/events.json`, PR #7) captured from Noah ES QA on `2026-12-07` after BH-73-3 (`PUT /{tenantid}/api/Patients/{srcPatientId}/merge-into/{dstPatientId}` returned HTTP `204`). All GUIDs and legacy IDs are synthetic; zero PHI.
- **Wire payload (`patient-merged.json`):** Pure V2 webhook array ready to POST directly to `NoahEsWebhookService.receive`.
  - `Event.ResourceId` = merged-away source patient GUID (`00000000-0000-4000-8000-000000000011`).
  - `Event.References[Rel="DestinationId"].ResourceId` = surviving destination patient GUID (`00000000-0000-4000-8000-000000000012`).
  - Additional references: `Rel: "selfLegacyId"` and `Rel: "DestinationLegacyId"`.
- **Post-merge `GET` disposition:**
  - Source patient: `HTTP 404` (`not_found`, `locationPresent: false`).
  - Destination patient: `HTTP 200` (`locationPresent: false`, standard 36 patient fields).
- **Observed follow-on order → §4 outcome mapping:**
  - **Observed QA order:** `["PatientMerged"]` only (no follow-on `PatientDeleted` or `PatientUpdated` emitted within the capture window).
    - Source + survivor present → `merged` (source aliased to survivor, `merged` tombstone written).
    - Source absent, survivor present → `merge_target_only`.
    - Both absent → `merge_unknown`.
    - Source present, survivor absent → `merge_rekeyed` (or `guid_reuse` if survivor GUID has a `deleted` tombstone).
  - **If a follow-on `PatientDeleted` arrives for the source after `PatientMerged`:** returns `merged_source_deleted` without overwriting the `merged` tombstone.
  - **If `PatientDeleted` arrived _before_ `PatientMerged`:** `PatientMerged` switches the tombstone from `deleted` to `merged` only when `TransmissionDate` is strictly newer (`noticeIsStrictlyNewer`); an equal or earlier `PatientMerged` returns `stale_merge`.
  - **Resends (N25 / N34):** strictly newer `PatientMerged` naming the _same_ survivor (directly or via chained hop) returns `already_merged` silently; a _different_ survivor returns `already_merged` and logs `[noah-es] merge disagreement`.
