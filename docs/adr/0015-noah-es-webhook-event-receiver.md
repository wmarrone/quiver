# ADR-0015 — NOAH ES webhook events are recorded before the 200 and fetched in the API process

**Status:** Accepted  
**Date:** 2026-10-01  
**Accepted:** 2026-10-04  
**Deciders:** mark.gidman@aa

## Context

FEAT-50 Increment-003 adds Quiver's first public inbound webhook. Today the only unauthenticated inbound route is the Cognito callback under `/auth`.

HIMSA's webhooks v2 contract sets the shape of the receiver. The subscription registers an `eventNotificationEndpointUrl` and an `eventNotificationSecret` Quiver generates. Delivery is a `POST` whose body is an **array** of events. Each element carries `EventType`, `CorrelationId`, `NotificationEventId`, and `TenantId` at the top level. `ResourceId` and `References` sit under `Event`. `References` includes a `selfLegacyId` entry whose `Href` is null; Quiver fetches the entry whose `Rel` is `self`. Events carry identifiers and links only — never clinical data — so the only way to act on one is to call that `Href` with a client-credentials token. The signature is a base64 HMAC-SHA256 of the **raw** body in `X-Hub-Signature`, verified before anything else. HIMSA sends `X-Message-ID`, which equals `NotificationEventId`. Quiver's dedupe key is that notification event id, not the header. There is also a `GET <endpoint>?challenge=XYZ` handshake the endpoint must echo.

HIMSA requires the endpoint to return HTTP 200 within five seconds, warns that it may receive many events, and instructs integrators to accept, verify, and queue fast rather than fetch the patient on the delivery request. That is a constraint on the **response**, not a specification of our infrastructure: it says hand the event off durably before acknowledging it, and do not make the response wait on a token mint plus a `Href` fetch.

Two existing decisions are close but neither one fits.

**ADR-0001** declined SQS and a dedicated always-on worker, and allowed long work to continue in the API process after a `202`. Its first defensibility fact is "attended triggers are watched" — an operator starts each run and sees the result. A webhook is not watched, and the trigger is a third party we have acknowledged to. That is the gap.

**ADR-0011** put long admin side effects in `scheduled_work_item`, drained by a separate `rate(30 minutes)` Fargate task. Thirty minutes does not satisfy FEAT-50 §8, "changes in NOAH show up without an operator doing anything." **ADR-0013** already rejected that queue for latency-sensitive work on exactly these grounds — "that queue is the wrong latency and it holds the org ingest lease" — and ran the partner handoff inside the request instead.

What ADR-0011 actually moved off the API process was handlers with no interruption hook that cannot be drained inside the 30-second ECS `stopTimeout` (`infra/modules/ecs_service/main.tf`). One NOAH event is a token mint, one `GET`, and one projection through harvest's `persistPatient` and the shared action write (`writeNoahEsAction`, with the Knowledge Base move off). See As built. It is the opposite of an undrainable handler. **R7.3** in [`engineering-standards.md`](../dev/engineering-standards.md) also already settles the in-process question: background work on a request-serving process is an accepted tradeoff that must be tracked and drainable, and "does not need to be argued each time."

The genuinely new obligation is the acknowledgement. **Once Quiver returns 200, HIMSA's delivery retry is gone and Quiver owns the event.** Nothing in ADR-0001, ADR-0008, or ADR-0011 addresses owning work on behalf of a third party that has stopped retrying.

The certification addendum of 2026-10-01 raises the stakes. Events are **required before the HIMSA audit** — poll-only harvest is not enough for their activity-log review — so the receiver is on the certification critical path rather than a later nicety, and the audit trail it writes is a cert artifact, not only an internal obligation. This certification submission is the read path, the Noah tab, and webhooks. Patient create and update are deferred. This submission's App Connection does not request `RequestWithNonExclusivePatientManagement`. Condition 10 still binds a later demographics write, which must insert into `noah_es_write_echo` before calling HIMSA. Clinical **action** Saves stay out.

Demographics write creates a problem a read-only design would never have: **Quiver's own writes will come back as inbound events.** A demographics update Quiver makes is a change in the practice's NOAH account, and NOAH will notify subscribers of it — including Quiver. Left alone, that is at best wasted drain capacity against the burst threshold and at worst, if any event handler ever writes, a self-sustaining loop between two systems that are each correctly doing their job.

Three facts about the running system bear on the design. Production runs `desired_count = 3` ([`infra/envs/prod/ecs_service.tf:48`](../../infra/envs/prod/ecs_service.tf)), so two API tasks can see the same event row. `express.json()` is mounted globally at [`apps/api/src/app.ts:253`](../../apps/api/src/app.ts), and a parsed-then-restringified body does not reproduce HIMSA's signature. And `/api` attaches the staff session and principal stack (`app.ts:233`, `app.ts:269`) while `/guest` is a separate cookie and router (`app.ts:318`), so an unauthenticated machine endpoint belongs to neither.

