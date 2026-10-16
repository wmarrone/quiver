---
name: QVR-9 NOAH ES webhooks
overview: "Remaining slice on top of Increment-003, which is already on master. Round 2 folds Blackhat's blocker and Bob's items 1–9 into the lookalike test, the US comment, the B2 alarm, the B3 breaker, the retired-patient stop, and the per-patient audit. No application code."
todos:
  - id: lookalike-and-comment
    content: Lookalike-host test on both targets, and rewrite the US comments so the flag waits on Mark's M2 decision.
    status: pending
  - id: drop-alarm
    content: Reason-coded drop and skip logs after a valid signature, plus API-log filters and a 5-minute alarm with a check that can fail.
    status: pending
  - id: forbidden-breaker
    content: Pure 403 helper. Per-row cutoff, grouped-rows test, and a later pass that advances the clock by at least 60 seconds.
    status: pending
  - id: retired-patient
    content: Patient lookup applies noahLinkActiveSql. A dead Noah link finishes patient_retired and does not write.
    status: pending
  - id: patient-audit
    content: cdr_patient audit after a successful action write and after each lifecycle change, with the three named mutations.
    status: pending
isProject: false
---

# QVR-9 — FEAT-50 Increment-003 remaining slice

Plan only. Increment-003 is built on `master` `32d54ea4`. The contract is [ADR-0015](../../docs/adr/0015-noah-es-webhook-event-receiver.md) As built, plus PR #18. This page is the work still to do. No application code, no `terraform apply`, no assumed AWS role, no QA merge-into capture, and no PHI in this page.

This is round 2, folded onto the plan at `0ada9208`. A third review round stops the slice.

