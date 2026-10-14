---
name: NOAH ES webhooks
overview: Built in the working tree. Increment-003 is the public NOAH ES webhook receiver and fetch-on-event drain in ADR-0015. The event path stores a complete current capture and its projection without extending Suno or KB coupling. ADR-0016's source cutover stays a later increment. SQS stays declined.
todos:
  - id: spec
    content: Update ADR-0015 condition 10 with the write-side echo obligation, fold the 401, collapse class, and echo table into the ADR, then write FEAT-50 Increment-003. Manifest pages do not link to the ADR.
    status: completed
  - id: subscription
    content: Encrypted event secret, connection columns, and HIMSA subscription POST on connected Refresh grant
    status: completed
  - id: receiver
    content: "Public /webhooks/noah-es/:connectionSlug receiver: raw body, challenge, HMAC, rate limit, dedupe insert, 200 only after commit"
    status: completed
  - id: drain
    content: In-process drainer that does not call persistAction. Event lease, echo suppression, read-only HIMSA client, collapse class with cap 1, SIGTERM. Patient matching uses harvest's rules through a targeted lookup. No KB measure move or new rank merge.
    status: completed
  - id: catchup
    content: Light noah_es.drain_events kind. Catch-up walks orgs sequentially (batch of 8), separate from the event-lease concurrency cap, and passes the work-queue holder into runPass.
    status: completed
  - id: session-column
    content: Project ehr_session_id during ES projection and from the Suno slim capture, backfill once, and stop Bullseye and ASI from reading raw_payload. Capture and projection commit in one transaction.
    status: completed
  - id: current-raw
    content: For NOAH ES only, null prior raw_payload after the new version is projected. superseded_at marks the current row. Suno and KB captures stay as they are.
    status: completed
  - id: operator
    content: Backlog, subscription state, and last_event_received_at on the practice page. Zero backlog is not health. Alarm when connected but not registered.
    status: completed
  - id: tests
    content: Synthetic fixtures only. ADR-0015 tests, plus dropped-string-recorded-on-capture, Bullseye-does-not-read-raw, and capture-without-projection. Session column, one current raw payload, and subscription liveness stay.
    status: completed
isProject: false
---

# Increment-003 — NOAH ES webhooks and incremental sync

Architecture for the receiver is [ADR-0015](docs/adr/0015-noah-es-webhook-event-receiver.md) (Mark, 2026-10-01). What Quiver keeps from a NOAH action is [ADR-0016](docs/adr/0016-noah-es-primary-clinical-source.md) (Proposed, 2026-10-02) and [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md). This increment is built in the working tree. It does not include the source cutover. It does not reopen SQS, the 30-minute queue as the fast path, or a new worker service.

Two gates:

- **Before merge to `master`:** Blackhat reviews the increment as built, the same way Increment-001 and Increment-002 were reviewed. The amended ADR-0015, `FEAT-50 Increment-003.md`, and the branch are that packet. Build does not wait on the review.
- **Before the route is deployed:**
  ADR-0015 condition 1 is only half met. A failed insert returns 503, and that is a safe answer only if HIMSA redelivers a non-2xx. FEAT-50 §9 still lists webhook retry as open. Do not deploy until HIMSA confirms that in writing. If the answer is that they do not retry, stop. Recording the raw body before validation is a different design, not a patch on 503.

Out of scope, same as Increment-002: Care signup, PatientNo matching, certification, and US production hosts (BH-A4). Deletion events are not applied to the CDR. Requirements §6 follow-ups, not this increment: the per-action format census (Increment-005 manifest), the re-project job, manufacturer private-data readers, Suno-measure retirement and the re-harvest migration, and moving HIMSA parsers out of `cdr/adapters/suno`. Do not add new HIMSA code under that folder. Do not add reconciliation, a per-patient manifest, deletion handling, or journey snapshots. Those stay Increment-005 and the open items. No S3 path in this increment, neither for an oversized string nor for superseded payloads. NOAH ES is the system of record. Quiver keeps current state, its projections, and its own access audit. It does not keep a second changelog of NOAH data. Demographics write is a separate feature and is not built here. That absence is not what keeps the event path read-only. ADR-0015 condition 10 is in this increment: the echo key, both echo tests, and a test that no drain handler calls a NOAH write. The same condition, amended before drain code, is the write feature's done bar: insert the echo row before the HIMSA call. BH-A2 still gates that feature. The certification sequence can land that client before webhooks ship, and the drain test has to fail if the drain starts calling it. Measure semantics are [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md). [docs/dev/noah-suno-data-fidelity.md](docs/dev/noah-suno-data-fidelity.md) is a research record and is not an operator-docs page.

