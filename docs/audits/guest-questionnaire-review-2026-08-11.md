# Guest Workflow + Questionnaire PHI Path — Completeness & Security Review

**Date:** 2026-08-11  
**Branch / tree:** `master` at review time (read-only; this report is the only deliverable)  
**Pilot scope:** Guest workflow + questionnaire PHI path (`apps/api` guest/workflows/questionnaires; `apps/care` / `apps/apex`; staff `apps/web` workflows & admin questionnaires; `packages/api-client` / `packages/types`; feature catalog; related docs)  
**Out of scope:** Infra/Terraform, CI, CDR ingest, unrelated product surfaces  
**Related prior audits:** [`docs/audit.md`](../audit.md) (2026-08-05), [`docs/audit-ui.md`](../audit-ui.md) (2026-08-05) — both explicitly outscoped Care/Apex as stubs; this pass re-verifies that claim against current code.

> Code wins over docs when they disagree. Findings below are evidence-backed from the repository tree. No secrets are reproduced.

---

## 1. Executive summary

Care and Apex are **not stubs** anymore: both implement the full guest claim → verify → packet → questionnaire fill/save/submit path via `createGuestApi` + `QuestionnaireRunner`. The prior audit blind spot is closed for delivery UX.

The pilot path still has material **incomplete wiring** and **HITRUST-relevant audit gaps**, especially on staff response PHI reads and operator response listing after AUDIT-011.

| Severity | Count (this review) |
| -------- | ------------------- |
| Critical | 0 |
| High     | 5 |
| Medium   | 8 |
| Low      | 4 |
| Info     | 5 |

**Top 5 issues**

1. **High — PHI + verification policy `none` is a permanent guest dead-end.** PHI items gate on `verifiedAt`; claim only auto-verifies kiosk/test; Care/Apex never enable Verify for policy `none` (`canSubmitGuestVerify` returns false). Staff UI defaults policy to `none`.
2. **High — Operator questionnaire response PHI UI is broken after AUDIT-011.** API requires `?orgSlug=`; `packages/api-client` and `apps/web` never send it → 400 on list/detail.
3. **High — Staff assignment item response API exists; client/UI missing.** `GET /api/workflows/assignments/:slug/items/:itemId/response` returns PHI answers with `canAccessPhi` check but **no** `RESPONSE_READ` audit and **no** api-client/UI caller.
4. **High — Knowledge-factor workflows cannot be configured from staff UI.** Create form never collects `subjectPatientId` (or phone/delivery app); API knowledge verify hard-fails without patient → only practical staff PHI path is `email_otp`.
5. **High — Guest PHI reads are not audited.** `GET /guest/items/:itemId` returns schema + answers with no `recordGuestAuditEvent`; fails HITRUST evidence expectation for PHI access logging (mutations are audited).

---

## 2. Method

Crosswalked claimed capabilities from:

- [`docs/guest-workflow-platform.md`](../guest-workflow-platform.md)
- [`docs/questionnaire-platform.md`](../questionnaire-platform.md)
- [`docs/persona-capabilities.md`](../persona-capabilities.md) (guest-workflow feature row)
- [`packages/types/src/featureCatalog.ts`](../../packages/types/src/featureCatalog.ts)
- Prior findings in [`docs/audit.md`](../audit.md) / [`docs/audit-ui.md`](../audit-ui.md) (remediation status re-checked in code)

Against implementation in:

| Layer | Paths inspected |
| ----- | --------------- |
| API mount / CORS / sessions | `apps/api/src/app.ts`, `apps/api/src/config/env.ts` |
| Guest routes / services | `apps/api/src/routes/guest.ts`, `services/guest/*`, `middleware/guestPrincipal.ts`, `middleware/guestRateLimit.ts` |
| Staff workflows | `apps/api/src/routes/workflows.ts`, `controllers/workflowsController.ts`, `services/workflows/*` |
| Questionnaires | `apps/api/src/routes/questionnaires.ts`, `services/questionnaires/*` |
| Clients | `packages/api-client/src/{guest,workflows,questionnaires}.ts` |
| Staff UI | `apps/web/src/routes/workflows/*`, `apps/web/src/routes/admin/questionnaires/*`, hooks, `App.tsx`, `phiFeatures.ts` |
| Guest SPAs | `apps/care/src/*`, `apps/apex/src/*` (near-identical) |
| Types / fixtures | `packages/types/src/{workflows,api/*,schemas/questionnaires,fixtures/*}` |
| Renderer | `packages/core-ui/src/components/questionnaire/*` |
| Migrations / seeds | `1745645100031`, `0033`, `0035` |

