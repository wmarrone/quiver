---
name: NOAH ES harvest
overview: "Increment-002 is the first full NOAH ES backfill: store each patient and action as a raw capture, match existing Suno patients, and project a measure only from a recognized HIMSA action body through one shared measure writer. Webhooks stay in Increment-003. Build from this plan. The FEAT-50 increment page records the decisions; it is not a gate before code."
todos:
  - id: spec
    content: With the build, write FEAT-50 Increment-002 as the record of these decisions and the open items. Blackhat reviews the branch, not a spec page first.
    status: completed
  - id: fetch
    content: Add throwing harvest methods, re-read the grant, page with a stable sort and deterministic idempotency keys, and retry 429 and 5xx
    status: completed
  - id: captures
    content: Add noah_es to EHR_SYSTEMS, reject it as an org binding, and write one size-capped raw capture per patient and per action
    status: completed
  - id: patients
    content: Generalize NoahKbExportPatientResolver for KB and ES, including duplicate GUIDs, an optional PatientNo step, created-row registration, and the no-birth-date insert rule
    status: completed
  - id: measures
    content: Extract one measure core that takes ehrSystem and captureId; ES calls it directly, keeps visit and device links, and moves a KB-only row onto the action GUID
    status: completed
  - id: operator
    content: Start harvest through the org attended lease, heartbeat live counts, and show Harvest states including 409 on the practice page
    status: completed
  - id: tests-docs
    content: Cover the denial, match, lease, rank, and size-cap cases; update the architecture page, the R0 register, and run updocs
    status: completed
isProject: false
---

# FEAT-50 Increment-002 — NOAH ES backfill

Increment-001 is the connection. This increment is the first bulk read: an operator starts a harvest on a connected practice, Quiver pages that tenant with the platform client-credentials token, and clinical data lands in the CDR. Webhooks, the public receiver, and a queue stay Increment-003.

Suno patient, visit, and billing harvest stays. Suno measure harvest is already off in production, and no Knowledge Base file has been uploaded for these practices. The overlap is Suno patient rows. Suno clinical-measure code is not on the ES path.

This plan is the build contract. `FEAT-50 Increment-002.md` in the requirements folder is the record of these decisions, written with the build, in the same place as Increment-001. It does not have to exist before the harvest code. Blackhat reviews the branch, the same way as the Increment-001 as-built pass.

## Locked

- One `cdr_source_capture` per vendor resource. The patient chart is one capture. Each action is its own capture. `raw_payload` is the JSON HIMSA returned, after the size cap below. A later projector can rebuild measures from these rows.
- `Ssnumber` stays inside that patient capture. It is not copied onto `cdr_patient`. It is not stripped from the clinical-review payload. The whole capture is PHI, gated by `requirePhiAccess`.
- Trust order is ES API, then Knowledge Base, then Suno. Never store the same clinical fact twice. A lower-trust source never overwrites a higher-trust one.
- The destination is `cdr_patient_measure`. The Suno decoder is not the implementation. Do not call `decodeSunoNoahAction`, `adaptSunoNoahAction`, or `buildSunoNoahActionSlimCapture`. Do not reshape an ES action into a fake Suno session or a fake `noah-kb:{hash}` action. The shared `parseNoahXmlToJson` may parse an ES action's public-data XML. Cap that input by bytes before parse. A throw or an over-cap document is an unrecognized action: the capture stays, no measure is written.
- A capture is written even when no measure is written.
- Do not set `org.ehr_system` to `noah_es`.

## Decisions (Mark, 2026-09-29)

- Suno practices are in scope. Match their existing patient rows. Do not assume those rows already have `noah_patient_guid`. The Suno noah-sessions harvest that stamps it is off.
- A 401, or a 403 on the token mint or the patient list, fails the run and is not retried with another token. A 403 on one chart or one action is counted, and the run continues.
- A Knowledge Base measure that ES later sees for the same action is moved onto the action GUID and rank-merged. It is not inserted again.

## Flow

```mermaid
sequenceDiagram
  participant Op as Operator
  participant API as Quiver
  participant Lease as OrgIngestLease
  participant Himsa as NoahEs
  participant Cdr as CDR
  Op->>API: Start harvest
  API->>Lease: attended lease
  Lease-->>API: acquired or busy
  API-->>Op: 202 run slug or 409
  API->>Himsa: GetCurrentDataAccess
  loop Patient pages
    API->>Himsa: POST Patients/advanced-search
    API->>Cdr: Patient capture and match or create
    API->>Himsa: List and GET actions for Granted types
    API->>Cdr: Action capture then upsertMeasureRow
  end
```

