> **This file is a historical security-findings log** (many items struck through or later fixed). It is **not** the live architecture contract. Agents and implementers: use [docs/identity-and-auth-architecture.md](identity-and-auth-architecture.md) §6–§8 and [AGENTS.md](../AGENTS.md). Do not implement new behavior from this file.

# Quiver Application Security Audit

**Date:** 2026-08-05  
**Scope:** `apps/api`, `apps/web`, `packages/api-client`, `packages/core-ui`, `packages/types`  
**Out of scope:** `apps/apex`, `apps/care`, `apps/ztheme`, `infra/` Terraform, GitHub Actions  
**Depth:** Security and multi-tenant / PHI isolation traced end-to-end; race conditions, reliability, performance, and accessibility covered with a lighter pass  
**Method:** Code-path verification against the live tree (not file-in-isolation review). Findings labeled **Needs Verification** were not fully exercised at runtime.

---

## Executive summary

Quiver is a HIPAA-oriented multi-tenant platform with Cognito-backed staff sessions, operator impersonation, cross-org context via `X-Org-Context`, an unauthenticated guest magic-link surface, and a Clinical Data Repository (CDR) holding patient PHI. The authorization skeleton (principal → impersonation → org context → feature/operator guards) is generally sound, and many customer-facing reads correctly scope by `principal.effectiveOrgId`.

The most material gaps are **incomplete PHI redaction for stakeholder / cross-org sessions with `canAccessPhi === false`**, **absence of PHI read auditing**, and **client-side React Query cache not cleared on org switch or logout** (stale PHI display). Secondary issues include unused PHI middleware, in-memory rate limits that do not share across ECS tasks, guest knowledge-factor brute-force without attempt accounting, missing HTTP security headers, and no session ID regeneration at login.

| Severity      | Count |
| ------------- | ----- |
| Critical      | 0     |
| High          | 4     |
| Medium        | 12    |
| Low           | 8     |
| Informational | 4     |

**Remediation status:** Finding headings wrapped in `~~strikethrough~~` (AUDIT-001–018, AUDIT-020, AUDIT-022) have been remediated in code. Unstruck headings remain open or informational.

---

## Architecture (request path)

```mermaid
flowchart TD
  Req["HTTP /api/*"] --> Sess[Session + Passport]
  Sess --> Prin[createPrincipalMiddleware]
  Prin --> Imp[createImpersonationMiddleware]
  Imp --> OrgCtx["createOrgContextMiddleware"]
  OrgCtx --> Guard{Route guard}
  Guard -->|requireFeature| Feat[FeatureAccessResolver]
  Guard -->|requireOperator| Op[isOperator]
  Guard -->|none e.g. me| H[Handler]
  Feat --> H
  Op --> H
  H --> Phi{"Inline canAccessPhi?"}
  Phi --> Resp[Response]
```

Guest traffic mounts separately at `/guest` with its own session cookie and does not use the staff principal stack.

---

## Findings

Findings are ordered by severity, then by category.

---

### ~~AUDIT-001 — CDR list/detail and billing list expose demographics when `canAccessPhi` is false~~

- **Severity:** High
- **Category:** Security
- **Location:**
  - [`apps/api/src/controllers/cdrPatientController.ts`](../apps/api/src/controllers/cdrPatientController.ts) — `patientListItem` (lines 33–43), `list` (56–117), `get` patient demographics block (335–354) and policies (355–371)
  - [`apps/api/src/controllers/cdrInvoiceController.ts`](../apps/api/src/controllers/cdrInvoiceController.ts) — `listInvoices` (133), `getInvoice` (184)
  - [`apps/api/src/controllers/cdrPaymentController.ts`](../apps/api/src/controllers/cdrPaymentController.ts) — `list` (156)
  - [`apps/api/src/controllers/cdrInvoiceSerialize.ts`](../apps/api/src/controllers/cdrInvoiceSerialize.ts) — `patientSummaryRef` (54–61)
- **Issue:** Cross-org stakeholder grants correctly set `principal.canAccessPhi = false` in org-context middleware, but CDR list endpoints never check the flag. Patient detail redacts visit notes, measure `data`, and raw captures, yet still returns email, phone, address, sex/gender, and insurance `memberId` / carrier fields. Invoice and payment lists always embed `patientSummaryRef` (name + ehrId).
- **Impact:** A user acting in a stakeholder (or other non-PHI) cross-org context who holds `cdr.clinical-review.read` or `bullseye.viewer` can enumerate and retrieve identifiable patient demographics and insurance identifiers — violating the intended PHI boundary and HIPAA minimum-necessary expectations.
- **Evidence:** `list` maps every row through `patientListItem` with no `canAccessPhi` branch. Detail builds `payload.patient` with contact fields outside the `canPhi` gate. Invoice list always sets `patient: patientSummaryRef(invoice.patient)`.
- **Reproduction:**
  1. Establish a session whose org has a stakeholder relationship into a practice org (so `X-Org-Context` yields `canAccessPhi: false`).
  2. Ensure the effective org has `cdr.clinical-review.read` or `bullseye.viewer`.
  3. `GET /api/cdr/patients` with `X-Org-Context: <practice-slug>` → response includes names and DOB.
  4. `GET /api/cdr/patients/:slug` → response includes email/phone/address and policy member IDs while `rawPayloadAccess` is `denied`.
