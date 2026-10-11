---
name: FEAT-50 cert follow-up
overview: Read-only HIMSA certification follow-up. Read Noah-Deprecated and Noah-Sunset-Date on every Noah ES API response and alarm on them. Subscribe to PatientDeleted, PatientMerged, and ActionDeleted. A Noah delete hides a patient only when Noah is the only source. Merges move Noah data only. Deleted Noah data stays forever and is visible on a chart section and a practice list. No patient write. DoNotRequest stays. Mark Gidman merges.
todos:
  - id: deprecation
    content: Read Noah-Deprecated and Noah-Sunset-Date inside himsaFetch, log a bounded safe line, and add the CloudWatch filter and alarm Mark applies.
    status: pending
  - id: schema
    content: Expand-only migration 1745645100115 for lifecycle columns, tombstones, transmission_at, and merge reference ids. Re-check the number before the implementation PR.
    status: pending
  - id: writer
    content: noahEsLifecycleWriter is the only writer of noah_deleted_at, noah_merged_into_patient_id, noah_patient_guid, removed_at, Noah-delete deactivated_at, and both tombstones. Other saves omit those columns.
    status: pending
  - id: subscribe
    content: Add PatientDeleted, PatientMerged, and ActionDeleted. One handler module per event. Do not subscribe to PatientFieldRequirementsUpdated.
    status: pending
  - id: reads
    content: activePatient hides a row only when it is Noah-only and deleted or merged away. Suno-matched patients stay in search, marketing, and workflow. The read and write table matches that split. Detail is a Zod union. Old and new web fail safe across the deploy window.
    status: pending
  - id: marker
    content: Show "Patient deleted in Noah" on a Noah-only chart and Bullseye. Redirect only a Noah-only merged alias. Build Deleted in Noah last, behind cdr.noah-deleted.read defaulting off.
    status: pending
  - id: tests
    content: MySQL integration for chains, cycles, races, ordering, replays, Suno-matched versus Noah-only delete, measure deactivation, guid reuse, and the Deleted in Noah reads. 90% branch coverage on the new lifecycle files.
    status: pending
  - id: docs
    content: Update the Noah ES architecture and connection operations pages, classify tombstone guids, and run pnpm updocs. Soft-deleted Noah rows are kept indefinitely. Mark accepted that as privacy officer.
    status: pending
isProject: false
---

# FEAT-50 cert follow-up — deprecation headers and webhook delete/merge

Plan only. No application code in this change.

Revised after Bob's note on `67ae7737` (E1, N19–N21), and after Mark's decisions on 2026-10-11. Those decisions are in §14. The only item still open is the `PatientMerged` payload shape, which stays fail-closed.

This is the read path. It does not add a HIMSA patient create or update, and it does not change `controlPatientManagement`. The catalog stays `DoNotRequest` ([ADR-0017](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md), [`packages/types/src/noahEsGrantCatalog.ts`](../../packages/types/src/noahEsGrantCatalog.ts)). `noahEsActionWrite` stays a local CDR write. The July worksheet must not promise a patient write.

Mark Gidman locked the delete and merge behavior for this slice. He merges the implementation PR. Do not merge this plan PR.

## What this slice is

Two gaps HIMSA is likely to flag on the July 2026 worksheet:

1. **Deprecation headers.** `NoahEsApiClient` never reads `Noah-Deprecated` or `Noah-Sunset-Date`. Read them on every Noah ES API response. When either header is present, emit one structured ops log and a CloudWatch alarm. Do not add an admin banner or any other in-product warning. Mark decided on 2026-10-11 that the operator alarm is enough for worksheet **1.1 #5**.
2. **Webhooks v2 delete and merge.** Subscribe to `PatientDeleted`, `PatientMerged`, and `ActionDeleted`, and apply them in Quiver. `PatientFieldRequirementsUpdated` is log only. Do not subscribe to it, and do not change grants or patients if a notice of that type arrives anyway.

Signature verification, the `(connection_id, notification_event_id)` insert, and the in-process drain stay as [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) built them. The drain's `switch` only dispatches. Each event has its own handler module. All writes to the lifecycle columns and both tombstone tables go through one module, `noahEsLifecycleWriter`.

The API process and the work-queue catch-up can drain the same connection at the same time. The writer is what makes that safe.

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

[`NoahEsWebhookService.receive`](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) (line 59) rate-limits, loads the connection, decrypts the secret, and rejects a bad `X-Hub-Signature` with an empty 401 **before** JSON parse (line 90). [`noahEsWebhookSignature.ts`](../../apps/api/src/services/noahEs/noahEsWebhookSignature.ts) is HMAC-SHA256 of the raw body, base64, optional `sha256=` prefix. Unknown event types are still inserted. `normalizeEvent` (line 142) keeps one `resourceId` and the `Rel=self` href. It drops `TransmissionDate` and every other reference. The raw body is not stored. ADR-0015 as-built says the QA swagger does not describe the delivered event body, and that `noah_es_event` stores identifiers, never a clinical body.

Idempotency today is `UQ_noah_es_event_delivery` on `(connection_id, notification_event_id)` ([`NoahEsEvent.ts`](../../apps/api/src/entities/NoahEsEvent.ts) line 22). A replayed delivery inserts nothing. A second notice with a new id is a second row. Ordering is arrival order, not `TransmissionDate`. HIMSA will not send a new notification id for an event we already answered 200, so a failed merge cannot be recovered by waiting for a second delivery.

