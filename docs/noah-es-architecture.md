# NOAH ES — architecture

> Status: **Increment-001** (App Connection and onboarding), **Increment-002** (operator-started harvest and backfill), and **Increment-003** (webhooks and incremental sync) are built. Increment-003 follows [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md) (Accepted). QA may register event subscriptions; the QA host holds no PHI. The US NOAH ES target is not registered today; this page will be updated when that changes. Reconciliation and the per-patient manifest are a proposed Increment-005. Decisions still marked "proposed" or "to confirm" below are subject to change.
>
> **NOAH ES is the primary source for diagnostic and fitting data** — not a third source alongside Suno and the KB export. Quiver captures everything NOAH ES returns, losslessly, and projects incrementally against those captures ([ADR-0016](adr/0016-noah-es-primary-clinical-source.md)).
>
> Audience: engineers, architects, and product/compliance reviewers. This is the live NOAH ES architecture page; the FEAT-50 Solution Concept it started from is historical. Requirements, increments, and status live in FEAT-50.
>
> Related: [NOAH clinical measures](noah-clinical-measures.md), [NOAH ES connection — operations](noah-es-connection-operations.md), [Clinical Data Repository — Architectural Reference](clinical-data-repository-architecture.md), [Suno CDR patient sync](suno-cdr-patient-sync.md), [NOAH KB export import](noah-kb-export-import.md), [Identity & Authentication — Architectural Reference](identity-and-auth-architecture.md).

Where this page references HIMSA behavior, it cites the HIMSA developer documentation so future readers can verify against the source of truth. Where it references Quiver internals, the code wins if the prose disagrees.

### HIMSA source pages

| Topic       | Source                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview    | [Noah ES API](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/2045149369/Noah+ES+API), [Noah ES Documentation for App Developers](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/568492193/Noah+ES+Documentation+for+Noah+ES+App+Developers)                                                                                                                                                                     |
| Auth        | [Security and Authentication](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/568819753/Security+and+Authentication), [App Registration for Noah ES Apps](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3574104104/App+Registration+for+Noah+ES+Apps), [Postman — Creating an Access Token](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3574988838/Postman+-+Authorization+-+Creating+an+Access+Token) |
| Data access | [App Connection](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3103653918/App+Connection)                                                                                                                                                                                                                                                                                                                            |
| Events      | [Event Integrations](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3574104065/Event+Integrations), [Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks)                                                                                                                                                                                                                              |

---

## Table of contents