## Decision

**The public receiver verifies the signature, records every event in a new `noah_es_event` table, and returns 200 — in that order, with no HIMSA call between the insert and the response.** A per-connection drainer then runs **in the API process immediately**, mints the client-credentials token, fetches each `References[].Href`, and projects through harvest's `persistPatient` and the shared action write (`writeNoahEsAction`, with the Knowledge Base move off). See As built. The ADR-0011 queue gains one catch-up kind that claims rows left pending; that queue is the **floor, not the path**. SQS and a dedicated worker service stay declined (**R0.1**, **R0.3**).

This is an **R0.5** accepted tradeoff, bounded by **R0.4**, and it inherits the obligations of **R7.3**, **R7.4**, and **R7.5**.

The elaboration below is the decision, not implementation detail:

**Ordering is not negotiable.** Verify, persist, acknowledge. No token mint, no `Href` fetch, and no projection on the delivery request. When Quiver _cannot_ durably record an event, it returns non-2xx — the one case where delivery retry is wanted rather than suppressed. HIMSA's published retry policy treats any non-2xx as a failure and redelivers; see condition 1.

**Signature precedes the write.** Verifying after the insert would ship an unauthenticated write path into Aurora. The receiver also caps body size and consumes a per-connection rate token before the insert, reusing the `consumeRate` limiter already in [`noahEsStore.ts:49`](../../apps/api/src/services/noahEs/noahEsStore.ts) that carries the Increment-001 Blackhat C10 ceiling. A public endpoint is the surface Blackhat's standing BH-A1 rate-ceiling condition was written for, so the ceiling is part of this decision rather than a follow-up.

**Dedupe is a unique key, not a read-then-write.** `(connection_id, notification_event_id)` is unique and the insert is `ON DUPLICATE KEY UPDATE`. A redelivery is a no-op and a 200. The durable row is the notification-event-id ledger. HIMSA's `X-Message-ID` equals that id, and it is not the key.

**One drain pass per connection per task, with a cluster-visible cap.** A kick is a no-op when that connection already has a pass in flight; the running pass re-queries for new pending rows before it exits, so an event burst becomes one pass rather than N concurrent fetches. Concurrent passes across connections are capped by their own platform setting, in the spirit of ADR-0008's two governors.

**The drain takes the per-org ingest lease under a new `event` class, not `background`.** ADR-0008's `org_id` primary-key mutex is what keeps one writer per practice, so the drain must hold a lease. It must not hold a `background` one: `acquireOrgIngestLease` counts **every** unexpired `background` row in the cluster against one cap ([`orgIngestLease.ts:119-127`](../../apps/api/src/services/cdr/orgIngestLease.ts)), and ADR-0011 sets that cap from `workQueue.maxConcurrentHeavy`, default **1**. Reusing the class would let a single VCP precompute block event drain platform-wide, and would serialize two practices' events behind each other. `event` gets its own cap and its own counter. Like `background` it stays out of `SCHEDULED_LEASE_CLASSES`, so ADR-0008's Suno caps are unchanged — the same move ADR-0011 made when it needed a class the harvest caps do not see. The `class` column is already `varchar(16)` ([`1745645100081-CdrOrgIngestLease.ts:21`](../../apps/api/src/migrations/1745645100081-CdrOrgIngestLease.ts)), so this widens a TypeScript union and the acquire branch, not the schema. The ADR-0011 orphan sweeper filters on `background` and will not touch these; a lease orphaned by a hard kill is recovered by normal expiry and takeover.

A failed acquire is not an error: the rows stay `pending` and the catch-up kind takes them later. During a six-hour Suno full walk the org mutex is held, so event latency degrades to the catch-up interval. That is the accepted cost of having one writer per practice rather than a second writer path.

**Event type decides the handler, in one place.** Not every event is a patient fetch — `AppPermissionsUpdated` refreshes the cached grant snapshot that Increment-001 stores on `noah_es_connection`, which is how a narrowed or revoked grant becomes visible without an operator pressing Refresh grant. A descriptor table maps event type to handler (**R3.5**), and an unrecognized type is recorded `ignored` and still acknowledged 200, because HIMSA may add types and an unknown type is not a failure.

**A revoked grant stops the pass; it does not fail every queued row.** The drain inherits Increment-002's classification: a 403 on one chart or action is that event's problem, but a 401, or a 403 on the token, ends the pass and leaves the remaining rows `pending`. Otherwise a revoked connection would burn the attempt cap on hundreds of rows and land them all in `failed`, which is the opposite of FEAT-50 §8's "a revoked or narrowed grant degrades cleanly."

**A delivery for a connection that is deactivated or not yet connected is acknowledged and not recorded.** Retrying cannot help, so a 200 ends it rather than inviting HIMSA's retry schedule against a practice Quiver is no longer reading.