The drain audits with `appendAuditEvent`, actor null, `resourceType` `noah_es_connection`, `details: { outcome }` only ([`noahEsEventDrain.ts`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 712–734). No patient name, chart, or Noah guid in `details`. `redactDetails` in [`AuditLogWriter.ts`](../../apps/api/src/services/audit/AuditLogWriter.ts) (line 30) redacts password, token, and secret keys. It does not treat a Noah guid key as sensitive.

### Patients, actions, and what a delete would hit today

`cdr_patient` has `deactivated_at` ([`CdrPatient.ts`](../../apps/api/src/entities/CdrPatient.ts) line 175) and `noah_patient_guid` (line 42). There is no Noah deleted or merged column. Unique key is `(org_id, ehr_system, ehr_id)`, not the Noah guid. `UQ_cdr_patient_measure_org_ehr` is `(org_id, ehr_system, ehr_id)` ([`CdrPatientMeasure.ts`](../../apps/api/src/entities/CdrPatientMeasure.ts) line 31). It does not include `patient_id`, so moving a measure's `patient_id` cannot hit that unique key. `UQ_noah_es_action_locator_org_action` is `(org_id, action_id)`.

Noah ES harvest creates a row with `ehr_system` = Noah ES and `ehr_id` = the guid, or it matches an existing Suno/KB row and only fills `noah_patient_guid` when that column is null ([`NoahEsHarvestService.ts`](../../apps/api/src/services/noahEs/NoahEsHarvestService.ts) lines 418–455 and 509–511). A later harvest or `PatientUpdated` calls `persistPatient` with no deleted check, so it would recreate or refresh a patient this slice had retired. That path reads the tombstone and then calls the writer. It does not write the columns itself.

`noah_es_action_locator` ties an action id to `patient_id` ([`NoahEsActionLocator.ts`](../../apps/api/src/entities/NoahEsActionLocator.ts)). It has no removed column. `cdr_patient_measure.deactivated_at` exists. `noah_source` distinguishes `noah_es_api` from other sources. Patient GET loads measures with no `deactivated_at` filter ([`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) lines 182–186).

Captures stay. Do not `DELETE` from `cdr_source_capture`. The Noah list treats a patient as Noah-backed when a current chart capture exists ([`noahClinicalReviewService.ts`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) lines 20–28).

### Where readers are today

Staff lists that already hide `deactivated_at` are named in the read-path table in §7. Two of them are the Noah tab ([`noahClinicalReviewService.ts`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) lines 81–94) and the clinical patient list ([`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) lines 85–98). `includeDeactivated` on those lists brings back an EHR-deactivated row. It must not bring back a Noah-only patient who is deleted or merged away. A Suno-matched patient stays on the clinical list after a Noah delete. The Noah tab still hides that patient's Noah actions.

GET by slug does not filter `deactivated_at` ([`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) line 169). That is how a deep link still opens the chart. Nested visit, invoice, payment, and device lists on that controller (lines 352, 458, 560) also load by slug with no deactivated filter.

`useCdrPatient` loads that GET. Screens: [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx), [`BullseyeView.tsx`](../../apps/web/src/components/bullseye/BullseyeView.tsx), and [`NoahPatientDetail.tsx`](../../apps/web/src/components/clinicalReview/NoahPatientDetail.tsx). VCP has no patient chart. [`packages/api-client/src/cdr.ts`](../../packages/api-client/src/cdr.ts) `getPatient` (line 275) parses with `cdrPatientDetailResponseSchema`. A schema miss throws `ApiError` ([`parseResponse.ts`](../../packages/api-client/src/parseResponse.ts) line 9), and [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx) renders "Patient not found" on `isError` (line 36). There is no MCP patient tool in this repo.

### Migration number

Latest registered migration is [`1745645100114-NoahEsEventCreatedIndex.ts`](../../apps/api/src/migrations/1745645100114-NoahEsEventCreatedIndex.ts), class `NoahEsEventCreatedIndex1745645100114`, last entry in [`apps/api/src/db/data-source.ts`](../../apps/api/src/db/data-source.ts).

**Next free number: `1745645100115`.** File `1745645100115-NoahEsCertFollowup.ts`, class `NoahEsCertFollowup1745645100115`, registered immediately after `0114`.

**Renumber risk.** The prefix is a monotonic series, not a clock. Any other branch that lands `1745645100115` first collides. Re-list `apps/api/src/migrations` against current `master` immediately before the implementation PR and take the next free number if `0115` is gone.

`scripts/migration-lint.ts` rejects `DROP`, `RENAME`, `TRUNCATE`, and `ADD COLUMN … NOT NULL` without a default in `up()`, unless the file is marked `@migration-phase: contract`. This migration stays expand-only. Register the class or lint fails. CI job `migration-lint` runs `pnpm migration:lint`. `terraform-check` runs `terraform fmt -check`, `init -backend=false`, and `validate` for `infra/envs/test` and `infra/envs/prod` ([`.github/workflows/ci-pr.yml`](../../.github/workflows/ci-pr.yml)).

## 1. Deprecation headers

The seam is `himsaFetch` in [`NoahEsApiClient.ts`](../../apps/api/src/services/noahEs/NoahEsApiClient.ts) (line 582). Every Noah API caller passes a `route` from this closed union and no other string:

`app-connection` | `patients` | `sessions` | `actions` | `event-subscription` | `event-resource`

`himsaFetch` reads `Noah-Deprecated` and `Noah-Sunset-Date` on the `Response` it is about to return, including non-2xx, before the caller reads the body. The IdP token POST does not go through this seam.

A header counts as present when the trimmed value is non-empty. `Noah-Sunset-Date` is never parsed. A bad date cannot throw. If a later change wants a `Date`, that parse is a separate non-throwing function and is not this slice.

Before logging, each header value must match `^[A-Za-z0-9:., +-]{1,64}$`. Anything else is replaced with the token `rejected`. The raw header is not logged. That stops a header from injecting a second log line or a fake alarm phrase.

When neither header is present, do nothing.

When either is present, emit:

```text
[noah-es] api deprecated
```

Fields on that same line, no URL and no body: `target` (`qa` or `us`), `route` (the union value), `httpStatus`, `deprecated`, `sunset`. **R7.2**.

Dedupe in the process: one log line per `(target, route, deprecated, sunset)`. The map holds at most 64 keys. A new key past that evicts the oldest key, then logs once. The map cannot grow with a harvest. Reading still happens on every response. The alarm means "we have seen a deprecation."

CloudWatch, same shape as the ceiling alarm, in [`infra/modules/observability/main.tf`](../../infra/modules/observability/main.tf):

- Log metric filter on `/aws/ecs/${name_prefix}/api`, pattern `"\"[noah-es] api deprecated\""`, metric `NoahEsApiDeprecated`, namespace `Quiver/${env}`, value `1`.
- The same filter on the work-queue log group, because catch-up calls the client from that process. One metric name, two filters.
- Alarm `NoahEsApiDeprecated`, Sum, period 3600, threshold 1, `GreaterThanOrEqualToThreshold`, `treat_missing_data` `notBreaching`, `alarm_actions` and `ok_actions` on the existing on-call SNS topic.

No `PutMetricData`, no new IAM, no admin banner, no practice-page copy.

Cost, **R0**: one standard alarm is $0.10 per month. The two metric filters add no separate alarm charge. This deprecation alarm is about **$0.10 per month per environment**. The guid-reuse alarm in §10 is a second alarm, so both together are about $0.20 per month per environment.

**Mark applies the Terraform himself.** The implementation PR commits the `.tf`. It does not run `terraform apply`. `terraform-check` only formats and validates.

## 2. Schema

One expand-only migration, `1745645100115` unless renumbered as above.

`cdr_patient`:

- `noah_deleted_at` `DATETIME(3) NULL`
- `noah_merged_into_patient_id` `INT NULL`, foreign key to `cdr_patient(id)` `ON DELETE RESTRICT`
- `IX_cdr_patient_org_noah_deleted (org_id, noah_deleted_at)`
- `IX_cdr_patient_noah_merged_into (noah_merged_into_patient_id)`

Do **not** reuse `deactivated_at`. That column already means "hidden because the EHR deactivated them," and `includeDeactivated` would show a Noah-deleted patient again.

`noah_es_action_locator`:

- `removed_at` `DATETIME(3) NULL`
- `IX_noah_es_action_locator_org_removed (org_id, removed_at)` so the deleted-action branch of the practice list can filter one org and order by the event time without reading every locator (P2b). The writer sets `removed_at` to the event time in §8a: the action tombstone when this action was deleted, otherwise the patient's guid tombstone.

`noah_es_event`:

- `transmission_at` `DATETIME(3) NULL`. Set only when `TransmissionDate` matches ISO-8601 with a `Z` or a numeric offset (`2026-10-11T18:00:00Z`, `2026-10-11T18:00:00+00:00`). A no-offset string, a date-only string, or anything else stores null. Do not parse with the host's local zone. This is the BH-B1 constraint applied to event time. A null transmission does not override a tombstone that has one (§4).
- `merge_survivor_guid` `VARCHAR(36) NULL`. Filled only after the payload shape is confirmed (§3). Until then it stays null.
- `reference_ids_json` `TEXT NULL`. Bounded JSON, at most eight `{ rel, resourceId }` objects. `resourceId` is at most 36 characters. `rel` is one of the allowlist `self` and `selfLegacyId`, the rels [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) already reads, compared case-sensitively, and it must also match `^[A-Za-z0-9]{1,32}$`. Any other `rel` is dropped and not stored. When §14 question 1 names the merge rels, those names are added to this same allowlist before any requeue. No href, no raw body. This is how a failed merge can be replayed after HIMSA confirms the shape, because the 200 response will not be delivered again.

`noah_es_guid_tombstone` (new table). One row per guid per org. The unique key is the existing plan key `UQ (org_id, noah_guid)`. Insert-or-compare uses that key. There is no second unique key.

- `org_id`, `noah_guid` `VARCHAR(36)`
- `kind` `VARCHAR(16)` — `deleted` or `merged`
- `merged_into_guid` `VARCHAR(36) NULL`
- `patient_id` `INT NULL`
- `transmission_at` `DATETIME(3) NULL`
- `created_at` `DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`
- `IX_noah_es_guid_tombstone_merged_into (org_id, merged_into_guid)` so a flatten update does not scan the table
- `event_at` `DATETIME(3)` stored generated column, `COALESCE(transmission_at, created_at)`. `created_at` has a default, so this expression is never null. It is the merged-alias event time in §8a. It is not a third clock.
- `IX_noah_es_guid_tombstone_org_kind_event (org_id, kind, event_at, id)` so the merged-alias branch filters one org and `kind = 'merged'` and orders by event time (P2b).
- FKs to `org` and, when `patient_id` is set, `cdr_patient`, both `ON DELETE RESTRICT`

`noah_es_action_tombstone` (new table):

- `org_id`, `action_id` `VARCHAR(128)`, unique together
- `transmission_at` `DATETIME(3) NULL`
- `created_at` `DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`

The locator's `patient_id` is `NOT NULL`, so a delete that arrives before any locator cannot be stored there.

No column is `NOT NULL` without a default. No drop in `up()`.

`event_at` is created with the new `noah_es_guid_tombstone` table, and `IX_noah_es_action_locator_org_removed` is a secondary index on the existing locator table. Both run online on MySQL 8. The index add is `ALGORITHM=INPLACE, LOCK=NONE`. Neither changes AWS spend (N21).

`down()` drops foreign keys before the columns that use them, in reverse order of `up()`:

1. Drop `noah_es_guid_tombstone.patient_id` foreign key, then the `org_id` foreign key.
2. Drop `noah_es_action_tombstone`.
3. Drop `noah_es_guid_tombstone`, which also drops `IX_noah_es_guid_tombstone_org_kind_event` and the `event_at` generated column.
4. Drop `cdr_patient.noah_merged_into_patient_id` foreign key, then that column, then `noah_deleted_at` and its index.
5. Drop `IX_noah_es_action_locator_org_removed`, then `noah_es_action_locator.removed_at`.
6. Drop `noah_es_event.reference_ids_json`, `merge_survivor_guid`, and `transmission_at`.

### Retention

`noah_guid`, `merged_into_guid`, and `action_id` on the tombstone tables, and `noah_es_event.resource_id`, `merge_survivor_guid`, and `reference_ids_json`, are EHR identifiers, the same PHI-adjacent class ADR-0015 already gives `resource_id`. `reference_ids_json` holds those ids inside the allowlisted `rel` objects. Soft-deleted `cdr_patient` rows and `noah_es_action_locator` rows stay in that same class: they are the CDR copy, not a new store of clinical text.

Retention period for soft-deleted `cdr_patient` rows, soft-deleted Noah action locators, Noah measures deactivated by a delete, both tombstone tables, `merge_survivor_guid`, and `reference_ids_json`: indefinite. This slice does not purge or anonymize them. No later slice in this plan purges them either.

**Soft-deleted patients, action rows, and tombstones are kept indefinitely. Mark accepted this as privacy officer on 2026-10-11.**

Classification map: add `noah_guid`, `merged_into_guid`, `action_id`, `merge_survivor_guid`, and `reference_ids_json` to the identifier class next to `resource_id` in the ADR-0015 as-built note and in a short comment on `noahEsLifecycleWriter`. Sanitizer: extend `isSensitiveKey` in [`AuditLogWriter.ts`](../../apps/api/src/services/audit/AuditLogWriter.ts) so `noah_guid`, `noahGuid`, `merged_into_guid`, `mergedIntoGuid`, `action_id`, `merge_survivor_guid`, `mergeSurvivorGuid`, `reference_ids_json`, and `referenceIdsJson` redact to `[REDACTED]`. Audit `details` for this slice still do not send those keys. The redaction is the backstop.

## 3. Subscription and handlers

Add `PatientDeleted`, `PatientMerged`, and `ActionDeleted` to `NOAH_ES_SUBSCRIBED_EVENT_TYPES`. Leave `PatientFieldRequirementsUpdated` off the list.

`noahEsSubscribedEventsHash` changes, so the next Refresh grant and the next catch-up sync PUT the widened body. Do not add a backfill job.

`noahEsEventHandlerKind` gains `patient_deleted`, `patient_merged`, `action_deleted`, and `field_requirements`. `default` assigns to `never` (**R3.6**). The drain `switch` calls one module each and does not grow the delete/merge logic inside `noahEsEventDrain.ts`:

- `noahEsPatientDeleted.ts`
- `noahEsPatientMerged.ts`
- `noahEsActionDeleted.ts`
- `noahEsFieldRequirements.ts`

`field_requirements` finishes `ignored` with outcome `field_requirements_logged`, one ops log, no fetch, and no patient write.

Do not fetch the `self` href for delete or merge. This slice does not write to HIMSA.

**Merge parties, until the shape is confirmed.** `normalizeEvent` still cannot see two parties. It stores `reference_ids_json` and leaves `merge_survivor_guid` null. The merge handler then finishes `failed` / `merge_parties_missing` and writes no tombstone and no alias. It does not guess which id survives. That interpretation stays in §14.

**Replay once HIMSA confirms the shape.** A 200 is not delivered again, so the unique notification id will not arrive twice. The stored `reference_ids_json` is the replay input. A later parser, in a follow-up that only changes the parse rule, sets the survivor and requeues in one statement, and that statement is limited to one connection:

```sql
UPDATE noah_es_event
SET merge_survivor_guid = ?, status = 'pending', attempt = 0
WHERE connection_id = ?
  AND status = 'failed'
  AND outcome = 'merge_parties_missing'
  AND event_type = 'PatientMerged'
  AND merge_survivor_guid IS NULL
```

The `WHERE` is what stops a loop. After the statement the row is `pending` and already has a survivor guid, so a second pass changes zero rows. A parser run does not touch another connection in that statement. The writer then runs the requeued rows. If the confirmed shape is not in an allowlisted `rel` plus `resourceId`, those rows stay `failed`. There is no purge of those rows. The raw body is not stored.

Every merge and delete is scoped to the connection's org. The notice's `tenantId` must equal the connection's tenant, case-insensitive, which the drain already does for other types ([`noahEsEventDrain.ts`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 263–274). A survivor guid that exists only on another org does not match. Outcome `merge_unknown` in this org, no write. A test covers that.

App Connection body is untouched. A test asserts `controlPatientManagement` is still `DoNotRequest`.

## 4. The lifecycle writer and the resolution table

`noahEsLifecycleWriter` is the only writer of `cdr_patient.noah_deleted_at`, `cdr_patient.noah_merged_into_patient_id`, `cdr_patient.noah_patient_guid`, `noah_es_action_locator.removed_at`, `cdr_patient_measure.deactivated_at` when that deactivation comes from a Noah delete, and both tombstone tables. Harvest, patient create, patient update, and measure upsert only read tombstones. If they need one of those columns changed, they call the writer.

When the writer sets `noah_deleted_at`, that value is the guid tombstone's event time from §8a: `transmission_at` when the notice has one, otherwise the tombstone `created_at` it just wrote. A `PatientDeleted` sets `removed_at` on that patient's locators that are still null, to that same guid-tombstone instant, and it does not insert an action tombstone. An `ActionDeleted` sets `removed_at` from the action tombstone's event time. The list indexes order on that same instant. Apply time stays `created_at` on the tombstone. It is not what `noah_deleted_at` or `removed_at` store when Noah sent a transmission time.

Saves outside that module must leave the lifecycle columns alone. A full `repository.save` of a patient entity can write a stale null back over a delete or a merge that committed after the entity was loaded.

- [`stampPatientNoahGuidFromSessions`](../../apps/api/src/services/cdr/noahClinicalUpsert.ts) (line 612) stops calling `save(patient)`. It calls the writer. The writer checks `noah_es_guid_tombstone` for that `(org_id, noah_guid)` first. A `deleted` or `merged` tombstone means no write, so a Suno-matched merge that cleared `noah_patient_guid` cannot be undone by a later session stamp. Only then does it run one explicit-column `update()`: `SET noah_patient_guid = ? WHERE id = ? AND noah_patient_guid IS NULL AND noah_deleted_at IS NULL AND noah_merged_into_patient_id IS NULL`.
- [`upsertFact`](../../apps/api/src/services/cdr/CdrHarvestService.ts) (line 2355) applies [`projectCdrPatientFromSunoV1`](../../apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts) (line 39). [`importPatientFile.ts`](../../apps/api/src/services/cdr/sunoFeed/importPatientFile.ts) (line 98) applies [`projectCdrPatientFromSunoFeedRow`](../../apps/api/src/services/cdr/sunoFeed/projectPatientFeed.ts) (line 8) through `applyFeedRow`. Neither path uses `Object.assign` plus `save`. Each uses `repository.update()` with an explicit column list taken from the projection. `noah_deleted_at`, `noah_merged_into_patient_id`, and `noah_patient_guid` are not in that list.
- [`upsertMeasureRow`](../../apps/api/src/services/cdr/noahClinicalUpsert.ts) (the `measureRepo.save` at line 318 and the create at line 334) and the harvest path that calls it use an explicit-column `update()` or `insert()`. `deactivated_at` is not in that list. A full `save` of a measure entity is not used, so `ActionUpdated` or a later harvest cannot clear a deactivation the writer set.
- [`upsertNoahEsActionLocator`](../../apps/api/src/services/noahEs/noahEsActionLocator.ts) (lines 27–31) keeps `removed_at` off the `ON DUPLICATE KEY UPDATE` list. The alias lookup and this upsert run in one transaction. That transaction locks the patient row `FOR SHARE` before it reads `noah_merged_into_patient_id`. The `patient_id` it writes is the survivor: if the locked row is a Noah-only alias, follow that column once. The chain is already flat. The merge writer's `FOR UPDATE` holds this share lock until the merge commits.
- [`writeNoahEsAction`](../../apps/api/src/services/noahEs/noahEsActionWrite.ts) (line 62) calls that locator upsert inside the same transaction, then may insert a measure. It does not run the measure insert when the survivor is Noah-only and `noah_deleted_at` is set, and it does not run when an action tombstone exists. An action event never adds an active `cdr_patient_measure` for a deleted Noah action. The capture may still be stored. A Suno-matched patient can still receive a new Noah measure on the survivor after the alias resolves.
- An action create that arrives after a tombstone goes through `noahEsLifecycleWriter` only (BH-50C-9). The writer inserts or keeps the locator with `removed_at` set. The locator upsert above does not run for that action.

The API drain and the catch-up drain can run together. The writer does not assume a single process.

Rules:

- Tombstone insert is insert-or-compare on `UQ (org_id, noah_guid)` or `UQ (org_id, action_id)`. A duplicate key updates only when the resolution table says the kind may change.
- Every state change is a conditional `UPDATE`. Examples: `SET noah_deleted_at = ? WHERE id = ? AND noah_deleted_at IS NULL`, `SET noah_merged_into_patient_id = ? WHERE id = ? AND noah_merged_into_patient_id IS NULL`, `SET removed_at = ? WHERE id = ? AND removed_at IS NULL`. The affected-row count decides the outcome. Zero rows means `already_deleted`, `already_merged`, or `stale_*`. The writer audits only when the count is greater than zero, so two concurrent runners produce one effect and one audit row.
- A merge or rekey locks `cdr_patient` rows `FOR UPDATE` in ascending `id` order, then tombstone rows in ascending `(org_id, noah_guid)` order. Locks are not taken in event order.
- Aliases are flattened when the merge is written. Depth is 1: `noah_merged_into_patient_id` and `merged_into_guid` always point at a patient who is not themselves an alias. Read paths stay simple filters. They do not walk a chain. That is why flatten-at-write is the choice, and resolve-at-read is not. The `(org_id, merged_into_guid)` index is what makes "every alias whose survivor is B" an index lookup.
- Cycle check against that flattened map: load the target. If the target is already an alias, use its survivor (one hop, already flattened). If that survivor's id is the source's id, the outcome is `merge_cycle` and the transaction writes nothing.

`ehr_system` is a number ([`CdrPatient.ts`](../../apps/api/src/entities/CdrPatient.ts) line 36). Noah-only means `ehr_system = requireNoahEsEhrSystem().code` from [`ehrSystems.ts`](../../packages/types/src/ehrSystems.ts) (catalog code `5`). The check does not compare the string `noah_es`. A KB-created or KB-matched row is Noah-only only when that numeric code is what is stored. [`noahKbExportPatientResolve.ts`](../../apps/api/src/cdr/adapters/suno/noahKbExportPatientResolve.ts) matches an existing patient and does not set `ehr_system` to `5`. A row whose `ehr_system` is Suno (`1`), null, or any other code is Suno-matched for this plan, even if it holds KB measures or a Noah guid.

A Noah-side measure is the locator/session link plus `noah_source`. The link is the same `org_id`, and `cdr_patient_measure.ehr_id` equals `noah_es_action_locator.action_id`, or `ehr_session_id` equals that locator’s `session_id` and `source_capture_id` is that action’s capture. [`mergeNoahMeasureByRank`](../../apps/api/src/services/cdr/noahMeasureSourceRank.ts) (lines 105–121) keeps the stored `noah_source` when a lower-ranked write fills empty top-level keys. A Noah ES write is the highest rank, so a match on `ehr_id` replaces the row and stamps `noah_es_api` (lines 92–94). [`pickKbMeasureToMove`](../../apps/api/src/services/cdr/noahEsKbMeasureMove.ts) can point a `noah_kb_export` row at an action. Mark decided that `noah_kb_export` counts as Noah-side, and that Noah data which arrived through Suno (`noah_source = suno_api` on a linked row) counts as Noah-side too. `measureSlug` in §8a is `CdrPatientMeasure.slug` ([`CdrPatientMeasure.ts`](../../apps/api/src/entities/CdrPatientMeasure.ts) line 40), set in `setSlugIfEmpty` (lines 118–122).

On `PatientDeleted` or `ActionDeleted`, the writer sets `deactivated_at` on every linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. That is the deactivation. A linked row is not left active. A Suno measure with no locator or session link is not Noah-side and stays active, including on a Suno-matched patient who stays in search. REM, Bullseye, and ASI then see only rows that pass `activeMeasureSql` (`deactivated_at IS NULL`) in `apps/api/src/services/cdr/activeMeasure.ts`.

A merge moves only Noah data: Noah action locators, measures linked to those locators as above, and the Noah link (the guid tombstone, and `noah_patient_guid` when this row holds it). Visits, invoices, payments, adjustments, and unlinked Suno measures stay on the row that holds them. `noah_merged_into_patient_id` is set only on a Noah-only source. That is the only chart that returns `kind: 'merged'` and redirects. A Suno-matched source keeps its chart and stays in search.

Time source for every row of the table: the notice clock is `noah_es_event.transmission_at`. Patient and merge rows compare it to `noah_es_guid_tombstone.transmission_at` for that `(org_id, noah_guid)`. Action rows compare it to `noah_es_action_tombstone.transmission_at` for that `(org_id, action_id)`. `created_at` is not the clock. A null notice time does not override a stored time. An equal or earlier notice time does not override a stored time. A strictly later notice time may change kind only where the table says the transition is allowed. A newer create, update, or harvest for a guid that already has a `deleted` tombstone does not clear it and does not revive the patient. Mark confirmed this on 2026-10-11. The handler logs `[noah-es] guid reuse` with `target` and the internal event id, and no guid. The `NoahEsGuidReuse` alarm in §10 fires from that line. Removing that alarm is a Terraform change only. No column depends on it.

`PatientFieldRequirementsUpdated` is not in this table. It logs and finishes `ignored`.

| Case | Outcome | Kind transition | Time source |
| --- | --- | --- | --- |
| Delete, no patient row and no tombstone | `delete_pending`. Insert a `deleted` tombstone. Do not insert `cdr_patient`. | none → `deleted` | Notice `noah_es_event.transmission_at`, or null, is stored on `noah_es_guid_tombstone.transmission_at`. |
| Delete, patient row exists, not yet deleted | `patient_deleted`. Conditional set `noah_deleted_at`. Set `removed_at` on that patient's Noah locators where `removed_at IS NULL`. Set `deactivated_at` on every linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. An unlinked Suno measure stays active. Tombstone `deleted`. Do not delete rows. A Suno-matched patient stays in search, marketing, and workflow. A Noah-only patient drops out of those lists. | none → `deleted` | Notice `noah_es_event.transmission_at` against `noah_es_guid_tombstone.transmission_at`. A second racer sees zero rows and does not audit. |
| Delete replay, or delete when `noah_deleted_at` is already set | `already_deleted`. No audit from the second runner. | `deleted` stays `deleted` | Notice `noah_es_event.transmission_at` equal to or older than `noah_es_guid_tombstone.transmission_at` is a no-op. A later delete does not move that timestamp backward. |
| Delete of A after A is already a merged alias | `merged_source_deleted`. Do not delete B and do not hide B's actions. | `merged` stays `merged`. Not `deleted`. | Notice `noah_es_event.transmission_at` against the source guid tombstone. A later delete of the source does not switch kind. |
| Delete of B after A was merged into B | `patient_deleted` on B. Hide the Noah locators now on B, including ones moved from A, and deactivate those Noah measures. Aliases stay pointed at B. B drops out of search only when B is Noah-only. | B: none or existing → `deleted`. A's tombstone stays `merged`. | B uses notice `noah_es_event.transmission_at` against B's guid tombstone. A's guid tombstone clock does not change. |
| B is already deleted, then A is merged into B | `patient_merged`. Move A's Noah locators, Noah measures, and Noah link onto B. Do not move visits, invoices, payments, adjustments, or Suno measures. Do not clear B's `noah_deleted_at`. Noah-only A sets `noah_merged_into_patient_id`. Suno-matched A does not, and stays in search. | A: none or `deleted` → `merged` into B. B stays `deleted`. | Allowed only when the merge notice `noah_es_event.transmission_at` is strictly newer than A's `noah_es_guid_tombstone.transmission_at`, or A has no tombstone. B is not undeleted. |
| A is deleted, then A is merged into B | `patient_merged`. Switch A's tombstone to `merged` into B in the same transaction. Move Noah locators, Noah measures, and the Noah link to B. Clear `removed_at` and the matching measure `deactivated_at` only for locators hidden solely by that patient delete and that have no action tombstone. Noah-only A uses one conditional statement: `UPDATE cdr_patient SET noah_deleted_at = NULL, noah_merged_into_patient_id = ? WHERE id = ? AND noah_deleted_at IS NOT NULL AND noah_merged_into_patient_id IS NULL`. Suno-matched A uses one conditional statement that clears `noah_deleted_at` and `noah_patient_guid` and does not set `noah_merged_into_patient_id`. Zero affected rows means the statement did not apply. Do not clear `noah_deleted_at` in a separate statement. | `deleted` → `merged`. This is the one allowed `deleted` → `merged` switch. | Allowed only when the merge notice `noah_es_event.transmission_at` is strictly greater than A's guid-tombstone `transmission_at`. Otherwise the next row. |
| Merge older than an existing delete tombstone on A | `stale_merge`. No write. | `deleted` stays `deleted`. | Merge notice `noah_es_event.transmission_at` is null, earlier than, or equal to A's guid-tombstone `transmission_at`. Affected-row count stays 0. |
| Merge, both rows live, same org | `patient_merged`. Flatten. Move Noah locators, Noah measures, and the Noah link. Leave Suno and financial rows. Redirect only when A is Noah-only. | A → `merged` into the live survivor. | Notice `noah_es_event.transmission_at` is newer than A's guid-tombstone `transmission_at`, or A has none. |
| Merge A→B when B is an alias of C (B→C already flattened) | `patient_merged`. A points at C, not at B. | A → `merged` into C. | Notice `noah_es_event.transmission_at` against A's guid-tombstone `transmission_at`. |
| Merge A→B then B→C | `patient_merged`. One transaction. Repoint every tombstone with `merged_into_guid = B` to C, using the new index. Move B's Noah locators, Noah measures, and Noah link to C. B becomes an alias of C only when B is Noah-only. After commit, no alias points at an alias. | B → `merged` into C. Aliases that pointed at B now point at C. | Notice `noah_es_event.transmission_at` against B's guid-tombstone `transmission_at`. A replay of either merge affects zero rows. |
| Cycle (survivor resolves to the source) | `merge_cycle`. Transaction rolls back. Rows unchanged. | none | Neither tombstone clock is read after the cycle check fails. |
| Only A exists (rekey) | `merge_rekeyed`. Set `noah_patient_guid` to B. If the row is Noah-only and `ehr_id` is A's guid, set `ehr_id` to B and the current chart capture's `ehr_record_id` from A to B. If the row is Suno-matched, leave `ehr_id` and the Suno chart. Tombstone A's guid as `merged` with `patient_id` still this row. Do not redirect. | A → `merged` recorded on the tombstone. The patient row is the survivor, so `noah_merged_into_patient_id` stays null. | Notice `noah_es_event.transmission_at` newer than A's guid-tombstone `transmission_at`. If B's guid already has a `deleted` tombstone, do not rekey. Outcome `guid_reuse`. |
| Only-A rekey races a harvest insert of B | The writer locks A and looks up B's guid in the same org. If B's row is visible, do not rekey A's `ehr_id`. Run the both-exist merge instead. If the `ehr_id` unique key throws because the insert committed in between, roll back to the savepoint, re-read B, and run that same both-exist merge. One effect. | Ends as A `merged` into B's row. | The harvest does not write lifecycle columns. The writer's notice clock is still `noah_es_event.transmission_at` against the guid tombstone once it chooses the both-exist merge. |
| Only B exists in this org | `merge_target_only`. Tombstone A → B. Do not insert A. | A → `merged`. | Notice `noah_es_event.transmission_at` against the new guid tombstone for A. A later harvest of A reads that tombstone and calls the writer. It does not insert a live A. |
| Survivor exists only in another org, or tenant mismatch | `merge_unknown` or the existing `tenant_mismatch`. No write in this org. | none | No tombstone clock. Tenant mismatch is rejected before the writer, as today. |
| Neither patient exists | `merge_unknown` only when the parties are known and absent. `merge_parties_missing` when the survivor guid is not stored yet. No patient insert. | Tombstone A → B's guid with `patient_id` null, only when both guids are known. | Notice `noah_es_event.transmission_at` against A's guid-tombstone `transmission_at` when both guids are known. |
| `PatientCreated`, `PatientUpdated`, or harvest for a guid that already has a `deleted` tombstone | `guid_reuse`. No demographic write. Do not clear `noah_deleted_at`. Do not insert a patient. Harvest does not call `persistPatient` for that guid. Log `[noah-es] guid reuse`. | `deleted` stays `deleted`. | A newer `noah_es_event.transmission_at` does not override the guid tombstone's `transmission_at` and does not revive the patient. |
| Action delete, locator exists (including after a merge moved it) | `action_deleted`. Conditional `removed_at` on that locator, whichever `patient_id` it has now. In the same transaction, set `deactivated_at` on each linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. An unlinked Suno measure stays active. Action tombstone. Do not delete the capture. | Action tombstone inserted. | Notice `noah_es_event.transmission_at` older than or equal to `noah_es_action_tombstone.transmission_at` is `already_removed`. |
| Action delete, no locator yet | `action_delete_pending`. Action tombstone only. A later action create stores the capture and calls the writer, which writes the locator with `removed_at` set (BH-50C-9). It does not call `upsertNoahEsActionLocator`, and it does not add a measure. | none → tombstone | The later create's `noah_es_event.transmission_at` does not clear `noah_es_action_tombstone.transmission_at`. |
| Action delete of an action that already moved to B | Same as the locator-exists row. The handler keys on action id, not on the old patient. | none | The action tombstone clock stays `noah_es_action_tombstone.transmission_at`. A merge does not clear it. |

Measure duplicates on a merge apply to Noah-side measures being moved: linked rows whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. Unlinked Suno measures stay. The unique key will not fire: `(org_id, ehr_system, ehr_id)` does not include `patient_id`, so the `patient_id` update cannot raise that unique error. A clinical duplicate is a different `ehr_id`. Before moving a linked measure, if B already has an active measure with the same non-null `ehr_session_id` and the same `type_code`, leave A's measure on A and count `measure_kept_on_source`. Bullseye and ASI on B then see one session, not two. Locators cannot duplicate: one row per `(org_id, action_id)`.

## 5. Signature verification

No change to `noahEsWebhookSignatureMatches` or to the order in `receive`. A `PatientDeleted`, `PatientMerged`, or `ActionDeleted` body with a bad or missing signature is still an empty 401 and inserts nothing. A good signature still inserts, then the drain runs. Tests cover a delete body on both sides. The handler is unreachable when the signature fails.

## 6. Audit

Use the drain's existing `appendAuditEvent` helper. Actor is null. `actorOrgId` and `effectiveOrgId` are the connection's org. `resourceType` is `noah_es_connection`. `resourceId` is the connection id. `details` is `{ outcome, eventId }` plus, when rows moved, `{ movedActions, movedMeasures, measureKeptOnSource }`. `eventId` is the internal `noah_es_event.id`. It is not the Noah notification id and not a guid.

No name, date of birth, chart, Noah guid, or action id in `details` (**R7.2**, identity §8). The writer emits this audit only when a conditional update changes a row.

Outcomes: `patient_deleted`, `already_deleted`, `delete_pending`, `merged_source_deleted`, `patient_merged`, `merge_rekeyed`, `merge_target_only`, `merge_unknown`, `merge_parties_missing`, `merge_cycle`, `stale_merge`, `guid_reuse`, `action_deleted`, `action_delete_pending`, `already_removed`, `field_requirements_logged`.

Patient GET and list audits stay on the existing actions. The merged-alias response still writes `cdr_patient.read` when access is granted (§7). Do not put the marker text or the survivor guid in `details`.

## 7. Read paths

Three SQL helpers are exported from `apps/api/src/services/cdr/activePatient.ts`. `activeMeasureSql` is exported from `apps/api/src/services/cdr/activeMeasure.ts`.

- `noahOnlyPatientSql`: `ehr_system = :noahEsCode`, bound to `requireNoahEsEhrSystem().code` (numeric `5`).
- `noahLinkActiveSql`: `noah_patient_guid IS NOT NULL AND noah_deleted_at IS NULL AND noah_merged_into_patient_id IS NULL` and no `deleted` or `merged` row in `noah_es_guid_tombstone` for that `(org_id, noah_guid)`.
- `activePatientSql`: `deactivated_at IS NULL AND NOT (noahOnlyPatientSql AND (noah_deleted_at IS NOT NULL OR noah_merged_into_patient_id IS NOT NULL))`. A Suno-matched patient with `noah_deleted_at` set stays active.
- `activeMeasureSql`: `cdr_patient_measure.deactivated_at IS NULL`.

Who uses which helper:

- The writer uses `noahOnlyPatientSql` to decide whether a delete hides the whole row and whether a merge sets `noah_merged_into_patient_id`. It uses `noahLinkActiveSql` before any guid stamp. It does not use `activePatientSql` to decide a write.
- The chart notice uses `noahOnlyPatientSql` with `noah_deleted_at` set and `noah_merged_into_patient_id` null. That is the only `deleted_in_noah` case.
- The redirect uses `noahOnlyPatientSql` with `noah_merged_into_patient_id` set. That is the only `kind: 'merged'` case.
- The Deleted in Noah list does not use `activePatientSql`. It includes rows that fail `noahLinkActiveSql`, and it uses `noahOnlyPatientSql` only to set the `noahOnly` flag.
- The Noah tab uses `noahLinkActiveSql` and omits locators with `removed_at` set. It does not use `activePatientSql`.
- Clinical search, marketing, and workflow use `activePatientSql`. They do not keep a private `deactivated_at IS NULL` check. `includeDeactivated` adds back rows with `deactivated_at` set and still excludes Noah-only deleted and Noah-only merged-away rows.
- REM, Bullseye, and ASI use `activeMeasureSql`.

Unit table for the two patient helpers. "List" is the Deleted in Noah practice list. "Tab" is the Noah tab.

| Source | State | activePatient | noahOnly | noahLinkActive | Notice | Redirect | List | Tab |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Noah-only | live | yes | yes | yes | null | no | no | show |
| Noah-only | deleted | no | yes | no | `deleted_in_noah` | no | yes | hide |
| Noah-only | merged | no | yes | no | `kind: 'merged'` | yes | yes | hide |
| Suno-matched | live | yes | no | yes | null | no | no | show |
| Suno-matched | deleted | yes | no | no | null | no | yes | hide |
| Suno-matched | merged | yes | no | no | null | no | yes | hide |

Noah detail 404s when the Noah link is not active. The Noah tab does not list locators with `removed_at` set.

Clinical GET by slug is a Zod discriminated union in `@quiver/types`, not an optional field on the current object:

- `{ kind: 'patient', noahPatientNotice: 'deleted_in_noah' | null, ...current detail fields }`
- `{ kind: 'merged', mergedIntoPatientSlug: string }`

`kind: 'patient'` with a null notice is the live chart. `kind: 'patient'` with `deleted_in_noah` is a Noah-only open-by-slug chart plus the marker. A Suno-matched patient never gets `deleted_in_noah` on the whole chart. Their Noah link is hidden on the Noah tab, and the Deleted in Noah section (§8a) shows what was removed. `kind: 'merged'` is returned only for a Noah-only alias. It has no demographics of A. The web app navigates to `mergedIntoPatientSlug` before it mounts visit or invoice lists (§8).

That merged response is produced only after the same `requirePhiAccess` and `effectiveOrgId` checks as the live GET. A caller who would get 404 for an unknown slug in that org gets the same 404 problem document here, with no survivor slug. A caller who fails the PHI guard gets the same status the live GET already returns. Neither path reveals that the slug exists. When the merged body is returned, `cdr_patient.read` is still written, `resourceId` A's numeric id, `details` without a guid. React Query can show a stale list until the next refetch. Org switch already resets the cache. This slice adds no new invalidation channel. That stale window is accepted.

Bullseye and ASI compute load one patient by slug ([`bullseyeComputeLoad.ts`](../../apps/api/src/services/bullseye/bullseyeComputeLoad.ts) line 89, [`asiComputeLoad.ts`](../../apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts) line 37). Today the measure loads (Bullseye line 96, ASI line 44) have no `deactivated_at` filter. This slice adds `activeMeasureSql` there and on the chart measure query ([`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) lines 182–186, which feeds REM through [`MeasuresCard`](../../apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx)). If the slug is a Noah-only merged alias, they load the survivor once and do not also load A. A Suno-matched slug is not an alias, so they load that patient. A deactivated Noah-side measure therefore drops out of REM, Bullseye, and ASI. The Deleted in Noah section is where that measure stays visible, once the flag is granted. A Noah-only deleted patient is not a second patient in any aggregate. Opening that chart by slug still shows the marker.

### Read-path and write-path table

Searched `CdrPatient`, `cdr_patient`, and `NoahEsActionLocator` under `apps/`. Disposition is hide, notice, or unchanged. Write rows say what the save is allowed to change.

| Reader | Disposition | Why |
| --- | --- | --- |
| [`noahEsEventPatientLookup.ts`](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) lines 12–38 | hide | GUID match today includes deactivated rows. A deleted or merged-away guid is not refreshed and is not revived. The handler returns `guid_reuse`, `ignored` / `deleted`, or follows the alias. Create/update do not write demographics onto a tombstoned guid. |
| [`NoahEsHarvestService.ts`](../../apps/api/src/services/noahEs/NoahEsHarvestService.ts) `persistPatient` lines 368–455 | hide | Reads the tombstone, then calls the writer. Does not insert or refresh a retired guid. A `deleted` tombstone logs `guid_reuse` and leaves the patient as it is, including a Suno-matched row that stays in search. |
| [`noahClinicalHarvest.ts`](../../apps/api/src/services/cdr/noahClinicalHarvest.ts) `loadNoahEligibleLocalPatients` line 272 | hide | Drop Noah-only retired rows from the eligible set. A Suno-matched patient stays eligible for Suno measures. Do not backfill a tombstoned Noah guid. |
| [`noahKbExportPatientResolve.ts`](../../apps/api/src/cdr/adapters/suno/noahKbExportPatientResolve.ts) `isActive` line 41, load line 76, and [`CdrNoahKbExportImportService.ts`](../../apps/api/src/services/cdr/CdrNoahKbExportImportService.ts) line 128 | hide | Name match stays active-only under `isActivePatient`, so a Suno-matched patient still matches. GUID match must not reattach a tombstoned guid. |
| [`NoahClinicalReviewService.list`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) line 81 | hide | Noah tab and its search. Uses `noahLinkActiveSql` and omits locators with `removed_at`, including on a Suno-matched patient who remains in clinical search. `includeDeactivated` does not bring the Noah rows back. |
| [`NoahClinicalReviewService.detail`](../../apps/api/src/services/cdr/noahClinicalReviewService.ts) line 118 | hide | 404 when the Noah link is deleted or the guid is a merged alias. Locators with `removed_at` are omitted. |
| [`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) list line 85 | hide | Clinical search, Bullseye picker (`useCdrPatients`), and the workflow patient field use `activePatientSql`. A Noah-only deleted or merged-away patient is omitted. A Suno-matched patient stays listed. |
| [`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) GET line 169 | notice | Zod union. Notice and redirect follow `noahOnlyPatientSql` as in the unit table. A Suno-matched chart stays `kind: 'patient'` with a null notice. |
| Nested visit, invoice, payment, and device lists on that controller (lines 352, 458, 560) | notice | They load by slug for an open chart. Financial and Suno rows stay on the patient that holds them. The web does not call these for a Noah-only merged alias, because it redirects first (§8). A direct API call for that slug still returns the rows that remain on it. |
| [`cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) measures lines 182–186 and [`MeasuresCard`](../../apps/web/src/components/clinicalReview/PatientDetail/MeasuresCard.tsx) | hide | REM on the chart. The query adds `activeMeasureSql`. A deactivated Noah-side measure, including KB-export and Suno-arrived, is not shown here. The Deleted in Noah section lists it. |
| [`bullseyeComputeLoad.ts`](../../apps/api/src/services/bullseye/bullseyeComputeLoad.ts) lines 89 and 96, and [`bullseyeController.ts`](../../apps/api/src/controllers/bullseyeController.ts) line 164 | hide | One slug, one compute. A Noah-only merged slug resolves to the survivor so A and B are not both counted. Measure load at line 96 adds `activeMeasureSql`. |
| [`asiComputeLoad.ts`](../../apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts) lines 37 and 44 | hide | Same patient rule as Bullseye. Measure load at line 44 adds `activeMeasureSql`. |
| [`WorkflowSubjectPatientField.tsx`](../../apps/web/src/components/workflows/WorkflowSubjectPatientField.tsx) via the patient list | hide | The picker cannot offer a Noah-only deleted or merged-away patient. A Suno-matched patient stays available. |
| [`workflowAssignmentService.ts`](../../apps/api/src/services/workflows/workflowAssignmentService.ts) `resolveSubjectPatientId` lines 58–66 | hide | A new or edited assignment cannot attach a Noah-only retired patient. A Suno-matched patient still attaches. Same not-found error as a missing slug when the Noah-only row is rejected. |
| [`workflowAssignmentService.ts`](../../apps/api/src/services/workflows/workflowAssignmentService.ts) `buildStaffAssignmentDetail` line 192 | notice | An assignment that already points at the patient keeps its subject. A Noah-only deleted chart shows the marker. A Suno-matched chart stays the live chart. |
| [`loadCandidateGraphs.ts`](../../apps/api/src/services/marketing/loadCandidateGraphs.ts) `forEachCandidatePage` line 201, `loadCandidateGraphsForPatientIds` line 245, and the ceiling count line 174 | hide | Noah-only deleted and merged-away patients are not outreach candidates. A Suno-matched patient with `noah_deleted_at` set stays a candidate and still counts toward the scan ceiling. Existing membership rows are not deleted. |
| [`knowledgeFactorService.ts`](../../apps/api/src/services/guest/knowledgeFactorService.ts) line 16 | unchanged | Verifies a patient id already stored on a workflow grant. It is not a search and not a new assignment. Hiding it would lock a guest out of an in-flight workflow. |
| [`financialWorklists.ts`](../../apps/api/src/services/financial/financialWorklists.ts) lines 133, 206, 221, 325 | unchanged | These are invoice and visit rows that stay. The name on the row is the financial line. Opening the patient slug is the notice path. |
| [`financialLedgers.ts`](../../apps/api/src/services/financial/financialLedgers.ts) and [`financialOpportunityVisits.ts`](../../apps/api/src/services/financial/financialOpportunityVisits.ts) | unchanged | Same as the worklists. They do not search patients. |
| [`rptPatientCohortsService.ts`](../../apps/api/src/services/rpt/rptPatientCohortsService.ts) | unchanged | Reads `rpt_org_monthly_cohort_member`, a historical snapshot. This slice does not rewrite past months. |
| [`noahEsEventActivity.ts`](../../apps/api/src/services/noahEs/noahEsEventActivity.ts) lines 247, 262, 422, 465 | unchanged | Practice-page delivery ledger, not patient search. It may still show a name for a notice. It does not add that name to logs. |
| Operator-doc pages | unchanged | No patient-count query. The marketing ceiling above is the count this slice changes. |
| Invoice, visit, and payment lists, [`LineItemList.tsx`](../../apps/web/src/components/clinicalReview/LineItemList.tsx) | unchanged | Financial rows stay. The marker is on the chart, not on every line. |
| [`noahClinicalUpsert.ts`](../../apps/api/src/services/cdr/noahClinicalUpsert.ts) `stampPatientNoahGuidFromSessions` line 612 | hide | Column-scoped guid stamp only (§4). A full `save(patient)` is not used. A tombstone or a set lifecycle column means no write. |
| [`noahEsActionWrite.ts`](../../apps/api/src/services/noahEs/noahEsActionWrite.ts) line 62 | hide | Alias lookup and the action upsert share one transaction and take `FOR SHARE` on the patient row. Does not add an active measure when an action tombstone exists, or when the survivor is Noah-only and deleted. An action create after a tombstone goes through the writer (BH-50C-9). |
| [`noahEsActionLocator.ts`](../../apps/api/src/services/noahEs/noahEsActionLocator.ts) lines 27–31 | hide | `ON DUPLICATE KEY UPDATE` never assigns `removed_at`. `patient_id` is the survivor after the `FOR SHARE` read, so `ActionUpdated` after a merge leaves the locator on B, and `ActionUpdated` after an action delete leaves `removed_at` set. |
| [`sunoPatientProjections.ts`](../../apps/api/src/cdr/adapters/suno/sunoPatientProjections.ts) `projectCdrPatientFromSunoV1` line 39, applied by [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) `upsertFact` line 2355 | hide | Explicit-column `update()`. Lifecycle columns are omitted. A clinical upsert after a delete keeps `noah_deleted_at` and does not revive a tombstoned guid. |
| [`projectPatientFeed.ts`](../../apps/api/src/services/cdr/sunoFeed/projectPatientFeed.ts) line 8, applied by [`importPatientFile.ts`](../../apps/api/src/services/cdr/sunoFeed/importPatientFile.ts) line 98 | hide | Same explicit-column `update()` for a Suno patient re-import. `deactivated_at` may still change. `noah_deleted_at` and `noah_merged_into_patient_id` do not. The Suno-matched patient stays in search. |
| [`cdrVisitController.ts`](../../apps/api/src/controllers/cdrVisitController.ts) list, `patient.slug` at line 133 | notice | Visit rows stay on the patient that holds them. The API filter is the slug as sent. It is not rewritten to a survivor. The web does not call this list for a Noah-only merged alias (§8). A Suno-matched chart still calls it. `includeDeactivated` filters `visit.deactivatedAt` only. |
| [`cdrInvoiceController.ts`](../../apps/api/src/controllers/cdrInvoiceController.ts) list line 79 and `listLineItems` line 318 | notice | Invoice and line-item rows stay on the patient that holds them. The API accepts a merged alias slug and returns the rows still on that patient. The web redirects a Noah-only alias before these calls. A Suno-matched chart still calls them. |
| [`resolveDeviceForMeasure.ts`](../../apps/api/src/services/cdr/resolveDeviceForMeasure.ts) | unchanged | Matches a device the caller already loaded. It does not query `cdr_patient`. |
| [`sunoNoahDeviceEnrichment.ts`](../../apps/api/src/cdr/adapters/suno/sunoNoahDeviceEnrichment.ts) | unchanged | Mark decided the Noah-sourced device serial and model stay on the device row after a delete. This module does not query `cdr_patient` and the delete path does not clear those fields. |
| Billing CSV match (`CdrBillingCsvImportService`) | unchanged | Matches Suno `ehr_id` to post a billing row. It does not write `cdr_patient` lifecycle columns. |
| MCP patient tool | unchanged | There is no MCP patient tool in this repo. A later one uses `activePatientSql`. |

## 8. Marker in the UI, and the deploy window

Exact string: **Patient deleted in Noah**. Show it only when `kind === 'patient'` and `noahPatientNotice === 'deleted_in_noah'`. That notice is set only for a Noah-only patient. A Suno-matched patient does not get this banner. Their chart stays the live Suno chart, and §8a shows the Noah-side removal.

- [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx), under the name, for a Noah-only deleted chart.
- [`BullseyeView.tsx`](../../apps/web/src/components/bullseye/BullseyeView.tsx), when a Noah-only deleted patient slug is selected and the detail has loaded.

Do not show it on the Noah tab (that detail 404s). Do not add a VCP banner. Do not add an admin banner or any other in-product deprecation warning. The operator alarm is the worksheet signal.

`kind === 'merged'` is a Noah-only alias. [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx) navigates to the survivor slug before it mounts [`VisitsCard`](../../apps/web/src/components/clinicalReview/PatientDetail/VisitsCard.tsx) or [`InvoicesCard`](../../apps/web/src/components/clinicalReview/PatientDetail/InvoicesCard.tsx). Those cards are what call the visit and invoice lists. The redirect does not render an empty chart: keep the existing loading skeleton until B's `kind: 'patient'` payload arrives, or the existing error text if B 404s. A Suno-matched chart is not `kind: 'merged'`, so its visit and invoice lists still load.

The web app deploys before the API (same order as FEAT-24). Both sides fail safe:

- New web, old API. The response has no `kind` and no `noahPatientNotice`. The client treats that body as `kind: 'patient'` with a null notice. The chart renders as it does today. No crash, no blank page.
- Old web, new API, live patient. The API also accepts a request from an old client by returning `kind: 'patient'`. The old schema requires today's fields. Those fields stay on the `kind: 'patient'` object, so the old parser succeeds and ignores `kind`.
- Old web, new API, merged alias. The body is `{ kind: 'merged', mergedIntoPatientSlug }` and does not match the old schema. `parseWithSchema` throws. `PatientDetailView` already shows "Patient not found" on `isError`. It does not render a blank chart. After the new web is loaded, the same URL navigates to the survivor before visit and invoice lists.

Loading, empty, and error stay as they are. `canAccessPhi === false` still shows no chart and no marker. The PHI gate stays in front of the banner.

## 8a. Deleted in Noah screens

Mark locked the screens on 2026-10-11, and later the same day he kept them in this increment. Build them last (§13). The cert behavior (headers, subscription, delete, merge, action delete, search, marker, redirect) does not read the flag and works with it off.

The flag is the feature key `cdr.noah-deleted.read` in `@quiver/types`. `defaultFeatureEnabled` returns false for every role and org type, so no template grant exists. Turning it on is a feature-access grant. Nav in [`navRegistry.tsx`](../../apps/web/src/shells/navRegistry.tsx) and [`buildOrgDetailNav.tsx`](../../apps/web/src/shells/buildOrgDetailNav.tsx) renders "Deleted in Noah" only when `canAccessFeature` is true for that key. An API that does not know the key yet does not grant it, so the web-first deploy has no link and no request.

Two surfaces, both read-only, for the caller's own practice:

- A **Deleted in Noah** section on [`PatientDetailView.tsx`](../../apps/web/src/components/clinicalReview/PatientDetailView.tsx), mounted only when the flag is granted. It lists that patient's deleted Noah actions and deactivated Noah-side measures, and any merged-away alias with the survivor slug and the same `occurredAt` as the practice list. Empty, loading, and error states. No restore control. The copy says Noah is the source of truth.
- A practice list at `/clinical-review/deleted-in-noah`. Rows are deleted patients (Noah-only and Suno-matched), deleted actions and measures, and merged aliases with the survivor slug.

`@quiver/types` holds the schemas. Public handles are slugs. `measureSlug` is `CdrPatientMeasure.slug` (§4).

`occurredAt` is one expression per row kind. `occurredAtSource` says which clock that expression used. `noah` means Noah's `transmission_at`. `received` means `created_at`, the time Quiver recorded the tombstone, and it is used only when `transmission_at` is null.

| Kind | `occurredAt` | `occurredAtSource` |
| --- | --- | --- |
| `deleted_patient` | `COALESCE(transmission_at, created_at)` on the `deleted` guid tombstone for that `(org_id, noah_guid)` | `noah` when `transmission_at` is not null, otherwise `received` |
| `deleted_action` | Action tombstone `COALESCE(transmission_at, created_at)` when that `(org_id, action_id)` row exists. Otherwise the patient's `deleted` guid tombstone, the same expression. A patient delete uses this fallback, because it sets `removed_at` and writes no action tombstone. | From the tombstone the expression used: `noah` when that row's `transmission_at` is not null, otherwise `received` |
| `merged_alias` | `COALESCE(transmission_at, created_at)` on the `merged` guid tombstone, which is the stored `event_at` column | same rule |

`deletedAt`, `removedAt`, and `mergedAt` on the item are that same instant. They are not a second clock. The chart section uses the action and alias rows of this table.

The action branch reads `occurredAtSource` with a left join to `noah_es_action_tombstone` on `(org_id, action_id)`. When that row exists, the action tombstone supplies the clock. When it does not, the join falls back through `locator.patient_id` to the patient's `deleted` guid tombstone on `(org_id, noah_patient_guid)`. A `removed_at_source` column is not added. The tombstone already holds the clock, and a copy on the locator would be a second column every outside save would have to omit. Patient delete is the fallback: one guid tombstone covers every locator that delete hid.

Those locators are `deleted_action` rows on the practice list, next to the `deleted_patient` row for the same patient. They share `occurredAt` and `patientSlug`. `kind`, `measureSlug`, `sourceTable`, and `sourceId` keep them apart. The chart section lists them the same way.

- Practice list request query, in `@quiver/types`: `page` is `z.coerce.number().int().min(1).default(1)`, and `pageSize` is `z.coerce.number().int().min(1).max(NOAH_DELETED_LIST_MAX_PAGE_SIZE).default(NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE)`. Those constants are 1-based page, default 50, and max 200, next to `OffsetPageResponse` in [`packages/types/src/api/offsetPage.ts`](../../packages/types/src/api/offsetPage.ts). A `pageSize` of 201, a `page` below 1, or a non-integer is **400**. The handler does not clamp. Rejection is the rule, not a silent cap (P2a).
- Practice list response: `OffsetPageResponse`, the existing page envelope (BH-50C-13). Sort is `occurredAt DESC, kind ASC, patientSlug ASC, measureSlug ASC, sourceTable ASC, sourceId ASC`. `measureSlug` is `''` on patient rows, alias rows, and an action row with no projected measure, so it is not a unique key. `sourceTable` and `sourceId` are the final key: `cdr_patient` plus the patient id, `noah_es_action_locator` plus the locator id, or `noah_es_guid_tombstone` plus the tombstone id. That pair is unique, so the full tuple is unique (P1). Both stay server-side. They are not fields on the response. Items are a Zod union of `{ kind: 'deleted_patient', patientSlug, noahOnly, deletedAt, occurredAt, occurredAtSource }`, `{ kind: 'deleted_action', patientSlug, measureSlug, removedAt, occurredAt, occurredAtSource }`, and `{ kind: 'merged_alias', patientSlug, survivorPatientSlug, mergedAt, occurredAt, occurredAtSource }`. `occurredAtSource` is `'noah' | 'received'`.
- The read loads three branches and no others. Deleted patients are `cdr_patient` rows with `noah_deleted_at` set, using `IX_cdr_patient_org_noah_deleted`. The writer set `noah_deleted_at` to the patient expression above. Deleted actions are locators with `removed_at` set, using `IX_noah_es_action_locator_org_removed`. An action tombstone with no locator yet is not a list row. Merged aliases are guid tombstones with `kind = 'merged'`, using `IX_noah_es_guid_tombstone_org_kind_event` on `event_at`. A `deleted` tombstone is not a second patient row. Each branch `ORDER BY` is the full sort tuple and `LIMIT offset + pageSize`, and that limit is applied before the three lists are merged. The merged slice is `[offset, offset + pageSize)`. Taking that many rows from each branch is enough, because the global page can include at most `offset + pageSize` rows from any one branch. The merge therefore does not hold the rest of an indefinite history (P2b). The patient and locator indexes stop at the time column. Rows that share that time are ordered by `kind`, the slugs, `sourceTable`, and `sourceId` without an index. That filesort is one org's tied rows, which is small enough to leave as is (N19).
- Chart section: the action and alias fields for one patient slug, including `occurredAt` and `occurredAtSource`. It is not paged.

API, mounted in [`apps/api/src/routes/cdr.ts`](../../apps/api/src/routes/cdr.ts):

- `GET /noah/deleted` — practice list. `requireFeature(dataSource, 'cdr.noah-deleted.read')` and `requirePhiAccess()`. The controller uses `effectiveOrgId`. It does not read `X-Org-Context`. The `WHERE` includes that org, so a Noah id shared with another org is not returned (N15).
- `GET /patients/:patientSlug/noah-deleted` — chart section. Same guards.

A missing grant or a missing route is 404 with the same problem document as an unknown path, so the web cannot tell "flag off" from "API not deployed." `canAccessPhi === false` is the same PHI failure as the live patient GET, and the body has no rows. Unknown slug or wrong org is the same 404 as the live GET, with no survivor slug. No POST, PUT, PATCH, or DELETE is mounted.

The HTTP status stays one 404 for a missing grant and for a missing route, so the response does not tell "flag off" from "API not deployed." The page copy is two sentences, chosen from the feature decision the shell already holds (N17):

- The decision is false, including a grant that was revoked: the page does not call the API. The sentence is "Deleted in Noah is not available."
- The decision is true and the GET returns 404: the sentence is "Deleted in Noah is not available yet." That is the web-first deploy window.

Neither sentence throws or renders a blank chart. The nav link is absent unless the decision is true, so neither window offers a link. A session that still lists the key after a revoke shows the deploy sentence until that session refreshes. Org switch and logout already reset the cache.

Query keys live in `apps/web/src/lib/clinicalReview/noahDeletedQueryKeys.ts`:

- `noahDeletedListKey({ orgSlug, xOrgContext, practiceKey, page, pageSize })` → `['noahDeleted', 'list', ...]`.
- `noahDeletedChartKey({ orgSlug, xOrgContext, practiceKey, patientSlug })` → `['noahDeleted', 'chart', ...]`.

They are not nested under `cdrPatient` or `cdrPatients`. Org switch and logout already call `resetAllQueries`, which drops both. This slice has no mutation, so nothing else calls `invalidateQueries` for these keys. The hooks are not mounted when the flag is off.

Each granted view writes one `req.audit.log` row. Chart section: `action` `noah_es_deleted.read`, `resourceType` `cdr_patient`, `resourceId` the patient numeric id, `details` `{ view: 'chart_section' }`. Practice list: the same action, `resourceId` null, `details` `{ view: 'practice_list', page, pageSize }`. `pageSize` is the value the schema accepted and the handler served, which is at most 200 (N16). A rejected query, including `pageSize` 201, is 400 and writes no list audit row. No name, date of birth, Noah guid, or action id in `details`.

`packages/api-client` exposes `listNoahDeleted` and `getPatientNoahDeleted`. The practice page and the chart section import those methods. They do not call `fetch` themselves. The read service is `apps/api/src/services/cdr/noahDeletedRead.ts` and the controller is `apps/api/src/controllers/cdrNoahDeletedController.ts`.

## 9. Tests

**R10.1 / R10.2.** Synthetic ids only. No `_sandbox` or `_localdata` (**R9.9**).

Unit, no database:

- Header present logs the stable phrase once. A second identical pair does not. A header that fails the character rule logs `rejected` and not the raw value. The 65th new pair evicts the oldest. No guid and no URL. `Noah-Sunset-Date` is not passed to `Date.parse`.
- `route` is the closed union. The IdP token POST does not call the seam.
- Subscription body includes the three new types and not `PatientFieldRequirementsUpdated`. The catalog still sends `DoNotRequest`.
- Bad signature on a `PatientDeleted` body is 401 and inserts nothing. A good signature inserts `transmission_at` only for a `Z` or offset timestamp, and null for a no-offset string.
- `PatientFieldRequirementsUpdated` finishes ignored and does not fetch.
- A merge whose stored references do not yet identify a survivor finishes `merge_parties_missing` and writes no tombstone.
- The deleted-list query schema rejects `pageSize` 201 and `page` 0 with the same 400 the route returns. It does not coerce either value into range.

MySQL integration, gated like [`entity.integration.test.ts`](../../apps/api/src/__tests__/entities/entity.integration.test.ts) (`QUIVER_INTEGRATION_DB=1`, otherwise skipped). Chains, cycles, delete-before-create, rekeys, ordering, and replays live here, not in unit tests:

- Delete of a Noah-only patient keeps the patient, locator, measure, and capture rows. `noah_deleted_at` and `removed_at` are set. Every linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api` has `deactivated_at` set. An unlinked Suno measure stays null. The Noah list omits the patient. The clinical list omits the patient. GET by slug is `kind: 'patient'` with `deleted_in_noah`.
- Delete of a Suno-matched patient sets `noah_deleted_at` and hides the Noah link and Noah actions. The same three linked sources are deactivated. An unlinked Suno measure stays active. Clinical search, marketing `forEachCandidatePage`, and workflow `resolveSubjectPatientId` still return that patient. GET by slug is `kind: 'patient'` with a null notice. REM, Bullseye, and ASI omit the deactivated rows.
- `includeDeactivated=true` still omits a Noah-only deleted patient, and still returns a Suno-matched patient whose only extra flag is `noah_deleted_at`.
- Delete before any patient writes a tombstone and does not insert `cdr_patient`. A later harvest does not insert a live row.
- `PatientUpdated`, `PatientCreated`, or harvest after a delete does not change demographics and does not clear the tombstone. The log line is `[noah-es] guid reuse`. No second live patient is inserted for that guid.
- Two concurrent runs of the same delete change one row and write one audit row. Two concurrent runs of the same merge do the same.
- Merge moves Noah locator and Noah measure `patient_id` to B, and the Noah link. Visits, invoices, payments, adjustments, and Suno measures stay on A. A's row remains. No alias points at an alias. A Noah-only A returns `kind: 'merged'`. A Suno-matched A stays `kind: 'patient'` and stays in search.
- A→B, then B→C, then a replay of both: A's tombstone and `noah_merged_into_patient_id` point at C, and a second replay affects zero rows.
- A cycle leaves both rows unchanged.
- Rekey of a Noah-only A updates `ehr_id` and the chart capture `ehr_record_id`. Rekey of a Suno-matched A changes `noah_patient_guid` only and leaves the Suno `ehr_id`. Neither redirects.
- The only-A rekey, with B inserted before the writer commits, becomes a both-exist merge and does not throw out of the handler.
- B deleted, then A merged into B: A's alias points at B, B stays deleted.
- A deleted, then a later merge of A into B: kind switches to `merged`, and locators hidden only by that patient delete are visible on B.
- A merge older than A's delete tombstone does not switch kind.
- Action delete after the locator moved to B sets `removed_at` on B's locator and `deactivated_at` on each linked measure of source `noah_es_api`, `noah_kb_export`, or `suno_api`. The patient measure query, Bullseye load, and ASI load omit those measures. An unlinked Suno measure stays.
- `ActionDeleted` then `ActionUpdated` for the same action leaves no active measure for that action, inserts no second row, and does not fail the unique key `(org_id, ehr_system, type_code, ehr_session_id)` (BH-50C-11).
- `ActionUpdated` or a clinical harvest after an action delete leaves `deactivated_at` set. The measure upsert's column list does not assign that column (D2a).
- A guid stamp after a Suno-matched merge does not write `noah_patient_guid` back onto the merged row. The tombstone check in the writer rejects the stamp (D4).
- Two orgs that share one Noah id each see only their own rows on `GET /noah/deleted` (N15).
- A merge and an `ActionUpdated` for the same patient run together. The action transaction's `FOR SHARE` waits for the merge `FOR UPDATE`. The locator ends on B. `removed_at` stays null when the action itself was not deleted.
- Action delete before the locator writes a tombstone; the later create stores the locator already removed.
- Missing merge parties: `merge_parties_missing`, no tombstone. After `reference_ids_json` is present, a requeue to `pending` is what a later parser consumes.
- A survivor that exists only in another org, and a notice whose `tenantId` does not match the connection, write nothing in this org.
- A measure on B with the same `type_code` and `ehr_session_id` is not duplicated; A's row stays and `measure_kept_on_source` is 1.
- Marketing `forEachCandidatePage` and workflow `resolveSubjectPatientId` do not return or attach a Noah-only deleted patient. They do return a Suno-matched patient after a Noah delete.
- A Suno re-import (`projectPatientFeed` / `importPatientFile`) after a delete leaves `noah_deleted_at` set. A clinical upsert (`projectCdrPatientFromSunoV1` / `upsertFact`, and `stampPatientNoahGuidFromSessions`) after a delete does the same.
- `ActionUpdated` after a merge keeps the locator's `patient_id` on B. `removed_at` stays null when the action itself was not deleted.
- `ActionUpdated` after an action delete leaves `removed_at` set. The locator upsert does not clear it.
- An action event for a deleted patient stores no new `cdr_patient_measure`. An action create after an action tombstone is written by `noahEsLifecycleWriter` with `removed_at` set.
- The requeue statement changes a `failed` / `merge_parties_missing` row to `pending` and sets `merge_survivor_guid` together. A second run of that statement changes zero rows. A row on another connection is not updated.
- `GET /noah/deleted` returns an `OffsetPageResponse` of at most 200 items, default 50. `pageSize=201` and `page=0` are 400, the handler does not clamp, and no list audit row is written. A valid list audit row records the accepted `pageSize`. Page 2 does not repeat page 1 when the fixture includes several rows with one `occurredAt`, including a patient row, an alias row, an action row whose `measureSlug` is empty, and a locator hidden only by that patient delete (no action tombstone). That locator is a `deleted_action` row beside the `deleted_patient` row, and its `occurredAtSource` matches the guid tombstone. Each item's `occurredAtSource` is `noah` when the tombstone it used has `transmission_at` set, and `received` when that column is null and `created_at` was used. `GET /patients/:slug/noah-deleted` returns that patient's deleted action, deactivated measure, and merged alias with the same clock. A Noah-only deleted patient is on the practice list and absent from patient search. A Suno-matched deleted patient is on both. Each granted GET writes one audit row whose `details` have no guid and no name. A missing grant is 404. Wrong org and `canAccessPhi === false` return the same denial as the live patient GET and no rows. POST, PUT, PATCH, and DELETE on those paths are not mounted. With the flag off, delete, merge, search, the marker, and the redirect still succeed.
- The unit table in §7 is asserted for Noah-only and Suno-matched, each live, deleted, and merged: `activePatientSql`, `noahOnlyPatientSql`, and `noahLinkActiveSql` (D1).

UI: the Noah list does not render a Noah link the API omitted. A Suno-matched patient still renders in clinical search. Patient detail shows the marker when the notice is set, and not when it is null. A `kind: 'merged'` payload redirects before visit and invoice cards mount, and does not flash an empty chart. An old-shaped payload with no `kind` still renders the chart. With the flag granted, the Deleted in Noah section and the practice list render their empty, loading, and error states, and they render no restore control. When the feature decision is false, including a revoked grant, the practice route renders "Deleted in Noah is not available." and does not call the API. When the decision is true and the GET returns 404, it renders "Deleted in Noah is not available yet." The nav has no Deleted in Noah link unless the decision is true. `canAccessPhi === false` shows neither chart, marker, section, nor list.

Coverage: there is no repo-wide Vitest threshold today (**R9.3**). Add these files to the 90% branch include in `apps/api/vitest.config.ts`. If a FEAT-51 include list is already on `master` when this is implemented, append to that list. Do not lower any existing floor.

- `apps/api/src/services/noahEs/noahEsLifecycleWriter.ts`
- `apps/api/src/services/noahEs/noahEsDeprecationHeaders.ts` (the `himsaFetch` reader)
- `apps/api/src/services/noahEs/noahEsPatientDeleted.ts`
- `apps/api/src/services/noahEs/noahEsPatientMerged.ts`
- `apps/api/src/services/noahEs/noahEsActionDeleted.ts`
- `apps/api/src/services/cdr/activePatient.ts` (`activePatientSql`, `noahOnlyPatientSql`, `noahLinkActiveSql`)
- `apps/api/src/services/cdr/activeMeasure.ts` (`activeMeasureSql`)
- `apps/api/src/services/cdr/noahDeletedRead.ts`
- `apps/api/src/controllers/cdrNoahDeletedController.ts`
- the two tombstone entities

Report the branch numbers in the implementation PR.

## 10. Terraform and alarms Mark applies

Commit, do not apply:

- The two log metric filters and the `NoahEsApiDeprecated` alarm in [`infra/modules/observability/main.tf`](../../infra/modules/observability/main.tf).
- The same pair of filters and a `NoahEsGuidReuse` alarm for the phrase `[noah-es] guid reuse`, same period, threshold, and SNS topic. Mark confirmed the behavior on 2026-10-11: the tombstone holds and the patient is not revived (§14). Removing this alarm later is a Terraform change only (N14).
- `terraform fmt` so `terraform-check` passes.

Mark applies to test and prod himself after merge. No new topic, no new key, no region change. Each standard alarm is about $0.10 per month. Two alarms are about $0.20 per month per environment.

## 11. Docs

- [`docs/noah-es-architecture.md`](../../docs/noah-es-architecture.md) §6: the subscription list gains the three types. State the single writer, flatten-at-write, and that soft-deleted patients, action rows, and tombstones are kept indefinitely, which Mark accepted as privacy officer. State that a Noah delete hides the patient only when Noah is the only source, that a merge moves Noah data only and redirects only a Noah-only chart, and that `ActionDeleted` deactivates linked measures of source `noah_es_api`, `noah_kb_export`, and `suno_api`. State the Deleted in Noah chart section and practice list, the feature flag `cdr.noah-deleted.read` defaulting off, the PHI and org checks, the read audit, and that there is no restore. State that a reused guid is not revived and raises the operator alarm. State that `PatientFieldRequirementsUpdated` is not subscribed. State that deprecation headers are logged and alarmed, and that there is no in-app warning. State that `noah_deleted_at` and `removed_at` hold Noah's event time when the notice included `transmission_at`, and that the time Quiver applied the row is the tombstone `created_at` (N20). When `transmission_at` is null, those two columns hold that same `created_at` and the list marks the source `received`. This page is not in the operator-docs manifest.
- [`docs/noah-es-connection-operations.md`](../../docs/noah-es-connection-operations.md): operators do not see a deprecation banner. A deprecation alarm is the signal, and Mark decided that alarm is enough for worksheet 1.1 #5. A Noah-only deleted patient disappears from the Noah tab, from patient search, and from marketing candidates. A Suno-matched patient stays in search, marketing, and workflow, and loses the Noah link and the linked Noah-side measures, including KB-export and Suno-arrived measures. Opening a Noah-only chart or Bullseye shows "Patient deleted in Noah." Practice staff with PHI access open Deleted in Noah on the chart and from the practice list only after the feature is granted. Those screens do not restore data. Device serial and model that came from Noah stay on the device row. This page is in [`apps/api/src/operatorDocs/manifest.ts`](../../apps/api/src/operatorDocs/manifest.ts). Run `pnpm updocs`.
- [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) as-built: delete and merge are subscribed by this follow-up and applied through `noahEsLifecycleWriter`. The receiver and signature are unchanged. `reference_ids_json` stores allowlisted identifier refs, not a clinical body. `merge_survivor_guid` and `reference_ids_json` are the same PHI-adjacent class as `resource_id` and the tombstone guids. Do not reopen the queue decision.

Do not edit the SharePoint requirements from this repo.

## 12. Worksheet answers this unlocks

- **1.1 #5 — Yes, once the alarm ships.** Mark decided on 2026-10-11 at 5:21 PM CT that an operator-only alarm is enough. The app reads `Noah-Deprecated` and `Noah-Sunset-Date` on every Noah ES API response and raises an ops log and a CloudWatch alarm. There is no in-product warning.
- **Delete, merge, and action-delete events — Yes, subscribed and applied**, once the merge parser is unblocked (§14 question 1). Until then, delete and action-delete are applied, and merge fails closed with the references kept for replay.
- **`PatientFieldRequirementsUpdated` — not a Yes.** It is not subscribed and it changes nothing.
- **Patient write — still No.** `DoNotRequest` stays. The July worksheet must not promise a demographics write.

The worksheet `.docx` is not in this repo. Do not invent other question numbers.

## 13. Implementation order

1. Migration, entities, `activePatient.ts`, `activeMeasure.ts`, and `noahEsLifecycleWriter`, registered in `data-source.ts`.
2. Header read inside `himsaFetch`, plus the `.tf` alarms.
3. Subscription constant and the hash-driven PUT. Handler modules dispatch from the drain. Merge stays `merge_parties_missing` until the payload shape in §14 is answered, with `reference_ids_json` stored.
4. Tombstone reads in harvest, KB resolve, and the create/update path, then the delete and action-delete handlers. Column-scoped Suno patient upserts, the measure upsert that omits `deactivated_at`, the locator `UPDATE` that omits `removed_at`, and the action-create path through the writer.
5. Hide paths from the read-path table, including `activeMeasureSql` on REM, Bullseye, and ASI. The Zod union, api-client parse, the UI marker, and the redirect before visit and invoice lists.
6. Docs, sanitizer keys, and `pnpm updocs`.
7. Unit tests with the code they lock. MySQL integration for the resolution table. Coverage numbers in the PR.
8. Last: the feature key `cdr.noah-deleted.read` (default off), `noahDeletedRead`, the two GET routes, api-client methods, query keys, the chart section, and the practice list. The cert slice in steps 1–7 does not read this flag.

`ci-pr` must pass: lint, typecheck, build, test, integration, migration-lint, terraform-check.

## 14. Decisions and open questions

### Mark's decisions, 2026-10-11

1. **Retention.** Soft-deleted patients, action rows, and tombstones are kept indefinitely. They are not purged. Mark accepted this as privacy officer. §2.
2. **Suno-matched delete.** A Noah delete does not hide a patient who is active in Suno. The Noah link and the Noah tab are hidden. A Suno-matched patient stays in search, marketing, and workflow. A patient record is hidden entirely only when Noah is its only source. §4 and §7.
3. **Merge scope.** A merge moves Noah action locators, Noah-side measures, and the Noah link. Visits, invoices, payments, adjustments, and unlinked Suno data stay where they are. The chart redirects only when the merged-away row is Noah-only. §4 and §8.
4. **Action deleted means measure deleted.** `ActionDeleted` sets `deactivated_at` on every linked measure. REM, Bullseye, and ASI stop using it through `activeMeasureSql`. §4 and §7.
5. **Deleted in Noah screens stay in this increment** (5:17 PM CT). Build them last, behind `cdr.noah-deleted.read`, which defaults off. The cert slice works with the flag off. Practice staff with PHI access see their own practice only. Every view writes an audit row. There is no restore action. §8a and §13.
6. **KB-export and Suno-arrived Noah data are Noah-side** (5:20 PM CT). On a patient or action delete, the writer deactivates every linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. An unlinked Suno measure stays. A Suno-matched patient stays in search. §4 and §9.
7. **Device serial and model stay** (5:20 PM CT). Noah-sourced serial and model written by `sunoNoahDeviceEnrichment` remain on the device row after a delete. The read-path row stays unchanged. §7.
8. **Guid reuse** (5:20 PM CT). If Noah re-creates a guid that already has a delete tombstone, the tombstone holds, the patient is not revived, and the operator alarm fires. §4, §9, and §10.
9. **Worksheet 1.1 #5** (5:21 PM CT). An operator-only alarm is enough. Build no in-product warning. Once the alarm ships, the worksheet answer is Yes. §1 and §12.

### Still open

1. **`PatientMerged` field layout.** Which stored `rel` is the retired patient, and which is the survivor, is still unknown. The handler stays on `merge_parties_missing` and does not guess. `reference_ids_json` is stored so a later parser can requeue those rows (§3). Delete, action delete, the deprecation alarm, and the Deleted in Noah screens do not wait on this. This is the only item still open.
