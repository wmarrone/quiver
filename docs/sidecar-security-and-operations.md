# Arrow Care Bolt — Security, Release & Clinic Operations

> **Current rollout support notice (Gate 4):** In this release, **the Suno user isn't checked yet** in live Suno. Bolt's mismatch guard is built and tested, but Suno's in-memory staff reader (`apps/sidecar/src/main.ts`) remains stubbed until a separate Blackhat-reviewed change lands. Until then, Bolt shows **`Not you? Sign out of Quiver.`** directly under the signed-in Quiver viewer name whenever the Suno user is not observed. Release notes must carry this same plain statement.

This document is repo-only engineering, security, IT rollout, and clinic support documentation for **Arrow Care Bolt** (`apps/sidecar`). It is intentionally **not** part of the in-product `/admin/docs` manifest.

---

## 1. Security Model & Hard Invariants

1. **Observe-only EHR boundary:** Bolt never clicks, focuses, fills, submits, dispatches events into Suno, reads `.value` anywhere in `apps/sidecar/src/`, or monkey-patches `window.history`. Allowed host-page writes are strictly:
   - `#quiver-sidecar-host` (open shadow DOM container for the docked panel)
   - `#quiver-sidecar-reserve` stylesheet plus `html[data-quiver-sidecar-dock]` and `--quiver-sidecar-dock`
   - `localStorage['quiver-sidecar-dock']` with exact 3-key non-PHI JSON `{ edge, size, minimized }`