**The `Href` is an allowlisted URL, not a URL Quiver follows.** A stored `References[].Href` arrived over the network, so the drain treats it as untrusted input: HTTPS only, host checked against the connection's own `api_base_url` and the code catalog of NOAH ES hosts through the Increment-001 `allowlistedHttpsUrl` helper ([`allowlist.ts:5`](../../apps/api/src/services/noahEs/allowlist.ts)), no redirect following, and the private, link-local, and metadata ranges refused before connect — the same boundary ADR-0013 drew for partner destinations. The signature makes a forged body expensive, not impossible, and a server that fetches whatever a signed body names is one leaked secret away from being an SSRF proxy inside the VPC.

**The event path never writes to NOAH, and Quiver's own writes do not come back around.** This is the hard line the certification build order makes necessary. No handler in this drain calls a NOAH write endpoint — the path is fetch and project, full stop; a future demographics sync is an outbound feature with its own trigger, not something an inbound event may initiate. And because Quiver's demographics writes will generate inbound notifications, the drain recognizes its own echo and records it `ignored` with a self-echo outcome rather than projecting it as a change. The echo key is the `CorrelationId` Quiver sent on the write when HIMSA returns it, with a short-lived record of recent writes per patient as the fallback for when it does not. Suppression is for the projection only: the event is still recorded and still counted, because an echo that silently vanishes is indistinguishable from a dropped event.

**The pass writes a `cdr_ingestion_run`** with its own `source_ref`, and registers in [`ingestRunRegistry`](../../apps/api/src/services/cdr/ingestRunRegistry.ts) so `SIGTERM` records `interrupted` and returns claimed rows to `pending` before the database connection closes (**R7.4**, **R7.5**).

**A burst collapses into a harvest.** Above a pending-depth threshold for one connection, the drainer stops fetching per event, marks the backlog `collapsed`, and enqueues a single incremental harvest instead. Work is then bounded by practice rather than by event count. Nothing is lost: events carry identifiers only, so a harvest refetches the same current state.

**The receiver mounts at `/webhooks/noah-es/:connectionSlug`** — not under `/api`, not under `/guest` — with a raw-body parser ahead of the global JSON parser. The slug is an opaque public handle, not a secret; the signature is the authenticator. It selects which `eventNotificationSecret` to verify against, so one delivery is one secret lookup rather than a trial of every connection's key.

**The `eventNotificationSecret` is per-org, so it is an encrypted column**, not Secrets Manager — ADR-0005 and `aws-hipaa-cloud.mdc` §3, with its own purpose string and the connection slug as subject. The platform `client_id` / `client_secret` stay in Secrets Manager where Increment-001 put them.

## Shape, for the increment that implements this

**Illustrative, not normative.** This section exists so the Increment-003 plan starts from a concrete shape rather than reinventing one. The shipped schema lives in the migration and the Increment-003 spec; where they diverge from this sketch, they win and this section is wrong. Do not treat it as a contract.

### Supporting table

`noah_es_event` is the idempotency ledger and the work queue in one row. It stores identifiers, never a raw body — which keeps the table small and keeps clinical values out of it. `resource_id` is still a patient identifier, so the row is PHI-adjacent: it may be joined and read, but it must not reach a log line, an error payload, or audit `details` (**R7.2**).

