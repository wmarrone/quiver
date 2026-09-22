---
name: FEAT-50 Increment-001 NOAH ES app authorization
overview: "Plan only. Quiver platform operator mints a tokenized request-for-approval link for one practice. The NOAH location admin opens it with no Quiver login, interactive HIMSA IdP discovers tenantid and api, then AppConnectionRequest (ControlPatientManagement DoNotRequest) redirects to an allowlisted AppPortalUrl. Operator UI caches GetCurrentDataAccess. Flag integrations.noah_es stays off. No clinical read, no Care, no email, no prod HIMSA."
todos:
  - id: model
    content: "Slice A — new NOAH ES connection + authorization-request tables (not OrgEhrConnection). Source enum quiver_operator | care_signup. One connection per practice. Migrations only after re-checking the latest timestamp. Encrypted grant snapshot + PKCE verifier via EncryptedFieldService. No patient columns."
    status: pending
  - id: flag-authz
    content: "Slice B — feature key integrations.noah_es default off (no enabled grant backfill). Operator routes 404 when off. Public routes use the same uniform failure. requireOperator when on. requirePhiAccess on status and grant refresh. Org-detail nav item only, practice orgs only, hidden when off."
    status: pending
  - id: mint-api
    content: "Slice C — operator mint API. ≥256-bit token, hash+pepper only, URL returned once, 7-day expiry, re-issue kills the prior non-terminal token. Status writes only through applyNoahEsTransition (Bob B1). Bound to one practice and one request. Audit without the token."
    status: pending
  - id: public-oidc
    content: "Slice D — public landing GET (nonce rotate only; no token_state/operator_status/opened_at; HIMSA ports 0 — Bob B4) + POST Continue, outside /api and /guest. lookupApprovalToken always HMACs first (Bob B5). NoahEsOidcClient verifies id_token (PC1) before tenantid/api. Referrer-Policy no-referrer (PC3). Fake secrets in tests (Bob B3). No paste-only path. No Quiver session cookie."
    status: pending
  - id: app-connection-redirect
    content: "Slice E — NoahEsApiClient AppConnectionRequest with DoNotRequest hardcoded. Client credentials standing path; interactive token at most one same-request fallback, then discarded, not stored (PC2, Bob B2). Idempotent per request. 302 only to an allowlisted host. Fail closed."
    status: pending
  - id: grant-ui
    content: "Slice F — operator-triggered GetCurrentDataAccess via NoahEsApiClient (no queue). applyNoahEsTransition sets status including partial and denied. Query key ['noahEsConnection', orgSlug] cleared by resetAllQueries only (Bob B6). Copy-once link. Quiver does not email."
    status: pending
  - id: secrets-seam
    content: "Slice G — SecretsLoader is required for production NoahEsOidcClient and NoahEsApiClient, not optional cleanup (Bob B3). No process.env client-secret branch. No values in repo. Per-tenant material stays encrypted DB (ADR-0005)."
    status: pending
  - id: tests-docs
    content: "Slice H — tests that fail if C4, C5 (lookupApprovalToken), C8, DoNotRequest, flag-off, PC1, PC3, Bob B1, B4, or B6 regress, plus denial cases. Operator doc for status meanings. pnpm updocs for manifest pages. Identity note that this landing is not the guest plane."
    status: pending
isProject: false
---

# FEAT-50 Increment-001 — App authorization (implementation plan)

**Status:** plan only. Mark started this slice (2026-09-22). Blackhat PASS WITH CONDITIONS (PC1–PC3) and Bob craft changes-needed (B1–B6) are folded in below. No application code in this commit.

**Safety check:** Spec Docs `FEAT-50/FEAT-50 Increment-001.md` (Blackhat C1–C12, tenant IdP lock), plan pass PC1–PC3, and Bob craft B1–B6. Parent: `FEAT-50 Requirements.md`, `FEAT-50 STATUS.md`.

**Apps:** `api` and `web` (Quiver operator). Not Care. Not Apex.

**Release:** feature branch → `master` (test) → `vXXX` later. Do not unflag in prod. QA HIMSA only. No certification packet.

This plan is the Ford artifact for Blackhat and Bob. It does not change product. Holes below are bounced, not filled.

## Intent

A Quiver platform operator picks a **practice**, mints a **tokenized request-for-approval link**, and copies it. Quiver does not email it. The practice's NOAH location / account admin opens the link **without a Quiver login**. Interactive HIMSA IdP login discovers `tenantid` and `api` from a verified `id_token` (JWKS, `iss`, `aud`, `exp`). Quiver POSTs `AppConnectionRequest` with `ControlPatientManagement: DoNotRequest`, then 302s to an allowlisted `AppPortalUrl`. After approve or deny, Quiver caches `GetCurrentDataAccess` **server-side for the operator UI only**. Partial grants are success with a warning.

No clinical data moves. Done is: this practice's NOAH ES account is known, an App Connection exists, and the grant we may read later is cached.

```mermaid
sequenceDiagram
    actor Op as Platform operator
    actor Admin as NOAH account admin
    participant Web as Quiver web
    participant Api as Quiver API
    participant IdP as HIMSA IdP
    participant Noah as NOAH ES API

    Op->>Web: Practice org page, mint link
    Web->>Api: POST approval-links (session, flag on)
    Api-->>Op: URL once (path token)

    Admin->>Web: GET /noah-es/approve/:token
    Web->>Api: GET /noah-es/approve/:token
    Api-->>Web: Practice display name + continue nonce
    Admin->>Api: POST continue (nonce)
    Api-->>Admin: 302 allowlisted IdP authorize (PKCE)
    Admin->>IdP: Interactive login
    IdP-->>Api: GET /noah-es/oidc/callback?code&state
    Api->>IdP: Code exchange
    Note over Api: Verify id_token (JWKS, iss, aud, exp). Then read tenantid + api.
    Api->>Noah: POST AppConnectionRequest (client credentials, DoNotRequest)
    Noah-->>Api: AppPortalUrl
    Api-->>Admin: 302 allowlisted portal

    Op->>Api: POST grant-refresh
    Api->>Noah: GET GetCurrentDataAccess
    Api-->>Op: Connected full or partial, or denied, or still pending
```

## Out of this increment

Do not build any of these, and do not leave a stub that implies they work:

