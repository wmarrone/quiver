# NOAH ES connection — operations

A platform operator connects one practice to NOAH ES from the practice org page, next to EHR connection. The operator confirms the tenant ID with the practice, enters it, and then either approves the request in the Noah portal or forwards the portal link to the practice's Noah admin. Quiver does not email a link. The page is not a Feature Access switch, and it does not appear for a network.

This page is the operator runbook. Care signup is a later increment. Harvest and event delivery are on this page once the practice is connected.

## Who starts the connection

A platform operator opens the practice org page and chooses **NOAH ES**. The practice must be an audiology practice or an ENT practice. The operator confirms the tenant ID with the practice before typing it. Do not submit an ID from memory or from an old note. The ID is on the Noah ES portal under My Account. HIMSA documents the steps in [How to find my Tenant ID](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3814457376/How+to+find+my+Tenant+ID). Quiver does not ask for a region, and it does not email a link. Quiver also cannot check that the tenant belongs to this practice, because Noah ES does not return a tenant or company name.

## What the operator does next

Quiver asks NOAH ES for every patient field except Unknown, every action data type in the catalog, and Advanced user-account access. This certification does not request non-exclusive patient management. The call uses the platform app credentials for the selected target. QA uses `https://api.qa.eu.noah-es.com`. US production uses `https://api.us.noah-es.com`. An empty target does not call HIMSA. When HIMSA accepts, the page shows the tenant ID and a link to the Noah portal page HIMSA returned, and only when that host is on the allowlist for the selected target. The link opens in a new tab. Either the operator signs in to Noah with a login the practice provided and approves, or the operator sends that same link to the practice's Noah admin to approve. Refresh grant stays on the Quiver page. Quiver does not collect the Noah password. QA holds no real patient data. After approval, Refresh grant reads what was actually granted. Approval itself has no callback into Quiver. Once the practice is connected, that same refresh registers Quiver to receive change notices. A later notice is not how approval is detected.

If the call does not finish, the page keeps the tenant ID and asks the operator to submit that same ID again. If HIMSA returns a portal address that is not on the allowlist, or does not recognize the tenant ID, the practice stays not started and the operator can enter a different ID.

## Status meanings

| Status              | What the operator sees                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not started         | HIMSA has not accepted a tenant ID. The form is on the page.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Pending approval    | HIMSA accepted the app connection. Approve it in the Noah portal, or every requested item is still pending. The page shows the bound tenant ID, the portal link, and Refresh grant. Update request and Reconnect are not on this status.                                                                                                                                                                                                                                                    |
| Connected — full    | Every requested field and data type was granted.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Connected — partial | At least one item was granted and at least one was denied, is still pending, or was not returned by HIMSA. This is success with a warning. Quiver will not use what is not approved. Update request is how to ask again. The page shows one row per field on four tabs — patient fields, data types, user account, and patient management — with columns for requested and approved. Each tab shows how many rows are approved. A denied, pending, or omitted field is not marked approved. |
| Denied              | Nothing was granted, and at least one item was denied. The page says nothing requested is approved. Reconnect asks again.                                                                                                                                                                                                                                                                                                                                                                   |
| Revoked             | A later refresh found that a previous grant is gone. If the App Connection itself is gone, the grant list is cleared and the page says the practice is not connected. If the refresh returned a refusal, those rows stay until Reconnect. Reconnect asks again.                                                                                                                                                                                                                             |

This step does not issue a link and does not expire a request. After HIMSA accepts a tenant ID, that ID stays on the page and the form does not come back.

Refresh grant asks NOAH ES again. A transport error does not change the saved status. A not-found response while the request is still pending leaves it pending. A not-found response after something had been granted moves the status to revoked and clears the shown grant, unless Update request is still waiting for approval. In that window the saved grant stays. A second refresh after the grant was cleared stays revoked. A refresh that returns a refusal, with nothing granted, also leaves the practice revoked when a grant had existed, and the refused rows stay on the page.

**Update request** re-posts the current catalog for a tenant that is already connected. The page keeps the current status and grant, shows the new Noah portal link, and says the wider request is waiting for approval. Approve it in the Noah portal, then use Refresh grant. A refresh that still has a requested name missing or pending leaves the waiting line in place. A refresh where every requested name is already granted or denied clears that line, including when this catalog did not add a name. Until approval, newly requested names show as not returned. That is expected.

**Reconnect** is the same post when the practice is denied or revoked. It is not a wider-catalog update. After NOAH ES accepts it, the page returns to pending approval, drops the previous grant list, and shows the new portal link. Approve that link, then use Refresh grant. A refresh before that approval stays pending. Reconnect does not delete stored charts, measures, or notice rows.