**Not available in this clone (called out, not guessed):** SharePoint requirement trees referenced by docs (`Quiver Platform Dev - Requirements/INFRA-40/…`, `FEAT-26/…`) are not present under `/workspace`. Identity docs (`identity-and-auth-*.md`) contain no guest/magic-link sections — guest auth is documented only in guest/questionnaire platform docs.

---

## 3. Completeness matrix

Status legend: **Complete** | **Partial** | **Doc-only** | **Code-only** | **Stub**

### 3.1 Feature flag & catalog

| Doc claim | API | api-client | UI | Status | Evidence |
| --------- | --- | ---------- | -- | ------ | -------- |
| Feature key `guest-workflow-access`, default off, org override | Staff `/api/workflows` via `requireFeatureOrOperator`; guest claim checks `isFeatureEnabledForOrg` | N/A (server) | `RequireFeatureLayout` + nav | **Complete** | `featureCatalog.ts`; `workflows.ts:9`; `guest.ts:83-91`; `App.tsx:270-273`; migration `1745645100032` |
| Questionnaires not feature-flagged; operator-only | `requireOperator()` on `/api/questionnaires` | Yes | `/admin/questionnaires` under `AdminGate` | **Complete** | `questionnaires.ts:396`; `App.tsx:323-335`; docs §1 |

### 3.2 Guest delivery (INFRA-40)

| Doc claim | API route(s) + auth | api-client | UI caller(s) | Status | Evidence |
| --------- | ------------------- | ---------- | ------------ | ------ | -------- |
| Claim magic link | `POST /guest/claim` public + IP rate limit + feature gate; guest session cookie | `GuestApi.claim` | Care/Apex `ClaimPage` | **Complete** | `guest.ts:63-137`; `api-client/guest.ts`; `care/App.tsx:70` |
| Email OTP start | `POST /guest/verify/email/start` + `requireGuest` | `startEmailOtp` | `GuestVerifyForm` | **Complete** | `guest.ts:139-173`; Care/Apex `GuestVerifyForm.tsx:46` |
| Verify (OTP / knowledge / both) | `POST /guest/verify` + lockout | `verify` | `GuestVerifyForm` | **Partial** — API OK; policy `none` + PHI dead-end; knowledge unusable from staff create UI | `guest.ts:175-265`; `guestVerifySubmit.ts:29` (`return showOtp \|\| showKnowledge`) |
| Packet checklist | `GET /guest/packet` | `getPacket` | `PacketPage` | **Complete** | `guest.ts:267-271`; `guestPacketService.ts:10-43` |
| Load item (schema/answers) | `GET /guest/items/:itemId` + PHI gate | `getItem` | `ItemPage` | **Complete** (audit gap — see §4) | `guest.ts:273-312`; Care/Apex `App.tsx:254` |
| Draft save | `PUT /guest/items/:itemId/response` | `saveResponse` | `ItemPage` | **Complete** | `guest.ts:314-347` |
| Submit + score | `POST /guest/items/:itemId/submit` | `submitItem` | `ItemPage` | **Complete** | `guest.ts:349-452` |
| End session | `POST /guest/logout` | `logout` | Packet “End session” | **Complete** | `guest.ts:454-471`; Care/Apex `App.tsx:190` |
| Care / Apex delivery surfaces | CORS `GUEST_APP_ORIGINS`; magic link `{base}/g/{slug}?t=` | `createGuestApi` | Full SPAs (not stubs) | **Complete** (polish leftovers) | `env.ts:164-213`; Care/Apex routes `/g/:assignmentSlug…` |
| Recipient name hidden until verify (unless policy `none`) | Packet builder | — | Displays when non-null | **Complete** (remediates AUDIT-016) | `guestPacketService.ts:23-27` |
| Knowledge factors vs `cdr_patient` | `verifyKnowledgeFactor` | — | Collects DOB + phone last-4 | **Partial** — works only if `subjectPatientId` set (no staff UI) | `knowledgeFactorService.ts`; `guestVerificationService.ts:121` |
| Lockout 5 failures/hour/grant | Knowledge attempt rows | — | — | **Complete** (remediates AUDIT-005) | `guestVerificationService.ts:10-13,64-107` |
| Atomic claim use_count | `tryIncrementGrantUse` | — | — | **Complete** (remediates AUDIT-010) | `workflowGrantService.ts:45-68` |
| Guest session idle 30m rolling, host-only cookie | `getGuestSessionMaxAgeMs`, cookie name `quiver.guest.sid` | `credentials: 'include'` | — | **Complete** | `app.ts:222-235`; `env.ts:215-221` |
| CORS care/apex only on `/guest` | `isCorsOriginAllowed` | — | Vite proxy `/guest` | **Complete** | `env.ts:248-257` |