- Fetch of patients, actions, or audiograms. No `noah_es_api` harvest. No writes to `cdr_patient` or `cdr_patient_measure`.
- Webhook subscription, public receiver, queue, worker, or a poller.
- Care signup, Care settings, FEAT-41 screens. Persist source value `care_signup` only.
- A second EHR, or any change to `OrgEhrConnection` behavior (Suno static bearer stays as it is).
- Operator paste of tenant id / region. Portal "My Account → Tenant ID" is a human debug aid, not a product path.
- Email delivery of the link.
- Operator-as-approver shortcut. A logged-in operator who is also the NOAH admin uses the same link. No second flow.
- Re-request / widen-scope UX. The model must not prevent a later request row.
- Production HIMSA hosts, certification packet, unflagging prod.
- Storing a clinician access token or refresh token.

## Locked product (do not re-decide)

| Lock | Plan consequence |
| --- | --- |
| One connection per practice, bound to the practice org | Unique `org_id` on the connection. Reject network, platform, investor, and support_service orgs. Not a location, not a person. |
| Source closed list | `quiver_operator` (this increment writes it) and `care_signup` (column value only). |
| New connection model | New tables. Do not add NOAH columns to `OrgEhrConnection`. |
| Approver is the NOAH admin | Operator mint and status only. Operator does not approve. |
| Read only | `ControlPatientManagement` is hardcoded `DoNotRequest` in the outbound builder. No parameter. |
| Partial grants are normal | `connected_partial` is success and lists denied / still-pending fields to the operator. |
| `404` from `GetCurrentDataAccess` is not connected | Leave pending, or mark revoked if a prior snapshot had a grant. Never flip to connected on 404. |
| Flag `integrations.noah_es` default off | No enabled grant rows. No org-detail link. Operator API 404. Public links fail the same way as a bad token. |
| PHI is connection-layer only | Tenant id, regional API base, `app_connection_id`, grant snapshot. No patient payload. |
| Interactive IdP required | Authorization Code + PKCE on the landing. Claims `tenantid` and `api` are the only discovery inputs. |

## Blackhat C1–C12 (plan constraints)

| Id | Constraint | Where it is implemented |
| --- | --- | --- |
| C1 | ≥ 256 bits, cryptographic, URL-safe | `crypto.randomBytes(32)` then base64url (no padding). Reject any presented token that does not decode to exactly 32 bytes before doing other work. |
| C2 | Hash + pepper only. Plaintext returned once | Persist HMAC-SHA-256(pepper, token). Pepper from Secrets Manager (slice G). Mint response is the only time the URL is returned. Later operator GETs show issued / expires / status, never the token. |
| C3 | One practice + one request | Token hash row stores `org_id` and `authorization_request_id`. Continue and callback load that pair and ignore any client-supplied org or request id. |
| C4 | Consume / replay | States below. Terminal success, deny, or revoke kills the token even if unexpired. Re-issue supersedes any prior non-terminal token for that practice inside a transaction. The same live token may open again while non-terminal. A second `AppConnectionRequest` is not posted if this request already stored an `AppConnectionId`. |
| C5 | Uniform failure | Invalid, expired, consumed, wrong-binding, malformed, and flag-off share one public response: HTTP 404, one body, no field that distinguishes the reason. One helper, `lookupApprovalToken`, always HMACs the presented token or a fixed-length dummy before it branches (Bob B5). No second early return. |
| C6 | Public page minimization | Unauthenticated UI may show generic Quiver branding, the practice **display name** resolved server-side, and Continue or a generic already-complete / pending line. It must not show patients, the grant snapshot, tenant id, region, `app_connection_id`, other orgs, operator identity, HIMSA client id, or the raw token in HTML after load. |
| C7 | Referrer and logs | Token is a path segment, never a query parameter. `Referrer-Policy: no-referrer` on every public response that can carry a secret in the URL (PC3): landing GET, continue 302, and the OIDC callback response including the 302 to the portal. SPA document meta matches. The callback must not leak `code` to the portal via `Referer`. Do not log the raw token, the full URL, the OIDC `code`, or the PKCE verifier. Audit mint / open / complete with request id, practice id, and outcome only. |
| C8 | AppPortalUrl allowlist | Redirect only when the URL's host is on the configured QA allowlist (https, no userinfo, no unexpected port). Client-supplied URLs are ignored. Anything else is fail-closed: no `Location` to that host. |
| C9 | No GET side effects on the landing | `GET` validates and may rotate `continue_nonce_hash` / `continue_nonce_expires_at` only (Bob B4). It does not change `token_state`, `operator_status`, or `opened_at`, and it does not call a HIMSA port. `POST` continue consumes the nonce and only then redirects to the IdP. The OIDC callback `GET` is the HIMSA-registered redirect, and it runs only when `state` matches a nonce that `POST` continue stored. |
| C10 | Rate limits | Public redeem and continue: per IP and per token-hash, shared `TypeOrmRateLimitStore` (same store family as auth and guest). Operator mint: per operator user and per practice. HIMSA calls happen inside those ceilings, and the idempotent App Connection POST is an additional cap. |
| C11 | Grant snapshot | One encrypted blob on the connection, replaced on refresh, no history table. Operator API only, behind the feature and `requirePhiAccess()`. Never on the public landing. |
| C12 | Session isolation | Public router is not mounted on `/api` or `/auth` (those run `quiver.sid`) and not on `/guest` (`quiver.guest.sid`). `saveUninitialized` is irrelevant because session middleware is not installed on this router. Handlers do not read `req.principal` or `req.user`. Responses do not `Set-Cookie`. An existing staff session in the browser does not authorize the approval. |

## Blackhat plan pass (2026-09-22) — PC1–PC3

PASS WITH CONDITIONS. PC1–PC3 have the same force as C1–C12. Do not implement around them.

### PC1 — `id_token` verification is explicit

"Verified" means all of the following, before any claim is read:

- Signature checks against the HIMSA JWKS.
- `iss` equals `HIMSA_NOAH_ES_OIDC_ISSUER`.
- `aud` equals the platform client id.
- `exp` is enforced. A small clock skew is allowed.

If verification fails, uniform-fail the public callback. Do not read `tenantid` or `api` from an unverified payload, including a payload that was only base64-decoded. Empty issuer or empty JWKS/discovery URL fails closed: no network fetch of an unconfigured issuer, no claim read, same uniform failure.

Config (non-secret, `env.ts`, default empty):

- `HIMSA_NOAH_ES_OIDC_ISSUER`
- `HIMSA_NOAH_ES_OIDC_JWKS_URL` — a JWKS URL, or an OIDC discovery URL whose `jwks_uri` is then fetched. One of the two forms is enough. Empty either way fails closed.

Slice D test: a forged signature, a wrong `aud`, and an expired `exp` each leave `tenant_id` and `api_base_url` unset and do not call `AppConnectionRequest`.

