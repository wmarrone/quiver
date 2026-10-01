---
name: NOAH ES webhooks
overview: "Increment-003 is the public NOAH ES webhook receiver and fetch-on-event drain described in ADR-0015: verify the raw body, commit `noah_es_event`, return 200, then reuse the Increment-002 persist path in the API process. SQS stays declined."
todos:
  - id: spec
    content: Write FEAT-50 Increment-003 and align requirements, solution concept, identity §6.1, operations, and secrets docs with ADR-0015
    status: pending
  - id: subscription
    content: Encrypted event secret, connection columns, and HIMSA subscription POST on connected Refresh grant
    status: pending
  - id: receiver
    content: "Public /webhooks/noah-es/:connectionSlug receiver: raw body, challenge, HMAC, rate limit, dedupe insert, 200 only after commit"
    status: pending
  - id: drain
    content: "In-process drainer: event lease class, descriptor handlers, allowlisted fetch, persistPatient/persistAction, collapse-to-harvest, SIGTERM"
    status: pending
  - id: catchup
    content: Light noah_es.drain_events kind on the 30-minute work queue as the floor
    status: pending
  - id: operator
    content: Backlog and subscription state on the practice page, plus the oldest-pending CloudWatch alarm
    status: pending
  - id: tests
    content: Denial and idempotency tests named in ADR-0015, including signature, 503, SIGTERM, href allowlist, and PHI audit
    status: pending
isProject: false
---

# Increment-003 — NOAH ES webhooks and incremental sync

Architecture is [ADR-0015](docs/adr/0015-noah-es-webhook-event-receiver.md) (Mark, 2026-10-01). This plan is the build. It does not reopen SQS, the 30-minute queue as the fast path, or a new worker service.

FEAT-50 §7 asks Blackhat to review this public route before it is built. ADR-0015 plus a new `FEAT-50 Increment-003.md` are that packet. Do not put the route on a deployed environment until that review lands.

Out of scope, same as Increment-002: Care signup, write-back (BH-A2), PatientNo matching, rank-merge changes, S3 archival, certification, and US production hosts (BH-A4). Deletion events are not applied to the CDR.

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
  Drainer->>Aurora: persistPatient or persistAction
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

**Fetch stays on the signed href.** [allowlistedHttpsUrl](apps/api/src/services/noahEs/allowlist.ts) plus the private-address check in [webhookDestination.ts](apps/api/src/services/marketing/webhookDestination.ts): https, host equal to that connection's `api_base_url` host, no redirect, private and metadata addresses refused. A rejected href fails that event. It is not rewritten to a URL we invented. An action handler may set `dataFmt=500` on that same host and path, because Increment-002's action GET without it has null public data. A patient handler GETs the href as the chart. Harvest today never does that GET — [openPatient](apps/api/src/services/noahEs/NoahEsApiClient.ts) only returns a boolean for the probe — so the client grows a chart read whose body is passed to `persistPatient`.

Take the reference whose `Rel` is `self` and whose `Href` is non-null. Index 0 is often `selfLegacyId` with a null href. No usable `self` href fails that event with `href_missing`. The event's `TenantId` must equal the connection's tenant id; a mismatch is `tenant_mismatch` and is not fetched.

**Action without a local patient.** If `persistAction` has no patient row, one chart GET is allowed only when the allowlisted path contains that connection's tenant id and a patient id. Otherwise the event fails with a sanitized code and stays retryable. No practice-wide search.

**One fetch per resource in a claim batch.** Many `ActionUpdated` rows for the same action share one GET. Every row in the group gets that outcome.

**`AppPermissionsUpdated` does not run the connection-check probe.** It refreshes the cached grant only. The probe reads a patient; this event must not.

**Collapse does not drop work.** Above `noahEs.eventBurstCollapseThreshold` (default 200), the drainer starts the existing Increment-002 backfill ([NoahEsHarvestService](apps/api/src/services/noahEs/NoahEsHarvestService.ts)) instead of fetching per event. The pass releases the `event` lease first. The backfill takes the same attended lease operator Harvest uses. If that acquire fails, rows stay `pending`. Rows are marked `collapsed` only after that run finishes `succeeded` or `partial`. A failed or unstarted harvest leaves them `pending`. There is no second, watermarked ES harvest.

**Catch-up kind is not heavy.** [scheduledWorkWeight](apps/api/src/services/workQueue/scheduledWorkPayload.ts) returns `heavy` for every known kind, and the tick then takes a `background` lease. ADR-0015 forbids that class for events: one `background` holder can block the platform, and the org lease is one row, so a tick that already holds `background` cannot also hold `event`. `noah_es.drain_events` is `light`. Its handler calls `runPass`, which acquires class `event` on [CdrOrgIngestLease](apps/api/src/entities/CdrOrgIngestLease.ts). The work-queue tick first returns stale `running` rows to `pending`, then discovers orgs with due pending events, enqueues one row per org (empty payload, no ids), and drains due rows in that same tick. That is the floor, up to 30 minutes, when the API process did not drain.

**Attempt cap is a code constant** (5), not a platform setting. `last_error` is a sanitized code.

## Receiver

Mount in [app.ts](apps/api/src/app.ts) before `express.json()`, at `/webhooks/noah-es/:connectionSlug`, with `express.raw({ type: 'application/json', limit: '512kb' })`. The router does not call `next()`. Not under `/api` or `/guest`. No `requireOperator`, `requireFeature`, or `requirePhiAccess`.