When the practice is connected, that same refresh also reads one page of patients and, when the page has a patient, opens that chart. The page shows whether the list and the chart succeeded. It does not show a patient name, birth date, or id. An empty list is a successful list check and says that no chart was opened, which is expected in QA. A failed patient read does not change the grant status. Leaving connected (pending, denied, or revoked) clears the stored read check.

Submitting the same tenant ID again does not create a second app connection. It opens the same portal link. Use Update request, not Start connection, to ask for the wider catalog. A different tenant ID is refused once HIMSA has accepted one, and the page keeps showing the bound tenant ID. If HIMSA does not recognize the tenant ID, the practice stays not pending and the operator can enter a corrected ID.

If HIMSA rejects the platform app credentials, the practice stays unconnected and the page says the app credentials were rejected. That is not a denied practice. QA uses a QA HIMSA account only.

## Harvest

When the practice is connected, full or partial, the page has **Harvest**. It starts one backfill for this practice. The page shows running, succeeded, partial, stopped, failed, or interrupted, and counts only. When a capture or an XML document was rejected, the page also shows each reason and how many times it happened. It does not show a patient name, a patient id, or the rejected payload. A harvest that stops because the practice was not connected when the grant was read settles as `stopped` (not `failed`) with the stop reason explaining that the practice was not connected. A failed run shows why it stopped: HIMSA rejected the app credentials, the patient list could not be read, or consecutive patient failures hit the cap.

Harvest and a Suno sync for the same practice do not run at the same time. A long backfill makes the scheduled Suno harvest skip that practice with already-running until the backfill finishes. That is intended. There is no separate button to mark a run failed. A deploy or a stale run is closed by the existing ingest shutdown and sweeper.

If a session or action has no id, the page says later action reads were skipped. The run can still succeed. A denied data type is skipped and counted. The raw chart and each action are kept. Recognized audiogram, real-ear, tympanometry, and speech actions become measures. Other action types stay as captures. SSN stays in the stored chart with the rest of the chart. It is not copied onto the patient row.

If the page says "The HIMSA client secret for this NOAH ES target is missing or is for a different target," Quiver did not contact HIMSA. The practice stays not started, and the tenant ID is not held. A platform admin creates or corrects the HIMSA client secret for this environment (see [Secrets and encryption](secrets-and-encryption.md)). The operator then submits the tenant ID again.

## Change notices

Once the practice is connected, Refresh grant also registers Quiver to receive change notices from NOAH. A failed registration does not undo the grant. The page shows whether that registration is active, not registered, failed, or missing. Missing means Quiver is connected and HIMSA no longer has the registration, or the registration points somewhere else. Not registered means Quiver never completed it. Refresh grant registers it. That state is also expected on a laptop whose API address is not public HTTPS. The US NOAH ES target is not registered today; this page will be updated when that changes. A practice that was connected before change notices shipped stays not registered until the next Refresh grant or the catch-up tick registers it.

When the practice is connected, that summary sits in a card at the upper right of the page, under the heading. The card shows whether registration is active, not registered, failed, or missing, when a notice was last received, how many notices are waiting, and how old the oldest one is. Zero waiting is not a sign that notices are healthy. A connected practice that is not registered, or whose registration is missing, is an alarm when this environment registers webhooks. On the US target, not registered is expected today and is not an alarm. A backlog that is too old is still an alarm. A registered practice that is simply quiet is not. **Webhook history** on the card opens the history for this practice.

A change usually appears in seconds. It can wait out a deploy, a full harvest, or the 30-minute catch-up. It is not real time. A burst of notices becomes one harvest for that practice. Webhook history lists each notice in the chosen window (24 hours, 7 days, or 30 days) and says what it did in the clinical record: a patient added, a chart refreshed (and whether the match was the Noah id, the chart number, or the name), a measure written, a capture that is not a measure, or a failure. A session counts as first stored from a notice only when the first action Quiver kept for that session came from a notice. A session that harvest stored first does not. Folded notices are not applied one by one. The page lists the burst harvest and its counts instead. The history shows the patient name and links to the Noah chart in Clinical Data Review when that grant is on. It does not show a Noah id. Notices still waiting are counted even when they are older than the window, and they are not in the clinical record yet.

Leaving connected (pending, denied, or revoked) asks NOAH to drop the registration and stops new ingest. Before fetching for a notice, the event drain checks that the practice is connected (full or partial), and before writing an action it checks the action's data type against the current saved grant. Queued and newly due notices for a practice that is not connected are closed as `ignored` (`outcome = practice_not_connected`) with no fetches, and action notices for an ungranted data type are closed as `ignored` (`outcome = not_granted`) without writing data. Ignored notices are not shown as failures and do not count toward backlog alarms, and catch-up does not enqueue drain jobs for a practice that is not connected. If an event fetch receives a 403, the drain re-reads the grant once: a 404 or empty grant moves the practice to revoked (writing a system `noah_es.grant.refresh` audit row with `actorUserId: null` and the trigger recorded) and marks queued notices `ignored`, while a partial-grant denial closes the notice quietly as `ignored` (`not_granted`). On Reconnect, previously ignored notices stay ignored; only notices received after reconnect are processed, and the first Refresh grant and harvest pick up anything missed. Leaving connected does not delete stored charts, measures, or the notice rows. Removing that data is a separate request.

