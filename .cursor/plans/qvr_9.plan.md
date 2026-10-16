---
name: QVR-9 NOAH ES webhooks
overview: "As-built plan for FEAT-50 Increment-003. The public webhook, the noah_es_event ledger, and the in-process drain are already on master. This page records that contract, the attack surface, and the gates that stay closed. It authorizes no application code."
todos:
  - id: record-contract
    content: Record the as-built receiver, drain, and gates. No application code.
    status: completed
isProject: false
---

# QVR-9 — FEAT-50 Increment-003, NOAH ES webhooks and incremental sync

Plan only. Mark gated this card at 3:32 PM CT on 16 Oct 2026. Checked against `master` `32d54ea4`. The OneDrive spec mirror (`FEAT-50 Increment-003.md`, `FEAT-50 STATUS.md`, `FEAT-50 Addendum-Cert-2026-10-01.md`) was last written 2026-10-05 and is not in git. Where that mirror and [ADR-0015 As built](../../docs/adr/0015-noah-es-webhook-event-receiver.md) disagree, the ADR on master wins.

No application code lands with this plan. No `terraform apply`. No assumed AWS role. No QA merge-into capture. No PHI in this page, the pull request, logs, or fixtures.

## What is already on master

Increment-003 is built. The architecture page says so in its status line and in roadmap row 3. The receiver commit is `b2babfd9`. Blackhat's as-built tip `804b2228` is an ancestor of `master`. The certification follow-up merged in PR #18 (`ed8669ad`) and is what subscribed delete and merge.

The live contract is:

- [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) — decision, conditions 1–10, and the As built section. The Shape section in that ADR is illustrative. The migration and the As built section win.
- [docs/noah-es-architecture.md](../../docs/noah-es-architecture.md) §6 and roadmap row 3.
- [docs/noah-es-connection-operations.md](../../docs/noah-es-connection-operations.md) — Change notices, and Deletes, merges, and deprecation.
- [ADR-0017](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md) — the writer is a later slice. This submission sends `DoNotRequest`.
- The historical build plan [noah_es_webhooks_7386c0a5.plan.md](noah_es_webhooks_7386c0a5.plan.md). It predates the merge. Do not implement from it.
- Delete, merge, tombstones, and deprecation-header alarms live in [feat_50_cert_followup.plan.md](feat_50_cert_followup.plan.md). This card does not re-plan them.

## Files read in full

These are the files this plan was checked against, end to end, on `32d54ea4` unless noted.

| File | Why it is in the contract |
| --- | --- |
| OneDrive `FEAT-50 Increment-003.md` (2026-10-05 mirror, not in git) | Spec record of the receiver. Stale on delete/merge and on the unmerged branch. |
| OneDrive `FEAT-50 STATUS.md` (same mirror) | Status as of 2026-10-05. Next item 1 there (merge `804b2228`) is already done. |
| OneDrive `FEAT-50 Addendum-Cert-2026-10-01.md` (same mirror) | Cert locks. Steps 1, 2, and 4 are this submission. Step 3 stays deferred. |
| [docs/adr/0015-noah-es-webhook-event-receiver.md](../../docs/adr/0015-noah-es-webhook-event-receiver.md) | Decision and As built. |
| [docs/adr/0017-noah-es-ehr-safe-patient-write.md](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md) | Writer stays out. Echo insert-before-call stays a later obligation. |
| [apps/api/src/services/noahEs/NoahEsApiClient.ts](../../apps/api/src/services/noahEs/NoahEsApiClient.ts) | Subscription POST/PUT/DELETE/GET, `fetchEventResource`, token cache. |
| [apps/api/src/services/noahEs/NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) | Challenge, receive order, normalize, insert. |
| [apps/api/src/services/noahEs/noahEsWebhookSignature.ts](../../apps/api/src/services/noahEs/noahEsWebhookSignature.ts) | HMAC over the raw body. |
| [apps/api/src/services/noahEs/noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) | Pass, claim, fetch, echo, collapse, shutdown reclaim. |
| [apps/api/src/services/noahEs/noahEsEventCatchUp.ts](../../apps/api/src/services/noahEs/noahEsEventCatchUp.ts) | 30-minute floor, subscription liveness, unhealthy log. |
| [apps/api/src/services/noahEs/noahEsSubscription.ts](../../apps/api/src/services/noahEs/noahEsSubscription.ts) | Secret once, register/update/delete, public HTTPS gate. |
| [apps/api/src/services/noahEs/noahEsEventConstants.ts](../../apps/api/src/services/noahEs/noahEsEventConstants.ts) | Subscribed types and handler kinds. |
| [apps/api/src/services/noahEs/noahEsEventHref.ts](../../apps/api/src/services/noahEs/noahEsEventHref.ts) | Allowlist and the one derived chart URL. |
| [apps/api/src/services/noahEs/noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) | QA `eventSubscriptions: true`. US `false`. |
| [apps/api/src/routes/noahEsWebhook.ts](../../apps/api/src/routes/noahEsWebhook.ts) | Raw body, empty responses, kick after `end()`. |
| [apps/api/src/entities/NoahEsEvent.ts](../../apps/api/src/entities/NoahEsEvent.ts) | Ledger columns and the unique delivery key. |
| [apps/api/src/entities/NoahEsWriteEcho.ts](../../apps/api/src/entities/NoahEsWriteEcho.ts) | Echo table. This increment does not insert. |
| [apps/api/src/migrations/1745645100112-NoahEsWebhooks.ts](../../apps/api/src/migrations/1745645100112-NoahEsWebhooks.ts) | Event table, echo table, subscription columns, session id, supersede markers. |
| [apps/api/src/migrations/1745645100115-NoahEsCertFollowup.ts](../../apps/api/src/migrations/1745645100115-NoahEsCertFollowup.ts) | `transmission_at`, `merge_survivor_guid`, `reference_ids_json`. Owned by the cert follow-up. |
| [apps/api/src/services/noahEs/noahEsPatientMerged.ts](../../apps/api/src/services/noahEs/noahEsPatientMerged.ts) | Fail-closed until `merge_survivor_guid` is set. The receiver does not set it. |