```mermaid
sequenceDiagram
  participant Himsa
  participant Receiver
  participant Aurora
  participant Drainer
  Himsa->>Receiver: POST array of events
  Receiver->>Receiver: HMAC over raw body
  Receiver->>Aurora: insert noah_es_event
  Receiver-->>Himsa: 200
  Receiver->>Drainer: kick after the response
  Drainer->>Himsa: GET allowlisted Href
  Drainer->>Aurora: capture and projection, one transaction
```

## What this increment adds beyond the ADR sketch

The ADR's SQL and service signatures are illustrative. These locks fill the gaps it left.

**Subscribe when the practice is connected.** After Refresh grant lands `connected_full` or `connected_partial`, Quiver generates a secret, stores it encrypted, and POSTs the HIMSA event subscription. The endpoint is `${API_PUBLIC_BASE_URL}/webhooks/noah-es/${connectionSlug}` from [getApiPublicBaseUrl](apps/api/src/config/env.ts). Registration is skipped when that origin is not public https (local `http://localhost:3000` cannot pass HIMSA's challenge). The page then shows events as not registered. No second operator button. A later Refresh grant retries a failed registration. A failed subscription POST does not fail Refresh grant and does not change the saved grant.

The secret is generated once and reused. A retry must not rotate it, or a delivery already in flight would fail the signature check. Store the registered endpoint URL (it is public) next to the subscription id. PUT only when that URL or the subscribed type list differs. When the practice leaves connected, try to delete the subscription. If the delete fails, later deliveries still take the ADR's 200-and-drop path.

The challenge runs inside HIMSA's subscription POST, on this same API. The challenge handler does no HIMSA call, so Refresh grant cannot deadlock on itself. The collection path comes from the QA swagger, not a path made up here.

Secret purpose `noah_es_connection.event_notification_secret`, subject the connection slug, same pattern as `noah_es_connection.grant_snapshot` in [NoahEsConnection.ts](apps/api/src/entities/NoahEsConnection.ts). New columns: subscription id, registered endpoint URL, and the ciphertext. The id and URL are not secrets; the ciphertext never appears on the DTO.

Subscription body: `webhookVersion: V2`, `maxEventsPerWebhookRequest: 10`, `rtmApi: false`, no data-type filter (Increment-002 stores every action and skips denied types at fetch). Event types we set `eventApi: true`:

- `PatientCreated`, `PatientDataChanged` — chart only
- `ActionCreated`, `ActionUpdated` — one action
- `AppPermissionsUpdated` — grant snapshot only

Confirm those names against the QA swagger at build time. If HIMSA uses a different patient-change name, subscribe to that name and point it at the same handler. Do not subscribe to delete events. An event type we do not handle is stored `ignored` and still returned 200, per the ADR.

**Fetch stays on the signed href.** [allowlistedHttpsUrl](apps/api/src/services/noahEs/allowlist.ts) plus the private-address check in [webhookDestination.ts](apps/api/src/services/marketing/webhookDestination.ts): https, host equal to that connection's `api_base_url` host, no redirect, private and metadata addresses refused. A rejected href fails that event. It is not rewritten to a URL we invented. An action handler may set `dataFmt=500` on that same host and path, because Increment-002's action GET without it has null public data. The `500` response is assumed to carry private data (fitting data always, the action-level slot likely), and the capture already stores it whole. Processing it is the separate private-data projection slice (FEAT-50 Requirements §6), which runs in the shared projection code, so the event path picks it up without changes here. Use the same action request builder as harvest. Do not add a second fetch in another `dataFmt` in this increment; that waits on the slice's presence counts. A patient handler GETs the href as the chart. Harvest today never does that GET — [openPatient](apps/api/src/services/noahEs/NoahEsApiClient.ts) only returns a boolean for the probe — so the client grows a chart read. Its body is captured and matched as described under "Patient matching" below.

Take the reference whose `Rel` is `self` and whose `Href` is non-null. Index 0 is often `selfLegacyId` with a null href. No usable `self` href fails that event with `href_missing`. The event's `TenantId` must equal the connection's tenant id; a mismatch is `tenant_mismatch` and is not fetched.

**Action without a local patient.** If `persistAction` has no patient row, one chart GET is allowed only when the allowlisted path contains that connection's tenant id and a patient id. Otherwise the event fails with a sanitized code and stays retryable. No practice-wide search.

**One fetch per resource in a claim batch.** Many `ActionUpdated` rows for the same action share one GET. Every row in the group gets that outcome.

**`AppPermissionsUpdated` does not run the connection-check probe.** It refreshes the cached grant only. The probe reads a patient; this event must not.

**The event path never writes to NOAH (ADR-0015 condition 10).** Every handler fetches current state and projects it. None may call a NOAH write endpoint. The drainer's HIMSA client type exposes only reads (chart, action, app connection). A test fails if a handler calls anything else, from the first commit of the drainer, whether or not a write client exists yet.

Quiver's own later demographics writes will notify this same receiver. Store `correlation_id` on `noah_es_event`. Add `noah_es_write_echo` (connection, correlation id, patient resource id, `expires_at`). This increment creates that table, reads it, and deletes expired rows from the catch-up tick. A matching correlation id is recorded `ignored` with outcome `self_echo` and is not projected. The event row stays, so an echo is not a vanished event. If HIMSA omits the correlation id, the fallback is an unexpired echo row for the same connection and patient resource. The TTL is the code constant `NOAH_ES_ECHO_TTL_MS` (10 minutes). The patient resource id is PHI-adjacent and follows the same no-log rule. A real change marked `self_echo` is the ADR's reopen trigger. Do not add event ordering. Delivery order does not matter, because each handler reads the current `Href` rather than applying a delta.

The write that fills the table is not this increment, and a test that inserts a synthetic row does not make that write do it. Before any drain code, amend ADR-0015 condition 10 so the obligation sits on the write feature: a NOAH write that can generate a webhook is not done until it inserts `noah_es_write_echo` for the correlation id it sent, the connection, and the patient resource, with `expires_at` set from `NOAH_ES_ECHO_TTL_MS`, and it does that insert before the HIMSA call. The write increment's own test fails if the insert is missing. BH-A2 still gates that feature. This plan's suite stays responsible for the read side, including the fallback.

**Collapse does not use the attended lease, and it is capped.** `beginAttendedOrgIngestLease` acquires with `countTowardCap: false`, so routing a burst through it would start uncapped full harvests on the API. Above `noahEs.eventBurstCollapseThreshold` (default 200), the pass releases the `event` lease and starts the existing Increment-002 backfill under a new lease class `collapse`, cap `noahEs.maxConcurrentCollapses` (default 1), not counted in the Suno scheduled caps. The class name is `collapse`, so the lease table does not call machine-triggered work attended. If that acquire fails, rows stay `pending`. Rows are marked `collapsed` only after that run finishes `succeeded` or `partial`. A failed or unstarted harvest leaves them `pending`. There is no second, watermarked ES harvest. The full walk stays in-process, the same place operator Harvest already runs. It does not move onto the 30-minute work-queue tick, and the API role does not gain `ecs:RunTask`. One collapse at a time is the cap. API p95 moving because of it is the existing ADR-0015 revisit trigger.

**Catch-up kind is not heavy, and it does not share the 8-row drain.** [scheduledWorkWeight](apps/api/src/services/workQueue/scheduledWorkPayload.ts) returns `heavy` for every known kind, and the tick then takes a `background` lease. ADR-0015 forbids that class for events: one `background` holder can block the platform, and the org lease is one row, so a tick that already holds `background` cannot also hold `event`. `noah_es.drain_events` is `light`. Its handler calls `runPass`, which acquires class `event` on [CdrOrgIngestLease](apps/api/src/entities/CdrOrgIngestLease.ts).

[listDuePendingWork](apps/api/src/services/workQueue/scheduledWorkQueue.ts) defaults to 8 rows. Putting event orgs into that list would let VCP work starve a backlog for another half hour. In [runWorkQueueTick](apps/api/src/services/workQueue/runWorkQueueTick.ts), after `reclaimStaleRunningWork` and before the existing `drainDue`: delete expired echo rows, reclaim stale `noah_es_event` rows, read HIMSA subscriptions that are due under `noahEs.subscriptionCheckIntervalMinutes`, enqueue one `noah_es.drain_events` row per org that has due pending events (empty payload, no ids), then drain that kind only. The tick's `drainDue` awaits each item, so this limit is a batch size, not concurrency. It is `noahEs.eventCatchUpOrgBatch` (default 8), the same size as the existing work-queue page. `noahEs.maxConcurrentEventDrains` (default 2) stays the cap on simultaneous `event` leases across API tasks. It is not the catch-up batch. The existing two `drainDue` passes stay as they are. That is the floor, up to 30 minutes, when the API process did not drain.

**Attempt cap is a code constant** (5), not a platform setting. `last_error` is a sanitized code.

## Receiver

Mount in [app.ts](apps/api/src/app.ts) before `express.json()`, at `/webhooks/noah-es/:connectionSlug`, with `express.raw({ type: 'application/json', limit: '512kb' })`. The router does not call `next()`. Not under `/api` or `/guest`. No `requireOperator`, `requireFeature`, or `requirePhiAccess`.

Order on POST: body cap, then an IP rate limit (same store as the auth limiters, before any slug lookup), then load connection by slug, then verify. The compare is `timingSafeEqual` of the raw-body HMAC-SHA256, base64, against `X-Hub-Signature`. An optional `sha256=` prefix is stripped; any other prefix is a bad signature. Then the per-connection rate token (`noahEs.webhookMaxPerConnectionHour`, reusing `consumeRate`), then one `INSERT ... ON DUPLICATE KEY UPDATE` for the whole array, then 200. A failed insert is 503. Unknown slug, missing secret, and bad signature all return 401 with the same empty body and write nothing. A 404 would confirm which slugs exist on a public route. HIMSA treats any non-echo as a failed handshake, so the challenge uses 401 for an unknown slug too and does not reflect the value. This is a deliberate divergence from the ADR sketch's 404. Response timing is not equalized in this increment. A content type other than `application/json` is 415 and writes nothing. A signed body that is not a JSON array is 400 and writes nothing. A valid signature for a deactivated or not-connected practice is 200 and writes nothing. Kick only after the response, and only when `accepted > 0`. Kick does not register when [isAcceptingNewIngest](apps/api/src/services/cdr/ingestRunRegistry.ts) is false; those rows stay `pending` for the catch-up. The pass registers in `ingestRunRegistry` so shutdown is not a bare `void`. Do not log the body, the signature, or the challenge. CORS already allows a missing `Origin`, which is what HIMSA sends; do not require an Origin on this path.

GET `?challenge=` for a known connection echoes the value as `text/plain` with `X-Content-Type-Options: nosniff` and a restrictive CSP. A challenge longer than 256 characters is 400 and is not reflected. Rate-limited by IP. The challenge value is not logged. Unknown slug is 401 and is not echoed.

Dedupe key is `(connection_id, notification_event_id)` from each array element. A v2 batch is not rejected because the singular `X-Message-ID` header cannot equal every element.

`resource_id` and `href` are PHI-adjacent. They stay out of logs, `last_error`, error payloads, and audit `details` (R7.2).

## Drain

One pass per connection per task. A second kick is a no-op while that pass is in flight; the pass re-reads pending rows before it exits. Cluster cap is `noahEs.maxConcurrentEventDrains` (default 2), counted on the `event` lease class, not `workQueue.maxConcurrentHeavy`. Claim batch default 25. A failed lease leaves rows `pending`.

`runPass` takes the holder from its caller, as the ADR sketch does. The API kick passes [getApiIngestLeaseHolder](apps/api/src/services/cdr/orgIngestLease.ts), not `api-${pid}` alone. Every Fargate API task is PID 1, so a pid-only holder would release the other tasks' leases on shutdown. The catch-up tick passes its own holder, `work-queue-${pid}-${timestamp}` from [jobs/work-queue/run.ts](apps/api/src/jobs/work-queue/run.ts). [shutdownWorkQueue](apps/api/src/services/workQueue/runWorkQueueTick.ts) releases leases for that holder. An `api-…` holder minted inside the work-queue task would not match, and SIGTERM would leave the `event` lease until the TTL. The event pass acquires with `leaseMs` of 2 minutes and renews every `ATTENDED_LEASE_RENEW_MS` (30 seconds). The default lease is 6 hours, and a dead holder on that TTL would block the org until then. A lost lease stops the pass and returns not-yet-finished claimed rows to `pending` without counting them as failures. Takeover of an expired `event` lease does not wait on [STALE_RUNNING_INGEST_MAX_AGE_MS](apps/api/src/services/cdr/staleIngestRuns.ts) (also 6 hours). A fresh `noah-es-event-drain` run is still protected by its own 30-second heartbeat. A `collapse` harvest keeps the 6-hour lease, because that walk is the same duration as operator Harvest.

A retryable fetch failure (429, 5xx, dropped connection) increments `attempt`, sets `available_at` from `Retry-After` capped at 60 seconds, and leaves the row `pending`. The same pass does not claim it again. The attempt cap then writes `failed`.

`SIGTERM` records the `cdr_ingestion_run` `interrupted` (`source_ref` `noah-es-event-drain`, `import_mechanism` `api_harvest`) and returns claimed rows to `pending` with `attempt + 1` before the database closes. A hard kill skips that hook. A `running` row is stale when `heartbeat_at` is older than `NOAH_ES_EVENT_HEARTBEAT_STALE_MS` (2 minutes), not [WORK_QUEUE_HEARTBEAT_STALE_MS](apps/api/src/services/workQueue/scheduledWorkPayload.ts) and not the 6-hour ingest window. The catch-up tick returns those rows to `pending` before it claims new work, and interrupts only the `noah-es-event-drain` run that stopped heartbeating. A 401, or a 403 on the token, ends the pass and leaves the rest `pending`. A 403 on one chart or action fails that row only, matching Increment-002.

Handlers are one descriptor table. PHI handlers call `appendAuditEvent` with a null actor, the connection's org, and counts or an outcome code — no resource id. `AppPermissionsUpdated` is audited as a grant refresh, not a patient read. New measures keep the existing harvest measure audit inside `persistAction`.

## Operator surface

Extend `NoahEsConnectionResponse` in [packages/types/src/noahEs.ts](packages/types/src/noahEs.ts) and the connection GET. The practice page ([NoahEsConnectionPanel](apps/web/src/routes/admin/orgs/[slug]/noah-es.tsx)) shows subscription state (`active`, `not_registered`, `failed`, `missing`), `lastEventReceivedAt`, and backlog counts: pending depth and oldest-pending age. No event list, no ids, no secret. Copy must not present zero backlog as healthy on its own. A registered practice with no recent event is quiet, not failed.

When oldest pending age exceeds `noahEs.eventBacklogAlarmSeconds` (default 3600), log a fixed line and alarm it the same way as `NoahEsAppConnectionCeiling` in [infra/modules/observability/main.tf](infra/modules/observability/main.tf). Alarm the same way when a connected practice is `not_registered` or `missing`. Copy must say changes usually appear within seconds, and can wait out a deploy, a full walk, or the 30-minute catch-up. Do not say real time.

Platform settings, all operator-editable, in [platformSettingsCatalog.ts](packages/types/src/platformSettingsCatalog.ts): `noahEs.maxConcurrentEventDrains`, `noahEs.eventCatchUpOrgBatch`, `noahEs.maxConcurrentCollapses`, `noahEs.eventBurstCollapseThreshold`, `noahEs.eventDrainClaimBatch`, `noahEs.webhookMaxPerConnectionHour`, `noahEs.eventBacklogAlarmSeconds`, `noahEs.subscriptionCheckIntervalMinutes` (default 360). The 2-minute heartbeat, the 2-minute event lease, the 10-minute echo TTL, and the attempt cap stay code constants.

## Raw capture and current state

The connection exists so Bullseye can run on accurate NOAH ES data while the patient is still in the office. A later journey shows change over time from snapshots of Quiver's outputs, not from a second copy of NOAH's history. [ADR-0016](docs/adr/0016-noah-es-primary-clinical-source.md) is the source decision. This increment takes only the parts that make the event path safe. The cutover that retires Suno measures is a Requirements §6 follow-up.

### The event path does not extend Suno or KB coupling

[persistAction](apps/api/src/services/noahEs/NoahEsHarvestService.ts) calls [NoahKbExportPatientResolver](apps/api/src/cdr/adapters/suno/noahKbExportPatientResolve.ts) and [pickKbMeasureToMove](apps/api/src/services/cdr/noahEsKbMeasureMove.ts), and the measure write still goes through rank merge. Those calls stay on the harvest path until the ADR-0016 cutover removes them. The event drain does not call `persistAction`. It does not call `pickKbMeasureToMove` or any new rank-merge or identity-window logic. A shared helper may write the capture and the projection. The KB measure move and rank calls stay in the harvest service. Do not add more.

**Patient matching is not KB coupling, and the event path uses harvest's rules.** `persistPatient` takes a `NoahKbExportPatientResolver`, which loads every patient in the org into memory and matches by NOAH GUID, then by name and date of birth (PatientNo matching stays off). That full-org load is fine once per harvest and too heavy once per event. The event path applies the same rules through a targeted lookup: the patient whose `noah_patient_guid` equals the chart's GUID; if none, active patients in that org with the same date of birth, compared on name with the resolver's own normalization. Extract the comparison so harvest and the event path share one implementation; do not write a second set of rules. Outcomes match harvest: one match fills the patient and stamps the GUID; no match creates the patient; more than one match is `ambiguous`, creates nothing, and is recorded with that outcome (not retried). A chart without a date of birth creates only when harvest would. The capture and the patient write commit together, as they do today. The `event` lease is one per org, so two events for the same new patient cannot both create. Match counts and outcomes only; names and birth dates never reach logs or `last_error`.

### A dropped string is recorded on the capture

[capNoahEsPayload](apps/api/src/services/noahEs/noahEsCapturePayload.ts) replaces any string over 256 KB with null, hashes the reduced document, and counts the path only in the run's `errors_summary`. Keep the cap. The largest private blob in the KB samples is about 50 KB encoded, so it is not expected to fire. The gap is that a capture with a dropped string looks the same as one where HIMSA sent null, and the run summary is the only trace (R0.4).

Add a nullable column on `cdr_source_capture` holding the omitted key paths (key names only, never values), set whenever `capNoahEsPayload` drops something, on harvest and the event path alike. A null column means nothing was dropped. Hashing stays as it is, so a repeat still only bumps `seen_count`. No S3, no `archive_uri`. If the cap ever drops a field Quiver needs, revisit the cap.

### Session id is a projected column

`cdr_source_capture.raw_payload` is read by ingest and projection code only. Compute, display, and journey code read projected columns. A field active code needs is a projected column, not a raw-payload lookup. Measure meaning is [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md).

[noahSessionIdFromCapturePayload](apps/api/src/services/bullseye/noahSessionFromCapture.ts) reads `raw_payload._session.session_id`. That wrapper is the Suno slim capture ([sunoNoahActionSlimCapture.ts](apps/api/src/cdr/adapters/suno/sunoNoahActionSlimCapture.ts)). An ES action capture is the HIMSA action body ([adaptNoahEsStoredAction](apps/api/src/cdr/adapters/noahEs/noahEsActionProject.ts)). It has no `_session`, so the read returns null. [bullseyeComputeLoad.ts](apps/api/src/services/bullseye/bullseyeComputeLoad.ts) and [asiComputeLoad.ts](apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts) then skip the session filter and group every REM in the visit. That is a defect in the primary workflow and it is in scope here.

Add `ehr_session_id` on `cdr_patient_measure`, next to `ehr_id` and `ehr_system`. ES projection sets it from the session the action was fetched under. Harvest already has that id ([noahEsHarvestLoop.ts](apps/api/src/services/noahEs/noahEsHarvestLoop.ts)). The event path parses it from the allowlisted action href, path `/Patients/{patientId}/{sessionId}/action/{actionId}` ([noahEsActionUrl](apps/api/src/services/noahEs/noahEsHarvestHttp.ts)). Do not read it out of the action body, and do not add HIMSA parsing under `cdr/adapters/suno`. The Suno slim-capture writer still copies `_session.session_id` onto the column, so existing Suno measures keep a session filter after Bullseye stops reading raw. That copy unwraps Suno's own envelope. An action href with no session segment fails that event with `session_missing` and does not project. A patient-chart event does not set a measure session id.

Backfill existing measure rows from their captures once, in a data migration or a one-off script. Suno rows take `_session.session_id`. ES rows take `sessionId` / `SessionId` from the stored body when it is present, and stay null when it is not. That backfill is the last time active-adjacent code reads raw for this field. After it, both compute loads use the column and drop their `CdrSourceCapture` reads. `noahSessionIdFromCapturePayload` may remain only inside projection and backfill code.

### Capture and projection are one transaction

Chosen: one transaction, not a `projection_failed` flag. [ADR-0016](docs/adr/0016-noah-es-primary-clinical-source.md) says a capture and its projections never disagree. A flag that leaves an unprojected capture is that disagreement, and the catch-up would be retrying a row instead of the event.

Today `persistAction` commits the action capture, then writes the measure in a second transaction. Harvest and the event path both stop doing that. The capture insert and the projection decision commit together. A recognized measure is written in that transaction. A `capture_only` outcome (unrecognized action, denied type) is a finished projection, not a missing one. If projection throws, the capture rolls back and the event stays `pending` for the catch-up. A capture row with no projection decision is a defect.

`cdr_patient_measure` is current state per NOAH action, keyed on org, `ehr_system`, and `ehr_id`, and updated in place. Nothing in this increment may treat measure rows as history.

### One current raw payload per NOAH ES record

[upsertCdrSourceCapture](apps/api/src/services/cdr/CdrCaptureUpsert.ts) inserts on `UQ_cdr_source_capture_dedup`, which includes `payload_hash`. An unchanged payload bumps `seen_count`. A changed payload inserts a second full copy, and the old row keeps its copy. Webhooks make that routine.

Supersession runs only after the current version is captured and projected. For `ehr_system` NOAH ES only, set `raw_payload` to null on prior capture rows for the same org, `ehr_system`, `ehr_record_kind`, and `ehr_record_id`. Keep `payload_hash`, `first_seen_at`, `last_seen_at`, `seen_count`, and the run ids. Add `superseded_at`. The current row is the one whose `superseded_at` is null. Index `(org_id, ehr_system, ehr_record_kind, ehr_record_id, superseded_at)`. Do this in the same transaction, after the new capture and its projection succeed. Do not supersede Suno or KB rows. Do not archive superseded payloads to S3.

[mergeNoahMeasureByRank](apps/api/src/services/cdr/noahClinicalUpsert.ts) can leave a measure pointing at an older capture. Blanking that payload before Bullseye and ASI stop reading raw would change clinical output with no error. Supersession ships with or after the session column. It does not ship before. No grace window. Debugging uses the current raw payload, re-projection, and a refetch from NOAH.

The ADR-0015 amendment records the retention decision: NOAH is the system of record; Quiver keeps one current raw payload per record, its projections, and its access audit. Point-in-time history of Quiver's outputs belongs to future journey snapshots, not to raw captures.

### A dead subscription has no backlog

Pending depth cannot see a subscription that stopped. `last_event_received_at` on the connection is set when a delivery is accepted. The catch-up tick also reads the subscription from HIMSA for connected practices and checks that it exists and targets the registered endpoint URL. The tick already runs every 30 minutes; the read runs only when `subscription_checked_at` is older than `noahEs.subscriptionCheckIntervalMinutes`. A quiet practice is silent too. The HIMSA read is what separates quiet from dead. A connected practice with no subscription, or a subscription pointed at a different URL, is `missing`. A registered quiet practice is not alarmed as failed.

### Disconnect keeps Quiver's copy

Revoke and deactivate change connection and token state only ([applyNoahEsTransition](apps/api/src/services/noahEs/applyNoahEsTransition.ts)). Nothing under `services/noahEs` deletes captures or projections. Disconnect deletes the HIMSA subscription and stops ingest. It never deletes captures, projections, or `noah_es_event` rows. Say that in [docs/noah-es-connection-operations.md](docs/noah-es-connection-operations.md), which does not mention disconnect today, and run `pnpm updocs`. Removing data on request or by mandate is a Requirements §6 follow-up and is out of scope.

## Docs

- Amend [ADR-0015](docs/adr/0015-noah-es-webhook-event-receiver.md) before drain code, while it is still Proposed. Condition 10 gains the write-side obligation above, so a later demographics-write author meets it in the ADR rather than in this plan. Fold in the places this plan diverges from the current text: 401 for an unknown slug and a bad signature, the `collapse` lease class and its cap, `noah_es_write_echo` including the expired-row delete, and the retention decision (one current raw payload per NOAH ES record; projections and the access audit stay; journey snapshots are not this increment). Flip Proposed to Accepted in the change that ships the receiver, with that text already in place, so the ADR and the plan do not disagree.
- New SharePoint `FEAT-50 Increment-003.md`. The Requirements increment line already names ADR-0015 and this increment's scope; point it at the new page. The Solution Concept is historical and is not edited. Those SharePoint pages are not served at `/admin/docs`. Name the write-side echo obligation there too, in the increment's out-of-scope section, so the cert sequence sees it.
- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §6.1: the operator connection stays on `/api/orgs/:slug/noah-es-connection`. `/webhooks/noah-es/:connectionSlug` is a third unauthenticated plane. The signature is the authenticator. It is not a staff session and not the guest cookie. Unknown slug and bad signature are the same 401.
- [docs/noah-es-connection-operations.md](docs/noah-es-connection-operations.md): registration, backlog, latency, and that a burst becomes one backfill. Zero backlog is not, by itself, a healthy connection. Disconnect deletes the HIMSA subscription and stops ingest, and it does not delete Quiver's captures, measures, or event rows. The "no callback" line stays about approval only.
- [docs/noah-clinical-measures.md](docs/noah-clinical-measures.md) is the operator page for measure semantics. If `ehr_session_id` is described there, describe it in that page's own words. It is a manifest page, so it does not link to an ADR. Do not cite [docs/dev/noah-suno-data-fidelity.md](docs/dev/noah-suno-data-fidelity.md) from an operator page.
- [docs/secrets-and-encryption.md](docs/secrets-and-encryption.md): the new purpose.
- Identity, connection operations, secrets, and clinical measures are operator-docs manifest pages. Describe the behavior in their own words. Do not link to ADR-0015, ADR-0016, or any path outside the manifest. The ADR links stay in [docs/noah-es-architecture.md](docs/noah-es-architecture.md), which is not a manifest page.
- [docs/noah-es-architecture.md](docs/noah-es-architecture.md): in the change that ships the receiver, the phase 3 row becomes built, building block 7 (capture volume) records supersession as built, and the string-cap item in building block 8 records that drops are now stored on the capture. The rest of block 8 stays open.
- `pnpm updocs` for the manifest pages.

## Tests that would fail if this were missing

The four ADR-0015 names, plus the denial cases:

- Bad signature inserts no row and returns 401.
- The same `notification_event_id` twice inserts once and returns 200 both times.
- A failed insert returns 503, not 200.
- `SIGTERM` mid-pass leaves claimed rows `pending` with `attempt + 1`.
- A href on any other host is not fetched.
- A deactivated connection with a valid signature returns 200 and inserts nothing.
- A 401 ends the pass and leaves later rows `pending`.
- An unknown event type is `ignored`, not `failed`.
- `AppPermissionsUpdated` does not call the patient probe.
- The route is not mounted under `/api` (a request without a staff session still reaches the signature check).
- `Rel: selfLegacyId` with a null href is not the URL that gets fetched.
- A `TenantId` other than the connection's tenant is not fetched.
- A lost lease returns the row to `pending` rather than `failed`.
- A stale `running` row is claimable again after the heartbeat gap.
- Refresh grant still succeeds when the subscription POST fails.
- A handler that calls a NOAH write is a failing test, even when the only write client in the process is a stub.
- A `correlation_id` that matches `noah_es_write_echo` is `ignored` / `self_echo` and writes no capture, patient, or measure.
- A patient event whose GUID is unknown matches an existing Suno patient by name and date of birth, stamps the GUID, and creates no second patient. Two candidates is `ambiguous` and creates nothing. The test fails if the event path loads the org's full patient index or calls `pickKbMeasureToMove`.
- The same outcome when the correlation id is absent and an unexpired echo row matches the connection and patient resource. An expired row, or a row for a different patient, still fetches.
- Unknown slug and bad signature return the same 401 and the same empty body.
- A kick while `isAcceptingNewIngest()` is false leaves the row `pending` and does not register a pass.
- Two events for the same patient, delivered older-second, both fetch. Neither is dropped for order.
- Bullseye selects only same-session REM siblings for an ES-sourced patient with two sessions in one visit. The same test passes with every referenced capture's `raw_payload` set to null. The Suno equivalent still passes. A test fails if Bullseye's session grouping reads `raw_payload`.
- A string over 256 KB records its key path on the capture row. The test fails if a capture commits with a dropped string and no recorded path, and fails if a capture with nothing dropped records a path. Synthetic payload only. No `_sandbox` or `_localdata`.
- A capture cannot commit when projection throws. The event stays `pending`. There is no committed capture with neither a projection nor a rolled-back write.
- Two events that change the same chart leave exactly one non-null `raw_payload` for that record, with `payload_hash`, seen times, `seen_count`, and run ids still on the prior row. An unchanged refetch creates no row and only bumps `seen_count`. Superseding an ES record leaves Suno and KB captures for the same org untouched.
- A connection whose subscription HIMSA no longer has is unhealthy with zero pending rows. An accepted delivery advances `last_event_received_at`. A registered, quiet practice is not alarmed as failed.