When a signed notice batch is dropped or skipped, or when event fetches are forbidden in a run, an alarm fires. The two entries below are the response. They are not the registration and backlog alarm.

### NoahEsWebhookDrop

Dropped or skipped notice batches.

#### What fired

`NoahEsWebhookDrop` fires when the API log group records at least one dropped or skipped signed notice batch in a five-minute window. A dropped batch is logged as `webhook dropped` with reason `missing_id_or_type`. A skipped batch is logged as `webhook skipped` with reason `over_length`. The metric counts those log lines. It does not count the notices inside one line. One matching line is enough to alarm. A window with no matching line does not alarm. This is not `NoahEsEventIngestUnhealthy`, the registration and backlog alarm, which uses a one-hour window.

#### Likely causes

A signed notice batch contained a notice with no id or no type, or a signed notice was longer than a stored column allows. A rejected signature does not write these lines. A connection that is not ingesting does not write them. A single forbidden event fetch does not write them.

#### What to check

1. Start with the alarm and its log line. Use the count and the reason code only.
2. Then open the practice ingest card: registration, when a notice was last received, how many notices are waiting, and how old the oldest one is. The card shows counts. Opening it takes a platform operator with PHI access.
3. Open webhook history only when those counts do not explain the alarm. History includes patient names. Do not copy anything from webhook history into email, a ticket, or Linear.

On-call must not change the HIMSA target, `eventSubscriptions`, or grants without Mark.

#### Who acts

Production has no NOAH ES target today, so this alarm cannot fire there. On-call notification is email only. A subscriber who has not confirmed the subscription receives nothing. By default (pending final confirmation with Mark), the on-call engineer on the environment's on-call topic responds first and escalates through the platform on-call path.

### NoahEsForbiddenBreaker

A run of forbidden event fetches.

#### What fired

`NoahEsForbiddenBreaker` fires when the API log group or the work-queue log group records at least one `event fetch forbidden breaker` line in a five-minute window. The line carries counts only. The metric counts those log lines. It does not count the event rows inside one line. One matching line is enough to alarm. A window with no matching line does not alarm. This is not `NoahEsEventIngestUnhealthy`, the registration and backlog alarm, which uses a one-hour window.

#### Likely causes

One event pass saw five forbidden fetches in a row, or more than half of the counted rows were forbidden once at least ten rows were counted. Five forbidden rows out of ten does not trip the breaker, and that pass does not write this line. A single forbidden fetch does not write it. A rejected signature and a connection that is not ingesting do not write it.

#### What to check

1. Start with the alarm and its log line. Use the counts only.
2. Then open the practice ingest card: registration, when a notice was last received, how many notices are waiting, and how old the oldest one is. The card shows counts. Opening it takes a platform operator with PHI access.
3. Open webhook history only when those counts do not explain the alarm. History includes patient names. Do not copy anything from webhook history into email, a ticket, or Linear.

On-call must not change the HIMSA target, `eventSubscriptions`, or grants without Mark.

#### Who acts

Production has no NOAH ES target today, so this alarm cannot fire there. On-call notification is email only. A subscriber who has not confirmed the subscription receives nothing. By default (pending final confirmation with Mark), the on-call engineer on the environment's on-call topic responds first and escalates through the platform on-call path.

## Deletes, merges, and deprecation

Operators do not see a deprecation banner. Quiver logs `Noah-Deprecated` and `Noah-Sunset-Date` and raises an operator alarm. Mark decided that alarm is enough for worksheet 1.1 #5. There is no in-product warning.

A Noah-only deleted patient disappears from the Noah tab, from patient search, and from marketing candidates. A Suno-matched patient stays in search, marketing, and workflow, and loses the Noah link and the linked Noah-side measures, including Knowledge Base export and Suno-arrived measures. Opening a Noah-only chart or Bullseye shows "Patient deleted in Noah." A Noah-only chart that Noah merged away opens the survivor chart. A Suno-matched chart stays on that patient.

Practice staff with PHI access open Deleted in Noah on the chart and from the practice list only after the feature Deleted in Noah is granted. Those screens do not restore data. Device serial and model that came from Noah stay on the device row. A guid Noah reuses after a delete does not bring the patient back. That raises the same class of operator alarm. A second merge for a patient Quiver already merged does not move the chart. It raises an operator alarm and writes no in-app warning. That alarm stays quiet until the merge payload is confirmed. Soft-deleted patients, action rows, and tombstones are kept.

