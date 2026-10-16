---
name: QVR-9 NOAH ES webhooks
overview: "Remaining slice on top of Increment-003, which is already on master. Contract is ADR-0015 as built plus PR #18. This page plans the lookalike-host test, the US comment fix, the B2 drop alarm, the B3 403 breaker, the retired-patient action stop, and the per-patient audit. No application code."
todos:
  - id: lookalike-and-comment
    content: Lookalike-host test on both targets, and rewrite the stale US comments in noahEsTargets.ts.
    status: pending
  - id: drop-alarm
    content: Reason-coded drop and skip logs after the signature check, plus one API-log metric and a 5-minute alarm.
    status: pending
  - id: forbidden-breaker
    content: Keep a single event-fetch 403 terminal, and end the pass on the B3 thresholds with backoff and an alarm.
    status: pending
  - id: retired-patient
    content: Filter the merge survivor, finish a direct retired hit as patient_retired, and test a deleted survivor.
    status: pending
  - id: patient-audit
    content: appendAuditEvent on cdr_patient after a successful action write and after each lifecycle change.
    status: pending
isProject: false
---

# QVR-9 — FEAT-50 Increment-003 remaining slice

Plan only. Increment-003 is built on `master` `32d54ea4`. The contract is [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) As built, plus PR #18. This page is the work still to do. No application code, no `terraform apply`, no assumed AWS role, no QA merge-into capture, and no PHI in this page.

Checked against the working tree on this branch, which matches `master` for the files cited below. Blackhat's send-back on `56494156..56167f9b` is [PR 30, comment 6224370471](https://github.com/arrow-audiology/quiver/pull/30#issuecomment-6224370471) (2026-10-16). He had not posted when the first draft of this plan was written. It is folded in here.

## Rulings (LeBron and Blackhat, Oct 16)

LeBron, on the open questions:

- The contract is ADR-0015 as built, plus PR #18. The October 5 Increment-003 mirror is not the contract.
- ADR-0017's writer, Increment-005, and `PatientFieldRequirementsUpdated` stay out.
- The `PatientMerged` payload stays on QVR-73.
- Replay protection is the unique key `(connection_id, notification_event_id)` only.
- Rollback is disconnect, which deletes the HIMSA subscription. Flipping `eventSubscriptions` off is not the rollback.
- No UI. No migration unless a gap needs one.
- Ruling 13: keep drop-and-200. Drop only after the signature verifies. Unsigned or bad-signature input stays 401. The log carries a count, a reason code, and the delivery id, with no body or field values. A metric alarms on any drop above 0. Over-length values are dropped, never truncated.
- Ruling 14: an event-fetch 403 stays per row, plus a breaker that ends the pass and alarms on 5 consecutive 403s, or on more than 50% 403s once at least 10 rows have been tried. A 403 row is terminal or backed off, never retried every pass. Its log carries only the status and the row id.
- Fix the old D12 and invariant 8 wording, which said a 403 only fails that row.

Blackhat, same day, send-back on `56494156..56167f9b`. Receiver, signature, and subscription code are unchanged from his clear at `56494156`. Clean, and left alone: org scoping, replay and idempotency, `finishOwned`'s `claimed_by` / `run_id` guard, preview-then-lock, token-endpoint 401/403, and event-GET 401 ending the pass. The `[noah-es] merge disagreement` log stays count-free of guids.

1. The merge-survivor lookup can write an action onto a retired or deleted patient. Filter the survivor. A direct hit finishes `patient_retired` and does not call `writeNoahEsAction`. Add a test that fails if that filter is removed.
2. Action writes and lifecycle changes write `appendAuditEvent` rows with `resourceType: 'cdr_patient'` in this slice. LeBron: not deferred to a patient-audit card.
3. Build the B3 403 breaker as ruling 14, with his pass outcome `forbidden_breaker` and the remainder returned to pending with backoff.
4. Add an observability metric filter and an alarm on the B2 drop log.

## Decisions this reverses

The first draft of this plan left the merge path alone and pointed the payload at QVR-73. Blackhat item 1 reverses that for the action lookup. `resolveNoahEsActionPatient` is in this slice. Parsing `PatientMerged` into `merge_survivor_guid` stays on QVR-73. `handleNoahEsPatientMerged` still returns `merge_parties_missing` while that column is null ([noahEsPatientMerged.ts](../../apps/api/src/services/noahEs/noahEsPatientMerged.ts) lines 13–15).

LeBron's ruling 13 asked the drop log to carry a delivery id. Blackhat's later B2 line is count and reason only. This slice follows B2. See Conflicts.

## What already exists

Signature, then drop, then 200. [NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) lines 91–92 return 401 before the drop at lines 114–117 and the over-length skip inside `insertEvents` at lines 204–225. A missing secret or a bad signature never reaches those logs. `eventFits` (lines 174–182) rejects the whole notice. Nothing slices a field to the column width.