### 3.3 Staff workflows (`apps/web` `/workflows`)

| Doc claim | API | api-client | UI | Status | Evidence |
| --------- | --- | ---------- | -- | ------ | -------- |
| List/create assignments | `GET/POST /api/workflows/assignments` + feature | Yes | `/workflows` | **Partial** — create omits `subjectPatientId`, `recipientPhone`, `deliveryApp`, `expiresAt`, multi-item | `workflows/index.tsx:57-64`; types allow fuller body |
| Definition picker (published only) | `GET /api/workflows/definitions` | Yes | Create + add-item | **Partial** — UI also injects stub slugs if missing from API, hardcoding `isPhi: false` | `workflows/index.tsx:43-54` |
| Verification policy picker | Stored on assignment | Yes | Yes (all 4 policies) | **Partial** — offers `knowledge*` without patient binding | `workflows/index.tsx:122-135` |
| Issue / re-issue / remind / kiosk / revoke | Matching POSTs | Yes | Detail page | **Partial** — issue can create grant then 400 if email missing; kiosk returns raw URL always | `workflowsController.ts:224-377`; `[slug].tsx` |
| Add/remove draft items | POST/DELETE items | Yes | Detail page | **Complete** for basic add/remove | `[slug].tsx` |
| Staff read item response (PHI) | `GET …/items/:itemId/response` + `canAccessPhi` | **Missing** | **Missing** | **Code-only** | `workflows.ts:22`; `workflowsController.ts:534-573`; `api-client/workflows.ts` has no method |
| Default delivery app Care for patient intake | `deliveryApp` default **`apex`** | Optional on create | **Not exposed** | **Partial / doc drift** | `workflowAssignmentService.ts:81`; docs imply Care for patients |

### 3.4 Questionnaire platform (FEAT-26)

| Doc claim | API | api-client | UI | Status | Evidence |
| --------- | --- | ---------- | -- | ------ | -------- |
| Catalog list/detail | `GET /api/questionnaires`, `GET …/:slug/:version` | Yes | Admin list/detail | **Complete** | `questionnaires.ts`; admin routes |
| Create draft | `POST /api/questionnaires` | Yes | Hook only, **no UI** | **Partial** | `useCreateQuestionnaireDraft` unused outside hook |
| Publish / deprecate | POSTs | Yes | Detail buttons | **Complete** | `[version].tsx` |
| Admin test runner | `POST …/test-response` | Yes | Inline runner | **Complete** | `[version].tsx` |
| Guest test assignment + surface | `POST /api/questionnaires/test-assignment` | Yes | Dialog (care/apex) | **Partial** — API always returns `grantToken`; UI only shows `devLinkUrl` (dev/test) | `questionnaires.ts:364-368`; `GuestTestLinkDialog.tsx` |
| List responses (`includeTest`) | `GET …/:slug/responses?orgSlug=` | **Missing orgSlug** | Calls without orgSlug | **Partial / broken** | API `questionnaires.ts:151-160`; client `questionnaires.ts:49-52` |
| Response detail (answers/scores) | `GET …/responses/:id?orgSlug=` + `canAccessPhi` if PHI | **Missing orgSlug** | Detail page | **Partial / broken** | API `210-237`; client `53`; `responses/[responseId].tsx` |
| Delete test response | `DELETE …/responses/:id` | Yes | Hook only, **no UI** | **Partial** | `useDeleteTestResponse`; delete has no org scope |
| Schema types / scoring / conditional | Zod + scoring service | — | `QuestionnaireRunner` + Mini-Cog custom | **Complete** for launch types | `packages/types/schemas/questionnaires.ts`; `core-ui/.../questionnaire` |
| Launch instruments THI/DHI/Mini-Cog draft+PHI | Seeded draft | Admin can test | Publish gated by licensing (process) | **Complete** as draft seed | migration `0035`; docs §9 |
| Stub defs `stub-consulting` / `stub-patient-intake` | Published empty `{version, fields:[]}` | — | Selectable in staff picker | **Stub** | migration `0031`; scoring bypasses legacy stub schema |
| `staff_proxy` grant type | In types enum | — | — | **Doc/type-only** | `packages/types/src/workflows.ts` — no API implementation |