## Fetch

Add harvest methods on [NoahEsApiClient.ts](apps/api/src/services/noahEs/NoahEsApiClient.ts). Do not reuse Increment-001 `listPatients` or `openPatient`. Those turn 401 and 403 into `failed` or `false`. The harvest methods throw `NoahEsClientCredentialsRejected` on 401, and on 403 from the token mint or the patient list. A 403 on one chart or one action returns a per-resource forbidden result.

Retry 429, 5xx, and transport failures a limited number of times, honoring `Retry-After` and capping it at 60 seconds. Each harvest request times out after 30 seconds. After 5 consecutive patient failures, fail the run. A HIMSA outage must not walk the rest of the tenant and finish as `partial`. A consecutive failure is a transport error, a 5xx or 429 that is still failing after retries, or a chart or action list that cannot be read. A per-resource 403, an ambiguous match, an unrecognized action, and a skipped denied type do not count, and they do not clear the streak. A patient clears the streak only when its chart and its action list were both read. An ambiguous patient neither counts nor clears. A patient whose row saved and whose action list then failed still counts as a failure. One isolated failure still lets the run continue. `partial` means at least one patient succeeded and at least one failed. `failed` means the token, the list, or the consecutive-failure cap stopped the run.

Page `POST .../Patients/advanced-search` with `skip`/`take`. Check Swagger for a sort, and use it if one exists, so a shifting page cannot skip patients. Record either way on the increment page. Skip patient ids already seen. Stop on a short page, or when a page adds no new ids. A single repeated id does not abort the run.

Each page's `X-Idempotent-ID` is at least 30 characters, built from the run slug and `skip`, so a retry of that page reuses the key. Do not reuse the connection-check key.

`advanced-search` returns the full chart (`PagedCollectionOfPatient`). There is no per-id patient GET.

At run start, re-read the grant. The read and the status transition are inline in `NoahEsConnectionService.refresh()` in [noahEsConnectionService.ts](apps/api/src/services/noahEs/noahEsConnectionService.ts), and the connection check runs immediately after them. Extract the grant part into a method the harvest calls without that check. `refresh()` currently turns `NoahEsClientCredentialsRejected` into `NoahEsUpstreamError`. The harvest keeps the credentials error separate and fails the run as app credentials rejected. The fresh read happens after the 202. When it says the practice is no longer connected, the run is recorded as failed with stop reason `not_connected`. Granted data types come from that read. A denied or missing type is skipped and counted. Decrypt stays on the server. Do not log the snapshot.

The action collection is not in the repo. Confirm the path and the body shape against the QA Swagger Increment-001 used, and record the path on the increment page. Do not infer it from Suno's `noah-sessions` envelope. The action id has to be HIMSA's id. If that resource has no action id, stop the action write for this increment and record that. Do not invent an id.

**Size cap.** Before hashing, omit any string value over 256 KB at any depth. Fitting private data is nested, not a top-level key. Count each omission by its path. The count carries key names only, never values. Apply it to patient charts and action bodies. HIMSA still holds the full body, so a counted omission is not a quiet loss. Record it in the R0 register in [engineering-standards.md](docs/dev/engineering-standards.md), with a revisit if a granted field we need is larger than the cap. Hash the stored payload after omission, with a hash-version constant, so a repeat of the same stored body increments `seen_count`. Project the measure from that stored payload, not from the in-memory original, so `source_capture_id` points at a capture that contains the bytes the measure came from.

**Transactions.** The patient capture and the patient row commit together. Each action capture commits in its own transaction before the measure write, so a projection error cannot roll back the raw body.

## Patients

Reuse [NoahKbExportPatientResolver](apps/api/src/cdr/adapters/suno/noahKbExportPatientResolve.ts). It already matches a GUID, then a unique name and birth date among rows with a null GUID. It loads birth dates with `DATE_FORMAT`, reports ambiguous and missing-birth-date outcomes, and `stampNoahPatientGuidIfNeeded` refuses to overwrite a conflicting GUID. Generalize that class so Knowledge Base import and this harvest share one matcher. Rename it out of the KB namespace. Do not write a second matcher.

`load` has no `deactivated_at` filter, so deactivated rows enter both indexes today. Keep deactivated rows in the GUID index only. That avoids an insert that fails on `UQ_cdr_patient_org_ehr`. Build the name-and-birth-date index from active rows only, for both Knowledge Base and ES. A deactivated Suno row is often the losing half of a merge, and stamping a GUID on it would attach ES measures to a hidden patient.