- **Recommended fix:** Treat demographics and insurance identifiers as PHI. For `canAccessPhi === false`: return 403 on patient list/detail (preferred), or return strongly redacted stubs (slug only). Gate `patientSummaryRef` on invoice/payment list and detail. Mount `requirePhiAccess()` on all CDR patient/clinical routes (see AUDIT-003).
- **Confidence:** Confirmed

---

### ~~AUDIT-002 — No audit trail for PHI reads~~

- **Severity:** High
- **Category:** Security
- **Location:**
  - [`apps/api/src/audit/cdrAuditActions.ts`](../apps/api/src/audit/cdrAuditActions.ts) — mutation-only action catalog
  - [`apps/api/src/controllers/cdrPatientController.ts`](../apps/api/src/controllers/cdrPatientController.ts) — `list` / `get` (no `audit.log` calls)
  - [`apps/api/src/controllers/cdrInvoiceController.ts`](../apps/api/src/controllers/cdrInvoiceController.ts), [`cdrPaymentController.ts`](../apps/api/src/controllers/cdrPaymentController.ts)
- **Issue:** `CDR_AUDIT_ACTIONS` defines create/update/deactivate (and harvest) actions only. Patient, invoice, and payment **read** handlers do not write audit rows. Contrast: questionnaire response reads do audit (`RESPONSE_READ` in `questionnaires.ts`).
- **Impact:** HIPAA / HITRUST accountability for “who viewed which patient record” cannot be reconstructed from `audit_log`. Breach investigation and clinical access reviews lack evidence.
- **Evidence:** Grep of `cdrPatientController.ts` shows no `audit` usage on read paths; `CDR_AUDIT_ACTIONS` has no `.read` keys.
- **Reproduction:** Authenticate, `GET /api/cdr/patients/:slug`, then query `audit_log` for that request path / patient — no read event is recorded.
- **Recommended fix:** Add reserved actions (e.g. `cdr_patient.read`, `cdr_patient.list`, `cdr_invoice.read`) and log on detail (always) and list (at least when results returned, with count + filters, not full PHI in `details`). Fail-closed or explicitly document fail-open with alerting if write fails.
- **Confidence:** Confirmed

---

### ~~AUDIT-003 — `requirePhiAccess` / `requireAdmin` / `requireOrgType` unused; PHI enforcement is ad hoc~~

- **Severity:** High
- **Category:** Security
- **Location:**
  - [`apps/api/src/services/authz/withinOrg.ts`](../apps/api/src/services/authz/withinOrg.ts) — `requirePhiAccess` (55–75), `requireAdmin` (29–48), `requireOrgType` (77–99)
  - Production mounts: **none** (only unit tests under `__tests__/authz/`)
  - Inline checks scattered in CDR / Bullseye / Arrow Speech / workflows / questionnaires controllers
- **Issue:** Middleware intended as the PHI boundary exists and is tested, but no production router mounts it. New CDR or clinical routes that forget an inline `canAccessPhi` check default to allowing access for any authenticated feature-holder (AUDIT-001 is the current manifestation).
- **Impact:** Systematic risk of future PHI leaks; inconsistent UX (403 vs silent redaction). Stakeholder sessions can reach PHI-bearing endpoints that only partially redact.
- **Evidence:** Workspace-wide grep shows `requirePhiAccess` only in `withinOrg.ts` and its tests, never in `routes/*.ts`.
- **Reproduction:** Inspect `apps/api/src/routes/cdr.ts` — guards are `requireAnyFeatureOrOperator` / `requireOperator` only.
- **Recommended fix:** Mount `requirePhiAccess()` on all PHI-bearing routers (CDR patients/measures, Bullseye compute, Arrow Speech compute, PHI workflow item reads). Decide product policy for stakeholder financial rollups (keep ungated) vs clinical. Prefer fail-closed 403 over partial redaction for demographics.
- **Confidence:** Confirmed

---

### ~~AUDIT-004 — React Query cache not cleared on org switch or logout (stale PHI in SPA)~~

- **Severity:** High
- **Category:** Security / Race Condition
- **Location:**
  - [`apps/web/src/hooks/useMyOrgs.ts`](../apps/web/src/hooks/useMyOrgs.ts) — `useSetActiveOrgMutation` (19–23)
  - [`apps/web/src/shells/ShellSelector.tsx`](../apps/web/src/shells/ShellSelector.tsx) — `onSignOut` (160–164)
  - [`apps/web/src/hooks/useCdrPatients.ts`](../apps/web/src/hooks/useCdrPatients.ts) — query keys use `xOrgContext: null` for customers (10–12)
  - [`apps/web/src/providers/AppQueryClientProvider.tsx`](../apps/web/src/providers/AppQueryClientProvider.tsx) — `refetchOnWindowFocus: false`