Mount point, read in the surrounding block of [apps/api/src/app.ts](../../apps/api/src/app.ts): `/webhooks/noah-es` is registered before `express.json()` and outside `/api`.

## Scope

A HIMSA notice is verified, stored on `noah_es_event`, and acknowledged. The API process then fetches the current chart or action and projects it. The 30-minute `noah_es.drain_events` kind is the floor. Operator copy for latency and disconnect is already in [connection operations — Change notices](../../docs/noah-es-connection-operations.md).

Subscribed types on master, from `NOAH_ES_SUBSCRIBED_EVENT_TYPES`:

`PatientCreated`, `PatientUpdated`, `PatientDeleted`, `PatientMerged`, `ActionCreated`, `ActionUpdated`, `ActionDeleted`, `AppPermissionsUpdated`.

`PatientFieldRequirementsUpdated` is a handler kind. It is not in that list. A notice of that type that arrives anyway finishes `ignored` with outcome `field_requirements_logged` and does not fetch a chart.

## Stays on other cards

| Work | Where it lives |
| --- | --- |
| Patient create and update, the confirmation row, nullable `patient_resource_id`, and the echo insert | [ADR-0017](../../docs/adr/0017-noah-es-ehr-safe-patient-write.md). The July worksheet must not promise a patient write. `controlPatientManagement` stays `DoNotRequest`. |
| Clinical action saves (audiogram, speech, REM, fitting) | ADR-0017 and the cert addendum. |
| Per-patient action manifest and the nightly list sweep | FEAT-50 Increment-005. Architecture §6 item 6. This is the detector for a notice HIMSA drops after 7 days. |
| Source cutover, retiring Suno measure harvest, rank-merge changes | [ADR-0016](../../docs/adr/0016-noah-es-primary-clinical-source.md). The event path still does not move a Knowledge Base measure. |
| Private-data projection, format census, re-project job, manufacturer readers | FEAT-50 Requirements §6, recorded in STATUS as a later slice. `dataFmt=500` is already requested on the action GET. |
| Deprecation headers, tombstones, Noah-only delete visibility, the Deleted in Noah list | [feat_50_cert_followup.plan.md](feat_50_cert_followup.plan.md). |
| Parsing `PatientMerged` into `merge_survivor_guid` | Same follow-up. `handleNoahEsPatientMerged` returns `merge_parties_missing` while that column is null. This plan does not run the QA merge-into capture and does not guess the survivor. |
| SQS, a worker service, RTM / SignalR, a Lambda receiver | Declined in ADR-0015. Revisit triggers stay in that ADR. |
| US webhook registration | Closed until HIMSA confirms the US API host in writing. `us.eventSubscriptions` is false in [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts). |
| A new operator screen | The practice page and webhook history already exist. |
| Rotating `eventNotificationSecret` on retry | The secret is generated once in `ensureSecret`. |
| Copying superseded payloads to S3 | `archived_at` / `archive_uri` stay unused. |