### PC2 — client credentials stay the standing path

`AppConnectionRequest` and `GetCurrentDataAccess` use client credentials. That is the path Inc-001 ships.

The interactive access token is not a second product path. It may be tried at most once, inside the same callback request, only after client credentials are rejected for that `AppConnectionRequest`. Then discard it. Never store it (database, process cache, or log). If that attempt runs, audit `noah_es.app_connection.interactive_token_used` with request id, practice id, and outcome only.

Operator grant refresh has no interactive user. `GetCurrentDataAccess` is client credentials only, with no fallback.

If QA cannot complete App Connection with client credentials, stop and bounce B3. Do not ship Inc-001 dependent on the interactive token for every connect.

### PC3 — `Referrer-Policy` on every public response that can carry a URL secret

These responses all send `Referrer-Policy: no-referrer`:

- Landing GET (approval token in the path).
- Continue 302 (IdP authorize URL).
- OIDC callback response, including the 302 to the portal, before the browser follows it.

The callback must not leak `code` to the portal via `Referer`. The SPA document sets `<meta name="referrer" content="no-referrer">`. The meta tag does not replace the header on the API 302s.

## Bob craft review (2026-09-22) — B1–B6

Changes-needed. These are craft send-backs. They are **not** the product bounce rows B1–B9 later in this plan. A sentence that says "bounce B3" still means the HIMSA dual-client question.

### B1 — one status writer

`applyNoahEsTransition` is the only writer of `operator_status` and `token_state`. Controllers, repositories used by controllers, and the UI never assign either field. The operator-facing status table below is what that function derives from the authorization request, the grant snapshot, and the clock. Mint, continue, callback, grant refresh, expiry, and supersede all go through it.

Done-when: a test fails if `connected_full` can appear on the DTO without that function, or a source check fails if a status string is assigned outside the service module that owns `applyNoahEsTransition`.

### B2 — named HIMSA ports

- `NoahEsOidcClient` — build the authorize URL from config; exchange the code; verify `id_token` (PC1).
- `NoahEsApiClient` — `AppConnectionRequest` and `GetCurrentDataAccess`. The base URL is an argument the caller passes only after the allowlist check. The client does not pick a host itself.

Production adapters use real HTTPS. Tests inject fakes. Controllers and the state-machine service do not call `fetch` or axios. They call these ports. Slice E and F tests assert call counts on the port, not on a global fetch spy alone.

### B3 — SecretsLoader before any live HIMSA call

The secrets port's interface may land with slices A–C. Production construction of `NoahEsOidcClient` and `NoahEsApiClient` loads client id and client secret only through `SecretsLoader`. Slice D and E unit tests inject fakes and do not call `GetSecretValue`. If Secrets Manager is absent, the live call fails closed. There is no `process.env` client-secret branch and no paste-only branch. Slice G is the real `GetSecretValue` wiring, and it is not optional cleanup after a live IdP.

### B4 — landing GET purity

A successful landing GET may rotate `continue_nonce_hash` and `continue_nonce_expires_at` only. It must not change `token_state`, `operator_status`, or `opened_at`. HIMSA port mock call count on that GET is 0. `opened_at` is set by POST continue, through `applyNoahEsTransition`.

### B5 — shared redeem lookup

`lookupApprovalToken(raw)` is the only public redeem and continue lookup. It always runs HMAC-SHA-256 with the pepper, or HMAC of a fixed-length dummy when the presented token does not decode to 32 bytes, before any branch on invalid, expired, consumed, wrong-binding, or flag-off. Those failures return from that helper as the same 404. Slice H's C5 body check includes "one lookup function."

### B6 — operator TanStack keys

Operator hooks use `['noahEsConnection', orgSlug]` for the status query. Mint and grant-refresh invalidate that key. The one-time approval URL stays in component state, not in the query cache. Org switch and logout keep using `resetAllQueries` (`qc.clear()` in `apps/web/src/lib/resetAppState.ts`). Do not add `resetNoahQueries` or any other NOAH-specific cache wipe. The public landing does not read or write `noahEsConnection` cache entries.

Done-when: a test sets data on `['noahEsConnection', orgSlug]`, calls `resetAllQueries`, and sees it gone. The hook module does not define its own reset helper.

### Soft questions (bounced — do not answer here)

Bob Q1 and Q2 are not send-backs and this amend does not answer them.

- **Q1.** Inc-001 still returns 409 from mint when status is connected, denied, or revoked (D6). Whether a later widen-scope unlock is a new request row is not decided.
- **Q2.** Whether interactive and client-credentials can share one HIMSA ModuleId is product bounce B3. PC2 already limits the interactive token to one same-request attempt that is not stored. Do not turn that attempt into a stored preference. Do not decide the ModuleId question in code.

## Tenant discovery (locked)

After Continue:

1. Quiver starts Authorization Code + PKCE (S256) for that browser.
2. Verify the token-response `id_token` as PC1 requires (JWKS signature, `iss`, `aud`, `exp`). Only then read `tenantid` and `api`. Store both on the connection. `api` is the regional API base URI, and it must still pass the API-host allowlist before it is stored or called.
3. With that tenant and region, POST `AppConnectionRequest` on the client-credentials path (PC2), then 302 to the allowlisted portal URL with `Referrer-Policy: no-referrer` (PC3).

Do not add a form field for tenant id. Do not accept tenant id on the mint body.

If the QA app registration cannot complete App Connection with client credentials, or cannot complete this IdP flow without a second client, stop and bounce to LeBron (B3). Do not substitute paste-only onboarding. Do not ship a connect path that needs the interactive access token every time.

## Fit in the current codebase