Two resolver changes also change Knowledge Base import: duplicate GUIDs are ambiguous (today the last row wins), and name-and-birth-date matching uses active rows only. Update `noahKbExportPatientResolve.test.ts` for those two. Knowledge Base behavior otherwise stays the same. Knowledge Base still never creates a patient, and a chart with no birth date is still `skipped_no_dob` for Knowledge Base. The insert for a chart with no birth date is ES-only.

Other changes, ES unless noted:

- An optional patient-number step between GUID and name. The catalog field is `PatientNo`. QA has no Suno link, so QA cannot show whether that value is Suno's patient id. Before the first production harvest, confirm from the Suno side (Suno API docs, Suno support, or one Suno practice's Noah chart with Mark's approval) whether `PatientNo` equals `cdr_patient.ehr_id`. Until that is confirmed, the step stays off, name and birth date decide, and the increment page says so.
- A name-only index over active rows with a null GUID, used only by the ES no-birth-date rule. The resolver drops a row with no birth date from the demographics index, and there is no index by name alone. Leave rows that already have a GUID out of this index. An earlier `noah_es` patient with the same name and a different GUID must not make this chart ambiguous on every harvest.
- Register each patient this harvest creates, so the in-memory index stays current for the rest of the run. `registerGuid` only updates a row already loaded.
- Drop the `console.warn` in `stampNoahPatientGuidIfNeeded`. It logs the internal patient id and both GUIDs. A conflicting GUID is a counted skip, with no identifiers in the log.

`cdr_patient.source_capture_id` is required, so the capture exists in the same transaction as the patient write. `ehr_system` for a new row is a new `noah_es` entry in [ehrSystems.ts](packages/types/src/ehrSystems.ts). `ehr_record_kind` is `patient`. `ehr_record_id` is the Noah patient GUID, stored lowercase. New stamps are lowercase. The Suno stamp stores the GUID as received, which is why the GUID compare stays case-insensitive.

Adding `noah_es` makes it a known code. Reject it as `org.ehr_system` in [orgController.ts](apps/api/src/controllers/orgController.ts) (`validateEhrBinding`) and in [createOrgFromScenario.ts](apps/api/src/services/orgs/createOrgFromScenario.ts) (`validateEhrBinding`). Both today accept any code in `EHR_SYSTEM_BY_CODE`.

Lookup order, because prod Suno rows almost certainly have a null GUID:

1. GUID, including deactivated rows.
2. `PatientNo` equal to `ehr_id`, only after the confirmation above.
3. Exactly one active row with the same normalized given name, family name, and birth date, and a null GUID. Birth date is the `DATE_FORMAT` date part. Do not pass it through `Date`. A deactivated row with the same name and birth date is not a candidate.
4. Otherwise insert. `ehr_system` is `noah_es`. `ehr_id` and `noah_patient_guid` are the lowercase GUID.

A chart with no birth date skips the name-and-birth-date step. This rule is ES-only. Look up the name-only index: active rows with a null GUID. Insert a new `noah_es` patient when none match. When one or more match, count it ambiguous, keep the capture, and write no measures. Record this rule on the increment page. A practice without Suno would otherwise keep that patient as a capture forever.

The index from migration `1745645100019` on `(org_id, noah_patient_guid)` is not unique. Two rows with the same GUID, or more than one name-and-birth-date match: count the patient ambiguous, keep the patient capture, create no patient, and write no measures for that patient.

A matched Suno row keeps its `ehr_system` and `ehr_id`. Stamping the GUID is the only identity write. Fill null demographic columns only, and write only those columns. The resolver loads a partial `CdrPatient` (id, slug, identity, names, birth date), so a broad `save` of that entity can null columns it never loaded. Do not write `api_source_updated_at`, `shared_fields_source_updated_at`, or `csv_source_updated_at`. Suno's channel precedence depends on them.

A `noah_es`-owned row is overwritten from the current chart on a later harvest. A field missing from the chart leaves the column as it is.

Copy only columns `cdr_patient` already has, and only when the value is a string or a date the column already stores: given name, family name, middle name, birth date, email, phone, address. A numeric Noah gender, title, or phone type stays in the capture. Do not add a code map or an SSN column. `phone` is `varchar(20)`, `state` is 32, and names are 100. A value that does not fit is skipped and counted. Do not truncate it, and do not fail the insert.