Order on POST: body cap, then an IP rate limit (same store as the auth limiters, before any slug lookup), then load connection by slug, then verify. The compare is `timingSafeEqual` of the raw-body HMAC-SHA256, base64, against `X-Hub-Signature`. An optional `sha256=` prefix is stripped; any other prefix is a bad signature. Then the per-connection rate token (`noahEs.webhookMaxPerConnectionHour`, reusing `consumeRate`), then one `INSERT ... ON DUPLICATE KEY UPDATE` for the whole array, then 200. A failed insert is 503. Unknown slug, or no stored secret, is 404 and writes nothing. A bad signature is 401 and writes nothing. A content type other than `application/json` is 415 and writes nothing. A signed body that is not a JSON array is 400 and writes nothing. A valid signature for a deactivated or not-connected practice is 200 and writes nothing. Kick `runPass` only after the response, and only when `accepted > 0`. The pass registers in `ingestRunRegistry` so shutdown is not a bare `void`. Do not log the body, the signature, or the challenge. CORS already allows a missing `Origin`, which is what HIMSA sends; do not require an Origin on this path.

GET `?challenge=` echoes the value as `text/plain` with `X-Content-Type-Options: nosniff` and a restrictive CSP. A challenge longer than 256 characters is 400 and is not reflected. Rate-limited by IP. The challenge value is not logged. Unknown slug is 404.

Dedupe key is `(connection_id, notification_event_id)` from each array element. A v2 batch is not rejected because the singular `X-Message-ID` header cannot equal every element.

`resource_id` and `href` are PHI-adjacent. They stay out of logs, `last_error`, error payloads, and audit `details` (R7.2).

## Drain

One pass per connection per task. A second kick is a no-op while that pass is in flight; the pass re-reads pending rows before it exits. Cluster cap is `noahEs.maxConcurrentEventDrains` (default 2), counted on the `event` lease class, not `workQueue.maxConcurrentHeavy`. Claim batch default 25. A failed lease leaves rows `pending`.

The lease holder is [getApiIngestLeaseHolder](apps/api/src/services/cdr/orgIngestLease.ts), not `api-${pid}` alone. Every Fargate task is PID 1, so a pid-only holder would release the other tasks' leases on shutdown. The pass renews that lease on the attended cadence (`ATTENDED_LEASE_RENEW_MS`). A lost lease stops the pass and returns not-yet-finished claimed rows to `pending` without counting them as failures.

A retryable fetch failure (429, 5xx, dropped connection) increments `attempt`, sets `available_at` from `Retry-After` capped at 60 seconds, and leaves the row `pending`. The same pass does not claim it again. The attempt cap then writes `failed`.

`SIGTERM` records the `cdr_ingestion_run` `interrupted` (`source_ref` `noah-es-event-drain`, `import_mechanism` `api_harvest`) and returns claimed rows to `pending` with `attempt + 1` before the database closes. A hard kill skips that hook, so a `running` row whose `heartbeat_at` is stale is returned to `pending` by the catch-up tick before it claims new work. A 401, or a 403 on the token, ends the pass and leaves the rest `pending`. A 403 on one chart or action fails that row only, matching Increment-002.

Handlers are one descriptor table. PHI handlers call `appendAuditEvent` with a null actor, the connection's org, and counts or an outcome code — no resource id. `AppPermissionsUpdated` is audited as a grant refresh, not a patient read. New measures keep the existing harvest measure audit inside `persistAction`.

## Operator surface

Extend `NoahEsConnectionResponse` in [packages/types/src/noahEs.ts](packages/types/src/noahEs.ts) and the connection GET. The practice page ([NoahEsConnectionPanel](apps/web/src/routes/admin/orgs/[slug]/noah-es.tsx)) shows subscription state (`active`, `not_registered`, `failed`) and backlog counts: pending depth and oldest-pending age. No event list, no ids, no secret.

When oldest pending age exceeds `noahEs.eventBacklogAlarmSeconds` (default 3600), log a fixed line and alarm it the same way as `NoahEsAppConnectionCeiling` in [infra/modules/observability/main.tf](infra/modules/observability/main.tf). Copy must say changes usually appear within seconds, and can wait out a deploy, a full walk, or the 30-minute catch-up. Do not say real time.

Platform settings, all operator-editable, in [platformSettingsCatalog.ts](packages/types/src/platformSettingsCatalog.ts): `noahEs.maxConcurrentEventDrains`, `noahEs.eventBurstCollapseThreshold`, `noahEs.eventDrainClaimBatch`, `noahEs.webhookMaxPerConnectionHour`, `noahEs.eventBacklogAlarmSeconds`.

## Docs

- New SharePoint `FEAT-50 Increment-003.md`, and point the requirements increment line and the solution-concept phase-3 row at ADR-0015 so they no longer read as "SQS and a worker."
- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §6.1: the operator connection stays on `/api/orgs/:slug/noah-es-connection`. `/webhooks/noah-es/:connectionSlug` is a third unauthenticated plane. The signature is the authenticator. It is not a staff session and not the guest cookie.
- [docs/noah-es-connection-operations.md](docs/noah-es-connection-operations.md): registration, backlog, latency. The "no callback" line stays about approval only.
- [docs/secrets-and-encryption.md](docs/secrets-and-encryption.md): the new purpose.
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