### 3.5 Prior audit “Care/Apex are stubs”

| Claim | Re-verify | Status |
| ----- | --------- | ------ |
| `docs/audit-ui.md` / `docs/audit.md` outscope Care/Apex as stubs | Both apps ~390-line `App.tsx` + verify form; wire all 8 guest API methods; use shared renderer | **Stale docs** — treat prior claim as outdated. Remaining stubs are **questionnaire content** (`stub-*` definitions), not the SPAs. |

---

## 4. Security findings

### GQ-001 — PHI items permanently gated when verification policy is `none`

- **Severity:** High (functional lockout with compliance workaround risk)
- **Category:** AuthZ / verification logic
- **Issue:** `gated = definition.isPhi && !verified` ignores `verificationPolicy === 'none'` and `grant.verificationRequired`. Claim sets `verifiedAt` only for kiosk/test. Care/Apex show Verify UI when items are gated, but `canSubmitGuestVerify` returns false for policy `none`, so the Verify button never enables. API `POST /guest/verify` would accept policy `none` with an empty body, but the SPA never calls it.
- **Impact:** Default staff create policy is `none`. Any real PHI questionnaire assigned with that default cannot be opened by the guest. Operators may “fix” by weakening policy incorrectly, or patients are stuck.
- **Evidence:** `guestPacketService.ts:40,58-59`; `guest.ts:115-116`; `packages/types/src/guestVerifySubmit.ts:29`; `apps/web/.../workflows/index.tsx:31`; Care `App.tsx:173`, `GuestVerifyForm.tsx`.
- **Prior audit:** Not covered (Care/Apex were out of scope).
- **Confidence:** Confirmed

### GQ-002 — Operator response list/detail client lag behind AUDIT-011 `orgSlug`

- **Severity:** High (completeness + PHI ops path)
- **Category:** Incomplete wiring / multi-tenant
- **Issue:** Server remediates cross-tenant operator listing by requiring `orgSlug` and scoping `ownerOrgId`. Client and admin UI still call without it → always 400. Documented API table in `questionnaire-platform.md` still omits `orgSlug`.
- **Impact:** Platform operators cannot use the intended PHI response review UI. Increases pressure to use ad-hoc/DB access; AUDIT-011 remediation is incomplete end-to-end.
- **Evidence:** `apps/api/src/routes/questionnaires.ts:151-160,210-219`; `packages/api-client/src/questionnaires.ts:49-53`; `useQuestionnaires.ts:26-41`; admin `responses.tsx` / `responses/[responseId].tsx`.
- **Prior audit:** AUDIT-011 struck as remediated **server-side only**.
- **Confidence:** Confirmed

### GQ-003 — Staff workflow item-response PHI read: no client, no audit

- **Severity:** High
- **Category:** Audit logging / incomplete wiring
- **Issue:** `getItemResponse` returns `answers` for assignment items, enforces `canAccessPhi` for PHI defs, but does not emit `QUESTIONNAIRE_RESPONSE_READ` (unlike operator `getResponse`). No api-client method; staff UI never displays answers/scores on `/workflows/:slug`.
- **Impact:** Clinic staff cannot review guest-submitted PHI in-product; if the API is called via other means, PHI read is invisible in audit_log.
- **Evidence:** `workflowsController.ts:534-573`; `routes/workflows.ts:22`; `packages/api-client/src/workflows.ts` (no `getItemResponse`); `[slug].tsx` shows item titles/status only.
- **Prior audit:** AUDIT-002 theme (PHI reads unaudited); this specific route not called out.
- **Confidence:** Confirmed

### GQ-004 — Guest PHI item GET not audited