- Operator EHR UI today is `requireOperator` on `/api/orgs/:slug/ehr-connection` and the practice org page (`apps/web/src/routes/admin/orgs/[slug]/ehr.tsx`, `buildOrgDetailNav`). NOAH gets a **sibling** section, not new fields on that panel.
- Session middleware is installed only for `/auth` and `/api` (`apps/api/src/app.ts`). Guest is `/guest` plus `quiver.guest.sid`. The approval landing is a third public surface. It is not a guest product and must not reuse the guest cookie or router (`docs/guest-workflow-platform.md`, ADR-0003).
- Feature grants are rows in `org_feature_grant`. A missing row is off (`FeatureAccessResolver`). Do not backfill enabled rows. `platform_admin` is not "all future keys on."
- Operator shell skips non-`platformStandalone` features in the global sidebar (`buildFeatureNavGroups`). This key is **not** `platformStandalone`. Put `navSection: 'organizations'` (operator shell only) so a mistaken customer grant cannot throw on a missing `FEATURE_NAV_LINKS` entry and cannot appear in practice or portfolio nav. The only link is inside `buildOrgDetailNav`, practice orgs only, when `canAccessFeature` is true.
- Field encryption is `EncryptedFieldService` with context `{ env, purpose, subject }` and `subject` = the row slug (ADR-0005). New purposes are added to the `FieldPurpose` union. Ciphertext never leaves the API. Decrypt failure is loud (R0.4), never a blank snapshot and never a Secrets Manager fallback.
- Platform secrets use `SecretsLoader` (`quiver/${env}/...`). Boot secrets are not the pattern for per-tenant material.
- Next migration timestamp at plan time is `1745645100101` (current head is `1745645100100`). Re-read `apps/api/src/migrations/` immediately before adding a file. `synchronize` stays false. Every new table has a `down` (R9.10).
- Layering: controller parses and maps; `applyNoahEsTransition` owns `operator_status` and `token_state` and is callable without Express (R3.2, R3.4, Bob B1). HIMSA HTTP goes through `NoahEsOidcClient` and `NoahEsApiClient` only (Bob B2). Repositories take `orgId` as a required argument (R3.3). Zod schemas live in `packages/types` (R4.1). Config is read only through `apps/api/src/config/env.ts` (R6.1, R6.2). Client secret is not config. Structured logger only; no `console.*` (R7.1, R7.2).

Practice binding uses the existing practice type codes (`aud_practice`, `ent_practice`) as a **data invariant** on the row, the same way locations refuse a non-practice owner. It is not a new authz guard and it does not call `requireOrgType`. Authz is `requireOperator` plus the feature kill switch.

`X-Org-Context` is not read. The practice is the `:slug` on the operator route, loaded by slug, and the connection's `org_id` is that practice's id.

## Data model

Two tables. Slugs from `generateSlug()` in `@quiver/types`. Numeric ids stay internal.

### `noah_es_connection`

One row per practice. Unique on `org_id` (v1 does not create a second row; MySQL has no partial unique index, so uniqueness is the column, not "where not deleted").

| Column | Notes |
| --- | --- |
| `id`, `slug` | Slug is the client handle if a handle is needed. Operator routes address the practice slug. |
| `org_id` | FK to `org`, unique, RESTRICT. The practice. |
| `tenant_id` | Nullable until IdP. Connection-layer identifier. Not on the public DTO. |
| `api_base_url` | Nullable until IdP. The `api` claim, stored verbatim after it passes the API-host allowlist. |
| `app_connection_id` | Nullable until HIMSA returns one. |
| `grant_snapshot_ciphertext` | Nullable. `EncryptedFieldService` purpose `noah_es_connection.grant_snapshot`, subject = connection slug. Replaced in place on refresh. |
| `grant_snapshot_fetched_at` | Nullable timestamp. |
| `operator_status` | Closed enum below. Denormalized for the org page. Written only by `applyNoahEsTransition` (Bob B1). |
| `created_at`, `updated_at`, `deactivated_at` | Soft-delete. Inc-001 has no operator delete button. |

No bearer token, no user refresh token, no webhook secret, no patient id column.

### `noah_es_authorization_request`

Many rows over the life of a connection. At most one non-terminal row. Enforced by `SELECT … FOR UPDATE` on the connection, then supersede, then insert, in one transaction.

| Column | Notes |
| --- | --- |
| `id`, `slug` | Request slug is the audit resource handle. |
| `connection_id`, `org_id` | Both set. Server rejects a mismatch with the token row. |
| `source` | `quiver_operator` or `care_signup`. This increment inserts only `quiver_operator`. |
| `token_state` | `issued`, `opened`, `pending_himsa`, `connected_full`, `connected_partial`, `denied`, `expired`, `revoked`, `superseded`. Written only by `applyNoahEsTransition` (Bob B1). |
| `token_hash` | Binary HMAC. Nullable after the token is dead, so the raw value cannot be replayed. |
| `token_expires_at` | Mint time + 7 days. |
| `continue_nonce_hash`, `continue_nonce_expires_at` | Rotated on each successful landing GET. Nullable. |
| `oidc_state_hash`, `oidc_state_expires_at` | Set by POST continue. Nullable. |
| `pkce_verifier_ciphertext` | Purpose `noah_es_authorization_request.pkce_verifier`, subject = request slug. Cleared after code exchange. |
| `app_portal_url` | Stored only after an allowlist pass, so a replay can redirect without a second App Connection POST. Re-checked on every redirect. |
| `superseded_at` | Set when a newer link is minted. |
| `opened_at`, `pending_himsa_at`, `completed_at` | |

Source lives on the **request**. The connection does not store a source. The operator DTO includes `source` from the current request so "source on that connection is `quiver_operator`" is visible without a second column.

### Operator-facing status

Closed set, shown in the UI with these labels. `applyNoahEsTransition` is what derives them. The UI renders the value; it does not compute a new one.

| `operator_status` | Label | How it is reached |
| --- | --- | --- |
| `not_started` | Not started | No request yet (no row, or UI empty state before insert). |
| `link_issued` | Link issued | Token live, landing not yet opened (`issued`). |
| `pending_approval` | Pending approval | Portal reached (`pending_himsa`) and grant not back. Also: snapshot is all `PendingApproval`. |
| `connected_full` | Connected — full | Every requested field and data type is `Granted`. |
| `connected_partial` | Connected — partial | At least one `Granted`, and at least one `Denied` or `PendingApproval`. UI lists those. Warning, not an error. |
| `denied` | Denied | Snapshot has no `Granted` and at least one `Denied`. |
| `expired` | Expired | Token died unused (`issued` or `opened` past `token_expires_at`). |
| `revoked` | Revoked | A prior snapshot had a `Granted` item, and a later refresh returns HTTP 404 or a snapshot with nothing `Granted`. |

Do not hide partial. Do not treat transport errors (5xx, timeout) as a status change.

### What the App Connection request contains

Single builder, `buildNoahEsAppConnectionRequestBody()`, with no scope argument:

- `PatientFields`: `FirstName`, `LastName`, `BirthDate` — the fields named in the concept doc (`docs/noah-es-api-integration.md` §5). Do not add email, phone, address, or a patient-id field.
- `DataTypes`: the numeric codes `routeSunoNoahDataType` already routes to `measure` or `device` — `1, 3, 4, 16, 125, 126, 137, 129, 130, 131, 132, 133`. Do not request skip codes `256, 257, 259`.
- `UserAccountAccessLevel`: `Basic`.
- `ControlPatientManagement`: `DoNotRequest` (literal, not a parameter).