## Done criteria

This pull request is done when `.cursor/plans/qvr_9.plan.md` is the only product change and the open questions stay at the top of the pull request. There is no route, client method, UI, migration, or test to add for the plan itself.

The increment's product bar is already met on `master`, with these gates still closed:

1. US registration stays off until HIMSA's written confirmation of the US API host. QA may register. That host holds no PHI.
2. A notice HIMSA never delivers, or drops after the 7-day retention, is Increment-005's problem.
3. A demographics write is not done until it inserts `noah_es_write_echo` before the HIMSA call (ADR-0015 condition 10, ADR-0017).
4. `PatientMerged` stays fail-closed until a later parser sets `merge_survivor_guid`.

Blackhat's Increment-003 review was PASS WITH CONDITIONS at `804b2228` on 2026-10-04 (critical 0, high 0, no new condition ids). PR #18 changed the subscription set after that review. Whether that later diff needs its own review is open question 8.

## Invariants

Conditions 1–10 are [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md). They are not restated here. These are the ones a change to this path has to keep true, with the as-built detail a reader needs to find the code.

1. **Verify, persist, then 200.** [NoahEsWebhookService.receive](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) returns 200 only after the insert commits. A thrown insert is 503. The router sends an empty body. The kick runs after `res.end()`, and only when `accepted > 0`, and only while `isAcceptingNewIngest()` is true.
2. **The signature is over the raw bytes.** The route uses `express.raw` with a 512 KB limit and `type: () => true`, mounted before `express.json()`. A parsed-then-restringified body would not match.
3. **Dedupe is the unique key** `UQ_noah_es_event_delivery (connection_id, notification_event_id)`, inserted with `ON DUPLICATE KEY UPDATE id = id`. The SELECT before the insert only computes `accepted`. Two concurrent deliveries of the same id still insert one row.
4. **A deactivated or not-connected practice with a valid signature returns 200 and writes no row.** Status must be `connected_full` or `connected_partial`, and `deactivatedAt` must be null.
5. **The event client cannot call a HIMSA write.** `NoahEsEventReadClient` types every write method as `never`. `fetchEventResource` is GET, `redirect: 'manual'`. A 3xx is `rejected`.
6. **Href allowlist.** HTTPS, host equal to that connection's `api_base_url` host, path under `/{tenantId}/api/`, private and metadata addresses refused. A rejected href fails that row as `href_rejected`. The one constructed URL is `noahEsPatientChartUrlFromActionHref`, and it is passed through the same allowlist before the GET.
7. **Action GET sets `dataFmt=500` on that same URL.** An action href with no session segment fails as `session_missing`.
8. **Token 401 ends the pass** and returns the pass's still-running rows to `pending` without an attempt bump (`returnOwnedToPending` with `bumpAttempt` false). A 403 from `fetchEventResource` fails that row only (`forbidden`). See open question 14.
9. **Attempt cap is 5.** Retry delay is `Retry-After`, capped at 60 seconds, default 1 second. The same pass does not claim that row again because `available_at` moves forward.
10. **Shutdown.** `reclaimRunningNoahEsEvents` returns this holder's `running` rows to `pending` with `attempt + 1`. A heartbeat older than two minutes is reclaimed the same way by the catch-up. The event lease is two minutes, renewed on the attended interval, and does not count toward Suno caps.
11. **Collapse.** Pending depth at or above `noahEs.eventBurstCollapseThreshold` (default 200) releases the event lease and runs one harvest under a `collapse` lease. Rows at or below the captured max id become `collapsed` only after that harvest returns `succeeded` or `partial`.
12. **Echo.** Match on unexpired `correlation_id` first. With no correlation id, match `patient_resource_id` (the patient id parsed from an action href). Outcome `ignored` / `self_echo`. Nothing in this increment inserts an echo row. Expired rows are hard-deleted by the catch-up. That delete is the named exception already recorded in ADR-0015 As built.
13. **PHI audit on a chart or action fetch** uses `appendAuditEvent` with `actorUserId: null`, the connection's org, resource type `noah_es_connection`, and `details: { outcome }` where outcome is the handler kind (`patient` or `action`). Grant refresh is `noah_es.event.grant_refresh` and is not a patient read. An audit write failure logs the error name and does not fail the event.
14. **Capture and projection stay one transaction**, and superseded NOAH ES payloads are cleared only after the new row is projected. That behavior is harvest's writer, called from the drain. Suno and Knowledge Base rows are left alone. A string over 256 KB is omitted before the hash. See architecture §6 item 7.