- **Severity:** High
- **Category:** Audit logging (HITRUST)
- **Issue:** Guest draft save, submit, claim, verify are audited via `actor_grant_id`. `GET /guest/packet` and `GET /guest/items/:itemId` (PHI answers) are not.
- **Impact:** Access-to-PHI evidence incomplete for guest actors.
- **Evidence:** `guest.ts:267-312` (no `recordGuestAuditEvent`); contrast `314-345`, `399-414`.
- **Prior audit:** Related to AUDIT-002 “mutations better than access”; guest GET not listed.
- **Confidence:** Confirmed

### GQ-005 — Knowledge-factor path unusable from staff UI (forces weaker policies)

- **Severity:** High
- **Category:** Verification / product completeness
- **Issue:** Docs mark `knowledge_and_otp` as PHI remote-intake default. Staff create UI offers knowledge policies but never sets `subjectPatientId`. `verifyKnowledgeForGrant` returns false when null. No create-time validation that knowledge policies require a patient.
- **Impact:** Remote PHI packets created from UI cannot complete knowledge verification; practical fallback is `email_otp` or broken `none` (GQ-001).
- **Evidence:** `workflows/index.tsx:57-64`; `workflowAssignmentService.ts:80`; `guestVerificationService.ts:121`; `docs/guest-workflow-platform.md` verification table.
- **Confidence:** Confirmed

### GQ-006 — Guest session ID not regenerated on claim

- **Severity:** Medium
- **Category:** Session fixation
- **Issue:** Staff auth regenerates session on login (`auth.ts` `regenerateSession`). Guest claim writes grant fields into the existing express-session without `session.regenerate`.
- **Impact:** If an attacker can fixate `quiver.guest.sid` before victim claim, they may inherit the authenticated guest session (bounded by idle TTL and grant).
- **Evidence:** `guest.ts:111-121` vs `apps/api/src/routes/auth.ts:75-81,250,348`.
- **Confidence:** High Confidence

### GQ-007 — Raw magic-link / grant tokens returned outside email channel

- **Severity:** Medium
- **Category:** Secrets / bearer tokens
- **Issue:** (a) `POST /api/questionnaires/test-assignment` always returns `grantToken` (raw bearer) in all environments. (b) Kiosk endpoint always returns `handoffUrl` containing `?t=` token (intentional for device handoff). (c) Staff issueGrant returns `devLinkUrl` only in dev/test.
- **Impact:** Tokens appear in browser network panels, logs, and support tooling; reusable until grant caps/expiry (magic link max 50 uses).
- **Evidence:** `questionnaires.ts:364-368`; `workflowsController.ts:297-303,378-381`; types `CreateTestAssignmentResponse.grantToken`.
- **Confidence:** Confirmed

### GQ-008 — Staff `/workflows` and admin questionnaire response routes not SPA-PHI-gated

- **Severity:** Medium
- **Category:** Defense in depth
- **Issue:** `PHI_FEATURE_KEYS` omits `guest-workflow-access`. `/workflows` is only feature-gated. Admin questionnaire response routes sit under `AdminGate` but **not** `RequirePhiAccess` (API still enforces `canAccessPhi` on PHI detail). Workflows list exposes recipient names (PII) to any feature-enabled user without PHI flag.
- **Impact:** UI may render PHI/PII shells for principals with `canAccessPhi === false` until API 403; inconsistent with CDR/Bullseye SPA pattern.
- **Evidence:** `apps/web/src/lib/phiFeatures.ts:4-8`; `App.tsx:270-273,323-335` vs clinical routes wrapped in `RequirePhiAccess`.
- **Confidence:** Confirmed

### GQ-009 — `DELETE` test questionnaire response lacks org scope

- **Severity:** Medium
- **Category:** Multi-tenant / operator blast radius
- **Issue:** After AUDIT-011, list/get require org scope; `deleteTestResponse` loads by id + `isTest` only. Operator can delete another tenant’s test response by numeric id. No UI today, but API is live.
- **Evidence:** `questionnaireCatalogService.ts:187-192`; router `DELETE /responses/:id`.
- **Confidence:** Confirmed

### GQ-010 — Default `GUEST_APP_ORIGINS` includes both test and prod hosts

- **Severity:** Medium
- **Category:** CORS misconfiguration risk
- **Issue:** If `GUEST_APP_ORIGINS` is unset, defaults allow localhost + `care/apex.arwaud.com` + `care/apex.arrowaud.io` for `/guest` credentialed CORS.
- **Impact:** Misconfigured deploy may accept guest SPA origins from the wrong environment.
- **Evidence:** `env.ts:164-167`.
- **Confidence:** Confirmed (config risk; production may override)