2. **GET-only 4-route worker allowlist:** Content (`content.js`) and MAIN (`main.js`) scripts contain zero network constructors (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`). The service worker (`worker.js`) issues strictly `GET` requests with `credentials: 'include'` and a shared 15-second `AbortController` timeout to four fixed Quiver API routes:
   - `GET <apiOrigin>/auth/session`
   - `GET <apiOrigin>/api/suno/sidecar/clinic?ehrClinicId=<id>` (also returns per-org `lastSyncAt` / `lastSyncStatus` from `OrgEhrConnection`; note that rare operator-triggered per-patient clinical-measures syncs in `CdrHarvestService.ts` also stamp `lastSyncAt`/`lastSyncStatus`)
   - `GET <apiOrigin>/api/cdr/patients?ehrId=<id>&client=sidecar` (`X-Org-Context: <orgSlug>`; logs `details.client = 'sidecar'` on `cdr_patient.list` audit records without echoing arbitrary query values)
   - `GET <apiOrigin>/api/cdr/patients/<patientSlug>/launch-lookup?client=sidecar[&appointmentId=<digits>]` (`X-Org-Context: <matchedOrgSlug>`; runs only on a single-patient match after `isValidLaunchSlug` validation; logs `cdr_visit.lookup` fail-closed on `cdr_patient` with conditional `client: 'sidecar'`)
   - **In-context launch URLs:** Built strictly on `ARROW_WEB_ORIGIN` (derived at build/runtime from `ARROW_SIGN_IN_URL`) with opaque slugs only (`/clinical-review/<patientSlug>/visits/<visitSlug>?practice=<orgSlug>` or `/clinical-review/<patientSlug>?practice=<orgSlug>`). Links render as native `<a target="_blank" rel="noopener noreferrer">` anchors with an `isTrusted` + 1.5 s click dedup guard and an `"Opens as <viewerName>"` identity cue; Bolt never uses `chrome.tabs`, `chrome.windows`, `chrome.scripting`, or host-page navigation APIs. Deploy API and web before Bolt when shipping new sidecar routes or launch targets.
3. **Strict per-channel origin and path isolation:**
   - `dev` and `test` builds **never** contain or run on live Suno (`https://app.suno.tech`) or production Quiver (`arrowaud.io`).
   - `prod` builds own `https://app.suno.tech` directly in `apps/sidecar/src/targets.ts` and **never** contain test, QA, staging, fixture, loopback, or `http://` origins.
   - When `test` (or `dev`) uses the path-scoped fixture fallback (`/bolt/fixture/`), **`host_permissions` omits the fixture host completely** — containing only the Quiver API origin (`https://api.arwaud.com/*` on `test`) — because Chrome ignores path prefixes in `host_permissions` and the worker never fetches the fixture host. Never describe `host_permissions` as a path limit. Path isolation to `/bolt/fixture/` is enforced across `content_scripts[].matches`, `src/classify.ts` (`classifyOrigin`, `parseAppUrl`), and `src/workerHandler.ts` (`isTrustedRefreshSender`).
   - `scripts/verify-bundle.mjs` runs in PR CI and before signing on every deploy to enforce these bounds fail-closed.
4. **Trusted worker sender validation:** `worker.js` rejects and ignores every runtime message unless `sender.id === chrome.runtime.id`, `sender.frameId === 0`, `sender.tab.id` is numeric, and both `sender.url` and `sender.tab.url` (when present) pass `classifyOrigin` for that build's single `SUNO_APP_ORIGIN` and `SUNO_PATH_PREFIX`.
5. **No API CORS or cookie widening:** `quiver.sid` (`httpOnly`, `Secure`, `SameSite=Lax`) and `apps/api/src/app.ts` / `apps/api/src/config/env.ts` CORS allowlists are unchanged. If a packaged browser check ever surfaces an unexpected `401` or CORS failure, **stop the rollout and escalate to Blackhat** — never widen CORS or relax cookie flags silently.
6. **Zero PHI persistence or leakage:**
   - Patient display name and US short date of birth (`MM/DD/YYYY`, date only, timezone-invariant) exist only in volatile memory and the shadow DOM while the matched patient page is active.
   - All patient display state clears immediately on navigation away, patient switch, Suno sign-out, Quiver sign-out, Quiver viewer change, identity mismatch, impersonation, 15-second timeout, and `pagehide`.
   - When Suno is signed out, Bolt sends zero worker messages.
   - Out-of-order and post-timeout worker responses are dropped by monotonic `requestId` checks in `src/lookupCoordinator.ts`.
   - The collapsed-by-default **Diagnostics** disclosure displays only two non-PHI fields: **Route** (template such as `/patients/:patientId`, never raw IDs) and **Clinic link** (fixed state enum). Zero patient IDs, appointment IDs, names, DOBs, emails, `ehrId` values, or raw storage payloads appear in diagnostics, storage, or logs. Zero `console.*` calls exist in bundled output.
7. **Fail-closed impersonation & shared-PC identity mismatch guards:**
   - Immediately after `GET /auth/session` succeeds and **before** `/api/suno/sidecar/clinic` or `/api/cdr/patients`:
     - If `session.impersonation !== null`, the worker returns `{ kind: 'impersonating' }` with zero downstream GETs, and the panel hides the impersonated user's name in the header.
     - If a Suno staff email is observed and does not exactly match `session.principal.email` (trimmed, lowercased), the worker returns `{ kind: 'identity_mismatch', viewer }` with zero downstream GETs.
   - Suno-page identity can only ever **block** a lookup, never authorize one.

---

## 2. Build Targets, Versioning & Hosting

| Channel | Workflow            | Trigger                                       | Version rule (`manifest.version`)                                                                                             | Published URLs                                                |
| ------- | ------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `dev`   | Local / `ci-pr.yml` | Local dev / PR check                          | Fixed `0.0.0.1` (`version_name: dev`)                                                                                         | Unpacked `apps/sidecar/dist` only                             |
| `test`  | `deploy-test.yml`   | Push to `master`                              | Deterministic `0.0.<hi>.<lo>` from full-history `git rev-list --count HEAD` (`hi = floor(count/65536)`, `lo = count % 65536`) | `https://app.arwaud.com/bolt/updates.xml` & `bolt-<ver>.crx`  |
| `prod`  | `release-prod.yml`  | Mark's `vYYYY.MM.DD.N` calver tag on `master` | Calver stripped of leading zeros (`v2026.04.09.1` → `2026.4.9.1`, `version_name: v2026.04.09.1`)                              | `https://app.arrowaud.io/bolt/updates.xml` & `bolt-<ver>.crx` |

### Hosting & Cache Contract

- Bolt artifacts live under the `bolt/` prefix of the existing per-environment web S3 bucket and CloudFront distribution (`app.arwaud.com` for test; `app.arrowaud.io` for prod).
- Every SPA deploy (`deploy-test.yml`, `release-prod.yml`) enforces:
  1. `test ! -e apps/web/dist/bolt` (so the web SPA never collides with the `/bolt/` namespace).
  2. `aws s3 sync apps/web/dist/ ... --delete --exclude "bolt/*"` (so SPA deploys never delete prior `.crx` files or `updates.xml`).
- Bolt publishes **after** the SPA sync in the same job in strict order:
  1. Build target channel and run `scripts/verify-bundle.mjs` **before** fetching any signing key.
  2. Fetch the channel signing key from AWS Secrets Manager into `$RUNNER_TEMP` (`chmod 600`, never logged, deleted in an `if: always()` step).
  3. Run `scripts/package-crx.mjs` (deterministic ZIP + RSA-2048 CRX3 signature + local signature/content verification).
  4. Upload `bolt/bolt-<version>.crx` **first** (`Content-Type: application/x-chrome-extension`, `Cache-Control: public, max-age=31536000, immutable`).
  5. Upload `bolt/updates.xml` **second** (`Content-Type: application/xml`, `Cache-Control: public, max-age=60, s-maxage=300`).
  6. Invalidate `/bolt/updates.xml` on CloudFront and wait for invalidation completion.
  7. Run `scripts/verify-published.mjs` to fetch `updates.xml` and the referenced `.crx` over HTTPS, confirming XML content-type and schema, expected `appid` / `version` / `codebase`, valid `Cr24` CRX3 signature, and exact SHA-256 byte-for-byte match against the uploaded artifact (defeating CloudFront's SPA `403`/`404` → `/index.html` `HTTP 200` fallback).

---

## 3. Signing Key Ownership & Lost/Compromised Key Recovery

### Key Provisioning & Access Controls

- Two independent RSA-2048 private keys (one for `test`, one for `prod`) are stored in AWS Secrets Manager encrypted with `central_cmk_arn`:
  - `quiver/test/sidecar-signing-key`
  - `quiver/prod/sidecar-signing-key`
- Terraform (`infra/modules/secrets/`) creates only the empty secret shells and resource policies; Mark generates keys offline and populates secret values out-of-band (`aws secretsmanager put-secret-value`), then shreds local copies.
- Neither secret is included in `all_secret_arns_for_iam` — ECS API and worker tasks have zero access.
- Each secret carries an `aws_secretsmanager_secret_policy` that allows `secretsmanager:GetSecretValue` and `DescribeSecret` only to that channel's GitHub OIDC deploy role (`github-actions-deploy-test` for test, `github-actions-deploy-prod` for prod) and explicitly **denies** `secretsmanager:GetSecretValue` to every other principal (`ArnNotEquals` on `aws:PrincipalArn`).
- As defense-in-depth, `infra/envs/test/iam_github.tf` also attaches an inline `Deny` policy blocking `github-actions-deploy-test` from `secretsmanager:*` on `quiver/prod/sidecar-signing-key*`.

### Lost or Compromised Prod Signing Key Recovery Runbook

Chrome and Edge derive a CRX3 extension's 32-character ID deterministically from the SHA-256 of its RSA-2048 SubjectPublicKeyInfo public key. Losing the private key permanently means a replacement key produces a **new extension ID**.

#### Case A — Accidental secret deletion within the 30-day recovery window

1. Confirm no compromise occurred and check `recovery_window_in_days` (30 days by default).
2. Restore the secret in `us-east-2`:
   ```bash
   aws secretsmanager restore-secret --region us-east-2 --secret-id quiver/prod/sidecar-signing-key
   ```
3. Verify the restored public key derives the existing prod extension ID. No IT policy change is needed.

#### Case B — Permanent key loss or suspected compromise

1. **Contain immediately (if compromised):** IT removes `<old_prod_extension_id>;https://app.arrowaud.io/bolt/updates.xml` from `ExtensionInstallForcelist` and adds `<old_prod_extension_id>` to `ExtensionInstallBlocklist` via MDM/GPO.
2. **Generate a new key offline (Mark):**
   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out bolt-prod-new.pem
   chmod 600 bolt-prod-new.pem
   aws secretsmanager put-secret-value \
     --region us-east-2 \
     --secret-id quiver/prod/sidecar-signing-key \
     --secret-string "file://bolt-prod-new.pem"
   ```
   Shred `bolt-prod-new.pem` immediately after uploading.
3. **Publish under the new ID (Mark):** Cut a new higher calver tag (`vYYYY.MM.DD.N`) on `master` via `pnpm release`. `release-prod.yml` builds, verifies, signs with the new key, publishes the new `.crx` and `updates.xml`, verifies the published bytes, and prints the new 32-character `<new_prod_extension_id>`.
4. **IT policy cutover:**
   - Keep `<old_prod_extension_id>` in `ExtensionInstallBlocklist` so the old package stays removed on every workstation.
   - Add `<new_prod_extension_id>;https://app.arrowaud.io/bolt/updates.xml` to `ExtensionInstallForcelist`.
5. **Data impact:** Zero PHI or clinical data is lost because Bolt persists no PHI (only non-PHI dock edge/size preference is stored locally).

---

## 4. Split Rollout Gates & IT Managed-Browser Rollout

### Pre-Tag Gates (Must Pass Before Mark Cuts the `prod` `v*` Calver Tag)

1. **Gate 1 — Live Suno URL capture:** Read-only human capture of front-desk and provider patient/appointment route templates from live Suno (never with the `test` extension installed; zero patient IDs or PHI recorded).
2. **Gate 2 — Packaged `test` build verification:** Fixtures built from the Gate 1 capture; packaged `test` CRX installed in Chrome and Edge against Suno's non-production host (or `/bolt/fixture/` fallback) + test Quiver API; confirms `quiver.sid` cookie delivery on all 3 GET endpoints with zero CORS/cookie changes and exercises every workflow state.
3. **Gate 3a — Pre-tag SME walkthrough:** SME walks every workflow state on the packaged `test` build and signs off.
4. **Gate 4 — Support & release-notes disclosure:** Support guide (this file) and release notes plainly state that the Suno user isn't checked yet and that `"Not you? Sign out of Quiver."` appears under the Quiver viewer name.

### Post-Tag / Pre-Fleet Gate & IT Policy Rollout

- **Clinic workstations install the `prod` extension ONLY — never the `test` extension.**
- Managed Chrome and Edge policy (`ExtensionInstallForcelist`) entry format:
  - Chrome (`Software\Policies\Google\Chrome\ExtensionInstallForcelist` / macOS `com.google.Chrome`):
    `<prod_extension_id>;https://app.arrowaud.io/bolt/updates.xml`
  - Edge (`Software\Policies\Microsoft\Edge\ExtensionInstallForcelist` / macOS `com.microsoft.Edge`):
    `<prod_extension_id>;https://app.arrowaud.io/bolt/updates.xml`
- **Gate 3b — Live pilot SME sign-off (before fleet expansion):**
  1. IT assigns the `prod` `ExtensionInstallForcelist` policy to **at least one front-desk workstation and at least one provider pilot workstation** first.
  2. SME validates live Suno patient and appointment pages, the matched patient name + DOB badge, the not-in-Quiver state, and the signed-in viewer name.
  3. Record Gate 3b results on the tracking card as **pass/fail per state only** — no patient names, no patient/appointment IDs, and no screenshots.
  4. **`ExtensionInstallForcelist` stays restricted to pilot workstations until Gate 3b signs off.**
  5. Only after Gate 3b sign-off does IT expand `ExtensionInstallForcelist` to the remaining clinic workstations.

---

## 5. Rollback Runbook

Chrome and Edge auto-update **will not downgrade** an installed extension to a lower `manifest.version`. Use one of three explicit levers:

1. **Lever 1 — Immediate kill switch (minutes; primary emergency lever):** IT removes `<prod_extension_id>;https://app.arrowaud.io/bolt/updates.xml` from `ExtensionInstallForcelist` and adds `<prod_extension_id>` to `ExtensionInstallBlocklist` via MDM/GPO. Managed browsers uninstall Bolt on the next policy refresh.
2. **Lever 2 — Clean forward-version rollback (primary durable downgrade):** Revert the offending commit on `master`, verify in `deploy-test.yml`, and have Mark cut a new higher `vYYYY.MM.DD.N` calver tag via `pnpm release`. Managed browsers auto-update forward onto the reverted build.
3. **Lever 3 — Stop new installs before fleet pull (time-bounded by S3 lifecycle):** Because SPA syncs exclude `bolt/*`, previous uniquely named `bolt-<prev>.crx` files remain in S3; restoring `updates.xml` to a prior version stops new enrollments while Lever 1 or Lever 2 handles already-updated workstations. **Important 30-day S3 versioning limit:** `infra/modules/cloudfront_web/bucket.tf` sets `noncurrent_version_expiration { noncurrent_days = 30 }`, so overwritten or deleted S3 object versions expire after **30 days**. Lever 3 cannot recover objects deleted more than 30 days ago; Lever 1 (blocklist) and Lever 2 (forward-version revert tag) are the authoritative rollback paths.

---

## 6. Clinic Support & Troubleshooting Matrix

> Remember: **the Suno user isn't checked yet** in live Suno. When signed into Quiver, Bolt displays `"Not you? Sign out of Quiver."` directly under the Quiver viewer name so staff on shared clinic PCs can verify they are signed into Quiver as themselves.

| Panel state                   | Exact copy shown to clinic staff                                                                                       | Likely cause & action                                                                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suno signed out               | `Sign in to Suno to see patient context.`                                                                              | Staff is on the Suno login screen or signed out of Suno. Sign in to Suno; click **Refresh** if needed.                                                                                           |
| Checking Quiver               | `Checking Quiver…`                                                                                                     | Lookup in flight (times out automatically after 15 seconds into the unreachable state). Wait briefly; if it times out, click **Refresh**.                                                        |
| Quiver signed out             | Button: `Sign in to Quiver` — `Sign in to Quiver to see patient context.`                                              | No active Quiver browser session (`quiver.sid`). Click **Sign in to Quiver** (opens Quiver in a new tab), sign in, return to Suno, and click **Refresh**.                                        |
| Quiver unreachable / timeout  | `Can't reach Quiver right now. Try Refresh.`                                                                           | Temporary network error, API outage, or 15-second timeout. Click **Refresh**; if persistent, check Quiver status or escalate with the Diagnostics **Route** and **Clinic link** values only.     |
| Acting-as / impersonation     | `Quiver is in an acting-as session, so patient lookup is off. Exit impersonation in Quiver, then sign in as yourself.` | Operator break-glass impersonation is active in Quiver (viewer name is intentionally hidden). Exit impersonation in Quiver, sign in as your own account, then click **Refresh**.                 |
| Shared-PC user mismatch       | `Quiver is signed in as <viewer name>, which doesn't match the Suno user. Sign out of Quiver and sign in as yourself.` | Active Quiver session belongs to a different staff member than Suno. Sign out of Quiver, sign in as yourself, then click **Refresh**.                                                            |
| No clinic selected in Suno    | `Choose a clinic in Suno to see patient context.`                                                                      | Suno does not have an active clinic selected (`selectedClinic` empty). Select a clinic in Suno.                                                                                                  |
| Clinic not connected          | `This clinic isn't connected to Arrow Care yet.`                                                                       | The selected Suno clinic ID is not linked to an Arrow Care location in Quiver. Contact clinic operations / Quiver admin to link the clinic.                                                      |
| No access                     | `You don't have Arrow Care access for this clinic. Ask your manager.`                                                  | The signed-in Quiver account lacks org access, required feature grant, or PHI access (`canAccessPhi=false`) for this clinic. Ask a clinic manager or Quiver admin to grant access.               |
| No patient open               | `Open a patient in Suno to see them here.`                                                                             | Staff is on `/scheduling` or another non-patient Suno page. Open a patient record or patient appointment in Suno.                                                                                |
| Patient not in Quiver         | `This patient isn't in Quiver yet. New bookings usually appear after the next sync.`                                   | No Quiver CDR patient record matches this Suno patient yet. Wait for the next Suno-to-Quiver sync or click **Refresh** later.                                                                    |
| Multiple Quiver matches       | `More than one Quiver record matches. Ask your manager to check.`                                                      | Duplicate CDR records share the same Suno ID (Bolt never guesses). Ask a manager to review and deduplicate in Quiver.                                                                            |
| Matched patient (with DOB)    | `<Patient Name>` + `DOB MM/DD/YYYY`                                                                                    | Confirm patient name and DOB match the Suno chart before acting. On a matched appointment, click **Open in Arrow Care**; on a patient chart, pick today's visit or click **Open Patient Chart**. |
| Matched patient (missing DOB) | `<Patient Name>` + `DOB not on file. Confirm the patient in Suno.`                                                     | Quiver has no valid DOB on file for this patient. Confirm identity directly in Suno.                                                                                                             |
| Appointment not in Quiver yet | `This appointment isn't in Quiver yet. Pick today's visit below or open the chart.` + sync freshness line              | The Suno appointment has not synced to Quiver yet. Pick another of today's visits, click **Open Patient Chart**, or wait for the next sync and click **Refresh**.                                |
| Visit workspace turned off    | `The visit workspace isn't turned on yet. You can open the patient chart.`                                             | The clinic's Arrow Care visit workspace gate is off. Use **Open Patient Chart** to open the patient record in Quiver.                                                                            |
| Practice unavailable (in tab) | `Practice unavailable` — `That practice isn't available to you. Ask your manager.`                                     | The launched `?practice=` slug is outside the signed-in network user's reachable practices. Zero PHI is loaded; ask a manager to verify practice access.                                         |