Run stats for match: by GUID, by `PatientNo` when that step is on, by name and birth date, created, created without a birth date, and ambiguous.

Name spelling that differs between Suno and Noah still creates a duplicate on the first harvest. That risk is broader than a later Suno sync. Record it on the increment page. This increment does not merge those rows.

## Measures

One writer. `upsertMeasureRow` in [noahClinicalUpsert.ts](apps/api/src/services/cdr/noahClinicalUpsert.ts) still writes the slim capture for Suno and Knowledge Base. ES calls the same function with `prewrittenCapture` set to the full action capture that has already committed, and that option skips the slim capture. Lookup, `mergeNoahMeasureByRank`, save, and `CDR_AUDIT_ACTIONS.patientMeasure.create` stay in that one function.

Lookup uses the patient row's `ehr_system` in the ES writer, in KB `findContentDedupCandidate`, and in the Suno and KB `upsertMeasureRow` lookup. `org.ehrSystem` misses a measure stored under `noah_es`, so a later Knowledge Base import would insert a second row.

The measure's `ehr_id` is the action GUID. `ehr_record_kind` on the action capture is `patient_action`. `raw_payload` is the action body after the size cap, including `PrivateData` when HIMSA sends it.

Before insert, run the Knowledge Base content match on this patient and type: content hash, then a single row in the ±60 second window, limited to `noah_source = 'noah_kb_export'`. When one row matches, set its `ehr_id` to the action GUID and rank-merge ES over it. Do not insert a second row. The window compares `observedAt`. Knowledge Base parses local action times with the practice timezone, and ES times are likely UTC. The fixture for this move uses a local KB time and a UTC ES time for the same action, and the KB row is moved rather than duplicated.

Load the patient's visits and devices and call `resolveVisitForMeasure` and `resolveDeviceForMeasure`. When ES outranks, `mergeNoahMeasureByRank` returns the incoming row whole, including null links. When the resolver returns null, pass the existing visit and device ids into the merge so a full replace does not clear them. That is also how an ES measure on a Suno patient keeps its Suno visit.

Recognized public data is audiogram, real-ear, tympanometry, and speech, the documents those builders already accept. Fitting, journal, questionnaire, and anything else stay capture-only and are counted. If the first live QA action is not that document, the harvest still finishes with captures and zero measures. The mismatch is a run stat, not a failed run. Do not widen the Suno or Knowledge Base builders to accept an ES wrapper.

Replacing a Suno measure assumes the ES action GUID equals Suno's `action_id` (`extractNoahCanonicalActionId`). Production has no Suno measures to compare. Record that assumption on the increment page and verify it on the first practice that has both.

A full ES replace drops keys that exist only in Suno's `privateBlob`, such as masking levels. [noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md) already accepts that for Knowledge Base. Carry the same line onto the increment page.

The R0 row "NOAH measure `data` fill is top-level keys only" in [engineering-standards.md](docs/dev/engineering-standards.md) accepts a lower source filling null top-level `data` keys. Null visit and device links filled from a lower source are documented in [noah-suno-data-fidelity.md](docs/noah-suno-data-fidelity.md), not in that row. This increment does not change `mergeNoahMeasureByRank`. Whether "do not overwrite" should also forbid mixing keys from two sources is open for Mark. A yes would change the merge for every source. Record that on the increment page, citing both. Do not decide it here.

## Operator surface

Start the harvest through `launchAttendedIngestWork` in [orgIngestLease.ts](apps/api/src/services/cdr/orgIngestLease.ts). The attended lease is taken before the `running` row exists and renewed while the work runs. Call `lease.throwIfAborted()` before each patient. If a stale-lease takeover has taken the org, the harvest stops writing instead of racing the new holder. Reuse `sendIngestLaunchProblem` from [orgEhrConnectionController.ts](apps/api/src/controllers/orgEhrConnectionController.ts) for the start route. It already maps `OrgIngestBusyError` to 409 and `IngestAcceptingClosedError` to 503. Do not re-map those two. The lease is per org, so an ES harvest and a Suno sync on the same practice run one at a time. Both write `cdr_patient`. A long backfill makes the scheduled Suno harvest skip that practice with `already-running` until the backfill finishes. That is intended. Say so on the increment page and in the operator doc.

Do not add a button that marks a run failed. `interruptInFlightIngests` marks in-flight work on SIGTERM, `interruptStaleRunningIngests` sweeps at boot, and a stale lease can be taken over. With more than one API task, the page cannot tell a dead run from one alive on another task.