### GQ-011 — Email OTP hash compared without `timingSafeEqual`

- **Severity:** Medium
- **Category:** Crypto hygiene
- **Issue:** `verifyEmailOtp` uses `===` on SHA-256 hex digests. Practical exploitability is low (hex of hash), but not constant-time.
- **Evidence:** `guestVerificationService.ts:57`; `tokenUtils.ts:14-15`.
- **Confidence:** Confirmed

### GQ-012 — Issue grant can persist grant then fail on missing email

- **Severity:** Medium
- **Category:** Logic / abuse surface
- **Issue:** `createMagicLinkGrant` runs before `recipientEmail` check when `deliveryMethod === 'email'`. Failure returns 400 after grant row exists (and draft may already be marked issued).
- **Impact:** Orphan active grants; staff may believe issue failed while token is live (if they captured `devLinkUrl` in non-prod) or DB contains unexpected grants.
- **Evidence:** `workflowsController.ts:243-269`.
- **Confidence:** Confirmed

### GQ-013 — Magic-link token in URL query string

- **Severity:** Low
- **Category:** Token leakage
- **Issue:** Links are `{origin}/g/{slug}?t={token}`. Browser history, screenshots, and Referer (if third-party assets ever load) can leak bearer tokens. Mitigations: hashed-at-rest, use caps, host-only session after claim.
- **Evidence:** `env.ts:207-212`; Care `ClaimPage` reads `params.get('t')`.
- **Confidence:** Confirmed (design tradeoff)

### GQ-014 — Guest SPA home / verify surfaces internal testing cues

- **Severity:** Low
- **Category:** Stub content / patient messaging
- **Issue:** Care/Apex home copy mentions “test handoff URL from the platform catalog.” Verify form can render `Dev code: …` when API returns `devCode` (dev/test only).
- **Impact:** Confusing/unprofessional if patients hit `/`; `devCode` UI is inert in prod if env is correct.
- **Evidence:** Care/Apex `App.tsx:50-51`; `GuestVerifyForm.tsx:98-100`; `guest.ts:165-167`.
- **Confidence:** Confirmed

### GQ-015 — Concurrent draft LWW

- **Severity:** Low / Info
- **Category:** Integrity
- **Issue:** Documented last-writer-wins; still open as AUDIT-023.
- **Evidence:** `docs/guest-workflow-platform.md`; draft save overwrites `answers`.
- **Prior audit:** AUDIT-023 open.
- **Confidence:** Confirmed

### GQ-016 — Published stub PHI intake definition with empty schema

- **Severity:** Info
- **Category:** Stub content
- **Issue:** `stub-patient-intake` is **published**, `is_phi=1`, schema `{ version: 1, fields: [] }`. Assignable to real patients; runner shows empty placeholder. Staff picker fallback incorrectly labels missing stubs as non-PHI.
- **Evidence:** migration `0031` seed; `QuestionnaireRunner` empty-state; `workflows/index.tsx:48-53`.
- **Confidence:** Confirmed

### GQ-017 — Identity docs omit guest auth model

- **Severity:** Info
- **Category:** Doc drift / compliance narrative
- **Issue:** `identity-and-auth-architecture.md` / operations docs do not describe guest cookies, grants, or verification. Reviewers following only identity docs miss the PHI guest surface.
- **Evidence:** grep empty for guest/magic-link in those files; guest docs are separate.
- **Confidence:** Confirmed

### Remediation status vs `docs/audit.md` (guest-relevant)

| Finding | Prior status | 2026-08-11 re-check |
| ------- | ------------ | ------------------- |
| AUDIT-005 knowledge lockout | Struck | **Remediated** in code |
| AUDIT-006 in-memory rate limits | Open (fleet-wide) | Guest claim/verify now use `TypeOrmRateLimitStore` — **improved for guest**; broader AUDIT-006 may remain for other limiters |
| AUDIT-010 claim TOCTOU | Struck | **Remediated** (`tryIncrementGrantUse`) |
| AUDIT-011 operator responses cross-tenant | Struck | **Server remediated; client/UI not** (GQ-002) |
| AUDIT-015 guest feature gate | Struck | **Remediated** on claim |
| AUDIT-016 recipientName before verify | Struck | **Remediated** |
| AUDIT-023 draft LWW | Open | Still open (GQ-015) |

---

## 5. Logical / functional gaps