## Platform status findings

Platform status (`/admin/status`) and `get_platform_status` surface these NOAH ES finding codes for connected practices only (`revoked`, `denied`, and `pending_approval` practices emit neither finding even if leftover pending events, failure codes, read probes, or subscription states exist):

- `noah_es_failed` (warning) — a connected practice's NOAH ES connection recorded a failure code, a failed read probe, or a `failed` / `missing` webhook subscription state.
- `noah_es_event_backlog` (warning) — unprocessed NOAH ES change notices older than 15 minutes for a connected practice.

## Audit-write failure, liveness, and tamper alarms

NOAH ES event-drain, lifecycle, and harvest audit writes stay fail-open so a transient `audit_log` failure does not block or requeue committed clinical work. Instead, failures emit a structured CloudWatch log line and raise operator alarms.

### What fired

- **Event audit failure (`NoahEsEventAuditFailed`):** At least one `NOAH ES event audit failed` line was logged in the API or work-queue log group within a 5-minute window (from event fetch, grant-refresh notice, action write, or lifecycle apply). Note: system grant-refresh callback failures (`NOAH ES grant refresh audit failed`) are **not** covered by these alarms.
- **Harvest audit failure (`NoahEsHarvestAuditFailed`):** At least one `NOAH ES harvest audit failed` line was logged in the API or work-queue log group within a 5-minute window.
- **Log-group liveness (`api-log-liveness` / `work-queue-log-liveness`):** Production only. Zero log events arrived in the API or work-queue CloudWatch log group for 1 hour (missing data is treated as breaching), which indicates a broken logging pipeline or stopped task rather than a healthy quiet period.
- **Alarm and filter tamper (`noah-es-audit-alarm-tamper` / `noah-es-audit-filter-tamper`):** CloudTrail recorded `DisableAlarmActions`, `DeleteAlarms`, `PutMetricAlarm`, `PutMetricFilter`, or `DeleteMetricFilter` against one of the NOAH ES audit alarms, liveness alarms, or metric filters.

### Likely causes

- **Audit failure alarms:** Transient Aurora connectivity or timeout, lock contention, or a constraint/schema error on `audit_log`.
- **Liveness alarms:** Non-blocking `awslogs` delivery failure, KMS key policy denial on the log group, stopped ECS API service, or paused EventBridge Scheduler for the work-queue task.
- **Tamper alerts:** A **planned Terraform apply** that updates these alarms or metric filters is an expected cause of `PutMetricAlarm` / `PutMetricFilter`. Any other change, deletion, or disabled alarm action is unexpected and must be treated as a security/reliability incident.

### What to check and how to recover

1. **Inspect CloudWatch logs:** Search the API and work-queue log groups for `"NOAH ES event audit failed"` or `"NOAH ES harvest audit failed"` around the alarm timestamp. Each line includes a JSON record with `action`, `resourceType`, `resourceId`, `actorOrgId`, `outcome`, `noahEsEventId`, `requestId`, and `errorName` (internal numeric IDs and tokens only — no PHI).
2. **Check database health:** Verify Aurora availability and recent API/work-queue errors so ongoing audit writes are succeeding again.
3. **Replay missed rows within retention:** Export the affected structured log lines and run the one-off admin replay job in the deployed environment (`pnpm --filter @quiver/api noah-es-audit-replay:run:dist -- --file <export.jsonl> --dry-run`, then without `--dry-run`), well inside the 365-day production CloudWatch log retention window. Replayed rows are inserted through the standard append-only writer with `backfilled: true`, `originalTimestamp`, and `originalRequestId`. Note: replayed rows have `actorUserId: null` (so an operator-started harvest run comes back with no actor user on replay).
4. **Record unreplayable gaps outside CloudWatch:** For any missed rows that cannot be replayed (for example, lines dropped by non-blocking `awslogs` or past retention), create an **external incident record** kept outside CloudWatch containing **count, time window, and cause only — no IDs or PHI**. Replaying rows is not that incident record.
5. **Handle tamper alerts:** Cross-check the CloudTrail event against recent deploys and Terraform runs. If it was not a planned Terraform apply, re-apply Terraform immediately to restore alarm/filter definitions and `actions_enabled = true`, then investigate who made the change.
6. **Verify subscriptions:** On-call notifications use email subscriptions on the environment's `oncall` SNS topic. An unconfirmed subscription delivers nothing; confirm subscriptions in each environment after any subscriber change.

Do not paste webhook history, patient data, account IDs, ARNs, email addresses, or internal connection/event IDs into email, tickets, or Linear.

### Who acts

By default (pending final confirmation with Mark, aligned with QVR-165), the on-call engineer subscribed to the environment's `oncall` SNS topic (the same topic used by the other NOAH ES alarms) responds first and escalates through the platform on-call escalation path.