Inc-001 does not read patients. These fields are the approval request only. CDR match keys (`noah_patient_guid`, given/family/DOB) are why the concept names name and birth date. If a HIMSA patient-identifier field is required for a later increment and the concept does not name it, bounce before adding it.

## API and UI shape

### Operator (session, flag on)

Mounted on the existing orgs router, next to EHR, not under it:

- `GET /api/orgs/:orgSlug/noah-es-connection` — status DTO. `requirePhiAccess()`. Audit `noah_es.connection.view`.
- `POST /api/orgs/:orgSlug/noah-es-connection/approval-links` — mint. Returns `{ url, expiresAt }` once. Does not return tenant id or the grant snapshot.
- `POST /api/orgs/:orgSlug/noah-es-connection/grant-refresh` — server calls HIMSA and returns the updated status DTO. `requirePhiAccess()`. Audit `noah_es.grant.refresh` with outcome only.

Guards, in order, when the flag is **on**: `requireOperator()`, then practice-org check (422 problem if the slug is not a practice), then `requirePhiAccess()` on the two PHI routes. When the flag is **off**: 404 for every method on these paths, including anonymous and non-operators, with a generic not-found problem that does not say "feature" or "noah".

DTO (`NoahEsConnectionResponse` in `@quiver/types`): practice slug, operator status, source, link issued-at / expires-at (no token), tenant id, API base, app connection id, and a grant summary (`granted` / `denied` / `pending` field and data-type names). No ciphertext. No clinical payload. `canAccessPhi === false` never reaches this DTO (`requirePhiAccess`).

Mint is refused (409) when `operator_status` is `connected_full`, `connected_partial`, `denied`, or `revoked`. That is the widen-scope path, and this increment does not build it. Mint is allowed from `not_started`, `link_issued`, `pending_approval`, and `expired`, and it supersedes the live token.

### Public (no session)

New router in `createApp`, mounted at `/noah-es`, **before** any session middleware and without passport:

- `GET /noah-es/approve/:token` — calls `lookupApprovalToken`, then may rotate the continue nonce only (Bob B4, B5). Does not change `token_state`, `operator_status`, or `opened_at`. Does not call `NoahEsOidcClient` or `NoahEsApiClient`. Response is either the minimized confirm payload or the uniform 404.
- `POST /noah-es/approve/:token/continue` — body `{ nonce }`. On success, 302 to the allowlisted IdP authorize URL (PKCE + state). Form POST from the page so the browser follows the 302. Fetch-from-JS is not required.
- `GET /noah-es/oidc/callback` — `code` and `state` only. Exchange, persist claims, App Connection POST or idempotent replay, 302 to the stored portal URL.

Rate-limit middleware on the three routes. A small logger wrapper redacts the path segment and drops `code` / `state` query values before the request is logged.

PC3: set `Referrer-Policy: no-referrer` on the landing response, on the continue 302, and on the callback response (including the 302 to the portal). The portal request must not receive the callback `code` in `Referer`. Do not set the header only on the landing.

`opened_at` and `token_state = opened` are set on the first successful continue POST, via `applyNoahEsTransition`, not on GET (Bob B4). That is still before any HIMSA call.

### Web

- Public route `/noah-es/approve/:token` in `App.tsx` **outside** `ProtectedRoute`. The document includes `<meta name="referrer" content="no-referrer">` (PC3). Minimal page: branding, practice name, Continue button as a cross-origin form to the API, or the generic failure / already-complete copy. Loading and error are the same generic failure after the API returns 404 (do not flash a distinct "couldn't reach the server" that only happens for some token states — a network error may say the page could not be loaded, without hinting that the token was well-formed). The page does not navigate to the HIMSA portal itself; the API callback 302 does, and that response carries the same referrer policy.
- Operator route `/admin/orgs/:slug/noah-es` beside EHR, `PracticeOnlyGuard`, rendered only when the feature is granted. Otherwise the nav item is absent and the route renders the same not-found state as an unknown org section (no mint form).
- Panel states: loading skeleton, empty (not started + mint), link issued (copy button; URL held in component state from the mint response only), pending, connected full, connected partial (warning plus the denied / pending list), denied, expired (mint again), revoked, and error on refresh failure.
- Copy uses the in-memory URL. Reloading the page loses it. The UI says the link is shown once and that Quiver does not send it.
- Hooks call `packages/api-client` methods. Status query key is `['noahEsConnection', orgSlug]` (Bob B6). Mint and grant-refresh invalidate that key. This page does not set `X-Org-Context`. Org switch and logout already call `resetAllQueries`; do not add a NOAH-specific reset.

Public page JavaScript must not put the token into an error reporter payload. Read it from the route param only to call the API path.

## Secrets seam (no values)

Two Secrets Manager secret **names**, loaded lazily on the first live call via the existing `SecretsLoader` (region from `getAwsRegion()`, us-east-2 / us-west-2). Missing secret or malformed JSON fails the call. It does not fall back to env plaintext, a fixture, or `platform_setting`.

| Secret id | Contents | Used for |
| --- | --- | --- |
| `quiver/${env}/himsa-noah-es-client` | JSON `clientId`, `clientSecret` | OIDC client and the service token for `AppConnectionRequest` / `GetCurrentDataAccess` |
| `quiver/${env}/noah-es-approval-token-pepper` | String, ≥ 32 bytes | HMAC pepper for approval tokens, continue nonces, and OIDC state |

Do not commit values. Do not paste Mark's QA credentials into docs, tests, or chat. Tests inject a fake pepper and a fake client through the service constructor. Production `NoahEsOidcClient` and `NoahEsApiClient` take that loader. They do not read `process.env` for the client secret (Bob B3).

Per-tenant material (grant snapshot, PKCE verifier) is encrypted DB ciphertext. No Secrets Manager ARN column. Webhook `eventNotificationSecret` is a later increment; do not add the column now.

IAM for the API task role needs `secretsmanager:GetSecretValue` on those two secret ARNs only, not `Resource: *`. That policy change is the wiring seam's infra note. Do not apply it to prod as part of unflagging. QA / test account only when the first live call is wired.

OIDC and API endpoints are non-secret config in `env.ts` (R6), named and validated, defaulting **empty**:

- `HIMSA_NOAH_ES_OIDC_ISSUER` (expected `id_token` `iss`; empty fails closed — PC1)
- `HIMSA_NOAH_ES_OIDC_JWKS_URL` (JWKS URL, or OIDC discovery URL; empty fails closed — PC1)
- `HIMSA_NOAH_ES_OIDC_AUTHORIZE_URL`
- `HIMSA_NOAH_ES_OIDC_TOKEN_URL`
- `HIMSA_NOAH_ES_REDIRECT_URI` (must equal `${apiPublicBase}/noah-es/oidc/callback`)
- `HIMSA_NOAH_ES_PORTAL_HOST_ALLOWLIST` (comma-separated hosts)
- `HIMSA_NOAH_ES_IDP_HOST_ALLOWLIST`
- `HIMSA_NOAH_ES_API_HOST_ALLOWLIST` (the `api` claim host must be on this list before it is stored or called)

Empty allowlist means every redirect fails closed. Do not seed production hosts. Do not seed `portal.eu.noah-es.com` from the concept example until Mark confirms it is a QA host — the concept's portal example has no `qa` label.

Client-credentials token for the service calls is minted in memory, cached only for its stated lifetime in the process, and never written to the database.

## Decision ledger

Silent in the brief. These are engineering defaults, not new product. Reject any of them in review rather than inventing a parallel flow.

| # | Decision | Why this and not a bounce |
| --- | --- | --- |
| D1 | Token TTL is 7 days. Continue nonce and OIDC state TTL are 15 minutes. | The brief says to pick a boring expiry and gives 7 days as the example. Nonce TTL is only long enough to finish login. |
| D2 | Pepper and HIMSA client are two Secrets Manager secrets. | Rotating the HIMSA client must not invalidate live approval links, and the pepper must not sit in the client JSON. |
| D3 | Public router prefix is `/noah-es` on the API host, and the SPA path is `/noah-es/approve/:token`. | Keeps the token out of `/api` (session) and `/guest` (guest cookie). |
| D4 | Landing GET may rotate the continue nonce only. It does not set `opened_at`, `token_state`, or `operator_status`. POST continue enters `opened` through `applyNoahEsTransition`. | C9 and Bob B4. Nonce rotation is the one allowed GET write. |
| D5 | Grant refresh is a button on the operator page. No scheduler. | Webhooks and workers are out of scope. Pending stays pending until an operator refreshes. |
| D6 | Re-mint is allowed only from not-started, link-issued, pending, and expired. Connected, denied, and revoked return 409. | "Issue a new one; the previous unused one dies" covers live tokens. Widen-scope UX is explicitly not built. Old request rows stay (soft superseded). Bob Q1 (whether a later unlock is a new request row) stays bounced. |
| D7 | `404` on refresh after a snapshot that had `Granted` becomes `revoked`. A first `404` while still `pending_himsa` stays pending. | The brief says 404 is not connected, and revoked is "detect on refresh." It does not name a HIMSA revoke code. A 5xx does not change status. |
| D8 | All `Granted` → full. Any `Granted` plus anything else → partial. No `Granted` and any `Denied` → denied. All `PendingApproval` → pending. | Matches "partial is success with a warning" and "do not hide partial." |
| D9 | Feature enablement for **public** routes is "Platform org has an enabled `org_feature_grant` for `integrations.noah_es` and role `platform_admin`." Operator routes use that same predicate for the 404 kill switch, then `requireOperator()`. | The NOAH admin has no Quiver principal, so the public flag cannot be the caller's grant. Customer orgs are not granted the key. |
| D10 | Status and grant-refresh use `requirePhiAccess()`. Mint does not return PHI fields. | Connection identifiers and the grant summary are the PHI. The copied URL is not. |
| D11 | `ControlPatientManagement` and the field list are constants in one builder. | A parameter would let a caller widen scope inside this increment. |
| D12 | DataTypes are the codes already ingested by `routeSunoNoahDataType` (measure or device), not the concept's "journals" example. | The brief says request the clinical actions we already ingest, and the map skips 256 / 257 / 259. |
| D13 | PatientFields are only `FirstName`, `LastName`, `BirthDate`. | Those are the names in the concept. Adding a GUID field would be inventing a HIMSA enum. |
| D14 | `UserAccountAccessLevel` is `Basic`. | The brief's default unless HIMSA docs say the connection cannot exist without more. |
| D15 | Rate limits: public 30 requests / IP / 15 min and 10 / token-hash / 15 min; mint 10 / operator / hour / practice. Over-limit is the same public 404 (not 429) on public routes, so the limiter is not an oracle. Operator mint over-limit is 429. | C10 requires ceilings. Numbers are boring and reviewable. |
| D16 | HMAC-SHA-256 with the pepper is the token hash. Compare with `crypto.timingSafeEqual` on the digest. | C2 allows a keyed hash. The pepper is the key. |
| D17 | HIMSA `client_id` may appear on the IdP authorize URL after POST continue. It must not appear in the landing HTML or the landing JSON. | OIDC puts `client_id` on the authorize request. C6 constrains the Quiver page. |
| D18 | Client credentials are the standing path for `AppConnectionRequest` and for `GetCurrentDataAccess`. The interactive access token may be tried at most once, in the same callback request, only after client credentials are rejected for that `AppConnectionRequest`. Discard it before the response is sent. Never store it. If that attempt runs, audit `noah_es.app_connection.interactive_token_used` (request id, practice id, outcome only). Grant refresh is client credentials only. If QA cannot complete App Connection with client credentials, stop and bounce B3. Do not ship Inc-001 dependent on the interactive token for every connect. | Blackhat PC2. A one-shot fallback is not a second product path, and it is not the path this increment ships on. |
| D19 | No new ADR unless B3 forces a second client registration. Identity architecture gets a short paragraph that this landing is not the guest plane. | The security shape is already the Blackhat pass. A second client would be an integration decision worth an ADR at that time, not now. |

## Open questions (bounced — do not answer in code)