## Decision ledger

| # | Decision | Status on 16 Oct 2026 |
| --- | --- | --- |
| D1 | Webhooks v2, in-process drain, ADR-0011 catch-up as the floor. SQS declined. | Locked. ADR-0015 Accepted. |
| D2 | Persist before 200. Non-2xx is HIMSA's retry. Policy is the HIMSA Webhooks page. After 7 days, Increment-005 is the detector. | Locked. ADR-0015 condition 1 met. |
| D3 | Dedupe key is `(connection_id, notification_event_id)`. `X-Message-ID` is not the key. | Locked. As built. |
| D4 | Unknown slug, missing ciphertext, decrypt failure, and a bad signature are the same empty 401. Timing is not equalized. | Locked. ADR-0015 As built. |
| D5 | Content-Type that is not JSON is 415 after the IP limit and before the slug lookup. | Locked. As built. The October 5 spec lists the HMAC before that 415; the ADR As built sentence is the one the code follows. |
| D6 | Subscribed set includes delete and merge. `PatientFieldRequirementsUpdated` stays off the subscription. | Locked on master by PR #18. The October 5 Increment-003 mirror still says delete and merge are out. ADR-0015 As built is the correction. |
| D7 | `PatientMerged` does not guess a survivor. | Locked fail-closed. Payload layout is open on the cert follow-up, not here. |
| D8 | QA registers. US does not, until HIMSA confirms the US API host. Local `http://localhost:3000` does not call HIMSA. | Locked. Open only on whether that confirmation has arrived (question 4). |
| D9 | Secret purpose `noah_es_connection.event_notification_secret`, subject the connection slug. Platform client id and secret stay in Secrets Manager. | Locked. ADR-0005. |
| D10 | `noah_es_write_echo.patient_resource_id` is still `NOT NULL`. The nullable create-echo migration is ADR-0017's later slice. | Locked out of this card. |
| D11 | A notice with no id or type, or a field over `NOAH_ES_EVENT_FIELD_LIMITS`, is dropped. The delivery still returns 200 if the rest of the insert commits. The log line is a count. | As built. Open question 13, because a dropped notice is acknowledged and HIMSA will not retry it. |
| D12 | Event GET: HTTP 401 ends the pass. HTTP 403 fails that row. The client does not separate a token 403 from a chart 403. | As built. Open question 14. |
| D13 | Blackhat PASS WITH CONDITIONS at `804b2228` (2026-10-04). Catalog `DoNotRequest` at `73c72f12`. | Recorded. Question 8 asks whether PR #18 needs another pass. |
| D14 | Operator alarms are log metric filters on `[noah-es] event ingest unhealthy`, including the work-queue log group. | As built in [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf). This plan does not apply Terraform. |
| D15 | `noah_es_event` rows are kept. Disconnect does not delete them, captures, or measures. | Locked. ADR-0015 As built. Unbounded growth is the recorded R0 tradeoff. |

Platform tunables, already in [platformSettingsCatalog.ts](../../packages/types/src/platformSettingsCatalog.ts): `noahEs.maxConcurrentEventDrains` (2), `noahEs.maxConcurrentCollapses` (1), `noahEs.eventBurstCollapseThreshold` (200), `noahEs.eventDrainClaimBatch` (25), `noahEs.webhookMaxPerConnectionHour` (300), `noahEs.eventBacklogAlarmSeconds` (3600), `noahEs.subscriptionCheckIntervalMinutes` (360). The attempt cap, the 512 KB body cap, the two-minute heartbeat, and the 60-second retry cap are code constants.

## Attack surface

The route is public. It is not a staff session and it is not the guest cookie. The signature is the authorization. A valid signature is a write into Aurora from the internet. The body cap and the two rate limits are the volume ceiling. ADR-0015 Consequences names this as a Blackhat and HITRUST surface.

### Webhook auth and signature