Checked against the working tree on this branch, which matches `master` for the application files cited below. Blackhat's first send-back is [PR 30, comment 6224370471](https://github.com/arrow-audiology/quiver/pull/30#issuecomment-6224370471). His plan review is [comment 6224451164](https://github.com/arrow-audiology/quiver/pull/30#issuecomment-6224451164). Bob's items 1–9 are folded below. His questions a–e were not in that text and are not on the PR. See [Bob's questions a–e](#bobs-questions-ae).

## Rulings (LeBron and Blackhat, Oct 16)

LeBron, on the open questions:

- The contract is ADR-0015 as built, plus PR #18. The October 5 Increment-003 mirror is not the contract.
- ADR-0017's writer, Increment-005, and `PatientFieldRequirementsUpdated` stay out.
- The `PatientMerged` payload stays on QVR-73.
- Replay protection is the unique key `(connection_id, notification_event_id)` only.
- Rollback is disconnect, which deletes the HIMSA subscription. Flipping `eventSubscriptions` off is not the rollback.
- No UI. No migration unless a gap needs one. This slice does not need one.
- Ruling 13: keep drop-and-200. Drop only after the signature verifies. Unsigned or bad-signature input stays 401. Over-length values are dropped, never truncated. The log is a count and a reason code. Blackhat B2 wins over the delivery id. See [Recorded decisions this reverses](#recorded-decisions-this-reverses).
- Ruling 14: an event-fetch 403 stays per row. The breaker ends the pass on 5 consecutive 403s, or on more than 50% 403s once at least 10 rows have been counted. The count is per event row, not per URL group. A 403 row stays terminal. Rows still running return to pending with a 60-second backoff. The log carries counts only.
- Fix the old D12 and invariant 8 wording, quoted below.

Blackhat, same day, on `56494156..56167f9b`. Receiver, signature, and subscription code are unchanged from his clear at `56494156`. Clean, and left alone: org scoping, replay and idempotency, `finishOwned`'s `claimed_by` / `run_id` guard, preview-then-lock, token-endpoint 401/403, and event-GET 401 ending the pass. The `[noah-es] merge disagreement` log stays count-free of guids.

1. The merge-survivor lookup can write an action onto a retired or deleted patient. Filter the survivor. A direct hit finishes `patient_retired` and does not call `writeNoahEsAction`. His plan review then blocked the Suno-matched case: `isActivePatient` still passes. The event path also requires a live Noah link. See the retired-patient gap.
2. Action writes and lifecycle changes write `appendAuditEvent` rows with `resourceType: 'cdr_patient'` in this slice. He accepted this as written and asked the three mutations to be named.
3. Build the B3 403 breaker as ruling 14, with pass outcome `forbidden_breaker`. He accepted this as written. The counter and the backoff live in a pure helper. See [Craft](#craft).
4. Add an observability metric filter and an alarm on the B2 drop log. He accepted this as written. The alarm block to copy is [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf) lines 164–178, which uses `aws_sns_topic.oncall`. The filter for that alarm starts at line 152.

US `eventSubscriptions` stays false until Mark decides (M2). BH-A4 closed on 2026-10-15. The host is published. The comment does not wait on HIMSA's written confirmation.

## Recorded decisions this reverses

The first draft of this plan, commit `0682b6ac`, left the merge path alone and pointed the payload at QVR-73. Blackhat item 1 reverses that for the action lookup. `resolveNoahEsActionPatient` is in this slice. Parsing `PatientMerged` into `merge_survivor_guid` stays on QVR-73. `handleNoahEsPatientMerged` still returns `merge_parties_missing` while that column is null ([noahEsPatientMerged.ts](../../apps/api/src/services/noahEs/noahEsPatientMerged.ts) lines 13–15).

The same draft's decision D12 said: "Event GET: HTTP 401 ends the pass. HTTP 403 fails that row. The client does not separate a token 403 from a chart 403." Its invariant 8 said: "Token 401 ends the pass and returns the pass's still-running rows to pending without an attempt bump (`returnOwnedToPending` with `bumpAttempt` false). A 403 from `fetchEventResource` fails that row only (`forbidden`). See open question 14." Ruling 14 and the B3 breaker replace both sentences. The replacement is [Invariant 8 and D12](#invariant-8-and-d12). One 403 is still terminal. The client still does not separate a token 403 from a chart 403.

LeBron's ruling 13 asked the drop log to carry a delivery id. Blackhat's later B2 line is count and reason only. This slice follows B2. A dropped notice is not inserted, so it has no `noah_es_event.id`. A missing-id notice has no notification id. An over-length notification id is a field value.

The plan at `0ada9208` said, under Conflicts: "This slice uses that helper, as Blackhat named it. It does not invent a wider rule." That sentence meant `isActivePatient` and `noahRetiredPatientColumnSql`. His review of that plan reverses it for the event path. A Suno-matched chart still passes both after Noah deletes the patient ([activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) lines 17–19 and 58–67). The event path also requires [noahLinkActiveSql](../../apps/api/src/services/cdr/activePatient.ts) (lines 34–44). Search, marketing, and workflow keep the Suno-matched exception. This slice does not change those.

The same plan's proposed US header said the flag stays false until HIMSA confirms the US API host in writing. That restored the gate BH-A4 closed. The comment waits on Mark's M2 decision. The flag value stays false. D8 in the first draft ("US does not, until HIMSA confirms the US API host") is reversed only as the reason the flag is off. It is not reversed as permission to turn the flag on.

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
| [apps/api/src/services/noahEs/NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) | Challenge, receive order, normalize, insert. 251 lines. |
| [apps/api/src/services/noahEs/noahEsWebhookSignature.ts](../../apps/api/src/services/noahEs/noahEsWebhookSignature.ts) | HMAC over the raw body. |
| [apps/api/src/services/noahEs/noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) | Pass, claim, fetch, echo, collapse, shutdown reclaim. 975 lines. |
| [apps/api/src/services/noahEs/noahEsEventCatchUp.ts](../../apps/api/src/services/noahEs/noahEsEventCatchUp.ts) | 30-minute floor, subscription liveness, unhealthy log. |
| [apps/api/src/services/noahEs/noahEsSubscription.ts](../../apps/api/src/services/noahEs/noahEsSubscription.ts) | Secret once, register/update/delete, public HTTPS gate. |
| [apps/api/src/services/noahEs/noahEsEventConstants.ts](../../apps/api/src/services/noahEs/noahEsEventConstants.ts) | Subscribed types, handler kinds, `NOAH_ES_RETRY_AFTER_CAP_MS` (60_000). |
| [apps/api/src/services/noahEs/noahEsEventHref.ts](../../apps/api/src/services/noahEs/noahEsEventHref.ts) | Allowlist and the one derived chart URL. |
| [apps/api/src/services/noahEs/noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) | QA `eventSubscriptions: true` at line 50. US `false` at line 56. |
| [apps/api/src/services/noahEs/allowlist.ts](../../apps/api/src/services/noahEs/allowlist.ts) | Exact host match at line 22. |
| [apps/api/src/services/noahEs/noahEsEventPatientLookup.ts](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) | Birth-date SQL and `resolveNoahEsActionPatient`. 107 lines. |
| [apps/api/src/services/cdr/activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) | `noahRetiredPatientColumnSql`, `noahLinkActiveSql`, `isActivePatient`. |
| [apps/api/src/routes/noahEsWebhook.ts](../../apps/api/src/routes/noahEsWebhook.ts) | Raw body, empty responses, kick after `end()`. |
| [apps/api/src/entities/NoahEsEvent.ts](../../apps/api/src/entities/NoahEsEvent.ts) | Ledger columns and the unique delivery key. |
| [apps/api/src/entities/NoahEsWriteEcho.ts](../../apps/api/src/entities/NoahEsWriteEcho.ts) | Echo table. This increment does not insert. `patient_resource_id` is NOT NULL. |
| [apps/api/src/migrations/1745645100112-NoahEsWebhooks.ts](../../apps/api/src/migrations/1745645100112-NoahEsWebhooks.ts) | Event table, echo table, subscription columns, session id, supersede markers. |
| [apps/api/src/migrations/1745645100115-NoahEsCertFollowup.ts](../../apps/api/src/migrations/1745645100115-NoahEsCertFollowup.ts) | Lifecycle columns, tombstones, `transmission_at`, `merge_survivor_guid`, `reference_ids_json`. |
| [apps/api/src/services/noahEs/noahEsPatientMerged.ts](../../apps/api/src/services/noahEs/noahEsPatientMerged.ts) | Fail-closed until `merge_survivor_guid` is set. |
| [apps/api/vitest.config.ts](../../apps/api/vitest.config.ts) | `noahEsCertCoverageInclude`, lines 10–24. |
| [apps/api/vitest.integration.config.ts](../../apps/api/vitest.integration.config.ts) | The run that measures that list at 90% branches per file. |

Mount point, read in the surrounding block of [apps/api/src/app.ts](../../apps/api/src/app.ts): `/webhooks/noah-es` is registered before `express.json()` and outside `/api`.

Read at the cited lines, not end to end in this round: [noahEsLifecycleWriter.ts](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) `auditChange` (lines 126–147), [noahEsActionWrite.ts](../../apps/api/src/services/noahEs/noahEsActionWrite.ts) lines 73–81 and 105–115, [AuditLogWriter.ts](../../apps/api/src/services/audit/AuditLogWriter.ts) `resourceId: number | null`, and the `noah_es_event_ingest_unhealthy` filter and alarm in [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf) (filter at 152, alarm at 164–178). [docs/noah-es-architecture.md](../../docs/noah-es-architecture.md) was read at the status line (line 5), the regional hosts (line 176), and the closed US sentence (line 256).

## Touched code

The implementation PR edits these files. Nothing else.

| File | Change |
| --- | --- |
| [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) | Comments only. Header lines 5–7 and the field comment at lines 21–24. Lines 50 and 56 stay. |
| [NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) | Reason codes on the two existing `console.error` lines (117 and 225). |
| [activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) | One pure predicate, `isNoahLinkActive`, matching `noahLinkActiveSql`. `isActivePatient` stays. |
| [noahEsEventPatientLookup.ts](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) | `resolveNoahEsActionPatient` applies that predicate to the direct hit and to the survivor. |
| New `noahEsForbiddenBreaker.ts` beside the drain | Pure. Consecutive and percentage cutoff, and the 60-second `available_at`. |
| [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) | Calls only. See [Craft](#craft) item 8 and the placement conflict. |
| [noahEsLifecycleWriter.ts](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) | `auditChange` adds one `cdr_patient` row per distinct patient id written. The connection row stays. |
| [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf) | Drop filters and alarm on the API log group. Breaker filters and alarm on the API log group and the work-queue log group. |
| [vitest.config.ts](../../apps/api/vitest.config.ts) | Append the files named in [Coverage](#coverage) to `noahEsCertCoverageInclude`. Do not lower the floor. |
| [vitest.integration.config.ts](../../apps/api/vitest.integration.config.ts) | Add the new test files to `noahEsCertTests` when they are not already under `tests/integration/**`. |
| Tests listed under [Tests](#tests) | One test file per piece, in that piece's commit. |

Not edited: [allowlist.ts](../../apps/api/src/services/noahEs/allowlist.ts) (the matcher stays `===`), [noahEsActionWrite.ts](../../apps/api/src/services/noahEs/noahEsActionWrite.ts), the birth-date SQL in the patient lookup (lines 33–35), [docs/noah-es-architecture.md](../../docs/noah-es-architecture.md), migrations, UI, and `@quiver/types`.

## Re-cited lines

Bob asked for lines 113, 222, 5–7, and 51. These are what those lines are on this tree.

- [NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) line 113 is blank. The not-ingesting return is line 112 (`200`, `accepted: 0`) and it happens before any drop log. Normalize starts at line 114. The drop log is line 117. The earlier citation "drop at lines 114–117" bundled the flatMap with the log.
- Line 222 closes the parameter list of a row that fit. `referenceIdsJson` is line 221. Line 222 is not the skip. The skip is lines 204–206. The skip log is lines 224–225. The earlier range "204–225" included a row that was inserted.
- [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) lines 5–7 are the header sentences. Line 5 says the US portal is published. Lines 6–7 say the US API host was reached on the same infrastructure as `idp-us` and is still pending HIMSA's written confirmation. Line 4 is an empty comment line. Line 8 is the IdP sentence, and it stays. The earlier citation "lines 4–8" included that IdP sentence in the text to replace.
- Line 50 is QA `eventSubscriptions: true`. Line 51 closes the QA object. Line 56 is US `eventSubscriptions: false`. The earlier citation "lines 52–56" is the whole US row. The flag is line 56.

The alarm citation Blackhat corrected: `aws_cloudwatch_metric_alarm.noah_es_event_ingest_unhealthy` is lines 164–178. `alarm_actions` and `ok_actions` are `aws_sns_topic.oncall` (lines 177–178). The filter resource starts at line 152. Period on that alarm is 3600. The new drop and breaker alarms use period 300. They do not copy 3600.

[docs/noah-es-architecture.md](../../docs/noah-es-architecture.md) line 5, line 176, and line 256 still say US registration waits on HIMSA's written confirmation. BH-A4 closed that. This slice does not edit that page. The comment in `noahEsTargets.ts` is the one this slice rewrites.

## What already exists

Signature, then drop, then 200. [NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) lines 91–92 return 401 before normalize. A not-ingesting connection returns at line 112 and does not log a drop. The drop log is line 117. The over-length skip is lines 204–206 and the skip log is lines 224–225. A missing secret or a bad signature never reaches those logs. `eventFits` (lines 174–182) rejects the whole notice. Nothing slices a field to the column width.

A single event-GET 403 is already terminal. [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) lines 461–471 and the chart fetch at lines 563–573 call `finishOwned` with `failed` / `forbidden`. Claim selects `pending` only (lines 817–818), so that row is not retried on the next pass. HTTP 401 is `token_rejected` (line 434) and ends the pass. There is no consecutive counter, no percentage counter, and no breaker log.

Host match is exact equality. [allowlist.ts](../../apps/api/src/services/noahEs/allowlist.ts) line 22: `entry.toLowerCase() === host`. [noahEs.targets.test.ts](../../apps/api/src/__tests__/noahEs/noahEs.targets.test.ts) checks the QA and US list contents. [noahEs.inc001.test.ts](../../apps/api/src/__tests__/noahEs/noahEs.inc001.test.ts) lines 239–250 reject an empty allowlist, `http`, userinfo, and a non-443 port, against `portal.example.test`. Neither test fails if line 22 becomes `endsWith` or `includes`.

US registration stays off. [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) line 56 sets `eventSubscriptions: false`. Line 50 sets QA `true`. Disconnect deletes the HIMSA subscription in [noahEsSubscription.ts](../../apps/api/src/services/noahEs/noahEsSubscription.ts) `deleteSubscription` and again from the catch-up. That is the rollback. The flag flip is not.

Audit today names the connection. The drain helper at lines 770–788 and [noahEsLifecycleWriter.ts](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) lines 138–147 use `resourceType: 'noah_es_connection'`. [AuditLogWriter.ts](../../apps/api/src/services/audit/AuditLogWriter.ts) already accepts `resourceId: number | null`. No migration.

`returnOwnedToPending` (lines 840–851) sets `available_at` to `CURRENT_TIMESTAMP(3)`. The breaker cannot call it unchanged.

## Gaps

### Lookalike-host test

Add one test, named `rejects a lookalike host on both targets for the api, token, and portal lists`. For `qa` and `us`, take every entry of `apiHosts`, `tokenHosts`, and `portalHosts` from `resolveNoahEsTarget`. Call the exported `allowlistedHttpsUrl` and `allowlistedPortalUrl`. `allowlistedHttpsUrl` accepts `https://{host}/` and rejects `https://evil.{host}/` and `https://not{host}/`. `allowlistedPortalUrl` does the same with path `/ManageAppConnections/Approve`.

Named failing change: `https://evil.{host}/` is accepted if line 22 becomes `endsWith`. `https://not{host}/` is accepted if it becomes `includes` (`not` + `api.qa.eu.noah-es.com` contains `api.qa.eu.noah-es.com`). Either edit fails this test. Do not change the matcher.

Entry point: the exported allowlist functions. Not a private helper, and not a string compare inside the test.

### US comments

Replace header lines 6–7. Keep line 5 (the US portal is published) and line 8 (IdP hosts are not a browser redirect allowlist). Delete the sentence that the US API host was reached on the same infrastructure as `idp-us` and is pending HIMSA's written confirmation. State that the US API host is published, that BH-A4 closed on 2026-10-15, and that US `eventSubscriptions` stays false until Mark decides (M2).

Replace the same wait in the field comment at lines 21–24. It now says "US stays off until HIMSA confirms the US API host." It should say the flag stays false until Mark decides (M2).

Keep line 50 `true` and line 56 `false`. Do not turn the flag on.

Named failing change: a test reads `noahEsTargets.ts` and fails if the header or the field comment still contains `pending HIMSA's written confirmation` or `until HIMSA confirms`, and fails if `ROWS.us.eventSubscriptions` is not `false`. Restoring either HIMSA sentence is the edit that goes red. A comment with no such test would be "no test applies." This one applies.

### Ruling 13 / B2 — drop log and alarm

Already present: drop after a good signature, 401 otherwise, drop rather than truncate, 200 after the insert. Line 112 returns before the drop log when the connection is not ingesting.

Missing:

- Line 117 and lines 224–225 carry a count only. Add a reason code to each: `missing_id_or_type` and `over_length`. No body, no field value, no notification id, no href, no delivery id.
- No filter matches either phrase. Add two filters on the API log group, both emitting one metric, and one alarm on that metric's sum ≥ 1 over 5 minutes (`period = 300`). Same namespace and the same `aws_sns_topic.oncall` actions as the alarm at lines 164–178. The webhook does not run on the work-queue task, so that log group gets no drop filter.

Named failing change for the reason codes: the test fails if the missing-id line does not contain `missing_id_or_type`, if the over-length line does not contain `over_length`, or if any field value from the notice appears in the log arguments. Deleting the reason code is the edit that goes red.

Entry point: `receive`, with a valid signature. An unsigned body stays 401 and must not log either line. That is the negative case.

### Ruling 14 / B3 — 403 breaker

Already present: one 403 finishes that row `failed` / `forbidden` and claim will not take it again. 401 still ends the pass. No per-row 403 log exists.

The cutoff counts **per event row**, not per URL group. Rows that share one URL each count as their own fetched row. Five rows on one URL that all return 403 are five consecutive 403s.

The counter and the backoff are a pure helper in new `noahEsForbiddenBreaker.ts`. `runNoahEsEventPass` records one fetch kind per row and calls the helper. It does not inline the threshold or the 60-second offset. See the placement conflict for why this is not more drain logic.

- Five `forbidden` results in a row, or more than half once at least ten rows have been counted, set the pass outcome to `forbidden_breaker`. Five of ten do not trip. The five-of-ten fixture must not place five `forbidden` results in a row, or the consecutive rule would trip and the percentage negative would not be under test. Six of ten, also without five in a row, do trip. A change from "more than half" to "half or more" fails the five-of-ten test.
- Those 403 rows stay terminal. Rows still `running` for this owner go back to `pending` with `available_at` 60 seconds ahead, using `NOAH_ES_RETRY_AFTER_CAP_MS` from [noahEsEventConstants.ts](../../apps/api/src/services/noahEs/noahEsEventConstants.ts), and without an attempt bump.
- One log line: `[noah-es] event fetch forbidden breaker` plus the counts. No href, no guid, no body. The per-row outcome stays `forbidden` on the row. The row id stays on `noah_es_event.id` and is not added to a second log line.
- A metric filter and alarm for that phrase, on the API log group and the work-queue log group, because the same pass runs from the webhook kick and from `runNoahEsCatchUpForOrg`. Period 300, sum ≥ 1, `aws_sns_topic.oncall`.

Named failing change for grouped rows: five event rows that share one URL, each fetch `forbidden`, must end the pass as `forbidden_breaker` before a sixth fetch. A counter that collapses those rows to one URL stays at 1 and the test fails.

The later-pass test advances the injected clock by 60 seconds or more. `runNoahEsEventPass` already takes `deps.now`. After the breaker, a pass at `now + 59_999` ms does not claim the backed-off rows. A pass at `now + 60_000` ms may. Named failing change: leaving `available_at` at `CURRENT_TIMESTAMP(3)`, which is what `returnOwnedToPending` does, lets the `+ 59_999` pass claim the rows, and that assertion fails. Do not read the wall clock.

Entry point: `runNoahEsEventPass`, for the breaker, the grouped rows, and the later pass.

### Retired patient

[noahEsEventPatientLookup.ts](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) line 94 returns the direct guid match with no retired check. Line 95 returns that patient immediately, so the survivor query at line 106 never runs for a Suno-matched chart whose guid is still stored. Line 106 loads the survivor with `findOne` and no `deactivated_at` or retired predicate. [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts) line 637 then calls `writeNoahEsAction`. The only caller of the lookup is `findPatient` at lines 720–726.

`isActivePatient` (activePatient.ts lines 58–67) returns true for a Suno-matched patient when `noahDeletedAt` is set, unless `deactivatedAt` is set. `noahRetiredPatientColumnSql` (lines 26–28) does the same in SQL. A late or replayed `ActionCreated` or `ActionUpdated` would write a Noah-side measure back onto that live chart.

`noahLinkActiveSql` (lines 34–44) is the check that fails that case. The link is live only when a guid is stored, `noahDeletedAt` is null, `noahMergedIntoPatientId` is null, and no deleted or merged tombstone exists for that guid.

This slice puts that check in the patient lookup, not in the drain. Add `isNoahLinkActive` next to `noahLinkActiveSql`. It is pure. It takes the patient row and whether a deleted or merged tombstone exists for the guid. `resolveNoahEsActionPatient` calls it.

Return a discriminated result, because `null` is already `patient_missing`:

- `patient` — the direct row or the survivor, and the link is live.
- `patient_retired` — a row was found and the link is not live.
- `missing` — no row.

Direct hit: line 94 still loads the row. If `isNoahLinkActive` is false, the result is `patient_retired`. The drain's existing branch at lines 625–634 finishes `failed` / `patient_retired` and does not call `writeNoahEsAction`. It does not grow a second predicate before line 637.

Survivor: the query requires `org_id`, the survivor guid, `deactivated_at IS NULL`, `noahRetiredPatientColumnSql('cdr_patient')`, and the same live-link predicate (`noahLinkActiveSql` or its column form). A survivor that fails the link check is `patient_retired`, not a patient the writer can hop to. A survivor query that returns no row stays `patient_missing` (lines 625–634).

The birth-date SQL at lookup lines 33–35 already uses `noahRetiredPatientColumnSql` and still returns a Suno-matched patient Noah has deleted. Blackhat named the action lookup and the write at line 637. This slice does not change the birth-date branch.

Writer hop stays. [noahEsActionWrite.ts](../../apps/api/src/services/noahEs/noahEsActionWrite.ts) lines 73–81 still hop to `noah_merged_into_patient_id`, and lines 105–115 still store `capture_only` when that holder is Noah-only and deleted. The event path stops before the call. Harvest is out of this card.

Named failing change for the direct hit: a Suno-matched patient, a deleted tombstone for that guid, and an `ActionCreated` through `runNoahEsEventPass` finish `patient_retired` and write no measure. Removing the `isNoahLinkActive` / `noahLinkActiveSql` check lets `isActivePatient` pass, the write runs, and the test fails.

The survivor test inserts a real `cdr_patient` row. It does not assert that the SQL string contains `deactivated_at`. A survivor with `deactivated_at` set, and a survivor whose Noah link is not live, are not returned. Removing either predicate returns the row and the test fails.

Entry point for the direct hit, including the Suno-matched tombstone case: `runNoahEsEventPass`. Entry point for the survivor filter: that query against the real row.

### Per-patient audit

After `writeNoahEsAction` returns `measure` or `capture_only`, the drain adds one `appendAuditEvent`: `action: 'noah_es.action.write'`, `resourceType: 'cdr_patient'`, `resourceId` the patient id passed into the writer, `actorUserId: null`, the connection's org, `details: { eventId }` where `eventId` is `noah_es_event.id`. No guid, name, href, or body.

After a lifecycle apply that changed something, [auditChange](../../apps/api/src/services/noahEs/noahEsLifecycleWriter.ts) adds one `cdr_patient` row per distinct patient id that apply wrote (source and survivor when both were written). `action` is `noah_es.lifecycle.apply`. `details` keep the outcome and the event id already on lines 132–137, and the numeric move counts. They do not gain a guid. The existing connection audit stays. The `changed === false` return stays.

`resource_id` is already nullable int. No migration.

Named failing changes, both audits, including the no-guid rule. Each one fails the test on its own:

- `resourceType` set back to `noah_es_connection`.
- The `appendAuditEvent` call removed.
- A guid added to `details`.

Entry point: `runNoahEsEventPass` for the action-write audit and for the lifecycle audit.

### Observability check

The new filters and alarms need a check that fails. A test reads [infra/modules/observability/main.tf](../../infra/modules/observability/main.tf) and asserts all of the following. It does not run Terraform.

- Two drop filters on the API log group only, matching the drop phrase and the skip phrase, one shared metric, alarm `period = 300`, `threshold = 1`, `alarm_actions` and `ok_actions` referencing `aws_sns_topic.oncall`.
- Breaker filters on the API log group and the work-queue log group, same period, same threshold, same topic.

Named failing change: delete either alarm, set the new period to 3600 (the sibling alarm's period, lines 170), or omit the work-queue breaker filter. Each of those edits fails the test. A test that only checks that the file exists does not count.

## Craft

Ten items. Cite the rule, do not restate it.

1. **R10.1.** Every behavior in this slice ships with a test that fails if that behavior is removed. The named failing change for each one is in [Tests](#tests).
2. **R10.2.** Assert the outcome the ruling names: HTTP status, `patient_retired`, no measure, `forbidden_breaker`, `resourceType: 'cdr_patient'`. The test name is the rule. Do not assert how many times a private collaborator was called.
3. **R10.3 and R9.3.** Files added to `noahEsCertCoverageInclude` stay at 90% branches per file. The floor does not move down. The drain is left out for the reason in [Coverage](#coverage).
4. **R10.4.** A test that cannot fail does not count. The observability test and the US comment test fail when the resource or the HIMSA sentence is restored. A survivor test that only checks the SQL string does not count. The real-row test does.
5. **R10.5.** Each rule has a negative. Unsigned input stays 401 and does not log a drop. Five of ten 403s do not trip. A pass 59_999 ms later does not claim the backed-off rows. Lookalike hosts are rejected. A guid in `details` fails the audit test. A Suno-matched deleted link gets no measure.
6. **R10.6 and R3.4.** The 403 cutoff and the 60-second backoff are a pure helper. `isNoahLinkActive` is a pure predicate. Both are callable without HTTP and without the drain.
7. **R10.7.** The later-pass test advances the injected `deps.now` by at least 60_000 ms. No wall clock, no network, no `_sandbox/`, no `_localdata/`, no real patient payload.
8. **R3.7.** The drain is 975 lines. This slice does not add threshold math, backoff arithmetic, or the link predicate to it. The drain calls the helper and branches on the lookup result at the patient check it already has (lines 625–634).
9. **R7.2.** Drop, skip, and breaker logs are a count and a reason code, or counts only. Audit `details` are the event id and numeric counts. No guid, name, href, body, or notification id.
10. **R8.1 and R8.2.** The new alarms use the existing log groups and `aws_sns_topic.oncall`. No new topic, no new key, no `us-east-1`, no `terraform apply` in this work.

## Lifecycle edge cases

- A direct Noah-only hit with `noahDeletedAt` set, or a deleted tombstone, finishes `patient_retired` and does not call `writeNoahEsAction`.
- A Suno-matched chart with a deleted tombstone still passes `isActivePatient`. The link check fails it. Same outcome, no measure. This is the blocker.
- A survivor query that returns no row stays `patient_missing` (drain lines 625–634). `patient_retired` is the outcome when a row was found and the link is not live.
- A survivor with `deactivated_at` set is not returned.
- A survivor whose Noah link is not live is `patient_retired`, not a row the writer can hop to.
- The writer hop at action-write lines 73–81 and the `capture_only` store at lines 105–115 stay. Harvest stays out.
- `PatientMerged` with no `merge_survivor_guid` stays `merge_parties_missing` (patient-merged lines 13–15). QVR-73 owns the parser.
- A second merge that the writer already answers as `already_merged`, and a reused guid, stay as they are. This slice does not edit those logs.
- One event-GET 403 stays terminal `failed` / `forbidden`. The breaker backs off only the rows still `running`.
- A replay of the same `(connection_id, notification_event_id)` does not insert a second row and does not re-kick when `accepted` is 0. The unique key stays the only replay protection.
- A valid signature on a connection that is not ingesting returns 200 with `accepted: 0` at line 112 and does not log a drop.

## Conflicts

- **Where the link check lives.** Blackhat's blocker allows the check in `resolveNoahEsActionPatient` (lookup line 94) or in the drain before line 637. Bob's item 6 forbids more logic in the 975-line drain. The same item puts the 403 counter and the backoff in a pure helper. This plan takes the lookup. `isNoahLinkActive` matches `noahLinkActiveSql`. The drain only honors the `patient_retired` result at the branch it already has. The drain-gate option is rejected. A reader who adds the SQL check inside the drain before line 637 has followed Blackhat and violated Bob.
- **Delivery id.** Ruling 13 asks for it. Blackhat B2 says the log is count and reason only. The log does not carry a delivery id.
- **Suno-matched charts, search versus the event path.** `noahRetiredPatientColumnSql` and `isActivePatient` leave a Suno-matched patient in place when Noah has deleted or merged them. Search, marketing, and workflow keep that. The event path does not. It requires the live link. The `0ada9208` sentence that this slice would use `isActivePatient` alone is reversed above.
- **Birth-date match.** Lookup lines 33–35 still use `noahRetiredPatientColumnSql` only. A Suno-matched deleted patient can still match on birth date. Blackhat named the action write. This slice does not change that branch.
- **Writer hop.** The event path stops before `writeNoahEsAction`. The writer and harvest are unchanged.
- **Breaker remainder.** Ruling 14's "terminal or backed off" is split. The 403 row stays terminal. Only unprocessed `running` rows are backed off. Backing the 403 row off would retry it, which both rulings forbid.
- **Drop alarm log group.** The drop filter is API only. The breaker filter is on both log groups.
- **US comment versus the architecture page.** The code comment waits on Mark. The architecture page still waits on HIMSA, at lines 5, 176, and 256. This slice does not edit that page, so the two will disagree until a later doc change.

## Coverage

`noahEsCertCoverageInclude` in [vitest.config.ts](../../apps/api/vitest.config.ts) lines 10–24 is the 90% branch list. [vitest.integration.config.ts](../../apps/api/vitest.integration.config.ts) is the run that measures it, per file. The unit coverage include is only `contentDisposition.ts`. Adding a file to the cert list without a test on that run measures it at 0% and fails the gate. New tests for these files go in `noahEsCertTests`, or under `tests/integration/**` when they need a database row.

Add these, at 90% branches per file. Do not lower the floor.

| File | Why it is on the list |
| --- | --- |
| [NoahEsWebhookService.ts](../../apps/api/src/services/noahEs/NoahEsWebhookService.ts) | The reason codes live here. 251 lines. The receive tests have to be on the cert run. |
| [noahEsEventPatientLookup.ts](../../apps/api/src/services/noahEs/noahEsEventPatientLookup.ts) | The link check and the survivor query live here. 107 lines. |
| [allowlist.ts](../../apps/api/src/services/noahEs/allowlist.ts) | The lookalike test calls the exported functions. The matcher is not edited. 41 lines. |
| [noahEsTargets.ts](../../apps/api/src/services/noahEs/noahEsTargets.ts) | The comment test reads it, and `resolveNoahEsTarget` supplies the host lists. 99 lines. |
| New `noahEsForbiddenBreaker.ts` | The cutoff and the backoff are the whole file. |
| `isNoahLinkActive` in [activePatient.ts](../../apps/api/src/services/cdr/activePatient.ts) | That file is already on the list. The new predicate has to stay inside the 90% branch floor. |

Left out: [noahEsEventDrain.ts](../../apps/api/src/services/noahEs/noahEsEventDrain.ts). It is 975 lines. The new rules are the helper and the lookup, which are on the list. The drain only calls them. Putting the whole file on the 90% branch gate would require covering collapse, echo, reclaim, and lease branches this card is forbidden to change. The entry-point tests still call `runNoahEsEventPass`, so a missing call fails those tests. That is the reason. It is not a lower floor.

## Tests

In, already on master: the webhook behavior file (401, replay, 503, raw mount), the increment-003 subscription body test, and the drain behavior file. They stay green, including the tests that must learn the new drop-log text.

Out, added by the implementation PR, not by this one. Each row names the entry point and the edit that makes the test fail.

| Rule | Entry point | Fails when |
| --- | --- | --- |
| Lookalike host on both targets, api, token, and portal | Exported `allowlistedHttpsUrl` and `allowlistedPortalUrl` | Line 22 becomes `endsWith` or `includes` |
| US comment waits on Mark, flag stays false | Read of `noahEsTargets.ts` | The HIMSA confirmation sentence returns, or line 56 becomes `true` |
| Drop and skip reason codes, no notice in the log | `receive` with a valid signature | The reason code is removed, or a field value is logged. Unsigned input that logs a drop also fails |
| Five rows, one URL, all 403 | `runNoahEsEventPass` | The counter groups by URL, so five row failures count as one |
| Five of ten do not trip; six of ten do. The five are not in a row | `runNoahEsEventPass` | "More than half" becomes "half or more" |
| Later pass | `runNoahEsEventPass` with `deps.now` advanced by ≥ 60_000 ms | `available_at` stays at now, so the pass at +59_999 ms claims the row |
| Suno-matched patient, deleted tombstone, `ActionCreated` | `runNoahEsEventPass` | The link check is removed. Outcome must be `patient_retired` and no measure |
| Survivor filter | The survivor query against a real `cdr_patient` row | `deactivated_at IS NULL` or the live-link predicate is removed and the row comes back |
| Action-write audit, and lifecycle audit | `runNoahEsEventPass` | `resourceType` reverts to `noah_es_connection`, the audit call is removed, or `details` gain a guid |
| Drop alarm and breaker alarm | Read of `observability/main.tf` | The alarm is deleted, the period is 3600, or the work-queue breaker filter is missing |

## Commit order

One commit per piece, and that commit contains its tests. A piece without its test is not that commit.

1. Lookalike-host test and the US comment rewrite, including the comment test.
2. Drop and skip reason codes, through `receive`, with the reason-code test.
3. The observability filters and alarms, in the same commit as the `main.tf` test. They are not a second PR, because the failing check ships with them. Split them into their own PR only if that check is not in the commit.
4. The pure 403 helper and the breaker tests: grouped rows, both thresholds, and the clock advanced by at least 60 seconds.
5. The patient-lookup link check, the real-row survivor test, and the direct-hit test.
6. The `cdr_patient` audits and the three mutations on each audit.

## Left alone

Org-scoped queries, the ledger unique key, `finishOwned`'s claim guard, preview-then-lock, the merge-disagreement log and its existing alarm, token 401/403, and event-GET 401. ADR-0017's writer, Increment-005, `PatientFieldRequirementsUpdated`, the `PatientMerged` parser (QVR-73), SQS, RTM, the value of US `eventSubscriptions`, the birth-date SQL, and any new screen.

## Invariant 8 and D12

This replaces the D12 sentence and the invariant 8 sentence quoted under [Recorded decisions this reverses](#recorded-decisions-this-reverses).

Event-GET HTTP 401 ends the pass and leaves the remaining rows `pending`. One HTTP 403 finishes that row `failed` / `forbidden` and is not claimed again. The client does not separate a token 403 from a chart 403. The cutoff counts event rows, not URL groups. Five consecutive 403s, or more than half of at least ten fetched rows, end the pass as `forbidden_breaker`: the 403 rows stay terminal, and rows still running return to `pending` with `available_at` 60 seconds ahead and no attempt bump. Five of ten do not end the pass. The pass logs counts only. The counter and the backoff are the pure helper. The drain calls it.

## Rollout and rollback

The implementation PR edits the files in [Touched code](#touched-code). Applying the observability module is an operator step after merge. This plan does not apply it.

QA may register. US `eventSubscriptions` stays false until Mark decides (M2). Rollback of a live subscription is disconnect: delete the HIMSA subscription, keep captures, measures, and `noah_es_event` rows. A code revert does not delete a subscription HIMSA already has.

## Bob's questions a–e

Bob's items 1–9 are folded above. He also asked this plan to answer questions a–e for Blackhat, and he said those questions are in comment `81874fe4`. That comment is not on PR 30. PR 30 has two issue comments, both from mark-arrowaud: `6224370471` and `6224451164`. There are no review threads. `81874fe4` is not a commit on this repo. A search of Slack for that id returned nothing. The questions were not in the text supplied with this round.

This plan does not invent answers. If those questions are posted later, that post is a third review round, and a third round stops the slice.