| # | Question | Owner |
| --- | --- | --- |
| B1 | Which practice is first? | Mark |
| B2 | Does an operator who is also the NOAH admin get a convenience "open portal" control? The link must work for someone who is not us. A convenience control is optional and not in this plan. | Mark, if wanted later |
| B3 | One HIMSA app registration for interactive + service, or two? If QA cannot complete App Connection with client credentials, stop. Do not ship Inc-001 dependent on the interactive access token for every connect. | LeBron / HIMSA |
| B4 | Exact QA authorize, token, portal, and API hosts to put on the allowlists. Concept examples are not confirmed, and the portal example may not be QA. Until confirmed, allowlists stay empty and redirects fail closed. | Mark |
| B5 | Is the redirect URI `https://<api-host>/noah-es/oidc/callback` already registered on the QA app? | Mark |
| B6 | If HIMSA rejects `DoNotRequest` or `Basic` and requires a wider request, stop. Do not quietly send write control. | LeBron |
| B7 | If a real `GetCurrentDataAccess` payload exceeds `EncryptedFieldService` `MAX_PLAINTEXT_BYTES` (3072), stop. Do not truncate, do not store plaintext, do not invent envelope encryption. | LeBron |
| B8 | HIMSA patient-identifier `PatientFields` name, if Inc-002 matching needs a field other than name and birth date. | LeBron |
| B9 | A HIMSA-specific revoke code, if 404-after-grant is the wrong signal. | LeBron, only if QA shows a different signal |
| Bob Q1 | Mint 409 while connected, denied, or revoked stays (D6). Whether a later widen-scope unlock is a new request row is not decided. | LeBron |
| Bob Q2 | Dual-client one-shot under one ModuleId is not decided (product B3). PC2's one attempt must not become a stored preference. | LeBron / HIMSA |

## Slices (each verifiable on its own)

Implement in this order. Until slice E, tests inject a fake `NoahEsApiClient`. That fake stays in the test. Production code does not grow a paste-only or `process.env` HIMSA branch while the real port is unfinished.

### Slice A — model and migrations

Tables and entities above. Register in `entities/index.ts` and `db/data-source.ts`. Add the two `FieldPurpose` values. No routes.

**Verify:** migration up/down against a scratch database. A unit test inserts a connection and a request for a practice and rejects a second connection for the same `org_id`. A test that `care_signup` is a legal column value and that no service method writes it. No `_sandbox` or `_localdata`.

### Slice B — flag and authz

Add `integrations.noah_es` to `FEATURE_KEYS`, `FEATURES`, and a new feature set `integrations` (label "Integrations"). Description states it is the operator NOAH ES connection and defaults off. `navSection: 'organizations'`. Not `platformStandalone`. Not in `PHI_FEATURE_KEYS` (PHI is enforced with `requirePhiAccess` on the specific routes, so a missing PHI grant cannot be "fixed" by hiding the whole key while a handler still returns tenant ids).

No migration that inserts `enabled = true`. Feature Access admin can turn the Platform `platform_admin` cell on later. That is how test is unflagged. Do not do it in the migration, and do not do it for prod.

`isNoahEsEnabled(dataSource)` reads the Platform org grant (D9). Operator router uses it as a 404 gate in front of `requireOperator`.

**Verify:** with no grant row, `GET /api/orgs/:slug/noah-es-connection` is 404 for an operator and for an anonymous client. With the Platform grant on, a non-operator receives the existing operator denial, and an operator reaches the handler. `buildOrgDetailNav` omits "NOAH ES" when the feature is absent and includes it for a practice when present. A network org does not show the item. Customer shell nav does not contain a NOAH link.

### Slice C — mint API

Service `mintNoahEsApprovalLink` changes status only by calling `applyNoahEsTransition` (Bob B1). Hash, expiry, supersede, audit `noah_es.link.mint` with request id, practice id, outcome. URL shape: `${spaBase}/noah-es/approve/${token}`.

**Verify:** decoded token is 32 bytes. Database column equals HMAC(pepper, token) and does not contain the token. Second GET does not return a URL. Minting again makes the first token hash unusable. Mint on a connected row returns 409. Audit details have no token, URL, or tenant id. A source check fails if `operator_status` or `token_state` is assigned outside the transition module.

### Slice D — public landing, continue, OIDC

Router, SPA page, nonce, PKCE, state. Public redeem and continue call `lookupApprovalToken` (Bob B5). `id_token` verification lives on `NoahEsOidcClient` (PC1, Bob B2): JWKS signature, `iss`, `aud` (platform client id), and `exp` with a small skew. `tenantid` and `api` are read only from a payload that function has accepted. Synthetic claims in tests are fine. A real tenant is not. Empty `HIMSA_NOAH_ES_OIDC_ISSUER` or `HIMSA_NOAH_ES_OIDC_JWKS_URL` fails closed. Unit tests inject a fake OIDC port and a fake secret (Bob B3). They do not call `GetSecretValue`.

**Verify:** landing GET mock call count on both HIMSA ports is 0, and `token_state`, `operator_status`, and `opened_at` are unchanged while the continue nonce may rotate (Bob B4). POST without nonce, with a stale nonce, or with a nonce for a different request is the uniform 404 and does not redirect. Those failures, plus invalid, expired, consumed, wrong-binding, and flag-off, all return from `lookupApprovalToken` (Bob B5). Successful continue redirects only to the configured authorize host. Callback with a bad state does not exchange a code. After a successful verified fixture callback, the connection row has `tenant_id` and `api_base_url`. A forged signature, a wrong `aud`, and an expired `exp` each leave those columns unset and do not call `AppConnectionRequest`. Decoding the payload without verification must not be the function under test. Response `Set-Cookie` is absent. Landing GET, continue 302, and callback 302 include `Referrer-Policy: no-referrer`. The SPA document includes the matching referrer meta. Handler tests pass `req.user` / a principal and still bind the practice from the token, not from the session. Public JSON does not include tenant id, grant snapshot, client id, or operator identity.

### Slice E — App Connection and allowlisted redirect

`NoahEsApiClient` is called from the callback after verified claims are stored. The service passes the base URL only after the allowlist check (Bob B2). Standing call is client credentials (PC2). If that POST is rejected, one named branch may retry once in the same request with the interactive access token, then discard it. That branch must not write a stored preference (Bob Q2 stays bounced; the test only locks "not stored"). Audit `noah_es.app_connection.interactive_token_used` only when the retry runs, with no token material in `details`. Status changes go through `applyNoahEsTransition`. If `app_connection_id` is already set, skip POST and 302 to the stored portal URL after a fresh allowlist check. The 302 includes `Referrer-Policy: no-referrer`.

Do not structure the client so a successful connect requires the interactive token. If QA shows client credentials cannot complete App Connection, stop and bounce product B3. Unit tests inject a fake `NoahEsApiClient` and a fake secret (Bob B3).

**Verify:** captured outbound body on the port has `ControlPatientManagement: "DoNotRequest"` and the locked field list. Call counts are on the port, not a global fetch spy. When client credentials succeed, the interactive token is not sent. When client credentials fail, the interactive token is sent at most once and is absent from the database, logs, audit details, and any preference column. A portal URL on an unlisted host, an http URL, or a URL with userinfo produces no redirect to that host and does not persist it. A continue body that includes `portalUrl` or `tenantId` does not influence the redirect. Two callbacks for the same request produce one POST. The portal 302 carries `Referrer-Policy: no-referrer`.