1. **Policy `none` + PHI dead-end (GQ-001)** — highest user-visible break in the pilot path.
2. **Knowledge policies selectable without patient (GQ-005)** — verify always fails.
3. **Default `deliveryApp = apex`** while patient intake docs point at Care; staff UI cannot choose surface for real assignments (only guest **test** assignment dialog can).
4. **Operator response screens always error** until orgSlug wiring (GQ-002).
5. **No staff view of submitted answers/scores** on workflow assignment detail despite API (GQ-003).
6. **Create draft / delete test response** APIs + hooks without admin UI.
7. **Docs drift:** `questionnaire-platform.md` API table omits `orgSlug` and `DELETE /responses/:id`; `audit-ui.md` still calls Care/Apex stubs; guest TTLs/constants doc is accurate for wired env vars.
8. **Issue-grant email failure ordering (GQ-012)** — orphan grants / misleading errors.
9. **`staff_proxy` grant type** declared, unimplemented.
10. **Non-PHI items skip verification** even when assignment policy requires OTP/knowledge — only `isPhi` items gate. May be intentional; docs emphasize gated PHI items. Mixed packets can complete non-PHI portion without step-up.
11. **Requirements SharePoint trees** referenced by questionnaire docs are not in this clone — could not cross-check FR IDs against code.

---

## 6. Recommended next checks (out of scope)

1. **Runtime soak** of Care/Apex against test deploy: claim → email OTP → PHI submit → staff visibility once GQ-002/GQ-003 fixed.
2. **HITRUST control mapping** for guest actor audits (`actor_grant_id`) vs staff PHI read controls — extend to GET paths.
3. **Email/SMS delivery security** (SES config, link branding, reminder content) and whether tokens appear in email logs.
4. **Kiosk physical threat model** (shared device, auto-verify on claim, handoff URL display in toast).
5. **Publish gate enforcement** for licensed instruments (THI/DHI/Mini-Cog) — process vs technical block.
6. **Expand identity-and-auth docs** to include guest session model for certification evidence.
7. **React Query cache / org-switch** interactions if staff workflow PHI views are added (AUDIT-021-adjacent patterns from prior audit).
8. **Infra review** of `GUEST_APP_ORIGINS` / cookie flags per environment (not in this tree).
9. **Penetration test** focusing on grant token reuse, claim rate limits under multi-task ECS, and knowledge-factor lockout bypass via grant rotation.

---

## Appendix A — Route inventory (quick reference)

### `/guest/*` (cookie `quiver.guest.sid`, no Passport)

| Method | Path | Auth |
| ------ | ---- | ---- |
| POST | `/guest/claim` | Public token |
| POST | `/guest/verify/email/start` | Guest session |
| POST | `/guest/verify` | Guest session |
| GET | `/guest/packet` | Guest session |
| GET | `/guest/items/:itemId` | Guest + PHI verify gate |
| PUT | `/guest/items/:itemId/response` | Guest + PHI verify gate |
| POST | `/guest/items/:itemId/submit` | Guest + PHI verify gate |
| POST | `/guest/logout` | Guest session |

### `/api/workflows/*` (staff session + `guest-workflow-access` or operator)

Definitions, assignments CRUD-ish, grants, remind, kiosk, revoke, **item response GET**.

### `/api/questionnaires/*` (staff session + `requireOperator`)

Catalog lifecycle, responses list/detail (orgSlug), test-response, test-assignment, delete test response.

---

## Appendix B — File index (primary)

- `apps/api/src/routes/guest.ts`
- `apps/api/src/routes/workflows.ts`
- `apps/api/src/routes/questionnaires.ts`
- `apps/api/src/services/guest/*`
- `apps/api/src/controllers/workflowsController.ts`
- `apps/care/src/{App,GuestVerifyForm,guestApi}.tsx`
- `apps/apex/src/{App,GuestVerifyForm,guestApi}.tsx`
- `apps/web/src/routes/workflows/*`
- `apps/web/src/routes/admin/questionnaires/*`
- `packages/api-client/src/{guest,workflows,questionnaires}.ts`
- `packages/types/src/{workflows,guestVerifySubmit,api/guest,api/workflows,api/questionnaires,schemas/questionnaires}.ts`
- `packages/core-ui/src/components/questionnaire/*`
- `docs/guest-workflow-platform.md`, `docs/questionnaire-platform.md`