- **Issue:** Customer multi-org users do not send `X-Org-Context`; org is session-scoped. Query keys therefore embed `xOrgContext: null` and do **not** include `principal.orgSlug`. Org switch only invalidates `session`, `featureAccess`, and `myOrgs`. Logout does the same — never `queryClient.clear()`. No `removeQueries` / `clear` anywhere in `apps/web`.
- **Impact:** After switching from Org A to Org B (or signing out on a shared workstation), a still-mounted Clinical Review / invoices view can continue showing Org A PHI from cache until remount or manual refetch. Combined with `refetchOnWindowFocus: false`, stale data persists.
- **Evidence:** `useSetActiveOrgMutation.onSuccess` only touches three keys; grep finds zero `queryClient.clear()` in the web app.
- **Reproduction:**
  1. Sign in as a user with two practice memberships; open Clinical Review for Org A (patients load).
  2. Use org switcher to select Org B without navigating away from the patients route.
  3. Observe whether the table still shows Org A names until a hard refresh.
- **Recommended fix:** On org switch and logout, `queryClient.clear()` (or remove all queries except theme prefs). Include `principal.orgSlug` (or `activeOrgId`) in every org-scoped query key. Optionally force navigate to a safe landing path on org switch.
- **Confidence:** High Confidence (code path confirmed; UI timing depends on whether the patients route stays mounted)

---

### ~~AUDIT-005 — Guest knowledge-factor verification has no attempt lockout~~

- **Severity:** Medium
- **Category:** Security
- **Location:**
  - [`apps/api/src/services/guest/guestVerificationService.ts`](../apps/api/src/services/guest/guestVerificationService.ts) — `verifyKnowledgeForGrant` (57–68)
  - [`apps/api/src/services/guest/knowledgeFactorService.ts`](../apps/api/src/services/guest/knowledgeFactorService.ts)
  - [`apps/api/src/routes/guest.ts`](../apps/api/src/routes/guest.ts) — `POST /guest/verify` (151–224)
  - Doc drift: [`docs/guest-workflow-platform.md`](./guest-workflow-platform.md) line 28 claims “5 failed verification attempts per grant per hour”
- **Issue:** Email OTP increments `attemptCount` and caps at 5 per attempt row. Knowledge-factor checks (DOB + phone last 4 against `cdr_patient`) have **no** attempt counter, grant-level lockout, or per-grant hourly limit. Rate limit is only per-IP in-memory (`guestVerifyRateLimitByIp`, 20/min).
- **Impact:** An attacker who obtains a valid magic-link token (email compromise, shared link, kiosk shoulder-surf of URL) can brute-force DOB/phone-last-4 offline of OTP policy, especially when `verificationPolicy` is `knowledge` only. Low entropy factors + distributed IPs bypass in-memory IP limits.
- **Evidence:** `verifyKnowledgeForGrant` only calls `verifyKnowledgeFactor` and returns boolean; no persistence of failures. Doc promises grant-level lockout that is not implemented.
- **Reproduction:** Claim a grant with `knowledge` policy; repeatedly `POST /guest/verify` with wrong DOB/phone from multiple IPs — requests continue to be evaluated with no grant lockout.
- **Recommended fix:** Persist failed knowledge attempts keyed by `grantId`; enforce 5 failures / hour as documented; uniform delay; optionally require OTP for PHI packets (`knowledge_and_otp` default). Use a distributed rate-limit store (AUDIT-007).
- **Confidence:** Confirmed

---

### ~~AUDIT-006 — In-memory rate limits do not span ECS tasks~~

- **Severity:** Medium
- **Category:** Security / Reliability
- **Location:**
  - [`apps/api/src/middleware/authRateLimit.ts`](../apps/api/src/middleware/authRateLimit.ts)
  - [`apps/api/src/middleware/authOtpRateLimit.ts`](../apps/api/src/middleware/authOtpRateLimit.ts)
  - [`apps/api/src/middleware/guestRateLimit.ts`](../apps/api/src/middleware/guestRateLimit.ts)
- **Issue:** All `express-rate-limit` instances use the default in-memory store (no Redis / DynamoDB store). Auth initiate, OTP, and guest claim/verify are the only rate-limited surfaces.
- **Impact:** Effective limit ≈ configured max × number of healthy tasks. Credential stuffing and guest claim hammering scale with the fleet. Also, no global API abuse protection on `/api/*`.
- **Evidence:** Rate-limit middleware constructs `rateLimit({ windowMs, max, keyGenerator })` with no `store` option.
- **Reproduction:** Deploy N tasks; send `max+1` requests per task from one IP — each task independently allows `max` before 429/soft-fail.
- **Recommended fix:** Configure a shared store (ElastiCache Redis or similar) for all rate limiters; add coarse per-IP limits on `/api` and `/guest`. Ensure `trust proxy` is set in production so `req.ip` reflects the client (AUDIT-019).
- **Confidence:** Confirmed

---

### ~~AUDIT-007 — Missing HTTP security headers (no Helmet)~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/app.ts`](../apps/api/src/app.ts) — middleware stack; workspace grep finds **zero** `helmet` / CSP / `X-Frame-Options` / `X-Content-Type-Options` usage
- **Issue:** The API does not set HSTS, `X-Content-Type-Options`, `X-Frame-Options` / `frame-ancestors`, CSP, or `Referrer-Policy`. SPA hosting may add some headers at the CDN/ALB layer (out of scope), but API JSON responses and `/auth` redirects do not.
- **Impact:** Increased risk of MIME sniffing, clickjacking of auth flows if HTML is ever served, and missing HSTS if TLS termination headers are incomplete. Defense-in-depth gap for a PHI API.
- **Evidence:** No matches for `helmet`, `Content-Security-Policy`, or `X-Frame-Options` under the repo’s TS/JS sources.
- **Reproduction:** `curl -I https://api…/healthz` and inspect response headers for absence of the above (confirm in each environment).
- **Recommended fix:** Add `helmet` (or equivalent) on the Express app with a strict baseline; tune CSP for any HTML error pages; verify ALB/CloudFront headers for the SPA separately.
- **Confidence:** Confirmed (application code); **Needs Verification** for edge/CDN header coverage in prod

