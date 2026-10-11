---
name: FEAT-50 cert follow-up
overview: Read-only HIMSA certification follow-up. Read Noah-Deprecated and Noah-Sunset-Date on every Noah ES API response and alarm on them. Subscribe to PatientDeleted, PatientMerged, and ActionDeleted, and apply those as soft-delete or merge. No patient write. DoNotRequest stays. Mark Gidman merges.
todos:
  - id: deprecation
    content: Read Noah-Deprecated and Noah-Sunset-Date on every Noah ES API response, log a stable ops line, and add the CloudWatch filter and alarm Mark applies.
    status: pending
  - id: schema
    content: Expand-only migration 1745645100115 for Noah lifecycle columns, action removed_at, event transmission_at, and guid/action tombstones. Re-check the number before opening the implementation PR.
    status: pending
  - id: subscribe
    content: Add PatientDeleted, PatientMerged, and ActionDeleted to the subscription list so the existing hash compare PUTs connected tenants. Do not subscribe to PatientFieldRequirementsUpdated.
    status: pending
  - id: handlers
    content: Drain handlers for soft-delete, merge, and action hide, with tombstones so a later harvest or create cannot resurrect a retired guid.
    status: pending
  - id: reads
    content: Hide deleted and merged-away patients from staff patient lists and search, hide removed Noah actions from the Noah tab, and return a deleted-in-Noah notice on patient detail.
    status: pending
  - id: marker
    content: Show the exact marker "Patient deleted in Noah" on the clinical chart and on Bullseye when that patient is opened by slug.
    status: pending
  - id: tests
    content: Unit tests for headers, signature, subscription body, and ordering, plus a MySQL integration test that rows remain after delete and merge.
    status: pending
  - id: docs
    content: Update the Noah ES architecture page and the connection operations page, then run pnpm updocs.
    status: pending
isProject: false
---

# FEAT-50 cert follow-up — deprecation headers and webhook delete/merge

Plan only. No application code in this change.

This is the read path. It does not add a HIMSA patient create or update, and it does not change `controlPatientManagement`. The catalog stays `DoNotRequest` ([ADR-0017](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md), [`packages/types/src/noahEsGrantCatalog.ts`](../../packages/types/src/noahEsGrantCatalog.ts)). `noahEsActionWrite` stays a local CDR write. The July worksheet must not promise a patient write.

Mark Gidman locked the delete and merge behavior for this slice. He merges the implementation PR. Do not merge this plan PR.

## What this slice is

Two gaps HIMSA is likely to flag on the July 2026 worksheet:

1. **Deprecation headers.** `NoahEsApiClient` never reads `Noah-Deprecated` or `Noah-Sunset-Date`. Read them on every Noah ES API response. When either header is present, emit one structured ops log and a CloudWatch alarm. Do not add an admin banner. After this, worksheet **1.1 #5** can be answered **Yes**.
2. **Webhooks v2 delete and merge.** Subscribe to `PatientDeleted`, `PatientMerged`, and `ActionDeleted`, and apply them in Quiver. `PatientFieldRequirementsUpdated` is log only. Do not subscribe to it, and do not change grants or patients if a notice of that type arrives anyway.

Signature verification, the `(connection_id, notification_event_id)` insert, and the in-process drain stay as [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) built them. These event types are new handler arms on that path, not a second receiver.

## Current-state survey

### Deprecation headers are ignored

[`apps/api/src/services/noahEs/NoahEsApiClient.ts`](../../apps/api/src/services/noahEs/NoahEsApiClient.ts) is the only HIMSA HTTP client. `himsaFetch` (line 582) returns the `Response` and callers read `retry-after` or `etag` only (`retryAfterHeaderMs` at line 573, subscription GET at line 362). Nothing reads `Noah-Deprecated` or `Noah-Sunset-Date`.

Noah API calls that must be covered, including non-2xx responses (the headers are on the response before the body is parsed):

- `appConnectionRequest`, `getCurrentDataAccess`
- `listPatients`, `listSessionPage`, `listActionPage`, `getAction`
- `putEventSubscription`, `readEventSubscription`, `deleteEventSubscription`
- `fetchEventResource` and `harvestSend` (the shared harvest/event GET/POST/PUT)

The IdP token POST (`bearer`, line 527) is not a Noah ES API response. Do not treat it as one. If that response happens to carry the headers, ignore them.