`createHarvestHeartbeat` flushes live counts. That write is both the counts the page shows and the liveness the sweeper checks. Run statuses stay `running`, `succeeded`, `partial`, `failed`, and `interrupted`. `import_mechanism` stays `api_harvest`. The run's `ehr_system` is `noah_es`.

Keep counts in `errors_summary` in a fixed shape, alongside Suno's `records_seen_by_kind`, `records_written_by_kind`, and `records_skipped_by_kind`. Include patients, actions, measures, capture-only actions, skipped denied types, fields omitted for size, the match counts, ambiguous, and failures. Statuses and counts only. No ids and no bodies.

Audit with `CDR_AUDIT_ACTIONS.ingestionRun.start` and `ingestionRun.finish`, plus the per-measure create audit from the core writer.

On [NoahEsConnectionPanel.tsx](apps/web/src/components/admin/orgs/NoahEsConnectionPanel.tsx), Harvest is available when the connection is connected, full or partial. The API client in [packages/api-client/src/noahEs.ts](packages/api-client/src/noahEs.ts) gains a start-harvest method. The latest run is added to the existing `GET /api/orgs/:slug/noah-es-connection` response: counts only, no patient name or id. The panel shows loading, running with polling, empty, error, and 409 busy. Reset that query on the existing org-switch path. Guard matches Increment-001: platform operator, practice org, `requirePhiAccess`. A network org has no page and the route denies it.

## Docs and tests

- With the build, write `FEAT-50 Increment-002.md` in the FEAT-50 requirements folder, plus a decision-log line for the three decisions above. Also record: the no-birth-date insert rule, that `PatientNo` matching stays off until it is confirmed equal to Suno's patient id, and that a long backfill makes scheduled Suno harvest skip that practice. Record as open or accepted: the source-mixing question (citing both the R0 row and the fidelity doc), the action-GUID equality assumption, the `privateBlob` fidelity residual, the size-cap omission, and the name-mismatch duplicate risk. Blackhat reviews the branch.
- Update [docs/noah-es-api-integration.md](docs/noah-es-api-integration.md) phase 2, then `pnpm updocs`.
- Tests use inline synthetic fixtures:
  - The patient body, including `Ssnumber`, is on the capture and not on `cdr_patient`.
  - An unrecognized action stores one full capture and no measure, and no slim capture.
  - A GUID match does not create a second patient and does not change that row's `ehr_id`. A GUID match on a deactivated patient reuses that row.
  - A deactivated row and an active row share a name and birth date, and the active row is the one matched. Knowledge Base import gets the same active-only demographics match, and still returns `skipped_no_dob` without creating a patient.
  - Two GUID rows, or two name-and-birth-date matches, create nothing and count as ambiguous. The duplicate-GUID case goes through the shared resolver, which today keeps only the last row in `guidIndex`. `noahKbExportPatientResolve.test.ts` covers that shared change.
  - A chart with no birth date inserts a `noah_es` patient when no active null-GUID row has that normalized name, and counts ambiguous when one does. An existing `noah_es` row with the same name and a different GUID does not make it ambiguous.
  - An action GUID outranks an existing Suno measure, looked up by the patient row's `ehr_system`. An ES full replace keeps the existing visit and device links.
  - A Knowledge Base-only measure is moved to the action GUID and not duplicated, including when the KB `observedAt` is practice-local and the ES time is UTC for the same action. A later Knowledge Base import on a patient created from Noah does not duplicate the ES measure.
  - A 401 mid-run fails the run. A 403 on one action is counted and the run continues. One failed patient yields `partial`. Five consecutive failures yield `failed`. A patient clears that streak only when the chart and the action list were both read. An ambiguous patient does not clear it. A saved row followed by a failed action list still counts.
  - A page that adds no new ids stops the run.
  - An oversized nested string is omitted, counted by path with no value in the count, and the measure is projected from the stored capture. The second harvest increments `seen_count`.
  - A lost lease mid-run stops further writes.
  - A non-operator, `canAccessPhi=false`, a network org, and a practice that is not connected are denied. A start while a Suno sync holds the org lease returns 409.
  - `noah_es` is rejected as `org.ehr_system`.
  - The Harvest button states and the counts-only display.

## Out of this increment

Webhooks, signature verification, and a queue. Care signup. Write-back. Turning Suno measure harvest back on. Merging two patient rows that did not match. Changing `mergeNoahMeasureByRank` so a lower source cannot fill null keys. S3 archival of `raw_payload`. A Noah code map for title, gender, or phone type. An SSN column or any special SSN redaction.