---

### ~~AUDIT-008 — Session fixation: no `session.regenerate` on login~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/routes/auth.ts`](../apps/api/src/routes/auth.ts) — OTP verify (223–255) and OAuth callback (317–349); [`registerPassportStrategies.ts`](../apps/api/src/services/auth/registerPassportStrategies.ts)
- **Issue:** Successful login calls Passport `req.login` and saves the session but never regenerates the session ID. A pre-planted `quiver.sid` cookie would become an authenticated session after the victim completes Cognito/OTP.
- **Impact:** Session fixation if an attacker can set a cookie for the API host (compromised sibling subdomain with shared `Domain=`, XSS, or physical access). Mitigated somewhat by `httpOnly`, `Secure` (default), and `SameSite=lax`, but not eliminated.
- **Evidence:** Grep for `regenerate` under `apps/api` finds no session regeneration on auth success.
- **Reproduction:** Capture SID before login; complete login; confirm SID unchanged in Set-Cookie / session store row.
- **Recommended fix:** Call `req.session.regenerate` (or Passport’s regenerate option) immediately before `req.login` on both OTP and callback paths; re-apply Cognito refresh token fields after regenerate.
- **Confidence:** Confirmed

---

### ~~AUDIT-009 — Cognito refresh tokens stored in session JSON (DB)~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/routes/auth.ts`](../apps/api/src/routes/auth.ts) (234–237, 328–331); [`apps/api/src/session/typeOrmSessionStore.ts`](../apps/api/src/session/typeOrmSessionStore.ts) — `JSON.stringify(sess)` into `express_session.data`
- **Issue:** `cognitoRefreshToken` and `cognitoUsername` are persisted in the MySQL-backed session blob. Audit redaction strips `*token*` keys from **audit_log.details**, but session rows store the raw refresh token.
- **Impact:** DB backup exposure, SQL injection (if ever introduced), or overly broad DB IAM read access yields long-lived Cognito refresh tokens for active sessions.
- **Evidence:** Auth routes assign `session.cognitoRefreshToken = tokens.refreshToken`; store serializes full session data.
- **Reproduction:** After login, inspect `express_session.data` for the SID — refresh token plaintext present.
- **Recommended fix:** Prefer storing only a server-side handle; or encrypt session `data` at rest with KMS/app-level encryption; minimize refresh token lifetime; ensure DB encryption + tight IAM (infra, out of scope here). Clear tokens on logout already implemented — good.
- **Confidence:** Confirmed

---

### ~~AUDIT-010 — Guest claim `useCount` check is not atomic (TOCTOU)~~

- **Severity:** Medium
- **Category:** Race Condition
- **Location:** [`apps/api/src/services/guest/workflowGrantService.ts`](../apps/api/src/services/guest/workflowGrantService.ts) `findGrantByRawToken` (35); [`apps/api/src/routes/guest.ts`](../apps/api/src/routes/guest.ts) claim handler (74–77)
- **Issue:** Claim reads grant, checks `useCount >= maxUses`, then increments and saves without a transactional `UPDATE … WHERE use_count < max_uses` or row lock. Concurrent claims can exceed `maxUses`.
- **Impact:** Magic-link / kiosk grants intended as bounded (default 50 / 10) can be over-claimed under parallel load (shared kiosk links, scripted claim).
- **Evidence:** Check and increment are separate await points with no transaction / optimistic version column.
- **Reproduction:** Concurrently fire many `POST /guest/claim` with the same token near `maxUses`; observe `use_count` exceeding `max_uses`.
- **Recommended fix:** Atomic SQL update: `UPDATE workflow_access_grant SET use_count = use_count + 1 WHERE id = ? AND use_count < max_uses AND revoked_at IS NULL …` and treat 0 rows as invalid claim.
- **Confidence:** High Confidence

---

### ~~AUDIT-011 — Operator questionnaire responses listed across all tenants~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/services/questionnaires/questionnaireCatalogService.ts`](../apps/api/src/services/questionnaires/questionnaireCatalogService.ts) (137–171); [`apps/api/src/routes/questionnaires.ts`](../apps/api/src/routes/questionnaires.ts) (operator-gated router)
- **Issue:** `listQuestionnaireResponses` filters by definition slug only (no `ownerOrgId`). `getQuestionnaireResponseById` loads by numeric id only. Routes are `requireOperator()` — intentional for platform tooling, but this is the broadest cross-tenant read outside impersonation.
- **Impact:** Any platform operator can enumerate questionnaire responses (metadata list; detail gated by `canAccessPhi` for PHI defs) across all customer orgs. Increases blast radius of a compromised operator account.
- **Evidence:** Query builder `where('def.slug = :slug')` with no org predicate; get by `{ id }` only.
- **Reproduction:** As operator, `GET /api/questionnaires/:slug/responses` — items from multiple orgs appear if the same definition slug is used in multiple tenants.
- **Recommended fix:** Require org filter query param for list; scope get by org via join to assignment.ownerOrgId; add explicit audit (already partially present) and consider break-glass justification for cross-tenant reads.
- **Confidence:** Confirmed (operator-only by design — severity reflects privilege concentration, not anonymous IDOR)