### Slice F — grant refresh and operator UI

`refreshNoahEsGrant` calls `NoahEsApiClient.getCurrentDataAccess` with a client-credentials token only (PC2 — no interactive fallback on this route). `applyNoahEsTransition` maps the snapshot to `operator_status` (D7, D8). Encrypt the raw JSON and replace the blob. Operator panel and api-client methods. Copy-once UX. Query key `['noahEsConnection', orgSlug]` (Bob B6).

**Verify:** port call count, not a global fetch spy. UI test (or hook test) shows partial as a warning and lists a denied field from a fixture DTO. 404 from HIMSA on a pending connection stays pending. 404 after a granted snapshot becomes revoked. 5xx leaves the previous status and surfaces an error. Flag off: the nav item is absent. api-client method is what the hook imports (a test that fails if the hook calls `fetch` directly). Loading, empty, and error render. Public landing component fixture does not render a grant fixture even if one is passed. `resetAllQueries` clears `['noahEsConnection', orgSlug]`. The hook file does not define `resetNoahQueries`.

### Slice G — Secrets Manager seam

`NoahEsPlatformSecret` loader around `SecretsLoader`. This is a dependency of production `NoahEsOidcClient` and `NoahEsApiClient` construction, not a follow-up (Bob B3). The interface may exist earlier; this slice is the real `GetSecretValue` wiring. Document the secret **names** in `docs/secrets-and-encryption.md` (no values). IAM note in that doc: API task role, `GetSecretValue` on the two ARNs, test account when Mark is ready. Do not create the AWS secret in this implementation unless the environment task explicitly includes it; the live path fails closed without it.

**Verify:** loader unit test with a mocked `GetSecretValue`. Production adapter construction does not read `process.env` for the client secret. A test fails if a live HIMSA call path has a `process.env` client-secret branch. A test fails if the client secret string appears in a response DTO.

### Slice H — required tests and docs

Minimum tests (these are the Blackhat bar, in addition to the slice checks above):

| Test | Fails if |
| --- | --- |
| C4 re-issue | The previous token still opens or still triggers a second `AppConnectionRequest`. |
| C4 terminal replay | A denied or connected token still redirects to HIMSA. |
| C5 uniform body | Invalid, expired, superseded, wrong-length, and flag-off responses differ in status or body, or any of them skip `lookupApprovalToken` (Bob B5). |
| C8 allowlist | A non-allowlisted `AppPortalUrl` is followed. |
| DoNotRequest | The outbound body can be built or sent without that exact value. |
| PC1 unverified `id_token` | A forged signature, wrong `aud`, or expired `exp` persists `tenantid` or `api`, or the claims are read before verification. |
| PC3 Referrer-Policy | Landing GET, continue 302, or the callback 302 to the portal omits `Referrer-Policy: no-referrer`, or the SPA document omits the matching meta. |
| Flag off | Operator route is not 404, or the org-detail nav still shows the item, or the public route returns the confirm payload. |
| Denial | Non-operator with the flag on is denied. `canAccessPhi === false` does not receive tenant id or the grant summary. Non-practice slug is rejected. |
| Bob B1 status writer | `operator_status` or `token_state` is assigned outside `applyNoahEsTransition`, or the DTO can show `connected_full` without that function. |
| Bob B4 landing GET | A successful GET changes `token_state`, `operator_status`, or `opened_at`, or a HIMSA port call count is not 0. |
| Bob B6 query reset | `resetAllQueries` leaves `['noahEsConnection', orgSlug]` in place, or a NOAH-specific reset helper exists. |

Docs:

- New `docs/noah-es-connection-operations.md` (operator runbook: who mints, copy the link, Quiver does not email, status meanings, partial vs denied vs 404, QA only, flag default off). Add it to `OPERATOR_DOCS_MANIFEST` under Integrations. No links to `AGENTS.md`, `planning/`, or `.cursor/`.
- `docs/features-roles-and-shells.md`: the key, default off, operator org page only.
- `docs/identity-and-auth-architecture.md`: short paragraph — `/noah-es` is a token-bound public router, not staff session and not guest.
- `docs/secrets-and-encryption.md`: the two secret names and the two ciphertext purposes.
- `docs/noah-es-api-integration.md`: tenant discovery is locked (interactive IdP); phase 1 onboarding points at this increment; open question 2 is closed. This file is not in the operator-docs manifest; do not add the concept doc to the manifest.

Run `pnpm updocs` after the manifest pages change.

PHI audit on mint, on public open (continue) and complete (callback outcome), on connection view, and on grant refresh. If the one-shot interactive access-token retry runs, also audit `noah_es.app_connection.interactive_token_used`. `actorUserId` null on public events. `actorOrgId` is the practice. Details: request slug, outcome. No token, no tenant id, no snapshot, no patient fields.

## Done bar (implementation, not this plan commit)

This plan commit is done when the file is on the branch and the draft PR is open. The increment is done only when all of the following are true:

1. Opaque slugs in `@quiver/types`. The approval secret is a path token, not a numeric id.
2. Operator routes guarded as in slice B. Public routes token-bound, flag-off uniform 404.
3. `packages/api-client` methods imported by the operator panel.
4. Operator UI with loading, empty, and error. Public page minimized.
5. Operator doc updated and `pnpm updocs` run.
6. PHI audits as above. No PHI in `details`.
7. The slice H tests exist and fail if the guard, the allowlist, the builder, the nav gate, `id_token` verification (PC1), or `Referrer-Policy: no-referrer` on the public redirects (PC3) is removed. Client credentials remain the standing App Connection path (PC2). `applyNoahEsTransition`, `lookupApprovalToken`, the two HIMSA ports, and `resetAllQueries` on `['noahEsConnection', orgSlug]` are in place (Bob B1, B2, B4, B5, B6). Live HIMSA calls load the client secret only through `SecretsLoader` (Bob B3).

## Implementation order reminder

A → B → C can merge as an operator-only mint that returns a URL the public page does not honor yet. Do not enable the Platform grant until D, E, and G are in the same release train. D and E unit tests use fake ports and fake secrets. A production process that calls HIMSA without the SecretsLoader seam is not a finished D or E. A live link that 404s is acceptable. A live link that skips the IdP is not. Do not unflag prod. Do not put secrets in a follow-up commit. Hold the builder until Bob re-acks this plan tip and Blackhat has the PC1–PC3 fold (already on this branch).