```sql
CREATE TABLE `noah_es_event` (
  `id`                    bigint        NOT NULL AUTO_INCREMENT,
  `slug`                  varchar(24)   NOT NULL,
  `connection_id`         int           NOT NULL,
  `org_id`                int           NOT NULL,

  -- notification_event_id is the dedupe key. HIMSA's X-Message-ID equals it and is not the key.
  `notification_event_id` varchar(128)  NOT NULL,
  `event_type`            varchar(64)   NOT NULL,
  `resource_id`           varchar(128)  NULL,       -- PHI-adjacent: never logged
  `correlation_id`        varchar(128)  NULL,
  `href`                  varchar(2048) NULL,       -- the Rel self Href under Event.References; host allowlisted at fetch

  `received_at`           datetime(3)   NOT NULL,
  `available_at`          datetime(3)   NOT NULL,   -- now on receipt; future on backoff

  -- pending | running | succeeded | failed | collapsed | ignored
  `status`                varchar(16)   NOT NULL,
  -- e.g. 'self_echo' (our own write came back), 'unknown_type', 'handler_failed'
  `outcome`               varchar(32)   NULL,
  `attempt`               int           NOT NULL DEFAULT 0,
  `holder`                varchar(64)   NULL,       -- api-<pid>-<uuid> or work-queue-<...>
  `heartbeat_at`          datetime(3)   NULL,
  `claimed_at`            datetime(3)   NULL,
  `finished_at`           datetime(3)   NULL,
  `last_error`            varchar(64)   NULL,       -- sanitized code; never a response body
  `ingestion_run_id`      bigint        NULL,       -- the drain pass that handled it

  PRIMARY KEY (`id`),
  UNIQUE KEY `UQ_noah_es_event_slug` (`slug`),
  UNIQUE KEY `UQ_noah_es_event_message` (`connection_id`, `notification_event_id`),
  KEY `IX_noah_es_event_due` (`status`, `available_at`),
  KEY `IX_noah_es_event_conn_status` (`connection_id`, `status`),
  CONSTRAINT `FK_noah_es_event_connection` FOREIGN KEY (`connection_id`)
    REFERENCES `noah_es_connection` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `FK_noah_es_event_org` FOREIGN KEY (`org_id`)
    REFERENCES `org` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

The whole v2 array lands in one statement, so a 40-event delivery is still one round trip. `affectedRows` separates new events from redeliveries without a second query:

```sql
INSERT INTO noah_es_event (
  slug, connection_id, org_id, notification_event_id, event_type,
  resource_id, correlation_id, href, received_at, available_at, status
) VALUES
  (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending'),
  (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
ON DUPLICATE KEY UPDATE id = id;   -- redelivery is a no-op and still a 200
```

Claim is a conditional update, which is what makes three API tasks safe without a distributed lock:

```sql
UPDATE noah_es_event
   SET status = 'running', holder = ?, claimed_at = ?, heartbeat_at = ?
 WHERE connection_id = ? AND status = 'pending' AND available_at <= ?
 ORDER BY id ASC
 LIMIT ?;
```

### Receiver signature

Mounting is the part most easily got wrong, because the raw body has to survive:

```ts
// apps/api/src/app.ts — BEFORE app.use(express.json()) at :253
app.use(
  '/webhooks/noah-es',
  express.raw({ type: 'application/json', limit: '512kb' }),
  createNoahEsWebhookRouter({ dataSource, encryptedFields, platformSettings }),
)
```

The service is callable without HTTP (**R3.4**) and the controller only maps its result to a status (**R3.1**):

```ts
export type NoahEsWebhookReceipt =
  | { status: 200; accepted: number; duplicate: number; ignored: number }
  | { status: 401; reason: 'signature' }
  | { status: 401; reason: 'rejected' }
  | { status: 413; reason: 'body_too_large' }
  | { status: 429; reason: 'rate' }
  // The one deliberate retry: we could not record, so HIMSA must keep it.
  | { status: 503; reason: 'not_recorded' }

export interface NoahEsWebhookService {
  /**
   * GET ?challenge=XYZ — echo the value back as text/plain with nosniff and a
   * restrictive CSP (HIMSA's reflected-XSS guidance). No signature exists on the
   * handshake, so this path is rate-limited and the challenge value is not logged.
   */
  challenge(input: {
    connectionSlug: string
    challenge: string
  }): Promise<{ status: 200; body: string } | { status: 400 } | { status: 429 }>

  /**
   * Verify -> record -> return. No token mint, no Href fetch, no projection.
   * Two Aurora round trips; the five-second HIMSA budget is a consequence of
   * doing nothing else here, not a timeout we tune.
   */
  receive(input: {
    connectionSlug: string
    rawBody: Buffer // pre-JSON bytes; HMAC is computed over these
    signature: string | undefined // X-Hub-Signature
    messageId: string | undefined // X-Message-ID == NotificationEventId
    now: Date
  }): Promise<NoahEsWebhookReceipt>
}
```

The kick happens after the response is sent, and is never awaited:

```ts
const receipt = await webhooks.receive({ ...fromRequest })
res.status(receipt.status).json(summarize(receipt))
if (receipt.status === 200 && receipt.accepted > 0) {
  drainer.kick({ connectionId, reason: 'webhook' })
}
```

### Drainer signature

```ts
export interface NoahEsEventDrainer {
  /** Fire and forget. A no-op when this task already has a pass in flight for this connection. */
  kick(input: { connectionId: number; reason: 'webhook' | 'catchup' | 'operator' }): void

  /**
   * One pass: acquire the per-org lease (class 'event', holder 'api-<pid>-<uuid>'),
   * open a cdr_ingestion_run, claim pending rows, dispatch each by event type,
   * then re-query and exit when empty. A failed acquire leaves the rows `pending`
   * for the catch-up kind and is not an error.
   * Registered in ingestRunRegistry: SIGTERM records the run `interrupted` and returns
   * claimed rows to `pending` with attempt + 1 before the DB connection closes.
   * Over the collapse threshold it marks the backlog `collapsed` and enqueues one harvest.
   * A 401, or a 403 on the token, ends the pass and leaves the rest `pending`.
   */
  runPass(input: { connectionId: number; holder: string }): Promise<NoahEsEventDrainCounts>
}
```

Dispatch is a descriptor table rather than a `switch` spread across the pass (**R3.5**), and it carries the audit shape for each type so condition 7 is structural:

```ts
type NoahEsEventHandler = {
  /** Whether this handler reads PHI, which decides the audit action and PHI gate. */
  readsPhi: boolean
  run: (ctx: NoahEsDrainContext, row: NoahEsEventRow) => Promise<NoahEsEventOutcome>
}

const NOAH_ES_EVENT_HANDLERS: Record<string, NoahEsEventHandler> = {
  // Fetch the Event.References Rel self Href, then harvest's persistPatient or writeNoahEsAction
  // (Knowledge Base move off). As built wins where this sketch differs.
  PatientCreated: { readsPhi: true, run: fetchAndPersistPatient },
  PatientUpdated: { readsPhi: true, run: fetchAndPersistPatient },
  // No patient read: refresh the cached grant snapshot on noah_es_connection,
  // which is how a narrowed or revoked grant surfaces without Refresh grant.
  AppPermissionsUpdated: { readsPhi: false, run: refreshGrantSnapshot },
}

// Unrecognized type -> status 'ignored'. HIMSA may add types, so an unknown type
// is not a failure and was already acknowledged 200.
//
// No entry in this table may call a NOAH write endpoint. Demographics write ships
// after this receiver and is an outbound feature with its own trigger. An
// event whose CorrelationId matches one of our own writes is recorded
// status 'ignored' / outcome 'self_echo' and not projected as a change.
```

### Catch-up kind on the ADR-0011 queue

```ts
// packages/types/src/scheduledWork.ts
export const SCHEDULED_WORK_KINDS = [
  'vcp.precompute',
  'vcp.recompute_visit_dates',
  // Floor, not the fast path: claims rows the API process never drained.
  'noah_es.drain_events',
] as const
```

This is what keeps ADR-0011's "a new kind uses this queue, it does not get its own schedule" literally true. The new kind lives on the existing 30-minute task and calls the same `runPass`.

### Tunables

Every ceiling this decision relies on is an operator-editable `platform_setting`, not a constant, so a burst can be ridden out without a deploy:

```ts
// packages/types/src/platformSettingsCatalog.ts
'noahEs.maxConcurrentEventDrains' // default 2 — cluster-wide `event` lease cap
'noahEs.eventBurstCollapseThreshold' // default 200 — pending rows before collapse-to-harvest
'noahEs.eventDrainClaimBatch' // default 25 — rows claimed per iteration
'noahEs.webhookMaxPerConnectionHour' // rate ceiling the receiver consumes (BH-A1)
```

Deliberately **not** settings: the five-second HIMSA budget (a consequence of the receiver doing nothing but verify and insert, not a timeout), and the attempt cap (a code constant, as in the ADR-0011 queue).

## Conditions this decision must meet

These come from **R0.4**: a cheap design may be slower or more manual, but it may not lose data quietly, skip an audit obligation, or fail without a signal.

1. **Persist before acknowledge.** A 200 is only returned after the row is committed. When the insert fails, the response is non-2xx. A receiver that acknowledges and then drops the event on a restart is the exact failure this rule forbids.

   **This condition is met.** The persist-before-ack half is ours and holds unconditionally. The redelivery half is HIMSA's published policy on the [Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks) page: any non-2xx is a failure; 3 retries with exponential backoff from 2 seconds; then 9 retries with exponential backoff from 2 minutes, about 17 hours; then every 12 hours, with an email to the app registration address; messages are kept 7 days; updating the subscription short-circuits the wait. After 7 days, undelivered events are lost. Increment-005 reconciliation is the detector for that loss.

2. **Every event row reaches a terminal state, interruption included** (**R7.5**). `pending → running → succeeded | failed | collapsed | ignored`, with an attempt cap that writes `failed` rather than looping.
3. **The signature is verified over the raw body before any write.** No row is inserted for an unsigned, mis-signed, or unknown-connection delivery.
4. **`SIGTERM` returns claimed rows to `pending` and releases the API-held lease before the database connection closes** (**R7.4**). The 30-second stop budget is enough to record, not to drain, and recording is the obligation.
5. **Backlog is observable and alarmed.** Pending depth and oldest-pending age per connection are on the operator surface with an alarm, because in this design a growing backlog is the only symptom of the drainer losing. "Fails without a signal" is the disqualifying failure mode, not slowness.
6. **No PHI leaves the row.** `resource_id`, `href`, and any response body stay out of logs, `last_error`, error payloads, and audit `details` (**R7.2**). `last_error` is a sanitized code, as in the ADR-0011 queue.
7. **A handler that reads PHI emits an audit event** against the connection's org, with a system actor, the way the work queue writes `scheduled_work.enqueue`. An unattended PHI read is still a PHI read. `AppPermissionsUpdated` reads no PHI and is audited as a connection change, not as a patient read — the distinction matters because an audit trail that labels grant refreshes as PHI access is less useful, not more.
8. **Dedupe is enforced by the unique key.** A read-then-write check would pass under two concurrent redeliveries to two API tasks.
9. **No stored `Href` is fetched without passing the allowlist**, and a rejected one fails that event rather than falling back to a constructed URL. A signed body must not be able to choose what the API connects to.
10. **No handler on this path writes to NOAH**, and a self-echo is recorded rather than projected. A NOAH write that can generate a webhook is not done until it inserts a `noah_es_write_echo` row — correlation id, connection, and patient resource id, with `expires_at` ten minutes out — **before** the HIMSA call. This increment creates, reads, and deletes expired rows. It does not insert them, because the write client is not in this increment. The insert-before-call rule is the obligation of that later write. Match on `correlation_id` suppresses the event (`ignored` / `self_echo`) with no capture, patient, or measure. When the event has no correlation id, an unexpired row for the same connection and patient resource id is the fallback. An expired row, or a row for a different patient, still fetches. BH-A2's gating and audit obligations continue to apply to the write feature. This condition is about the event path not becoming a second, untriggered caller of it, and about the write recording the echo before HIMSA can notify us.

Each of these is a test, and the four that a happy-path suite would otherwise miss are worth naming (**R10.5**): a bad signature inserts no row; the same `notification_event_id` twice inserts once and returns 200 both times; a failed insert returns non-2xx rather than 200; and `SIGTERM` mid-pass leaves claimed rows `pending` with `attempt + 1` rather than `running`.

## Consequences

- **Normal-case latency is seconds.** Degraded-case latency — during a full walk, a deploy, or above the collapse threshold — is up to the catch-up interval. Operator docs and any UI copy must say that, and must not promise real time.
- **Unattended PHI fetch now competes with request serving.** ADR-0001 listed that contention as a consequence of the attended path; this extends it to work no operator started. The per-connection single-flight, the concurrency cap, and the collapse threshold are the controls, and the API task's CPU is the thing to watch.
- **A burst loses per-event granularity by design.** Collapsing to one harvest gives up knowing which events drove which rows. Because events carry identifiers only, no data is lost — only the audit trail of which notification prompted the refetch, which is why the `collapsed` status is recorded rather than the rows being deleted.
- **A correctly signed body is an authenticated write into Aurora from the public internet.** The rate limiter and the body cap are the volume ceiling; the signature is the authorization. This is a new surface for Blackhat and a HITRUST scope question, as FEAT-50 §7 already flagged.
- **Three API tasks racing is resolved by the conditional claim.** There is no distributed lock, and the cost is that a claim can return zero rows, which is a normal outcome rather than an error.
- **A practice whose events all fail still accumulates rows.** The attempt cap stops the retry loop, and condition 5 is what makes that visible instead of silent.
- **Quiver's own demographics writes will inflate event volume.** Every write produces at least one inbound notification that the receiver must verify, record, and then discard as an echo. The work is small per event but it counts against the per-connection rate ceiling and the burst-collapse threshold, so a bulk demographics sync could collapse that practice's drain into a harvest purely from its own traffic. Worth knowing before tuning either number against observed load.
- **Echo suppression depends on HIMSA returning our `CorrelationId`.** If it does not, the fallback is a recent-writes record, which is a heuristic with a window: an event arriving late looks like a real change and is projected. That is the safe direction to fail — a redundant fetch rather than a missed one — but it is a heuristic, and the ADR is not claiming otherwise.
- **`cdr_org_ingest_lease` gains an `event` class and a `collapse` class.** Neither counts toward the Suno scheduled caps, and neither is `background` (that cap is `workQueue.maxConcurrentHeavy`, default 1). `event` is capped by `noahEs.maxConcurrentEventDrains` (default 2) and lives two minutes, renewed every 30 seconds. Takeover of an expired `event` lease uses that two-minute heartbeat, not the six-hour ingest window. `collapse` is capped at `noahEs.maxConcurrentCollapses` (default 1) and keeps the six-hour harvest lease. It is not the attended class: attended is deliberately uncapped. Pending rows become `collapsed` only after that harvest finishes `succeeded` or `partial`.

## Alternatives considered

**SQS plus a worker service** — literally what HIMSA's integration guidance suggests. Declined on **R0.1** / **R0.2** / **R0.3**: a new deployable, a DLQ to own, and an IAM and VPC surface, for volume the product does not yet have — and the durable Aurora row has to exist anyway for notification-event-id dedupe, so the queue would be a second copy of the thing we already need. This becomes the right answer when in-process drain cannot keep up; see the revisit triggers.

**Drain only on the ADR-0011 queue.** Rejected. Thirty minutes fails FEAT-50 §8 outright, and ADR-0013 already recorded that this queue is the wrong latency and holds the org ingest lease.

**Shorten that schedule to `rate(1 minute)` for an events kind.** Rejected on both axes. It costs 1,440 Fargate one-minute minima a day — the cost shape ADR-0008 used to decline Shape A — and still leaves up to sixty seconds of latency, which is worse than in-process. It also breaks ADR-0011's "a new kind does not get its own schedule."

**A Lambda receiver writing to Aurora.** Rejected. It adds a second compute model, which `docs/architecture/system-architecture.md` requires an ADR for on its own; it needs VPC attachment to reach Aurora; and it puts the `eventNotificationSecret` in a second place. ADR-0002 is the narrow precedent for Lambda on Cognito triggers, not a general license.

**`ecs:RunTask` from the API per event burst.** Declined already by ADR-0008 for harvest — the API role does not have that permission, and per-burst Fargate one-minute minima are indefensible for a single patient fetch.

**RTM / SignalR instead of webhooks.** Rejected in the solution concept and reaffirmed here: a persistent connection on an autoscaled three-task service means deciding which task holds it, reconnects it, and does not duplicate it. Webhooks v2 is stateless and matches the deployment. Noted because the certification addendum's build order says "Webhooks / RTM" as though either satisfies it — this ADR reads that as events in general, and the revisit trigger below covers the case where HIMSA means RTM specifically.

**Fetch synchronously, then return 200.** Rejected by HIMSA's own guidance and by the five-second budget, and it would put a third-party API's latency in front of our acknowledgement.

## Revisit triggers

- **Oldest-pending age routinely exceeds the alarm threshold**, or collapse-to-harvest becomes the normal path rather than the exception. Either means event volume has outgrown in-process drain, and SQS stops being premature.
- **Event-driven fetch shows up in API p95** — this is ADR-0001's "ingest causes request-latency contention" trigger, now reachable without an operator clicking anything.
- **HIMSA's published retry policy changes**, or losses after the 7-day retention make a dead-letter queue cheaper to own than the attempt cap, the backlog alarm, and Increment-005. The policy that meets condition 1 is the [Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks) page. FEAT-50 §9 records it as closed.
- **A second public webhook source arrives.** One receiver is a route; two is a pattern, and the signature, idempotency, and drain plumbing should be generalized rather than copied.
- **Clinical action Saves come into scope.** Demographics write ships after this receiver and is handled by condition 10, so it is not a trigger. Audiogram and REM Saves are a different matter: an event-triggered action that could write clinical data is a blast radius this decision did not evaluate, and ADR-0015 should be reopened before that ships rather than after.
- **Echo suppression starts producing false positives.** A real change recorded as `self_echo` is a silently missed update, which is the one failure class this design is built to avoid. One occurrence is worth reopening the correlation strategy.
- **HIMSA certification asks for RTM specifically** rather than for events in general. The addendum's build step reads "Webhooks / RTM," and this ADR chose webhooks; if the worksheet or the audit requires a persistent connection, the alternative below has to be re-argued against a three-task service.

## As built

The sketch above is not a second contract. Where the implementation diverges, this section wins.

- **Unknown slug, missing secret, and a bad signature are the same `401` with an empty body.** A `404` would tell a caller which connection slugs exist. Response timing is not equalized; that difference is visible to a timing probe and is recorded here so review does not treat it as an oversight.
- **Idempotency is `(connection_id, notification_event_id)`**, one insert for the whole array, `INSERT ... ON DUPLICATE KEY UPDATE id = id`. `X-Message-ID` is not the key. A non-JSON content type is rejected with 415 after the IP limit and before the slug lookup; that response writes nothing and does not confirm the slug. A challenge GET for an unknown slug is the same empty 401.
- **`noah_es_write_echo`** is the echo table in condition 10. The catch-up tick hard-deletes expired rows. That delete is a named exception in the identity soft-delete summary. This increment does not insert.
- **Retention.** For `ehr_system` NOAH ES only, after the new capture and its projection commit, prior rows for the same org, system, kind, and record id have `raw_payload` set null and `superseded_at` set. Hash, first and last seen, seen count, and run ids stay. The current row is `superseded_at IS NULL`. Suno and Knowledge Base captures are not superseded. There is no grace window and no copy to S3. A string over 6 MiB is still nulled before the hash; the capture stores the omitted key paths (names only) whenever anything was dropped, and a rejection reason with the byte size. A raw capture over 16 MiB stores no payload and does not clear the previous good payload. A null `raw_payload` means either that row was superseded or, when `superseded_at` is still null, that the capture was refused. A null omitted-path column means nothing was dropped. XML that fails the 4 MiB parse guard, the base64 guard, the inflate guard, or the decode time budget is the same kind of stored rejection. The log line names the capture slug and is written once per new payload hash.
- **Capture and projection commit in one transaction.** `capture_only` (unrecognized or denied) is a finished projection. If projection throws, the capture rolls back and the event stays `pending`.
- **One derived chart URL is allowed.** When an action's patient is not on file, the drain builds `/{tenantId}/api/Patients/{patientId}` on the same origin. The patient id comes from the allowlisted action href, and the result goes through the same href allowlist before the GET. No other URL is constructed. This is the exception to condition 9.
- **`noah_es_event` is not retained.** Rows stay until an operator or a later increment deletes them. Status scans use `KEY (status, available_at)`. Unbounded growth is an accepted cost tradeoff (R0) at the volume this increment expects. Revisit when the table is large enough that those scans matter.
- **The event drain does not call harvest's `persistAction`.** Patient matching uses harvest's comparison (`resolveForEs`) on a targeted lookup: the GUID, including deactivated patients, then active patients with no GUID and the same birth date, or the same family name when the chart has no birth date. It does not load every patient in the org, and it does not move a Knowledge Base measure. The event path writes measures through the shared measure upsert. NOAH ES is the highest source rank, so that upsert inserts, replaces, or skips an unchanged row; it never fills from a lower-ranked source. Removing lower-rank fill into NOAH ES rows is the ADR-0016 cutover, not this increment.
- **Delete and merge are subscribed by the certification follow-up and applied through `noahEsLifecycleWriter`.** The receiver and the signature check are unchanged. `PatientDeleted`, `PatientMerged`, and `ActionDeleted` are on the subscription. `PatientFieldRequirementsUpdated` is not. `reference_ids_json` stores allowlisted identifier refs (`self` and `selfLegacyId`), not a clinical body. `merge_survivor_guid` and `reference_ids_json` are the same PHI-adjacent class as `resource_id` and the tombstone guids. Until the PatientMerged field layout is confirmed, that handler finishes `merge_parties_missing` and does not guess a survivor. This does not reopen the queue decision.
- **Event type names and the subscription calls are checked against the QA swagger** (2026-10-04). The collection is `/{tenantId}/api/EventSubscriptions`. The subscribed types are values of HIMSA's `EventSubscriptionType` enum: `PatientCreated`, `PatientUpdated`, `PatientDeleted`, `PatientMerged`, `ActionCreated`, `ActionUpdated`, `ActionDeleted`, and `AppPermissionsUpdated`. The chart-change event is `PatientUpdated`; there is no `PatientDataChanged`. The body is `CreateEventSubscriptionRequest`, which rejects unknown properties: `name` (Quiver uses `quiver-{connection slug}`), the endpoint and secret, `webhookVersion` `V2`, `maxEventsPerWebhookRequest` 10, and `eventSubscriptions` items of `{ type, eventApi: true, rtmApi: false }`. POST requires `X-Idempotent-ID`. PUT requires `If-Match` with the ETag from a GET and the `eventSubscriptionId` in the body. The response id field is `eventSubscriptionId`. A 409 on POST (duplicate types) adopts the subscription with the same name through `ByName`, then updates it. HIMSA makes a test call to the endpoint during create and update, so the receiver must be reachable before registration succeeds. The swagger does not describe the delivered event body, the signature header, or the challenge; those still come from the public webhook docs and are confirmed only by a live QA delivery.
- **`ehr_session_id`** is projected onto the measure from the session the action was fetched under. Bullseye and Arrow Speech Index read that column. They do not read `raw_payload` to group real-ear curves.
- **Subscription liveness** is `last_event_received_at` plus a periodic HIMSA read when `subscription_checked_at` is older than `noahEs.subscriptionCheckIntervalMinutes` (default 360). A connected practice whose subscription is missing or not registered is alarmed when the target registers webhooks. On a target with event subscriptions off, not registered is expected and is not an alarm; a backlog that is too old still is. A registered quiet practice is not. Zero pending events is not health.
- **Disconnect** deletes the HIMSA subscription and stops ingest. It does not delete captures, projections, or `noah_es_event` rows.
- **The receiver reads `Event.ResourceId` and `Event.References`.** The fetchable link is the `Rel` `self` href. A `selfLegacyId` entry, usually first, has a null href and is not fetched. When `Event` is absent, those fields are read from the top level. `AppPermissionsUpdated` may have no `Event` and is still recorded, with a null href.
- **Deploy gate.** QA registration is allowed: that host holds no PHI, and the `qa` target opts in with `eventSubscriptions`. Condition 1 is met by HIMSA's published retry policy on the [Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks) page. The US NOAH ES target is not registered today; this page will be updated when that changes. The `us` target has `eventSubscriptions` false, so Refresh grant and the catch-up register step make no HIMSA call and leave the state `not_registered`. Building the receiver does not wait on US registration.

## Related

- [ADR-0001](./0001-in-process-cdr-ingest-execution.md) — SQS and an always-on worker declined; attended work continues in the API process
- [ADR-0008](./0008-per-practice-parallel-ingest-execution.md) — per-org `cdr_org_ingest_lease`, cluster caps, no `ecs:RunTask` from the API
- [ADR-0011](./0011-background-work-queue.md) — the Aurora work queue and its own 30-minute task; a new kind does not get its own schedule
- [ADR-0013](./0013-marketing-support-list-partner-handoff.md) — the prior finding that this queue is the wrong latency for operator- and partner-facing work
- [ADR-0014](./0014-noah-es-operator-approval.md) — how the connection this receiver belongs to gets approved
- [ADR-0005](./0005-application-field-encryption.md) — why the per-org `eventNotificationSecret` is an encrypted column
- [Engineering standards](../dev/engineering-standards.md) — **R0.1**, **R0.3**, **R0.4**, **R0.5**, **R3.1**, **R3.4**, **R7.2**, **R7.3**, **R7.4**, **R7.5**