---

### ~~AUDIT-012 — Document confirm does not verify Content-Type; weak file-type controls~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/controllers/documentController.ts`](../apps/api/src/controllers/documentController.ts) confirm (649–680); [`packages/types/src/schemas/document.ts`](../packages/types/src/schemas/document.ts) content-type allowlist; [`DocumentStorageService.ts`](../apps/api/src/services/documents/DocumentStorageService.ts)
- **Issue:** Create validates declared MIME via Zod and binds it into the presigned PUT. Confirm runs `headObject` and checks size only — it reads `contentType` but never compares to the DB-declared type. No extension allowlist beyond sanitized filename characters.
- **Impact:** A client can declare an allowed MIME, then (depending on S3/sig behavior) store a different payload type. Risk is moderated because docs are classified non-PHI operational files and downloads use `Content-Disposition: attachment`, but malware hosting / confused-deputy download remains possible inside the trust boundary.
- **Evidence:** Confirm block compares `contentLength` only; `head.contentType` unused for validation.
- **Reproduction:** Create document as `application/pdf`; upload bytes with a mismatched type if the presigner allows; confirm succeeds when size matches.
- **Recommended fix:** On confirm, require `head.contentType` to match stored `contentType` (normalize). Optionally restrict extensions; consider server-side malware scanning for production.
- **Confidence:** High Confidence

---

### ~~AUDIT-013 — Impersonation forces `canAccessPhi = true`~~

- **Severity:** Medium
- **Category:** Security
- **Location:** [`apps/api/src/middleware/impersonation.ts`](../apps/api/src/middleware/impersonation.ts) line 123
- **Issue:** While impersonating, the rebuilt principal always sets `canAccessPhi: true`, regardless of whether a real user in that org would have PHI access via their role/features alone. Operators are re-validated each request; targets that become platform admins terminate impersonation.
- **Impact:** Support impersonation grants full PHI visibility into the target user’s org. Acceptable if product-intended and well-audited; dangerous if operators expect “see UI as user” without elevating PHI. Combined with AUDIT-002 (no read audit), support viewing is invisible.
- **Evidence:** `p.canAccessPhi = true` unconditional after successful target resolution.
- **Reproduction:** Impersonate a non-admin user in a practice; call CDR patient detail — PHI fields returned; session principal reports `canAccessPhi: true`.
- **Recommended fix:** Document as intentional break-glass; add mandatory audit on every PHI read during impersonation; optionally set `canAccessPhi` from target role policy rather than hardcoding true.
- **Confidence:** Confirmed

---

### ~~AUDIT-014 — Fire-and-forget session save can produce unhandled rejection~~

- **Severity:** Medium
- **Category:** Reliability
- **Location:** [`apps/api/src/middleware/principal.ts`](../apps/api/src/middleware/principal.ts) lines 63–72
- **Issue:** When clearing a stale `activeOrgId`, code constructs `void new Promise(...)` around `req.session.save` without `.catch()`. A save failure becomes an unhandled rejection.
- **Impact:** Process warnings / potential crash depending on Node unhandledRejection policy; active-org cleanup may fail silently while the request continues.
- **Evidence:**

```63:72:apps/api/src/middleware/principal.ts
    if (!isImpersonating && requestedActiveOrgId != null && requestedActiveOrgId !== home.orgId) {
      setSessionActiveOrgId(req, null)
      if (typeof req.session.save === 'function') {
        void new Promise<void>((resolve, reject) => {
          req.session.save((err) => {
            if (err) reject(err)
            else resolve()
          })
        })
      }
    }
```

- **Reproduction:** Force `session.save` to error (mock store); trigger principal middleware with mismatched `activeOrgId`.
- **Recommended fix:** Await save before `next()`, or `.catch()` and log; do not reject an unvoided promise.
- **Confidence:** Confirmed

---