1. [Overview & motivation](#1-overview--motivation)
2. [Key concept: three independent layers](#2-key-concept-three-independent-layers)
3. [Recommended auth model](#3-recommended-auth-model)
4. [End-to-end flow](#4-end-to-end-flow)
5. [Data access & App Connection](#5-data-access--app-connection)
6. [Webhooks (v2)](#6-webhooks-v2)
7. [Fit with Quiver architecture](#7-fit-with-quiver-architecture)
8. [Compliance & security](#8-compliance--security)
9. [Open questions for HIMSA](#9-open-questions-for-himsa)
10. [Suggested phasing](#10-suggested-phasing)

---

## 1. Overview & motivation

Quiver is a HIMSA member and integrates directly with **NOAH ES accounts** via the NOAH ES API. NOAH clinical data has reached Quiver three ways:

| Path                   | Mechanism                                                      | Role now                                                                                  |
| ---------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **NOAH ES API**        | Direct client-credentials API + webhooks, per NOAH ES account  | **Primary and only go-forward source** for diagnostic and fitting data                    |
| **NOAH KB XML import** | Operator uploads a practice-wide NOAH ES Knowledge Base export | Supported one-off historical import; feeds Bullseye only for practices without NOAH ES    |
| **Suno API harvest**   | Poll Suno `/v1/patients/{id}/noah-sessions/`, decode HIMSA XML | Measure harvest being retired; a limited read remains for Suno-patient-to-NOAH-GUID links |

All three still converge on `noahClinicalUpsert` → `cdr_patient_measure`, with source rank deciding between them. ADR-0016 changes that: for a practice connected to NOAH ES, no other channel writes or fills its measures, the rank becomes a one-time migration step, and NOAH-format parsing moves out of `cdr/adapters/suno/` into a NOAH-owned module.

**Why it matters:** Suno harvest is a throttled, lossy poll of a third party's copy of NOAH data; KB import is a manual, size-limited, point-in-time file that omits each action's private data. A direct NOAH ES integration gives us the **authoritative source**, **change notifications, usually within seconds** (webhooks), and a **durable, unattended, per-tenant sync** that does not depend on Suno.

**Goal:** an operator connects a practice once (the practice approves in the Noah portal, ADR-0014), after which Quiver syncs that account's clinical data unattended and reacts to changes via webhooks.

---

## 2. Key concept: three independent layers

The single most important design point: NOAH ES splits "authorization" into layers that must be modeled separately. Conflating them is what forces an app into a fragile token-refresh design.

| Layer                    | What it is                                                                                                                                                                                                                                                                                                           | Who acts                       | Lifetime               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------- |
| **1. Authentication**    | An OAuth2/OIDC **access token** proving _who the app is_, required on every API call. Issued by the regional HIMSA IdP (`idp-qa-eu.himsa-sso.com` for QA, `idp-us.himsa-sso.com` for US). Quiver selects `qa` or `us` from the code catalog. The global `idp.himsa-sso.com` host has its own issuer and is not used. | The app (backend)              | Short-lived; re-minted |
| **2. App Connection**    | A **per-tenant, user-approved grant** of which patient fields, action data types, and user-account fields the app may access.                                                                                                                                                                                        | A practice user approves once  | Durable until changed  |
| **3. Event integration** | **Webhook** subscriptions that notify the app when data changes (events carry ids only, not data).                                                                                                                                                                                                                   | The app registers; NOAH pushes | Until unsubscribed     |

You need **all three**. A valid access token with no approved App Connection returns `404 Not Found` from `GET {apiBase}/{tenantId}/api/AppConnection` ([App Connection](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3103653918/App+Connection)).

The critical corollary: **user-interactive _approval_ (layer 2) is separate from user-interactive _authentication_ (layer 1).** Only the approval genuinely needs a human. The ongoing API access (layer 1) can and should be unattended via client credentials — it must **not** depend on a stored user session or refresh token.

---

## 3. Recommended auth model

**Recommendation: register Quiver as a NOAH ES service app (Client Credentials) for all ongoing API access, and treat the user-interactive step as the App Connection approval, not as the source of API tokens.**

This directly satisfies the requirement that _initial authorization is user-interactive but ongoing data exchange is unattended_.

### Why not stored user refresh tokens

There are two ways to interpret "initial authorization is user-interactive." Recording the decision explicitly:

|                         | Interpretation A — store a user's tokens                                                                                                                     | Interpretation B — client credentials (recommended)                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Ongoing token source    | Refresh a clinician's OAuth session forever                                                                                                                  | Mint a fresh app token from `client_id`/`client_secret` on demand              |
| Refresh tokens          | **Not issued by default** for NOAH; require a HIMSA support request, and **reuse is disallowed** (each refresh rotates; must persist the new one atomically) | Not needed — no refresh tokens involved                                        |
| Failure modes           | Silent death if a rotation is missed, or if the specific user is deprovisioned at the practice                                                               | Robust; independent of any individual user                                     |
| Fit for background sync | Poor                                                                                                                                                         | Strong — matches Quiver's existing operator-triggered background harvest model |

NOAH's own documentation states refresh tokens are never issued for service/machine-to-machine apps and that reuse is generally disallowed for other app types ([Security and Authentication](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/568819753/Security+and+Authentication)).

### Token minting (unattended)

Client-credentials token request against the regional IdP, e.g.:

```
POST https://idp-qa-eu.himsa-sso.com/connect/token
grant_type=client_credentials
scope=noah.cloud.app.api
client_id / client_secret   (Basic auth header or request body)
```

The legacy alias `idp.qa.eu.noah-es.com` issues a different `iss`. Do not request `offline_access`. Service apps receive no refresh tokens.

(from [Postman — Creating an Access Token](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3574988838/Postman+-+Authorization+-+Creating+an+Access+Token)). Tokens are short-lived and re-minted on expiry; nothing long-lived per user is persisted.

### The one interactive step: onboarding

HIMSA gives a Business System Service App no redirect URI, so Quiver cannot run an interactive HIMSA sign-in. The operator confirms the practice's tenant ID with the practice and types it on the practice page.

1. **Tenant ID** — the operator types the tenant GUID on the practice NOAH ES page. The ID is on the Noah ES portal under My Account ([How to find my Tenant ID](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3814457376/How+to+find+my+Tenant+ID)). Quiver does not ask for a region. The API base is the selected target: QA `https://api.qa.eu.noah-es.com`, US `https://api.us.noah-es.com`.
2. **App Connection approval** — Quiver posts `AppConnection` with the platform client-credentials token. The page shows the allowlisted `AppPortalUrl`. Either the operator approves in the Noah portal with a login the practice provided, or the operator forwards that URL and the practice's Noah admin approves (see [§5](#5-data-access--app-connection)). Quiver does not collect the Noah password.

The next entry source is Care signup (FEAT-41), not a Quiver-issued approval link. After onboarding, all further access uses client credentials. NOAH is multi-tenant and the **tenant is identified in the resource URL path** (webhook `Href` values look like `https://.../{tenantId}/api/patients/{patientId}`), so a single app token operates across every tenant that has approved the app; each request is scoped by tenant id.

---

## 4. End-to-end flow

```mermaid
sequenceDiagram
    autonumber
    actor Operator as Quiver operator
    participant Q as Quiver backend
    participant IdP as HIMSA IdP
    participant API as NOAH ES API (regional)
    participant Portal as Noah portal

    note over Operator,Portal: Onboarding (one-time)
    Operator->>Q: Enter tenant ID on the practice page
    Q->>IdP: client_credentials access token
    Q->>API: POST /tenantId/api/AppConnection
    API-->>Q: AppConnectionId and AppPortalUrl
    Q-->>Operator: Stored portal URL
    Operator->>Portal: Approve, or forward the URL to the practice Noah admin
    Operator->>Q: Refresh grant
    Q->>API: GET /tenantId/api/AppConnection
    API-->>Q: Granted / Denied / PendingApproval per field

    note over Q,API: Steady state (unattended, later increments)
    Q->>IdP: client_credentials -> access_token (re-mint on expiry)
    Q->>API: Register/refresh webhook subscription
    API-->>Q: PatientUpdated / PatientCreated (ids + Href only)
    Q->>API: GET referenced resource (with access_token)
    API-->>Q: Patient / action data
    Q->>Q: adapt -> noahClinicalUpsert -> cdr_patient_measure
```

---

## 5. Data access & App Connection

Before the app can read anything, it requests access and a practice user approves it ([App Connection](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3103653918/App+Connection)).

**Request** is `POST {apiBase}/{tenantId}/api/AppConnection`. The body specifies:

- `patientFields` — every HIMSA `PatientField` except `Unknown` (33 names, including `Ssnumber`).
- `dataTypes` — the public QA action data types from 2026-09-29, except 127 and 128, which HIMSA QA rejects as invalid.
- `userAccountAccessLevel` — `Advanced`.
- `controlPatientManagement` — `DoNotRequest`. This certification does not request `RequestWithNonExclusivePatientManagement`.

`GetCurrentDataAccess` returns patient fields as `field`, data types as `dataType`, and user-account levels as `accessLevel`. `controlPatientManagement` is a scalar (`Granted`, `Denied`, `PendingApproval`, or `NotRequested`). `NotRequested` is not stored as Denied. The saved snapshot is a compact name-to-status map so a full catalog fits the encrypted field. A document saved before that change is still read in HIMSA's shape.

**Response** returns an `AppConnectionId` and an `AppPortalUrl` (QA example: `https://portal.qa.eu.noah-es.com/ManageAppConnections/Approve?id=...`). The operator opens that URL in the Noah portal. `portal.eu.noah-es.com` is EU production, not QA.

**After approval:**

- NOAH fires an `AppPermissionsUpdated` event.
- The app calls `GET {apiBase}/{tenantId}/api/AppConnection` (the same path) and caches the result.
- Grants may be **partial** — each field/data type is `Granted`, `Denied`, or `PendingApproval`. Quiver must degrade gracefully and only rely on granted fields.
- `404 Not Found` from that GET can mean the app has never been connected for that tenant, or that the tenant id is unknown. A 404 is not by itself proof that the tenant id is good. A 404 after a grant was saved means the App Connection is gone: the status becomes revoked and the saved grant is cleared. The tenant ID stays. Reconnect posts a new App Connection. A 404 while Update request is still waiting does not do this.
- A requested name that HIMSA omits from `GetCurrentDataAccess` is **not returned**. It counts toward Connected — partial and is listed that way. It is not stored as Denied.
- After a connected refresh, Quiver lists patients with `POST {apiBase}/{tenantId}/api/Patients/advanced-search?skip=0&take=100` (`X-Api-Version: 1.0`, `X-Idempotent-ID`, body `{}`). Swagger has no GET on the Patients collection. When that page has a patient id, Quiver opens `GET {apiBase}/{tenantId}/api/Patients/{id}`. The operator sees pass, empty, or fail. The patient id and chart are not returned, logged, or stored. This is a connection check, not a harvest.
- Requesting new data types later replaces any pending request and re-triggers approval, so include already-granted permissions when widening scope.

**Regional API base URLs.** Quiver selects `qa` or `us` from the code catalog (`HIMSA_NOAH_ES_TARGET`). Those documented examples are not configuration. QA: token URL `https://idp-qa-eu.himsa-sso.com/connect/token`, API `https://api.qa.eu.noah-es.com`, portal `https://portal.qa.eu.noah-es.com`. US: token URL `https://idp-us.himsa-sso.com/connect/token`, API `https://api.us.noah-es.com`, portal `https://portal.us.noah-es.com`. HIMSA publishes the US portal on [NoahES Portal Links](https://himsanoah.atlassian.net/wiki/spaces/NESP/pages/4245684278/NoahES+Portal+Links). The US NOAH ES target is not registered today; this page will be updated when that changes. The legacy IdP alias `idp.qa.eu.noah-es.com` is not the token URL. The per-practice API base is the selected target, stored with the tenant ID. HIMSA client credentials belong to one target, so the platform client secret carries `target` and is refused when it does not match `HIMSA_NOAH_ES_TARGET` ([Secrets and encryption](secrets-and-encryption.md)). EU and AU are not in the catalog. `portal.eu.noah-es.com` is EU production and is not on the QA allowlist.

---

## 6. Webhooks (v2)

NOAH ES supports two event-integration styles — Real Time Messaging (RTM, SignalR) and **Webhooks** ([Event Integrations](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3574104065/Event+Integrations)). **Decided: Webhooks v2** ([ADR-0015](adr/0015-noah-es-webhook-event-receiver.md)) — it fits a stateless cloud backend far better than a persistent SignalR connection.

The app registers its own subscription by calling the NOAH ES API ([Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks)):

- **Subscription request** is `POST /{tenantId}/api/EventSubscriptions` with a `name`, the `eventNotificationEndpointUrl`, an `eventNotificationSecret` (generated by us), `webhookVersion: V2`, `maxEventsPerWebhookRequest: 10`, and `eventSubscriptions` items of `{ type, eventApi: true, rtmApi: false }` for `PatientCreated`, `PatientUpdated`, `PatientDeleted`, `PatientMerged`, `ActionCreated`, `ActionUpdated`, `ActionDeleted`, and `AppPermissionsUpdated`. Those are values of HIMSA's `EventSubscriptionType` enum in the QA swagger; the chart-change event is `PatientUpdated`. `PatientFieldRequirementsUpdated` is not subscribed. If that notice arrives anyway, the drain finishes it as ignored and does not fetch or write a patient. The catalog still sends `DoNotRequest`. An update is a `PUT` with `If-Match` from the subscription's ETag. HIMSA makes a test call to the endpoint during create and update ([ADR-0015](adr/0015-noah-es-webhook-event-receiver.md) As built).
- **Delete, merge, and action delete** are applied by one writer, `noahEsLifecycleWriter`. It is the only code that sets `cdr_patient.noah_deleted_at`, `cdr_patient.noah_merged_into_patient_id`, `cdr_patient.noah_patient_guid`, `noah_es_action_locator.removed_at`, Noah-side `cdr_patient_measure.deactivated_at`, and the two tombstone tables. Outside saves use explicit column lists and do not assign those columns. Aliases are flattened when they are written, so a stored `noah_merged_into_patient_id` points at the survivor, not at another alias. Soft-deleted patients, action rows, and tombstones are kept indefinitely. Mark accepted that retention as privacy officer. There is no purge.
- **A Noah delete hides the patient only when Noah is the only source.** A Suno-matched patient stays in search, marketing, and workflow. The Noah link and the linked Noah-side measures are hidden. `ActionDeleted` sets `deactivated_at` on every linked measure whose `noah_source` is `noah_es_api`, `noah_kb_export`, or `suno_api`. An unlinked Suno measure stays active. A merge moves Noah locators, Noah-side measures, and the Noah link. Visits, invoices, payments, adjustments, and unlinked Suno data stay on the source row. The chart redirects only when the merged-away row is Noah-only. An action update whose patient guid was cleared by that merge is applied on the survivor.
- **Clocks.** `noah_deleted_at` and `removed_at` hold Noah's event time when the notice included `transmission_at`. The time Quiver applied the row is the tombstone `created_at`. When `transmission_at` is null, those two columns hold that same `created_at` and the Deleted in Noah list marks the source `received`. A notice that is null, equal, or earlier does not override a stored tombstone.
- **Deleted in Noah** is a chart section and a practice list at `/clinical-review/deleted-in-noah`. Both sit behind the feature key `cdr.noah-deleted.read`, which defaults off for every role and org type. The routes also require PHI access and the caller's effective org. Each granted view writes one audit row. The screens do not restore data. The cert path (delete, merge, search, the marker, and the redirect) works with the flag off. The practice list rejects a page whose `page` times `pageSize` is above 10,000. The chart section returns that patient's deleted actions and merged aliases, up to the list maximum of 200, and it orders on the indexed event columns. A later merge for an already-merged guid does not rewrite the alias. An equal or earlier notice does not either.
- **A reused guid is not revived.** If Noah sends a patient that already has a delete tombstone, the tombstone holds, no live row is inserted, and the operator alarm for `[noah-es] guid reuse` fires. There is no in-app warning.
- **A second merge does not move an already-merged patient.** When a strictly newer notice names another survivor for a guid that already has a merged tombstone, the writer returns `already_merged`, writes nothing, and logs `[noah-es] merge disagreement` with the target and the internal event id. The log has no guid. The `NoahEsMergeDisagreement` alarm fires from that line on the API log group and the work-queue log group. An equal or earlier notice is `stale_merge` and does not log. There is no in-app warning. This path stays latent until HIMSA confirms the merge payload, because the handler stays `merge_parties_missing` and does not call the writer with a survivor until then.
- **Deprecation headers.** Every Noah ES API response, including a non-2xx, is read for `Noah-Deprecated` and `Noah-Sunset-Date`. A new pair logs `[noah-es] api deprecated` and raises the operator alarm. The sunset header is not parsed as a date. There is no in-app warning. The IdP token POST does not read those headers.
- **`PatientMerged` stays fail-closed** until the payload shape is confirmed. The handler returns `merge_parties_missing`, writes no tombstone, and keeps the allowlisted `reference_ids_json` so a later parser can requeue. It does not guess which stored `rel` is the survivor. `merge_survivor_guid` stays null until that parser exists.
- **Verification handshake:** NOAH sends `GET <endpoint>?challenge=XYZ`; the endpoint must echo the challenge back. Set anti-XSS response headers to avoid a reflected-XSS vulnerability (per HIMSA guidance).
- **Event delivery:** `POST` with `Content-Type: application/json`; in v2 the body is an **array of events**. Each element carries `TenantId`, `NotificationEventId`, `CorrelationId`, `NotificationEventSubscriptionId`, `TransmissionDate`, and `EventType` at the top level. `ResourceId` and `References` sit under `Event`. `References` includes a `selfLegacyId` entry with a null `Href`. Quiver fetches the entry whose `Rel` is `self`.
- **Events carry ids/links only — never the actual patient data.** On receipt, Quiver must call that Rel `self` href (with a client-credentials token) to fetch the current data.
- **Signature:** verify `X-Hub-Signature` (base64 HMAC-SHA256 of the raw request body, using the shared secret) **before** processing.
- **Idempotency:** dedupe on `(connection_id, notification_event_id)`. HIMSA's `X-Message-ID` equals that id and is not the key.
- **Decouple ingestion from processing:** HIMSA explicitly warns the endpoint may receive many events, requires HTTP 200 within five seconds, and asks that the patient not be fetched on the delivery request; accept + verify + record fast, process asynchronously. How Quiver does that — persist before the 200, then drain in the API process, with the work queue as catch-up — is [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md).
- **The event path never writes back, and Quiver's own writes echo.** Demographics write comes after this receiver. When it ships, condition 10 binds it: the write inserts a `noah_es_write_echo` row before calling HIMSA, and no event handler may call a NOAH write endpoint. An event correlated to one of Quiver's own writes is recorded but not projected as a change ([ADR-0015](adr/0015-noah-es-webhook-event-receiver.md) condition 10). Who may write which demographics is [ADR-0017](adr/0017-noah-es-ehr-safe-patient-write.md). Clinical action Saves remain out of scope entirely.
- **Webhook history is a read of this ledger.** The practice page shows registration and the waiting count in a card and links to `/admin/orgs/:slug/noah-es/activity`. That page does not add a table. It reads `noah_es_event` for the practice connection, joins a patient notice to `cdr_patient` by Noah GUID, and joins an action notice through `noah_es_action_locator`. A create outcome is a patient added. A match outcome is a chart refresh, because the ledger does not store a field-level diff. A session counts as first stored from a notice only when the earliest action locator in the window has a first `patient_action` capture whose run source is `noah-es-event-drain`. A burst marked `collapsed` is one `noah-es-collapse` harvest, not one CDR write per notice.

---

## 7. Fit with Quiver architecture

### Reused today, and what ADR-0016 changes

| Component                                                                              | Role in the NOAH ES path                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NoahClinicalAction` pipeline (`apps/api/src/cdr/adapters/suno/noahClinicalAction.ts`) | `'noah_es_api'` is live and top rank since Increment-002. The type moves to a NOAH-owned module under ADR-0016.                                                                                                    |
| `noahClinicalUpsert`                                                                   | Shared convergence into `cdr_patient_measure`. Rank merge is migration-only for NOAH ES practices; lower-rank fill into NOAH ES rows is removed.                                                                   |
| HIMSA XML/projection logic (`sunoNoahHimsaProjections.ts`)                             | NOAH ES returns the same HIMSA standards. The logic is NOAH-native despite its folder and moves out of `adapters/suno/`. Private-data enrichment is keyed on a Suno-only field today and does not run for NOAH ES. |
| `cdr_patient.noah_patient_guid`                                                        | Cross-source identity key; direct NOAH patients link cleanly to existing Suno/KB records                                                                                                                           |
| `cdr_ingestion_run` / `cdr_source_capture`                                             | Provenance + payload-hash dedup; add a run per sync and a capture per fetched resource version                                                                                                                     |
| `EHR_SYSTEMS` (`packages/types/src/ehrSystems.ts`), `cdrImportMechanisms`              | Add a `noah_es` system and likely a `webhook_push` import mechanism                                                                                                                                                |

### New building blocks (described, not designed here)

These have **no precedent in the repo today** and are the substance of a future technical-design doc:

1. **OAuth/token + per-tenant connection state.** Today `OrgEhrConnection` (`apps/api/src/entities/OrgEhrConnection.ts`) stores a _single static bearer token_ as a KMS-encrypted column — designed for Suno. NOAH needs app-level `client_id`/`client_secret` (shared, platform-wide → Secrets Manager) plus per-tenant state: `tenant_id`, region/API base URL, `app_connection_id`, a cached `CurrentDataAccess` snapshot, and the webhook `subscription_id` + `eventNotificationSecret`. **Proposed: a dedicated connection model** rather than overloading the single-bearer-token entity. No long-lived user tokens are stored; access tokens are minted on demand.
2. **A public webhook receiver route.** Only the Cognito `/auth/callback` exists today; there is no inbound third-party webhook infrastructure. Net-new: challenge handling, `X-Hub-Signature` verification over the raw body, idempotency on each event's notification id, and the durable record. Mount, ordering, and response codes are decided in [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md).
3. **An async processing layer — decided, and it is not SQS.** Today CDR sync runs as in-process `void asyncFn().catch(...)` with no queue. HIMSA's decoupling guidance reads as an argument for a queue and worker, but their requirement is that the **response** not wait on the patient fetch, which a durable Aurora row and an immediate in-process drain satisfy. [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md) records that decision: the receiver verifies, writes `noah_es_event`, and returns 200; a per-connection drainer fetches straight away in the API process; the [ADR-0011](adr/0011-background-work-queue.md) 30-minute queue gains one catch-up kind as the floor. SQS and a dedicated worker stay declined per [ADR-0001](adr/0001-in-process-cdr-ingest-execution.md), with named revisit triggers.
4. **Onboarding UX.** Surface the `AppPortalUrl` in the connect flow and react to `AppPermissionsUpdated`.
5. **Initial backfill.** Implemented in Increment-002. The operator starts it from the practice page. It stores the HIMSA response and projects recognized public-data actions. It does not decode a Suno session. Webhook deltas stay Increment-003.
6. **A completeness record, and something that reconciles.** Not built, and webhooks do not supply it. `cdr_source_capture` records what Quiver fetched; nothing records what NOAH says exists, because the harvest loop iterates the listed action ids and persists only the ones whose GET succeeded. A denied or skipped action leaves no trace, so a missing action and a never-existing one look the same. Webhook delivery is also the only path that converges — there is no scheduled ES harvest (`NoahEsHarvestService` is reachable only from the operator controller), so a notification that is never delivered is lost with no detector. Patient delete, patient merge, and action delete are applied by `noahEsLifecycleWriter` (§6). The planned answer is a per-patient action manifest written from the list pages plus a nightly list-only sweep that enqueues what is missing; see FEAT-50 Increment-005.
7. **One current raw payload per NOAH ES record.** Built in Increment-003. `UQ_cdr_source_capture_dedup` includes `payload_hash`, so an unchanged payload only bumps `seen_count`, and a changed one inserts a new row. After that new row is captured and projected, older NOAH ES rows for the same org, system, kind, and record id have `raw_payload` cleared and `superseded_at` set. The current row is `superseded_at IS NULL`. Hash, seen counts, and run ids stay. Suno and Knowledge Base captures are not superseded. `archived_at` / `archive_uri` stay unused; this increment does not copy payloads to S3.
8. **Capture everything, project later ([ADR-0016](adr/0016-noah-es-primary-clinical-source.md)).** The raw capture is the body exactly as HIMSA returned it, compressed blobs included, and it is the input every future projector runs against without re-fetching. Three gaps stand between today's capture and that rule:
   - **Private data is assumed present and processed when present.** Manufacturer fitting data (`PrivateFittingData`) is nested in the public fitting XML, so the `dataFmt=500` response carries it. The action-level private slot — what Suno serves as `privateBlob`, beside `data.legacyData` — is likely in the same response. Nothing reads either on the NOAH ES path yet: audiogram private enrichment runs only on Suno actions (`rawSunoAction`), and no fitting envelope reader exists. A private-data projection slice adds presence counts per harvest, audiogram enrichment on NOAH ES actions, the fitting envelope header, and a Starkey reader. If the counts show no action-level slot on audiogram actions, then Quiver asks HIMSA and adds a second fetch in another `dataFmt` (Suno's private-blob actions are labeled `100`).
   - **Capture storage and XML parse use separate caps.** A string over 6 MiB is replaced with null. The omitted-path column still stores the key names, and the capture also stores a rejection with the reason and the byte size. The whole raw JSON stops at 16 MiB. That refusal stores no raw payload and does not clear or supersede the last good payload; the rejection is recorded on the current row, which keeps only its five most recent distinct rejections. A refused chart for a patient Quiver has not seen creates no patient record, because a refused chart has no readable names; the rejection stays on the capture and the event is counted as a terminal `chart_refused` failure. A null `raw_payload` on a current row means the capture was refused, and a null `raw_payload` on a superseded row means a newer capture replaced it. Decoded XML is parsed up to 4 MiB. The review screen parses public XML only up to 1 MiB per action and 4 MiB per request, and shows a stub past either budget. It checks both budgets against the encoded length the database measures, before it loads or base64-decodes the payload, so an action already over a budget is stubbed from its summary and its payload is not read. Base64 longer than 5,592,408 characters is rejected before decode. Inflate stops at 4 MiB or 200 times the compressed length. A decode that runs past its time budget is a `decode_timeout` rejection. Suno harvest, QuickSIN, Knowledge Base export, and private-blob enrichment record the same rejection. When a Suno or Knowledge Base action produces no measure or device row, its rejections are stored on a metadata-only capture for that action. The capture's hash covers the hash of each rejected payload, so the same rejection on the next harvest is one row and a later, different rejection on the same record is a new row that is logged once. A later harvest of that record that decodes with no rejection supersedes those stub captures and clears their rejection lists; they do not hold payload bytes. A rejection is counted on the harvest summary and written as one log line that carries the org id, the capture slug, the reason, the byte size, and a payload hash. The log, the counter, and the alarm run once per new payload hash, after the capture commits. The values are not stored and are not logged. There is no S3 spill.
   - **Nothing finds a format again.** Each action needs its data type, standard root, private-format signature (read from the envelope header without decompressing), and projection status — on the Increment-005 manifest — so that a census shows which manufacturer formats Quiver holds and a new projector runs over exactly those captures.
   - Manufacturer private data and its envelope are described in [NOAH clinical measures §4](noah-clinical-measures.md#4-manufacturer-private-data).
9. **Clinical Data Review Noah tab.** Built in Increment-004. The tab lists patients that have a current NOAH ES chart capture and shows demographics from `cdr_patient` plus a basic display of each stored action. A `noah_es_action_locator` row, written in the same transaction as the action capture, records the patient, session, and data type. It is not part of `raw_payload`, so the capture hash does not change. The display reads the current capture at request time. The first response is a collapsed outline: a label, a date, and either expandable public roots or an explicit stub. Expanding a node is a second request on the same clinical-review and PHI gate. Each response is capped at 500 nodes, 32,768 bytes of leaf text, and depth 8 from the top-level element. A private slot and `PrivateFittingData` show as Encrypted, with no body. National-identifier and photo keys are omitted, with no label. A cutoff is a visible reason. The screen decodes the public wrapper only. A stored parse or capture rejection is shown beside the omitted-field line as a reason and a byte size, with no payload. It does not decode `privateBlob`, decompress a manufacturer envelope, or return `raw_payload`. Bullseye, Arrow Speech Index, the existing patient chart, and journey code still do not read captures. Refresh grant still stores no patient.

   QVR-214 puts a readable view first and moves that outline under a collapsed **Record structure** button on each action. The patient detail starts with a patient record card built from the stored chart. It shows each requested patient field with a label and a typed value, says "Not recorded" when the chart has no value, and says "Not displayed" with a reason when a value has an unexpected shape, is too long, or was not received. Free text is shortened to 2,000 characters and says so. The national identifier, the photo, and the creator account id are requested but never shown.

   Each action then has a **Show readable view** toggle that calls `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/readable` on the same clinical-review feature and PHI gate as the outline, and writes the same patient-read audit entry with the capture slug, the family, and the outcome. A registry keyed by NOAH data type decides what that request returns, and it covers every requested type. An audiogram or real-ear action returns a pointer to the existing chart, and the payload is not loaded. A type with a family view loads and parses the public XML under the outline's budgets and returns sections: labelled fields, or tables of at most 50 rows that say how many rows the record held. Levels carry the unit the outline shows, with no conversion. Every other type returns **Not displayed** with the reason that no readable view exists for that record yet.

   The view fails closed. Only elements a family names are shown; everything else is counted as "not shown" and listed by count only, never by name. A value with the wrong shape, or markup in place of text, is counted as unparsed rather than shown. A cell over 256 characters is shortened and says so. A private slot or `PrivateFittingData` adds one Encrypted notice with no body, no length, and no prefix; nothing is decrypted or decompressed. The national identifier and photo are never shown, even when a family names an element beneath them. A stored rejection, a public wrapper with only private data, an unparsed stub, or a root the family does not know each return Not displayed with its own reason. The readable view does not return `raw_payload`, does not add a View JSON control, and does not change the PHI gate.

---

## 8. Compliance & security

- **New PHI-adjacent surfaces.** The webhook receiver and token/connection store handle identifiers for real patients. Route platform/boot secrets through AWS Secrets Manager and org-scoped secrets through KMS-encrypted columns ([Secrets and encryption](secrets-and-encryption.md); [Identity & Auth — Architecture](identity-and-auth-architecture.md)) and assume every action is audited to the org CloudTrail.
- **Secrets.** App-level `client_secret` (system-wide) stays in Secrets Manager. Per-tenant secrets that belong to an org (for example `eventNotificationSecret`) follow ADR-0005: encrypted database columns via `EncryptedFieldService`, not Secrets Manager ARNs. Do not revive the retired `bearer_token_secret_arn` pattern.
- **Region lock.** HIPAA workloads stay in `us-east-2` / `us-west-2`; never `us-east-1`. S3 for any captured payloads uses the org CMK, not SSE-S3.
- **Signature verification is mandatory** before processing any webhook body; reject on mismatch.
- **QA/testing.** HIMSA's no-cost QA NOAH ES account must not contain real patient data. Tests use inline synthetic fixtures and must not read from or reference `_sandbox/` (see repo rule). Do not copy production payloads into tests without redaction.
- **Certification.** NOAH ES apps must be certified before production use and re-certified at least annually.

---

## 9. Open questions for HIMSA

1. **Dual client type.** Closed 2026-09-28. A Business System Service App has no redirect URI (NES-10418 / HS-1688). Quiver uses client credentials only. There is no interactive HIMSA sign-in.
2. **Tenant discovery for service apps.** Closed. The operator enters the tenant ID the practice confirmed. The API base is the selected target, not an `id_token` claim. The next entry source is Care signup (FEAT-41).
3. **Re-approval on scope change.** Does widening requested `DataTypes`/`PatientFields` later always force another user approval, and does a pending request block use of already-granted permissions?
4. **Certification.** Exact certification requirements, cadence, and whether QA and production require separate registrations/endpoints.
5. **Webhook v2 retry semantics.** Closed 2026-10-04. HIMSA's [Webhooks](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/1275625605/Webhooks) page is the written policy. Any non-2xx is a failure; 3 retries with exponential backoff from 2 seconds; then 9 retries from 2 minutes, about 17 hours; then every 12 hours with an email to the app registration address; messages are kept 7 days; updating the subscription short-circuits the wait. After 7 days, undelivered events are lost, and Increment-005 reconciliation is the detector for that. The event catalog was already answered the same day: the QA swagger's `EventSubscriptionType` enum lists the types, and the chart-change event is `PatientUpdated`. [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md) condition 1 is met. QA registration is allowed because that host holds no PHI. The US NOAH ES target is not registered today; this page will be updated when that changes.
6. **Action private data (ask only if the presence counts are zero).** NOAH ES has the private data Suno serves as `privateBlob`. Quiver requests actions with `dataFmt=500`; if a QA harvest counts no action-level private slot on audiogram actions, ask HIMSA which request returns it ([ADR-0016](adr/0016-noah-es-primary-clinical-source.md)).

---

## 10. Suggested phasing

| Phase                               | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 — Registration**                | HIMSA app registration for a Business System Service App (client id/secret, no redirect URI, ModuleId), QA NOAH ES account, resolve the [open questions](#9-open-questions-for-himsa).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **1 — Onboarding & App Connection** | Implemented. The operator enters the tenant ID on the practice page. `POST {apiBase}/{tenantId}/api/AppConnection` sends the full catalog and `Advanced`. It does not request `RequestWithNonExclusivePatientManagement`. `GET` of that same path uses the platform client-credentials token. Allowlisted `AppPortalUrl`. The operator approves in the Noah portal, or forwards that URL to the practice's Noah admin. **Update request** re-posts that catalog for a tenant that is already bound and leaves the saved grant in place until Refresh grant. Refresh grant, once connected, also reads one patient page and one chart and stores no patient. New `noah_es_*` tables and Secrets Manager wiring. The operator page is on a practice org, with no feature grant. A rejected system token is not retried with another token.                                                                                                                                                                                                                                                                                                                                         |
| **2 — Unattended read + backfill**  | Implemented. The operator starts Harvest on a connected practice. Quiver re-reads the grant, pages patients with `POST .../Patients/advanced-search` ordered by `Patient.LegacyPatientId` (the search item is the full chart; there is no per-id GET), then lists sessions and actions and GETs each granted action with `dataFmt=500`. Each patient and each action is stored raw on `cdr_source_capture` with `ehr_system` `noah_es`. Recognized audiogram, real-ear, tympanometry, and speech public data is projected with the existing measure builders and rank-merged as `noah_es_api`. Fitting, journal, questionnaire, and anything unrecognized stay capture-only. A string over 6 MiB, a raw capture over 16 MiB, or an XML document that fails the parse guard is stored as a visible rejection and counted before the capture is hashed. Suno practices stay on Suno for patient, visit, and billing harvest. This backfill does not turn Suno measure harvest on and does not set the org EHR binding to `noah_es`. It shares the practice ingest lease, so a scheduled Suno harvest skips that practice until the backfill finishes. Webhooks stay Increment-003. |
| **3 — Webhooks & incremental sync** | Implemented. Public webhook receiver (challenge, HMAC over the raw body, idempotency on each event's notification id), fetch-on-event, incremental upsert. [ADR-0015](adr/0015-noah-es-webhook-event-receiver.md): verify, persist to `noah_es_event`, return 200, then drain in the API process under an `event` ingest lease, with a light `noah_es.drain_events` catch-up kind on the [ADR-0011](adr/0011-background-work-queue.md) queue. Capture and projection commit together. One current raw payload per NOAH ES record. The measure carries `ehr_session_id`. Not SQS and not a new worker service. QA may register. The US NOAH ES target is not registered today; this page will be updated when that changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **5 — Reconciliation & manifest**   | Per-patient action manifest written from the list pages (what NOAH says exists, versus what Quiver holds, versus when it last checked), plus a nightly list-only sweep that enqueues missing events and surfaces deletions. This is what makes "changes show up without an operator" true rather than dependent on every notification arriving. FEAT-50 Increment-005.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **4 — Certification & production**  | HIMSA certification, production regional endpoints, rollout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