A single event-GET 403 is already terminal. [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 461–471 and the chart fetch at lines 563–573 call `finishOwned` with `failed` / `forbidden`. Claim selects `pending` only (lines 817–818), so that row is not retried on the next pass. HTTP 401 is `token_rejected` (line 434) and ends the pass. There is no consecutive counter, no percentage counter, and no breaker log.

Host match is exact equality. [allowlist.ts](../../apps/api/src/services/noahEs/allowlist.ts) line 22: `entry.toLowerCase() === host`. [noahEs.targets.test.ts](../../apps/api/src/__tests__/noahEs/noahEs.targets.test.ts) checks the QA and US list contents. [noahEs.inc001.test.ts](../../apps/api/src/__tests__/noahEs/noahEs.inc001.test.ts) lines 239–250 reject an empty allowlist, `http`, userinfo, and a non-443 port, against `portal.example.test`. Neither test fails if line 22 becomes `endsWith` or `includes`.

US registration stays off. [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) lines 52–56 set `eventSubscriptions: false`. Disconnect deletes the HIMSA subscription in [noahEsSubscription.ts](../../apps/api/src/services/noahEs/noahEsSubscription.ts) `deleteSubscription` and again from the catch-up. That is the rollback. The flag flip is not.

Audit today names the connection. The drain helper at lines 770–788 and [noahEsLifecycleWriter.ts](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) lines 138–147 use `resourceType: 'noah_es_connection'`. [AuditLogWriter.ts](../../apps/api/src/services/audit/AuditLogWriter.ts) already accepts `resourceId: number | null`. No migration.

## Gaps

### Lookalike-host test

Add one test, named `rejects a lookalike host on both targets for the api, token, and portal lists`, beside the existing target test. For `qa` and `us`, take every entry of `apiHosts`, `tokenHosts`, and `portalHosts` from `resolveNoahEsTarget`. `allowlistedHttpsUrl` accepts `https://{host}/` and rejects `https://evil.{host}/` and `https://not{host}/`. `allowlistedPortalUrl` does the same with path `/ManageAppConnections/Approve`. `https://evil.{host}/` is accepted if line 22 becomes `endsWith`. `https://not{host}/` is accepted if it becomes `includes` (`not` + `api.qa.eu.noah-es.com` contains `api.qa.eu.noah-es.com`). Either edit fails this test. Do not change the matcher.

### US comments

Replace the header in [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) lines 4–8. Delete the sentence that the US API host was reached on the same infrastructure as `idp-us`. State that the US portal host is the published portal, that IdP hosts are not a browser redirect allowlist, and that US `eventSubscriptions` stays false until HIMSA confirms the US API host in writing. Keep lines 52–56 false. [docs/noah-es-architecture.md](../../docs/noah-es-architecture.md) already says the host is pending confirmation. This slice does not edit that page.

### Ruling 13 / B2 — drop log and alarm

Already present: drop after a good signature, 401 otherwise, drop rather than truncate, 200 after the insert.

Missing:

- The two `console.error` lines (webhook service lines 117 and 225) carry a count only. Add a reason code to each: `missing_id_or_type` and `over_length`. No body, no field value, no notification id, no href.
- [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf) has no filter for either phrase. Add two filters on the API log group, both emitting one metric, and one alarm on that metric's sum ≥ 1 over 5 minutes (`period = 300`). Same namespace and SNS actions as `noah_es_event_ingest_unhealthy` (lines 152–178). The webhook does not run on the work-queue task, so that log group gets no drop filter.

A test asserts each log line contains the count and the reason code and does not contain the raw notice. The existing behavior tests that snapshot these lines get the new text.

### Ruling 14 / B3 — 403 breaker

Already present: one 403 finishes that row `failed` / `forbidden` and claim will not take it again. 401 still ends the pass. No per-row 403 log exists.

Missing, inside `runNoahEsEventPass`:

- Count event rows whose fetch result is `forbidden`. Five in a row, or more than half once at least ten rows have been counted, set the pass outcome to `forbidden_breaker`.
- Those 403 rows stay terminal. Rows still `running` for this owner go back to `pending` with `available_at` 60 seconds ahead, using `NOAH_ES_RETRY_AFTER_CAP_MS`, and without an attempt bump. [returnOwnedToPending](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 840–851 set `available_at` to now, so the breaker cannot call it unchanged.
- One log line: `[noah-es] event fetch forbidden breaker` plus the counts. No href, no guid, no body. The per-row outcome stays `forbidden` on the row. That is the status. The row id stays on `noah_es_event.id` and is not added to a second log line.
- A metric filter and alarm for that phrase, on the API log group and the work-queue log group, because the same pass runs from the webhook kick and from `runNoahEsCatchUpForOrg`. Period 300, sum ≥ 1. Blackhat named the period for the drop alarm only. The breaker uses that same period.
- Two tests: five consecutive 403s end the pass before a sixth fetch, and six 403s out of ten end it. Five out of ten do not. A later pass does not claim the terminal 403 rows.

Grouped rows that share one URL each count as their own fetched row.

### Retired patient

[noahEsEventPatientLookup.ts](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) line 94 returns the direct guid match with no retired check. Line 106 loads the survivor with `findOne` and no `deactivated_at` or retired predicate. [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) line 637 then calls `writeNoahEsAction`.

`noahRetiredPatientColumnSql` already exists ([activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) lines 26–28) and is already applied to the birth-date branch of the patient lookup (lookup file lines 33–35). It is not applied to the action-patient lookup.

This slice:

- Survivor query: `org_id`, `noah_patient_guid`, `deactivated_at IS NULL`, and `noahRetiredPatientColumnSql('cdr_patient')`.
- Direct hit: if `isActivePatient` is false, the drain finishes the event `failed` / `patient_retired` and does not call `writeNoahEsAction`.
- A test builds a deleted survivor, asserts `writeNoahEsAction` is not called, and fails if the survivor SQL loses `deactivated_at IS NULL` or `noahRetiredPatientColumnSql`. A second assertion covers the direct retired hit and the `patient_retired` outcome.

A filtered survivor returns no row. The drain's existing `patient_missing` terminal (lines 625–634) applies. `patient_retired` is the direct-hit outcome Blackhat named.

### Per-patient audit

After `writeNoahEsAction` returns `measure` or `capture_only`, the drain adds one `appendAuditEvent`: `action: 'noah_es.action.write'`, `resourceType: 'cdr_patient'`, `resourceId` the patient id passed into the writer, `actorUserId: null`, the connection's org, `details: { eventId }` where `eventId` is `noah_es_event.id`. No guid, name, href, or body.

After a lifecycle apply that changed something, [auditChange](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) adds one `cdr_patient` row per distinct patient id that apply wrote (source and survivor when both were written). `action` is `noah_es.lifecycle.apply`. `details` keep the outcome and the event id already on lines 132–137, and the numeric move counts. They do not gain a guid. The existing connection audit stays. The `changed === false` return stays.

`resource_id` is already nullable int. No migration.

## Conflicts

- **Delivery id.** Ruling 13 asks for it. Blackhat B2 says the log is count and reason only. A dropped notice is not inserted, so it has no `noah_es_event.id`. A missing-id notice has no notification id. An over-length notification id is a field value. The log does not carry a delivery id.
- **Suno-matched charts.** `noahRetiredPatientColumnSql` leaves a Suno-matched patient in place when Noah has deleted or merged them ([activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) lines 17–19). `deactivated_at IS NULL` still excludes an EHR-deactivated row. This slice uses that helper, as Blackhat named it. It does not invent a wider "any `noah_deleted_at`" rule.
- **Writer hop.** [noahEsActionWrite.ts](../../apps/api/src/services/noahEs/noahEsActionWrite.ts) lines 73–81 still hop to `noah_merged_into_patient_id`, and lines 105–115 still store `capture_only` when that holder is Noah-only and deleted. This slice stops the event path before the call. It does not change the writer. Harvest is out of this card.
- **Breaker remainder.** Ruling 14's "terminal or backed off" is split. The 403 row stays terminal. Only unprocessed `running` rows are backed off. Backing the 403 row off would retry it, which both rulings forbid.
- **Drop alarm log group.** Blackhat named the API log group. The breaker also runs on the work-queue task, so its filter is on both groups. The drop filter is API only.

## Left alone

Org-scoped queries, the ledger unique key, `finishOwned`'s claim guard, preview-then-lock, the merge-disagreement log and its existing alarm, token 401/403, and event-GET 401. ADR-0017's writer, Increment-005, `PatientFieldRequirementsUpdated`, the `PatientMerged` parser (QVR-73), SQS, RTM, US `eventSubscriptions`, and any new screen.

## Invariant 8 and D12

Event-GET HTTP 401 ends the pass and leaves the remaining rows `pending`. One HTTP 403 finishes that row `failed` / `forbidden` and is not claimed again. Five consecutive 403s, or more than half of at least ten fetched rows, end the pass as `forbidden_breaker`: the 403 rows stay terminal, and rows still running return to `pending` with a 60-second backoff. The pass logs counts only.

## Tests in, tests out

In, already on master: the webhook behavior file (401, replay, 503, raw mount), the increment-003 subscription body test, and the drain behavior file. They stay green, including the tests that must learn the new drop-log text.

Out, added by the implementation PR, not by this one:

- The named lookalike-host test.
- Drop and skip logs assert reason codes and reject a raw notice in the log arguments.
- Breaker tests for both thresholds, and for a terminal 403 that the next pass does not claim.
- Deleted-survivor test that fails if the filter is removed, and a direct-hit `patient_retired` test that never calls `writeNoahEsAction`.
- Audit tests that a successful action write and a lifecycle change call `appendAuditEvent` with `resourceType: 'cdr_patient'` and a numeric patient id, and that `details` have no guid.

## Rollout and rollback

The implementation PR edits API code, tests, and `infra/modules/observability/main.tf`. Applying that module is an operator step after merge. This plan does not apply it.

QA may register. US `eventSubscriptions` stays false until HIMSA's written confirmation. Rollback of a live subscription is disconnect: delete the HIMSA subscription, keep captures, measures, and `noah_es_event` rows. A code revert does not delete a subscription HIMSA already has.