### ~~AUDIT-015 — Guest `/guest` surface not gated by `guest-workflow-access` feature flag~~

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/routes/workflows.ts`](../apps/api/src/routes/workflows.ts) (staff routes use `requireFeatureOrOperator(..., 'guest-workflow-access')`); [`apps/api/src/app.ts`](../apps/api/src/app.ts) mounts `/guest` without feature check; [`docs/guest-workflow-platform.md`](./guest-workflow-platform.md) lines 50–53
- **Issue:** Docs say the feature defaults disabled for pilot orgs. Staff assignment APIs are gated; once a grant token exists, `/guest/*` works regardless of the org feature flag.
- **Impact:** Mostly doc/product drift. Residual grants remain usable if the feature is later disabled without revoking grants — may be intentional for in-flight patients.
- **Evidence:** Guest router has no `FeatureAccessResolver` check; claim only validates token hash / expiry / uses.
- **Reproduction:** Disable `guest-workflow-access` for an org that still has an unexpired grant; claim still succeeds.
- **Recommended fix:** Document intentional behavior, or check owner org feature (or grant flag) on claim and reject with generic invalid-link response.
- **Confidence:** Confirmed

---

### ~~AUDIT-016 — Guest packet returns `recipientName` before verification~~

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/services/guest/guestPacketService.ts`](../apps/api/src/services/guest/guestPacketService.ts) lines 23–29
- **Issue:** `GET /guest/packet` returns `recipientName` whenever a valid guest session exists, including before step-up verification. PHI item answers are gated; the display name is not.
- **Impact:** Possession of a magic link reveals the recipient’s name (PII). Often acceptable for UX (“Welcome, Jane”), but worth an explicit product decision for PHI packets.
- **Evidence:** `recipientName: assignment.recipientName` outside `verified` checks.
- **Reproduction:** Claim link with `knowledge_and_otp` policy; call `/guest/packet` before verify — name present, PHI items `gated: true`.
- **Recommended fix:** Omit or redact `recipientName` until verified for PHI policies; or document as intentional.
- **Confidence:** Confirmed

---

### ~~AUDIT-017 — CDR source captures loaded by ID without org predicate~~

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/controllers/cdrPatientController.ts`](../apps/api/src/controllers/cdrPatientController.ts) lines 322–328
- **Issue:** After loading org-scoped patient/visits/etc., related `CdrSourceCapture` rows are fetched with `findBy({ id: In(captureIdsToLoad) })` — no `orgId` filter.
- **Impact:** Defense-in-depth gap. Capture IDs are UUIDs from already org-scoped parents, so practical cross-tenant read requires ID confusion/bug elsewhere. Still violates least-privilege query hygiene.
- **Evidence:** `findBy({ id: In(captureIdsToLoad) })` with no org constraint.
- **Reproduction:** Code review only (IDs not attacker-controlled on this path today).
- **Recommended fix:** Always include `orgId: p.effectiveOrgId` (or patient.orgId) in capture queries.
- **Confidence:** Confirmed (as hygiene); exploitability Needs Verification

---

### ~~AUDIT-018 — API client: no timeout; responses blindly cast~~

- **Severity:** Low
- **Category:** Reliability / Security
- **Location:** [`packages/api-client/src/client.ts`](../packages/api-client/src/client.ts) lines 202–226
- **Issue:** `fetch` has no default timeout/AbortSignal from hooks. Success bodies use `JSON.parse(bodyText) as T` with no Zod/runtime schema validation.
- **Impact:** Hung UI on stalled connections; schema drift can cause subtle client bugs or trust incorrect shapes. Not a direct auth bypass.
- **Evidence:** No timeout wrapper; cast at line 226; Zod used in web forms only.
- **Reproduction:** Point API at a black-hole TCP peer — SPA query stays pending until browser default.
- **Recommended fix:** Default `AbortSignal.timeout(...)` in the client; validate critical PHI/session payloads with shared Zod schemas from `@quiver/types`.
- **Confidence:** Confirmed

---

### AUDIT-019 — Rate-limit / IP accuracy depends on `trust proxy`

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/app.ts`](../apps/api/src/app.ts) lines 153–156; rate-limit keyGenerators use `req.ip`
- **Issue:** `trust proxy` is enabled only when `TRUST_PROXY` env is truthy. Behind an ALB without it, `req.ip` may be the load balancer address — collapsing all clients into one rate-limit bucket (availability issue) or defeating per-IP limits.
- **Impact:** Auth/guest rate limits ineffective or overly aggressive in misconfigured deploys.
- **Evidence:** Conditional `app.set('trust proxy', 1)`.
- **Reproduction:** Compare `req.ip` logs with and without `TRUST_PROXY` behind ALB.
- **Recommended fix:** Set `TRUST_PROXY=true` in ECS task definitions for test/prod; document as required; add a boot assert in non-dev environments.
- **Confidence:** Needs Verification (depends on deployed env vars — code path confirmed)

---

### ~~AUDIT-020 — Logout does not clear PHI caches (shared workstation)~~

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/web/src/shells/ShellSelector.tsx`](../apps/web/src/shells/ShellSelector.tsx) 160–164
- **Issue:** Sign-out invalidates session/featureAccess only. QueryClient instance survives in the SPA shell until full reload; next user on the same browser tab could briefly see cached PHI if routing does not remount cleanly.
- **Impact:** Shared-clinic workstation residual disclosure (usually short-lived).
- **Evidence:** Same pattern as AUDIT-004; no `clear()` on logout.
- **Reproduction:** Load patients, sign out without hard refresh, inspect React Query cache in devtools.
- **Recommended fix:** `queryClient.clear()` then navigate to login; consider `window.location.assign('/auth/login')` for full reset (impersonation stop already uses full navigation).
- **Confidence:** High Confidence

---

### AUDIT-021 — Operator docs Markdown / Mermaid XSS surface

- **Severity:** Low
- **Category:** Security
- **Location:** [`packages/core-ui/src/components/markdown/markdown-view.tsx`](../packages/core-ui/src/components/markdown/markdown-view.tsx); [`mermaid.tsx`](../packages/core-ui/src/components/markdown/mermaid.tsx) (`securityLevel: 'strict'`, `dangerouslySetInnerHTML` for SVG); consumed from admin docs route
- **Issue:** Operator-authored markdown rendered via ReactMarkdown + remark-gfm; Mermaid SVG injected via `dangerouslySetInnerHTML`. Mermaid uses `securityLevel: 'strict'`. Content is platform-admin gated, not end-user PHI input.
- **Impact:** Stored XSS if a compromised operator account injects hostile markdown/mermaid that escapes the renderer. Blast radius limited to other operators viewing docs.
- **Evidence:** Admin docs route renders API markdown; Mermaid sets inner HTML from rendered SVG.
- **Reproduction:** As operator, publish a docs page with crafted markdown/mermaid; view as another operator.
- **Recommended fix:** Keep admin-only authorship; add DOMPurify (or rehype-sanitize) on markdown HTML; periodically review Mermaid version advisories.
- **Confidence:** High Confidence (risk is conditional on malicious operator content)

---

### ~~AUDIT-022 — Presigned download URLs are capability URLs for TTL~~

- **Severity:** Low
- **Category:** Security
- **Location:** Removed `GET /api/documents/:slug/download-url`. Web uses authenticated `GET /:slug/content` (`DOCUMENT_CONTENT_READ` audit). Upload `presignPut` remains.
- **Issue:** AuthZ was checked at issuance; the resulting S3 URL worked for anyone who obtained it until expiry.
- **Impact:** Short-lived unauthorized download of operational (non-PHI) documents if URL is forwarded.
- **Evidence:** Product path now streams bytes through the API; presigned GET is no longer minted for downloads.
- **Reproduction:** n/a — route removed.
- **Recommended fix:** Done — remove product download-url; never log storage keys.
- **Confidence:** Confirmed

---

### AUDIT-023 — Concurrent guest draft saves are last-writer-wins

- **Severity:** Informational
- **Category:** Race Condition
- **Location:** Guest draft/submit paths; documented in [`docs/guest-workflow-platform.md`](./guest-workflow-platform.md) line 33
- **Issue:** Documented “last-writer-wins on autosave; no soft lock in v1.” Concurrent tabs can overwrite drafts.
- **Impact:** Lost form answers for patients using multiple devices/tabs — data integrity, not confidentiality.
- **Evidence:** Operator doc explicitly states the policy.
- **Reproduction:** Open same guest item in two browsers; save different drafts; last save persists.
- **Recommended fix:** Accept for v1 or add ETag / `updatedAt` optimistic concurrency on `PUT .../response`.
- **Confidence:** Confirmed

---

### AUDIT-024 — CSRF mitigated by SameSite + CORS allowlist (no CSRF token)

- **Severity:** Informational
- **Category:** Security
- **Location:** [`apps/api/src/app.ts`](../apps/api/src/app.ts) session cookie `sameSite: 'lax'`; CORS via `isCorsOriginAllowed`
- **Issue:** No synchronizer CSRF token. Cross-origin credentialed POSTs require an allowed Origin; `SameSite=lax` blocks most cross-site cookie sends on POSTs from other sites.
- **Impact:** Residual CSRF risk is low for modern browsers given CORS credentials + allowlist. Older browsers or mis-set `SameSite` would increase risk.
- **Evidence:** Cookie config and CORS callback in `app.ts` / `env.ts`.
- **Reproduction:** From a disallowed Origin, credentialed `fetch` to `/api/*` fails CORS; form POST from evil.com typically omits cookie under Lax.
- **Recommended fix:** Keep allowlists tight; consider explicit CSRF for any future cookie-authenticated form posts that bypass CORS (e.g. classic HTML forms on the API host).
- **Confidence:** High Confidence

---

### AUDIT-025 — OAuth `state` and `next` URL handling are solid

- **Severity:** Informational
- **Category:** Security
- **Location:** [`apps/api/src/services/auth/oauthState.ts`](../apps/api/src/services/auth/oauthState.ts); [`safeNextUrl.ts`](../apps/api/src/services/auth/safeNextUrl.ts)
- **Issue:** _(Positive finding / non-issue)_ HMAC-SHA256 state with `timingSafeEqual`, 15-minute max age; `next` restricted to path-relative SPA URLs or allowlisted hosts.
- **Impact:** Open redirect and OAuth CSRF on `state` appear well controlled.
- **Evidence:** Timing-safe compare; allowlist hosts from env.
- **Reproduction:** N/A (control verification).
- **Recommended fix:** None required; keep state secret rotation aligned with session secret.
- **Confidence:** Confirmed

---

### AUDIT-026 — Guest tokens hashed at rest with strong entropy

- **Severity:** Informational
- **Category:** Security
- **Location:** [`apps/api/src/services/guest/tokenUtils.ts`](../apps/api/src/services/guest/tokenUtils.ts)
- **Issue:** _(Positive finding)_ Magic-link tokens are 32-byte `randomBytes` base64url; only SHA-256 hashes stored. Claim lookup is by hash.
- **Impact:** DB leak of `token_hash` does not directly yield usable bearers (offline brute force of 256-bit tokens is infeasible).
- **Evidence:** `generateAccessToken` / `hashAccessToken` implementations.
- **Reproduction:** N/A.
- **Recommended fix:** Keep; consider keyed HMAC (HMAC-SHA256 with server secret) if you want peppered hashes.
- **Confidence:** Confirmed

---

### AUDIT-027 — Double-submit guards are generally present on admin mutations

- **Severity:** Informational
- **Category:** Reliability
- **Location:** Representative: workflows issue/remind buttons, feature-access editors, org overview reactivate — `disabled={*.isPending}`
- **Issue:** Spot-check of admin/workflow mutation buttons shows widespread `isPending` disable patterns. No systemic double-submit epidemic found in the sampled routes. Server-side idempotency for grant issue / document create was not exhaustively proven.
- **Impact:** Low for sampled UI; grant issue still benefits from server idempotency keys if users double-click before pending flips.
- **Evidence:** Grep of `disabled={…isPending}` across `apps/web/src/routes`.
- **Reproduction:** N/A.
- **Recommended fix:** Continue the pattern; add idempotency keys for financial or grant-issuance POSTs if duplicates appear in production.
- **Confidence:** High Confidence (sampled, not exhaustive)

---

## Systemic themes

1. **PHI boundary is a flag without a wall.** `canAccessPhi` is computed correctly in org-context resolution, but enforcement is incomplete and inline. Unused `requirePhiAccess` middleware is the smoking gun for process debt (AUDIT-001, AUDIT-003).

2. **Audit covers mutations better than access.** CDR writes and guest lifecycle events are audited; PHI **reads** are not (AUDIT-002). Impersonation amplifies the gap (AUDIT-013).

3. **Client cache trusts session identity that is not in the query key.** Multi-hat customer org switch is a classic SPA tenancy footgun (AUDIT-004, AUDIT-020).

4. **Guest surface is thoughtfully designed** (hashed tokens, scoped item loads, OTP attempt caps) but **knowledge-factor and distributed rate limiting** lag the documented threat model (AUDIT-005, AUDIT-006, AUDIT-010).

5. **Operator privilege is broad by design** (global impersonation, questionnaire catalog, `/api/internal` behind session + `isOperator` only). Treat operator accounts as break-glass with stronger monitoring.

6. **Transport hardening is incomplete in app code** (no Helmet — AUDIT-007). Edge layers may compensate — verify in each environment.

---

## Priority remediation roadmap

| Priority | IDs                             | Theme                                                               |
| -------- | ------------------------------- | ------------------------------------------------------------------- |
| P0       | AUDIT-001, AUDIT-003            | Close PHI gaps on CDR; mount `requirePhiAccess`                     |
| P0       | AUDIT-002                       | PHI read auditing                                                   |
| P0       | AUDIT-004, AUDIT-020            | Clear / key React Query cache on org switch and logout              |
| P1       | AUDIT-005, AUDIT-006, AUDIT-010 | Guest verification lockout + distributed rate limits + atomic claim |
| P1       | AUDIT-008, AUDIT-009            | Session regenerate + refresh-token storage                          |
| P1       | AUDIT-007, AUDIT-019            | Security headers + trust proxy                                      |
| P2       | AUDIT-011–018, AUDIT-021–022    | Operator scope, documents, client timeouts, capture org predicates  |

---

## IWMS bulk import audit events

Paste-import commits (Locations / Equipment) reuse the existing create/update actions and add one summary action per batch:

| Action                                    | When                                   | `details` highlights                                                                                                       |
| ----------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `LOCATION_CREATED` / `LOCATION_UPDATED`   | Per successful location row on commit  | `source: 'import'`, `importBatchId`, plus slug/name (create) or `changed` fields (update)                                  |
| `EQUIPMENT_CREATED` / `EQUIPMENT_UPDATED` | Per successful equipment row on commit | `source: 'import'`, `importBatchId`, plus identifying fields / `changed`                                                   |
| `LOCATION_IMPORT_COMMITTED`               | Once after a location commit batch     | `source: 'import'`, `importBatchId`, summary counts (`total`, `ok`, `error`, `duplicate`, `created`, `updated`, `skipped`) |
| `EQUIPMENT_IMPORT_COMMITTED`              | Once after an equipment commit batch   | Same shape as location summary                                                                                             |

Dry-run requests do not write audit rows. `importBatchId` is a hex id shared across all events for that POST so operators can reconstruct a paste session. Harvested locations continue to use `source: 'harvest'` on the same create/update vocabulary (see CDR ops docs).

---

## What looked healthy

- Staff `/api` always runs principal + impersonation + org-context middleware.
- Customer-facing CDR / contacts / vendors / locations queries generally include `effectiveOrgId` or ops-scope org ID sets.
- Guest item loads require `workflowAssignmentId: principal.assignmentId` (no cross-assignment IDOR on numeric item ids).
- OAuth state HMAC + `getSafeNextUrl` allowlist.
- Session cookies: `httpOnly`, `SameSite=lax`, `Secure` default true.
- Logout revokes Cognito refresh token (best-effort), destroys session, clears cookie.
- Document S3 keys use server-generated slugs and sanitized filenames under `org/{slug}/…`.
- SPA does not store tokens or PHI in `localStorage` / `sessionStorage`.
- No `console.*` PHI logging found in `apps/web` or client packages.
- Vite production sourcemaps default off (confirm deployed artifacts).

---

## Appendix: scope and limitations

- No dynamic penetration testing, dependency CVE scan, or Terraform/IAM review was performed.
- `infra/` encryption and bucket policies were not re-audited here; operational docs claim SSE-KMS with the central CMK for documents.
- `apps/apex` / `apps/care` guest delivery UIs were out of scope; guest **API** was in scope.
- Findings marked **Needs Verification** need environment confirmation or runtime reproduction beyond static analysis.