- `POST /webhooks/noah-es/:connectionSlug` and `GET` with `?challenge=`. Any other method falls through to an empty 401. The fallback router also answers 401.
- Order on POST: IP token (`noah-es-webhook-ip:{ip}`, 120 per 60 seconds), then content type, then load the connection by slug, then decrypt, then HMAC, then the per-connection hourly ceiling (`noah-es-webhook:{connectionId}`), then JSON parse, then the connected check, then one insert.
- HMAC-SHA256 of the raw body, base64, in `X-Hub-Signature`. An optional `sha256=` prefix is stripped. Any other prefix is part of the presented mac and fails. Empty header, empty secret, or unequal decoded lengths return false without `timingSafeEqual`. Equal lengths use `timingSafeEqual`.
- Challenge: IP limit, then length 1–256, then the slug must exist. The body is the challenge bytes as `text/plain` with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. The handshake does not call HIMSA and does not check a signature. A longer challenge is 400 and is not reflected.
- The slug is an opaque public handle. It selects which secret to verify. It is not itself a secret.
- Registration sends the secret to HIMSA in the subscription body, over the allowlisted API host, only when the public origin is HTTPS and the target has `eventSubscriptions`.

### Replay

- Same `(connection_id, notification_event_id)` returns 200 and inserts nothing new. `accepted` stays 0 for a pure replay, so the kick does not run.
- There is no timestamp window, nonce, or `X-Message-ID` check. A new notification id is a new row even when the resource id repeats.
- A signed body for a practice that is no longer connected is 200 with no row, so HIMSA stops retrying work Quiver will not read.
- Claim is `SELECT … FOR UPDATE` then an update that still requires `status = 'pending'`. Three API tasks can race. A claim that returns zero rows is a normal outcome.

### PHI handling

- The webhook response body is empty on POST. Challenge echoes only the query value, and only for a known slug.
- `noah_es_event` stores identifiers. It does not store the raw delivery. `resource_id`, `href`, `correlation_id`, `tenant_id`, `merge_survivor_guid`, and `reference_ids_json` are PHI-adjacent. `reference_ids_json` is allowlisted identifier refs (`self` and `selfLegacyId`), as ADR-0015 As built describes.
- `last_error` and `outcome` are short codes (`href_rejected`, `tenant_mismatch`, `attempt_cap`, `self_echo`, `merge_parties_missing`, and the same family). They are not response bodies.
- The drain fetch is a PHI read. The audit row names the connection and the kind. It does not name a patient, a guid, or an href. `canAccessPhi` is not a gate on this path because there is no staff principal. The operator history page is a separate authenticated surface; its PHI rules stay in the operations page and the existing Noah ES UI tests.
- Superseded raw payloads are nulled in the database after projection. They are not copied to S3 by this increment.
- The in-memory client-credentials token is not written to the database. Client material loads through `SecretsLoader`.

### Logging

Allowed lines are counts, error names, the numeric connection id, subscription state, and backlog age in seconds:

- `[noah-es] webhook dropped N notice(s) with no id or type`
- `[noah-es] webhook skipped N notice(s) over a column limit`
- `NOAH ES webhook insert failed` plus `err.name`
- `NOAH ES event drain failed`, lease renew, audit failed, kick failed, subscription read/delete/registration failed: error name only
- `[noah-es] event ingest unhealthy connection={id} subscription={state} backlogAgeSeconds={n}`
- `[noah-es] subscription skipped stored API address is not on the target allowlist connection={id}`

The body, the signature, the challenge, resource ids, hrefs, patient names, and the secret are not logged. A new log line on this path has to stay inside that set (R7.2).

## Tests in, tests out

Tests already on master are the lock. This plan adds none and changes none.

Tests that fail if the receiver, the unique key, or the drain contract is removed:

| Test | What it locks |
| --- | --- |
| [noahEsWebhook.behavior.test.ts](../../apps/api/src/services/noahEs/__tests__/noahEsWebhook.behavior.test.ts) | Same empty 401 for unknown slug and bad signature. Challenge. IP limit before slug lookup. One row for a repeated notification id and 200 both times. 503 when the insert throws. 415 and a non-array write nothing. Deactivated connection accepts and inserts nothing. Raw mount outside `/api`. US target makes no subscription call. Shutdown returns `running` to `pending` with attempt + 1. Unhealthy log, and no alarm when the target does not register. Bearer is not sent to an API address off the allowlist. |
| [noahEsWebhook.inc003.test.ts](../../apps/api/src/services/noahEs/__tests__/noahEsWebhook.inc003.test.ts) | HMAC, Rel `self`, href host check, `dataFmt=500`, subscription body, subscribed names including delete and merge, and the absence of `PatientFieldRequirementsUpdated`. Local origin skips registration. |
| [noahEsEventDrain.behavior.test.ts](../../apps/api/src/services/noahEs/__tests__/noahEsEventDrain.behavior.test.ts) | Drain behavior, including the event read client. |
| [noahEs.targets.test.ts](../../apps/api/src/__tests__/noahEs/noahEs.targets.test.ts) | QA subscriptions on, US off. |
| [tests/integration/noah-es/event-activity.test.ts](../../tests/integration/noah-es/event-activity.test.ts) | Operator event activity. |
| [tests/integration/noah-es/cert-followup.test.ts](../../tests/integration/noah-es/cert-followup.test.ts) | Cert follow-up lifecycle. Linked from the follow-up plan. |