Existing Noah ES alarms are log metric filters on a stable `console.error` phrase, not `PutMetricData`. The phrases and alarms live in [`infra/modules/observability/main.tf`](../../infra/modules/observability/main.tf): `"[noah-es] app-connection ceiling"` (line 10) and `"[noah-es] event ingest unhealthy"` (line 39), the latter also filtered on the work-queue log group (line 96). Emitters: [`noahEsConnectionService.ts`](../../apps/api/src/services/noahEs/noahEsConnectionService.ts) lines 333 and 475, [`noahEsEventCatchUp.ts`](../../apps/api/src/services/noahEs/noahEsEventCatchUp.ts) line 173. There is no structured logger module. **R7.1** wants one; this slice follows the alarm pattern those two lines already use, and does not add a logger.

### Subscribed events stop at create and update

[`apps/api/src/services/noahEs/noahEsEventConstants.ts`](../../apps/api/src/services/noahEs/noahEsEventConstants.ts) lines 37–43 subscribe to `PatientCreated`, `PatientUpdated`, `ActionCreated`, `ActionUpdated`, and `AppPermissionsUpdated`. `noahEsEventHandlerKind` maps anything else to `ignored`. The drain then finishes the row `ignored` without a fetch ([`noahEsEventDrain.ts`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 244–248).

The unit test at [`noahEsWebhook.inc003.test.ts`](../../apps/api/src/services/noahEs/__tests__/noahEsWebhook.inc003.test.ts) lines 270–284 locks that set against a copy of HIMSA's `EventSubscriptionType` enum and asserts subscribed names do not match `/Deleted|Merged/`. That enum copy includes `PatientDeleted`, `PatientMerged`, and `ActionDeleted`. It does **not** include `PatientFieldRequirementsUpdated`.

[`noahEsSubscription.ts`](../../apps/api/src/services/noahEs/noahEsSubscription.ts) builds the HIMSA body from that constant (line 48) and hashes the sorted names (`noahEsSubscribedEventsHash`, line 25). `syncNoahEsEventSubscription` PUTs when the hash changes (lines 91–116). Call sites:

- Refresh grant, [`noahEsConnectionService.ts`](../../apps/api/src/services/noahEs/noahEsConnectionService.ts) line 656
- Catch-up, [`noahEsEventCatchUp.ts`](../../apps/api/src/services/noahEs/noahEsEventCatchUp.ts) line 249

No new subscription table is required. Widening the constant is what makes the next sync send the three new types. PUT still uses `If-Match` from the subscription ETag ([`NoahEsApiClient.ts`](../../apps/api/src/services/noahEs/NoahEsApiClient.ts) line 368). HIMSA's test call during that PUT still has to reach the existing receiver.

### Receiver and signature

[`NoahEsWebhookService.receive`](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) (line 59) rate-limits, loads the connection, decrypts the secret, and rejects a bad `X-Hub-Signature` with an empty 401 **before** JSON parse (line 90). [`noahEsWebhookSignature.ts`](../../apps/api/src/services/noahEs/noahEsWebhookSignature.ts) is HMAC-SHA256 of the raw body, base64, optional `sha256=` prefix. Unknown event types are still inserted. `normalizeEvent` (line 142) keeps one `resourceId` and the `Rel=self` href. It drops `TransmissionDate`. ADR-0015 as-built says the QA swagger does not describe the delivered event body.

Idempotency today is `UQ_noah_es_event_delivery` on `(connection_id, notification_event_id)` ([`NoahEsEvent.ts`](../../apps/api/src/entities/NoahEsEvent.ts) line 22). A replayed delivery inserts nothing. A second notice with a new id is a second row. Ordering is arrival order, not `TransmissionDate`.

The drain audits with `appendAuditEvent`, actor null, `resourceType` `noah_es_connection`, `details: { outcome }` only ([`noahEsEventDrain.ts`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 712–734). No patient name, chart, or Noah guid in `details`.

### Patients, actions, and what a delete would hit today

`cdr_patient` has `deactivated_at` ([`CdrPatient.ts`](../../apps/api/src/entities/CdrPatient.ts) line 175) and `noah_patient_guid` (line 42). There is no Noah deleted or merged column. Unique key is `(org_id, ehr_system, ehr_id)`, not the Noah guid.

Noah ES harvest creates a row with `ehr_system` = Noah ES and `ehr_id` = the guid, or it matches an existing Suno/KB row and only fills `noah_patient_guid` when that column is null ([`NoahEsHarvestService.ts`](../../apps/api/src/services/noahEs/NoahEsHarvestService.ts) lines 418–455 and 509–511). A later harvest or `PatientUpdated` calls `persistPatient` with no deleted check, so it would recreate or refresh a patient this slice had retired. That path has to learn the tombstone.

`noah_es_action_locator` ties an action id to `patient_id` ([`NoahEsActionLocator.ts`](../../apps/api/src/entities/NoahEsActionLocator.ts)). It has no removed column. `cdr_patient_measure.deactivated_at` exists ([`CdrPatientMeasure.ts`](../../apps/api/src/entities/CdrPatientMeasure.ts) line 83). `noah_source` distinguishes `noah_es_api` from other sources (line 55). Patient GET loads measures with no `deactivated_at` filter ([`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) lines 182–186).

Captures stay. Do not `DELETE` from `cdr_source_capture`. The Noah list treats a patient as Noah-backed when a current chart capture exists ([`noahClinicalReviewService.ts`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) lines 20–28).

### Lists and search that must hide a retired Noah patient

These are the staff lists and search this slice changes:

- Noah tab list and its `q` search, [`NoahClinicalReviewService.list`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) lines 81–94. It already hides `deactivated_at` unless `includeDeactivated`. Noah detail by slug does **not** check `deactivated_at` (line 118).
- Clinical patient list and search, [`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) lines 85–98. Same `includeDeactivated` switch. Bullseye's picker and the workflow patient field call this list through `useCdrPatients`.
- GET by slug does **not** filter `deactivated_at` (line 169). That is how a deep link still opens the chart. Keep that, and add the notice on this payload.

Do not filter invoices, visits, payments, or line-item lists. Those rows stay. Opening the patient chart is where the marker shows. [`LineItemList.tsx`](../../apps/web/src/components/clinicalReview/LineItemList.tsx) may still show a name on a financial row.

Event-path patient lookup matches a guid even when `deactivated_at` is set ([`noahEsEventPatientLookup.ts`](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) lines 27–28). A `PatientUpdated` after a delete would refresh the row unless the handler stops first.

### Where the marker can show

`useCdrPatient` is the patient-by-slug load. Screens:

- [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx) — the clinical chart. Measures (REM), visits, invoices, and payments render under this header.
- [`BullseyeView.tsx`](../../apps/web/src/components/bullseye/BullseyeView.tsx) — loads the same patient when a slug is selected.
- [`NoahPatientDetail.tsx`](../../apps/web/src/components/clinicalReview/NoahPatientDetail.tsx) — the Noah tab. A deleted or merged-away patient should not open here as a live chart.

VCP has no patient chart. Planner actuals are org aggregates over visits. There is no VCP screen that loads a patient slug, so there is no VCP banner to add. A later VCP patient drill-in that uses the patient detail DTO gets the flag without a second design.

### Migration number

Latest registered migration is [`1745645100114-NoahEsEventCreatedIndex.ts`](../../apps/api/src/migrations/1745645100114-NoahEsEventCreatedIndex.ts), class `NoahEsEventCreatedIndex1745645100114`, last entry in [`apps/api/src/db/data-source.ts`](../../apps/api/src/db/data-source.ts).

**Next free number: `1745645100115`.** File `1745645100115-NoahEsCertFollowup.ts`, class `NoahEsCertFollowup1745645100115`, registered immediately after `0114`.

**Renumber risk.** The prefix is a monotonic series, not a clock. Any other branch that lands `1745645100115` first collides. Re-list `apps/api/src/migrations` against current `master` immediately before the implementation PR and take the next free number if `0115` is gone.

`scripts/migration-lint.ts` rejects `DROP`, `RENAME`, `TRUNCATE`, and `ADD COLUMN … NOT NULL` without a default in `up()`, unless the file is marked `@migration-phase: contract`. This migration stays expand-only: nullable columns and a new table. Register the class or lint fails. CI job `migration-lint` runs `pnpm migration:lint`. `terraform-check` runs `terraform fmt -check`, `init -backend=false`, and `validate` for `infra/envs/test` and `infra/envs/prod` ([`.github/workflows/ci-pr.yml`](../../.github/workflows/ci-pr.yml)).

## 1. Deprecation headers

Add one function, called on every Noah API `Response` inside `NoahEsApiClient` before the body is read, including 4xx and 5xx.

Read `Noah-Deprecated` and `Noah-Sunset-Date` with `headers.get` (Fetch lowercases names). Treat a header as present when the value is non-empty after trim.

When neither header is present, do nothing.

When either is present, emit:

```text
[noah-es] api deprecated
```

Structured fields on that same line, no URL path and no body: `target` (`qa` or `us`, already on the client), `route` (a fixed family such as `app-connection`, `patients`, `sessions`, `actions`, `event-subscription`, `event-resource`), `httpStatus`, `deprecated` (the header value, truncated to a short token), `sunset` (the header value, truncated). Do not log the request URL. Patient and action URLs contain Noah guids, and **R7.2** forbids EHR identifiers in logs.

Dedupe in the process: one log line per `(target, route, deprecated, sunset)` for the life of the process. A harvest of a deprecated route must not write one line per patient. The alarm means "we have seen a deprecation," which is what 1.1 #5 asks. Reading still happens on every response.

CloudWatch, same shape as the ceiling alarm, in [`infra/modules/observability/main.tf`](../../infra/modules/observability/main.tf):

- Log metric filter on `/aws/ecs/${name_prefix}/api`, pattern `"\"[noah-es] api deprecated\""`, metric `NoahEsApiDeprecated`, namespace `Quiver/${env}`, value `1`.
- The same filter on the work-queue log group, because catch-up calls the client from that process. One metric name, two filters, matching the unhealthy alarm.
- Alarm `NoahEsApiDeprecated`, Sum, period 3600, threshold 1, `GreaterThanOrEqualToThreshold`, `treat_missing_data` `notBreaching`, `alarm_actions` and `ok_actions` on the existing on-call SNS topic.

No `PutMetricData`, no new IAM, no admin banner, no practice-page copy.

**Mark applies the Terraform himself.** The implementation PR commits the `.tf`. It does not run `terraform apply`. `terraform-check` only formats and validates.

## 2. Schema

One expand-only migration, `1745645100115` unless renumbered as above.

`cdr_patient`:

- `noah_deleted_at` `DATETIME(3) NULL`
- `noah_merged_into_patient_id` `INT NULL`, foreign key to `cdr_patient(id)` `ON DELETE RESTRICT`
- `IX_cdr_patient_org_noah_deleted (org_id, noah_deleted_at)`
- `IX_cdr_patient_noah_merged_into (noah_merged_into_patient_id)`

Do **not** reuse `deactivated_at`. That column already means "hidden because the EHR deactivated them," and `includeDeactivated` on the Noah tab and the clinical list would show a Noah-deleted patient again. A Suno-matched row can also carry a Noah guid; overloading `deactivated_at` would conflate a Suno deactivation with a Noah delete.

`noah_es_action_locator`:

- `removed_at` `DATETIME(3) NULL`

`noah_es_event`:

- `transmission_at` `DATETIME(3) NULL`, copied from `TransmissionDate` in `normalizeEvent` when the value parses as a timestamp. Null when the notice has none. Existing rows stay null.

`noah_es_guid_tombstone` (new table):

- `org_id`, `noah_guid` `VARCHAR(36)`, unique together
- `kind` `VARCHAR(16)` — `deleted` or `merged`
- `merged_into_guid` `VARCHAR(36) NULL`
- `patient_id` `INT NULL` (the retired row, or the survivor when only the survivor exists)
- `transmission_at` `DATETIME(3) NULL`
- `created_at`
- FKs to `org` and, when `patient_id` is set, `cdr_patient`, both `ON DELETE RESTRICT`

This table is what makes delete-before-create and "only B is known" stick. A later harvest cannot insert a live patient for a tombstoned guid.

`noah_es_action_tombstone` (new table):

- `org_id`, `action_id` `VARCHAR(128)`, unique together
- `transmission_at` `DATETIME(3) NULL`
- `created_at`

The locator's `patient_id` is `NOT NULL`, so a delete that arrives before any locator cannot be stored there.

No column is `NOT NULL` without a default. No drop. `down()` may drop the new table and columns; lint only scans `up()`.

## 3. Subscription

Add `PatientDeleted`, `PatientMerged`, and `ActionDeleted` to `NOAH_ES_SUBSCRIBED_EVENT_TYPES`, in that order after the existing patient and action names. Leave `PatientFieldRequirementsUpdated` off the list.

`noahEsSubscribedEventsHash` changes, so the next Refresh grant and the next catch-up sync PUT the widened body. Do not add a backfill job. A connected tenant that is not due for a subscription check waits until `subscriptionCheckIntervalMinutes` (default 360) or until someone refreshes the grant. That delay is acceptable: the receiver already accepts unknown types and will persist a delete that arrives after the PUT.

Update the enum assertion in `noahEsWebhook.inc003.test.ts` so the three names are subscribed and `PatientFieldRequirementsUpdated` is not. Keep the assertion that every subscribed name is in the HIMSA enum copy.

`noahEsEventHandlerKind` gains `patient_deleted`, `patient_merged`, `action_deleted`, and `field_requirements`. The `field_requirements` arm exists so a notice that arrives without a subscription is finished `ignored` with outcome `field_requirements_logged`, one ops log, no fetch, and no patient write. `default` stays `never` (**R3.6**).

Do not fetch the `self` href for delete or merge. A deleted patient GET is a 404, and this slice does not write. Parties come from the notice. If `PatientMerged` does not carry both ids, finish `failed` / `merge_parties_missing` and do not guess. See open questions.

App Connection body is untouched. A test should assert `controlPatientManagement` is still `DoNotRequest` in the catalog module after this change, so a subscription edit cannot drift into a patient write.

## 4. Idempotency and ordering

The delivery unique key stays. A replayed `notification_event_id` does not insert and does not run again.

Handlers are safe to run twice, because a crash after the write and before `finishOwned` retries the same row. Compare `transmission_at` to the tombstone. A notice with no transmission time does not override a tombstone that has one. A notice whose transmission time is **earlier** than the tombstone does not override it. Equal time is a no-op success.

`PatientDeleted`:

- No row and no tombstone: insert a `deleted` tombstone for that guid. Outcome `delete_pending`. Do not create a `cdr_patient`.
- Row exists: set `noah_deleted_at` if null, set `removed_at` on that patient's Noah locators, write the tombstone. Do not `DELETE` the patient, locators, captures, or measures. Do not set `cdr_patient_measure.deactivated_at`. REM, Bullseye inputs, visits, invoices, devices, and VCP aggregates stay.
- Already deleted: outcome `already_deleted`.
- Guid is already a merged alias (the source, A): do not delete the survivor and do not hide the survivor's actions. Outcome `merged_source_deleted`.
- Delete of the survivor after a merge: soft-delete the survivor and the actions now on that row, including actions moved from A. Aliases that point at the survivor stay pointed there. The marker follows the survivor.

`PatientMerged` (A into B). Resolve chains before writing. If following `noah_merged_into_patient_id` or `merged_into_guid` returns to A, finish `failed` / `merge_cycle` and write nothing.

- Both rows exist: in one transaction, move Noah action locators and `cdr_patient_measure` rows from A to B (`patient_id`). Set A's `noah_merged_into_patient_id` to B. Tombstone A's guid as `merged` into B's guid. Do not delete A's row. A is not live. B stays the only live patient. Leave Suno financial rows (`cdr_visit`, `cdr_invoice`, `cdr_payment`, `cdr_adjustment`) on whichever row holds them. See open questions.
- Only A exists: rekey that row to B's Noah id. Set `noah_patient_guid` to B. If `ehr_system` is Noah ES and `ehr_id` equals A's guid, set `ehr_id` to B. Update the current chart capture's `ehr_record_id` from A to B so `NOAH_ES_CHART_PATIENT_EXISTS_SQL` still matches. Tombstone A's guid as `merged` with `patient_id` pointing at this same row. Do not insert a second patient. The unique `(org_id, ehr_system, ehr_id)` key is safe because B's id is not already a row.
- Only B exists: do not create A and do not move rows. Write the tombstone A → B so a later harvest of A cannot create a second live patient. Audit outcome `merge_target_only`. That tombstone is what keeps "just log" true after the next harvest. It is not a live patient.
- Neither exists: tombstone A → B's guid with `patient_id` null. Outcome `merge_unknown`. Do not insert a patient. When a later create or harvest sees the tombstone, it attaches to B if B's row exists, or rekeys the new row to B's guid if it was about to insert A. It does not leave A live.
- Merge A→B when A already points at B: no-op success.
- Merge A→B, then B→C: repoint every alias whose survivor is B so it points at C, move B's locators and measures to C, retire B as an alias of C. One transaction. Cycle check first.

`ActionDeleted`:

- Locator exists: set `removed_at`. Write the action tombstone. Do not delete the capture. Do not deactivate the projected measure on this path either; the Noah tab hides the action, and the clinical chart keeps the projection. See open questions if that split is wrong.
- No locator: write the action tombstone only. When a later `ActionCreated` or harvest is about to project that action id, it still stores the capture, writes the locator with `removed_at` set, and does not present the action on the Noah tab.
- Already removed: no-op success.

`PatientCreated` / `PatientUpdated` / harvest `persistPatient`:

- If the guid has a `deleted` tombstone, do not create and do not clear `noah_deleted_at`. Finish the event `ignored` / `deleted`.
- If the guid has a `merged` tombstone, apply the rekey or the attach-to-survivor rule above instead of inserting a live A.
- A newer transmission does **not** clear a delete tombstone in this slice. Noah patient guids are not reused. Resurrection is an open question, not the default.

`PatientFieldRequirementsUpdated`: log, `ignored`, no fetch, no grant refresh, no patient write.

## 5. Signature verification

No change to `noahEsWebhookSignatureMatches` or to the order in `receive`. A `PatientDeleted`, `PatientMerged`, or `ActionDeleted` body with a bad or missing signature is still an empty 401 and inserts nothing. A good signature still inserts, then the drain runs. Tests cover a delete body on both sides. The handler is unreachable when the signature fails.

## 6. Audit

Use the drain's existing `appendAuditEvent` helper. Actor is null. `actorOrgId` and `effectiveOrgId` are the connection's org. `resourceType` is `noah_es_connection`. `resourceId` is the connection id. `details` is `{ outcome }` plus, for a merge that moved rows, `{ movedActions, movedMeasures }` counts. No name, date of birth, chart, Noah guid, or action id in `details` (**R7.2**, identity §8).

Outcomes to allow: `patient_deleted`, `already_deleted`, `delete_pending`, `merged_source_deleted`, `patient_merged`, `merge_rekeyed`, `merge_target_only`, `merge_unknown`, `merge_parties_missing`, `merge_cycle`, `action_deleted`, `action_delete_pending`, `field_requirements_logged`.

Patient GET and list audits stay on the existing `cdr_patient.read` / `cdr_patient.list` and `cdr_noah_patient.read` / `cdr_noah_patient.list` actions. The new notice flag is not a new PHI field; it is a status. Do not put the marker text into audit `details`.

## 7. Read paths and search

Hide a patient from staff lists and search when `noah_deleted_at IS NOT NULL` or `noah_merged_into_patient_id IS NOT NULL`. `includeDeactivated` does not bring them back.

- `NoahClinicalReviewService.list`
- `cdrPatientController` list (clinical search, Bullseye picker, workflow patient field)

Noah detail (`NoahClinicalReviewService.detail`): if the patient is deleted or is a merged alias, return 404. The Noah tab is the Noah chart. It does not show a retired chart, and it does not list locators with `removed_at` set when the patient is still live (action delete on a patient who remains).

Clinical GET by slug still returns the row, so a bookmarked chart, a measure, and Bullseye keep working. Add `noahPatientNotice: 'deleted_in_noah' | null` on the patient object in `CdrPatientDetailResponse` ([`packages/types/src/api/cdrPatients.ts`](../../packages/types/src/api/cdrPatients.ts)). Null when the patient is live. `'deleted_in_noah'` when `noah_deleted_at` is set. A merged alias is not returned as a live chart: GET of A's slug returns 404 for the Noah tab, and for the clinical GET returns a body whose only extra field is `mergedIntoPatientSlug` (B's opaque slug) and no demographics of A. The UI navigates to B. B does not get the deleted marker unless B itself is deleted.

Event activity on the practice page may still resolve a name for a notice. That page is the delivery ledger, not patient search. Leave it. Do not add the name to logs.

Harvest and the event lookup consult the tombstone before `persistPatient`, as in section 4.

## 8. Marker in the UI

Exact string: **Patient deleted in Noah**.

Show it when `noahPatientNotice === 'deleted_in_noah'`:

- [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx), under the name, before the demographics card. One banner covers REM (measures card), visits, invoices, and payments on that page.
- [`BullseyeView.tsx`](../../apps/web/src/components/bullseye/BullseyeView.tsx), when a patient slug is selected and the detail query has loaded.

Do not show it on the Noah tab (that detail 404s). Do not add a VCP banner. Do not add an admin connection banner for deprecation.

Loading, empty, and error on those screens stay as they are. The notice is absent while the query is loading, and it is not an error state.

`packages/api-client` already loads patient detail. Extend the parsed detail type so the UI reads `noahPatientNotice` from that method. No new client method. Merged-alias navigation uses `mergedIntoPatientSlug` from the same payload.

## 9. Tests

**R10.1 / R10.2.** Assert the behavior, not the helper's shape. Synthetic ids only. No `_sandbox` or `_localdata` (**R9.9**).

Unit (existing Noah ES test files, no database):

- A response with `Noah-Deprecated` and `Noah-Sunset-Date` logs the stable phrase once, and a second response with the same pair does not log again. A response with neither header does not log. The log line has no guid and no URL.
- Subscription body includes the three new types, `eventApi: true`, `rtmApi: false`, and does not include `PatientFieldRequirementsUpdated`. The catalog still sends `DoNotRequest`.
- Bad signature on a `PatientDeleted` body is 401 and inserts no `noah_es_event`. Good signature inserts the row with `transmission_at` set.
- Delete before any patient writes a tombstone and does not insert `cdr_patient`. A later create does not insert a live row.
- Merge A→B→C flattens A's alias to C. A cycle fails and leaves both rows unchanged.
- Merge then delete of A does not hide B's actions. Delete of B after the merge does.
- Action delete before the locator writes a tombstone; a later action create stores the locator with `removed_at` set.
- `PatientFieldRequirementsUpdated` finishes ignored and does not fetch.

MySQL integration, gated the same way as [`entity.integration.test.ts`](../../apps/api/src/__tests__/entities/entity.integration.test.ts) (`QUIVER_INTEGRATION_DB=1`, otherwise skipped):

- Insert an org, a Noah patient, a locator, a `noah_es_api` measure, and a chart capture. Run the delete handler. Assert the patient row, locator, measure, and capture still exist (no hard delete), `noah_deleted_at` and `removed_at` are set, the measure's `deactivated_at` is still null, and the Noah list query and the clinical list query omit the patient. GET by slug still finds the row and would carry `deleted_in_noah`.
- Insert A and B, a locator and a measure on A. Run the merge. Assert the locator and measure `patient_id` are B, A is not returned by the list query, A's row remains, and `noah_merged_into_patient_id` is B.
- A second run of the same delete and the same merge changes nothing (idempotent).

UI tests: Noah list does not render a patient the API omitted (existing list test stays green). Patient detail shows the marker when the fixture has `noahPatientNotice: 'deleted_in_noah'`, and does not show it when the notice is null. Bullseye shows the same marker. `canAccessPhi === false` still shows no chart and no marker text that would confirm a clinical record; the existing PHI gate stays in front of the banner.

## 10. Terraform and alarms Mark applies

Commit, do not apply:

- The two log metric filters and the `NoahEsApiDeprecated` alarm in [`infra/modules/observability/main.tf`](../../infra/modules/observability/main.tf), described in section 1.
- `terraform fmt` so `terraform-check` passes.

Mark applies to test and prod himself after merge. No new topic, no new key, no region change. The alarm uses the on-call SNS topic the other Quiver alarms already use.

## 11. Docs

- [`docs/noah-es-architecture.md`](../../docs/noah-es-architecture.md) §6: the subscription list gains the three types. Add a short paragraph for soft-delete, merge, and the tombstone. State that `PatientFieldRequirementsUpdated` is not subscribed. State that deprecation headers are logged and alarmed, and that there is no in-app banner. This page is not in the operator-docs manifest.
- [`docs/noah-es-connection-operations.md`](../../docs/noah-es-connection-operations.md): operators do not see a banner. A deprecation alarm is the signal. Deleted Noah patients disappear from the Noah tab and from patient search. Opening the clinical chart or Bullseye shows "Patient deleted in Noah." Merged-away patients are not listed; the surviving patient is. This page is in [`apps/api/src/operatorDocs/manifest.ts`](../../apps/api/src/operatorDocs/manifest.ts). Run `pnpm updocs` so `apps/api/content/operator-docs/noah-es-connection-operations.md` matches.
- [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) as-built bullet that says delete and merge "exist and are not subscribed": add a sentence that this follow-up subscribes and applies them as soft-delete and merge, and that the receiver and signature are unchanged. Do not reopen the ADR's queue decision.

Do not edit the SharePoint requirements from this repo. Increment-005's nightly sweep, when it is built, should use this same tombstone rather than a second deletion policy. That is a note in the architecture paragraph, not a sweep implementation.

## 12. Worksheet answers this unlocks

- **1.1 #5 — Yes.** The app reads `Noah-Deprecated` and `Noah-Sunset-Date` on every Noah ES API response and raises an operator signal (ops log and CloudWatch alarm). There is no end-user or admin banner. Today the honest answer is No, because `NoahEsApiClient` ignores both headers.
- **Delete, merge, and action-delete events — Yes, subscribed and applied.** `PatientDeleted` and `ActionDeleted` soft-delete and hide. `PatientMerged` keeps one live patient. Nothing is hard-deleted.
- **`PatientFieldRequirementsUpdated` — not a Yes.** It is not subscribed and it changes nothing. If a worksheet line asks whether Quiver reacts to field-requirement changes, the answer stays No.
- **Patient write — still No.** `DoNotRequest` stays. The July worksheet must not promise a demographics write ([ADR-0017](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md)).

The worksheet `.docx` is not in this repo. The 1.1 #5 wording above is the question this slice was asked to turn to Yes. Do not invent other question numbers.

## 13. Implementation order

1. Migration and entities, registered in `data-source.ts`.
2. Header read and the log line, plus the `.tf` alarm.
3. Subscription constant and the hash-driven PUT. Handler kind for the new types, still no-op except `field_requirements` logging, so a PUT can roll out before the handlers write.
4. Tombstone checks in harvest and in the create/update drain, then delete, action-delete, and merge handlers.
5. List and detail filters, detail DTO, api-client parse, UI marker.
6. Docs and `pnpm updocs`.
7. Unit tests with the code they lock. Integration test last, against MySQL when `QUIVER_INTEGRATION_DB=1`.

`ci-pr` must pass: lint, typecheck, build, test, integration, migration-lint, terraform-check.

## 14. Open questions

1. **`PatientMerged` field layout.** `normalizeEvent` keeps one `resourceId` and one `self` href. ADR-0015 as-built says the QA swagger does not describe the delivered body. Do not guess which id is A and which is B. The handler fails `merge_parties_missing` until a QA notice or a swagger schema shows both ids and which one survives. That blocks the merge parser only. Delete, action delete, and the deprecation alarm do not wait on it.
2. **Suno-matched row hidden from all patient search.** A Noah delete sets `noah_deleted_at` on the `cdr_patient` that holds the guid, including a row whose `ehr_system` is Suno. Clinical search and the Bullseye picker then omit that person, while visits and invoices stay and the chart still opens by slug with the marker. Confirm that hiding the Suno-matched person from search is what "staff lists and search" means. The alternative, hiding them only on the Noah tab, leaves them searchable everywhere else.
3. **Financial rows on a merge.** This plan moves Noah locators and `cdr_patient_measure` from A to B, and does not move visits, invoices, payments, or adjustments. Confirm that "Quiver links" means those clinical rows (REM, Bullseye inputs) and not the Suno billing chart.
4. **Action delete and the projected measure.** This plan hides the action on the Noah tab and leaves the `cdr_patient_measure` active so REM and Bullseye still open. Confirm that, or say the measure should get `deactivated_at` too and disappear from the measures card and the Bullseye picker.
5. **Resurrection.** A later `PatientCreated` or harvest does not clear a delete tombstone. Confirm Noah guids are never reused. If they are, a strictly newer `TransmissionDate` would need to clear the tombstone, and this plan does not do that.
6. **Migration number.** `1745645100115` is free on `master` at the time of this plan (`8fc48def`). Re-check before the implementation PR.
7. **Worksheet 1.1 #5 exact prompt.** The `.docx` is not in the repo. If the official line asks for an in-product warning rather than an operator alarm, this slice does not meet it, because Mark ruled out an admin banner.