ADR-0015 names four cases a happy path would miss: bad signature inserts nothing; the same notification id twice inserts once; a failed insert is non-2xx; `SIGTERM` mid-pass leaves claimed rows `pending` with attempt + 1. The behavior file covers those four.

Tests this plan does not add: a live HIMSA delivery, a US registration test against a real host, a PatientMerged parser fixture taken from QA, a patient-write echo insert, and an Increment-005 reconciliation test.

## Rollout and rollback

The code is already on `master`. Rollout of registration is a target flag plus a public HTTPS origin, not a new deploy of this card.

**QA.** `eventSubscriptions` is true. Refresh grant and the catch-up call HIMSA only when `noahEsWebhookEndpoint` is HTTPS. HIMSA calls the endpoint during create and update, so the receiver has to be reachable before registration can succeed. The QA host holds no PHI.

**US.** `eventSubscriptions` is false. Refresh grant and the catch-up leave the state `not_registered` and make no subscription call. A backlog that is too old still logs `[noah-es] event ingest unhealthy`. An unregistered practice on this target does not, by itself, raise that alarm. Turning the flag on is a code change in `noahEsTargets.ts` after HIMSA's written confirmation. It is not part of this plan.

**Local.** An `http://localhost:3000` origin sets `not_registered` and does not call HIMSA.

**Alarm.** The metric filter and alarm already exist in `infra/modules/observability/main.tf` for the API log group and the work-queue log group. Applying that module is an operator step. This plan does not run Terraform and does not assume a role.

**Rollback of registration.** Leaving connected (pending, denied, or revoked) asks HIMSA to delete the subscription and stops new ingest. Captures, measures, and `noah_es_event` rows stay. If that delete fails, later deliveries are still accepted and dropped, because the practice is no longer in `CONNECTED`. Flipping `eventSubscriptions` to false stops new registration. It does not delete a subscription HIMSA already has. Disconnect is the lever that deletes. Which lever this card should document as the rollback is open question 11.

**Rollback of the code.** Reverting the receiver stops new inserts. Rows already `pending` remain until a process that still contains the drain claims them. A revert that removes the drain and leaves the route, or the reverse, is a partial rollback and is not the procedure. Echo rows, captures, and measures are not deleted by a code revert.

## Open questions

These are the same questions as the pull request, plus two found while reading the drain.

1. The Linear card body was not readable (Linear is unauthenticated in this run). What did the 3:32 PM CT gate say beyond the title?
2. Is QVR-9 this as-built record, or is there a remaining slice to build?
3. The October 5 Increment-003 mirror still says delete and merge are not subscribed. ADR-0015 As built says they are. Confirm the ADR is the contract.
4. Has HIMSA confirmed the US API host since 2026-10-04?
5. Confirm ADR-0017's writer and the nullable create-echo migration stay out.
6. Confirm Increment-005 stays out.
7. Confirm `PatientFieldRequirementsUpdated` stays unsubscribed.
8. Does PR #18's subscription change need a new Blackhat pass?
9. Is the `PatientMerged` layout still unresolved, and does it stay on the cert follow-up? This plan will not run the QA merge-into capture.
10. Confirm replay is only the unique `(connection_id, notification_event_id)` key.
11. Is rollback disconnect, or is it the `eventSubscriptions` flag?
12. Confirm this plan adds no UI.
13. A notice over a column limit, or with no id or type, is dropped and the delivery can still return 200. Should that stay, or should the whole delivery be 503 so HIMSA retries it?
14. `fetchEventResource` treats every HTTP 403 as that row's failure. Only HTTP 401 ends the pass. The spec's "403 on the token" stop is not a separate branch. Should that stay?
