> **This file is a findings log, not the architecture contract.** Agents and implementers: do **not** implement new behavior from this file. The live identity, session, guard, and audit contract is [docs/identity-and-auth-architecture.md](../identity-and-auth-architecture.md) §6–§8, reached from [AGENTS.md](../../AGENTS.md). Use this document to see what is still open, not to learn how the system works.

# Quiver Application Security Audit

**Original audit:** 2026-08-05  
**Re-verified:** 2026-08-20 (every finding re-checked against the live tree)  
**Scope:** `apps/api`, `apps/web`, `packages/api-client`, `packages/core-ui`, `packages/types`  
**Out of scope:** `apps/apex`, `apps/care`, `apps/ztheme`, `infra/` Terraform, GitHub Actions — except where re-verification needed deployed config to settle a finding (AUDIT-019)  
**Depth:** Security and multi-tenant / PHI isolation traced end-to-end; race conditions, reliability, performance, and accessibility covered with a lighter pass  
**Method:** Code-path verification against the live tree (not file-in-isolation review). Findings labeled **Needs Verification** were not fully exercised at runtime.

**Convention — this is a live open-findings document.** Findings confirmed remediated are **deleted**, not struck through. The full historical record lives in git history (`git log --follow docs/dev/audit.md`). A finding that reappears is filed under a **new** ID rather than resurrected under the old one, so IDs are never reused. Partially remediated findings stay, rewritten to describe only the residual gap, with severity adjusted to the residual risk.

**Related:** [craftsmanship-audit.md](craftsmanship-audit.md) · [audit-ui.md](audit-ui.md) · [access-control-audit.md](access-control-audit.md) · [engineering-standards.md](engineering-standards.md)

---

## Executive summary

The 2026-08-05 audit raised 27 findings, of which 20 were subsequently marked remediated. The 2026-08-20 re-verification confirmed **16 of those 20 fixes are genuinely complete** and deleted them from this document. **Four were marked remediated but are only partially so** — they remain below with corrected scope and severity. That gap between claimed and actual remediation is the most useful output of the re-verification.

The original headline risks are closed. PHI redaction for non-PHI cross-org contexts is enforced by router-level `requirePhiAccess()` on CDR patient routes and by `canPhi`-aware serializers on billing (AUDIT-001). PHI reads are now audited (AUDIT-002). The SPA resets its React Query cache and hard-navigates on both org switch and logout, and org-scoped query keys carry `orgSlug` (AUDIT-004, AUDIT-020). Rate limits share a MySQL-backed store across tasks (AUDIT-006), Helmet is mounted (AUDIT-007), sessions regenerate at login (AUDIT-008), Cognito refresh tokens are encrypted at rest with AES-256-GCM (AUDIT-009), and guest claim increments are atomic (AUDIT-010).

What remains is narrower and mostly about **coverage rather than mechanism**: the PHI middleware exists and works but is not mounted on every PHI-bearing router (AUDIT-003), impersonation still hardcodes PHI elevation rather than deriving it (AUDIT-013), the guest feature flag is enforced at claim but not on post-claim routes (AUDIT-015), the API client gained a timeout but still casts responses without runtime validation (AUDIT-018), `trust proxy` is set correctly in both deployed environments but has no boot assert to catch a misconfigured one (AUDIT-019), and operator-authored Markdown is still rendered without sanitization (AUDIT-021) — the only finding with no remediation at all.

| Severity      | Count |
| ------------- | ----- |
| Critical      | 0     |
| High          | 0     |
| Medium        | 1     |
| Low           | 5     |
| Informational | 2     |

---

## Architecture (request path, as verified 2026-08-20)

```mermaid
flowchart TD
  Req["HTTP /api/*"] --> Helmet[helmet baseline headers]
  Helmet --> Sess[Session + Passport]
  Sess --> Prin[createPrincipalMiddleware]
  Prin --> Imp[createImpersonationMiddleware]
  Imp --> OrgCtx[createOrgContextMiddleware]
  OrgCtx --> Guard{Route guard}
  Guard -->|requireFeature| Feat[resolveEffectiveFeatures]
  Guard -->|requireOperator| Op[isOperator]
  Feat --> Phi{requirePhiAccess mounted?}
  Op --> H[Handler]
  Phi -->|"CDR patients, bullseye, arrow speech"| PhiGuard[403 if canAccessPhi false]
  Phi -->|"workflows, questionnaires"| Inline[inline canAccessPhi check]
  PhiGuard --> H
  Inline --> H
  H --> Audit[audit log incl. PHI reads]
  Audit --> Resp[Response]
```

Guest traffic mounts separately at `/guest` with its own session cookie and does not use the staff principal stack. The `guest-workflow-access` feature is checked at claim time only.

---

## Findings

Findings are ordered by severity, then by category.

---

### AUDIT-003 — `requirePhiAccess` is mounted on some PHI routers but not all; `requireAdmin` / `requireOrgType` remain unmounted

- **Severity:** Medium (was High; the middleware is now mounted on the highest-risk routers)
- **Category:** Security
- **Location:**
  - Mounted: [`apps/api/src/routes/cdr.ts`](../../apps/api/src/routes/cdr.ts) lines 42–43, 55–56 (patient routes only) · [`apps/api/src/routes/bullseye.ts`](../../apps/api/src/routes/bullseye.ts) lines 9–11 · [`apps/api/src/routes/arrowSpeechIndex.ts`](../../apps/api/src/routes/arrowSpeechIndex.ts) lines 9–11
  - Not mounted, relies on inline checks: [`apps/api/src/controllers/workflowsController.ts`](../../apps/api/src/controllers/workflowsController.ts) lines 563–571 · [`apps/api/src/routes/questionnaires.ts`](../../apps/api/src/routes/questionnaires.ts) lines 234–236
  - Still unmounted anywhere: `requireAdmin` (29–48) and `requireOrgType` (77–99) in [`apps/api/src/services/authz/withinOrg.ts`](../../apps/api/src/services/authz/withinOrg.ts)
  - Intentionally ungated: CDR invoice / payment / line-item routes ([`apps/api/src/routes/cdr.ts`](../../apps/api/src/routes/cdr.ts) lines 44–48) redact patient identity in serializers instead
- **Issue:** The original finding was that `requirePhiAccess` was mounted nowhere. It is now mounted on CDR patient, Bullseye, and Arrow Speech routers — the paths that carry the most PHI. Workflows and questionnaires still enforce PHI inline in controller bodies. `bullseye.simulator` has a web-side `RequirePhiAccess` guard but no API-side one. `requireAdmin` and `requireOrgType` are dead code: exported, unit-tested, mounted on zero routes.
- **Impact:** The systemic risk is reduced but not eliminated. A new PHI-bearing route added to the workflows or questionnaires routers inherits no PHI guard from its router and will leak unless the author remembers the inline check. The web/API asymmetry on `bullseye.simulator` means the API is the weaker of the two enforcement points.
- **Evidence:** `requirePhiAccess` appears in three route files; grep for `requireAdmin` / `requireOrgType` outside `withinOrg.ts` and its tests returns only test files.
- **Reproduction:** Inspect the workflows and questionnaires routers — no `requirePhiAccess()` in the middleware chain; PHI protection is a conditional inside the handler.
- **Recommended fix:** Mount `requirePhiAccess()` at the router level for workflows and questionnaires so the guard is structural rather than remembered, keeping the inline checks as defence in depth. Add the API-side PHI guard to `bullseye.simulator` to match the web guard. Either mount `requireAdmin` / `requireOrgType` where they belong or delete them — dead authz helpers invite false confidence.
- **Confidence:** Confirmed

---

### AUDIT-013 — Impersonation still hardcodes `canAccessPhi = true` rather than deriving it

- **Severity:** Low (was Medium; the two compensating controls the original finding asked for are in place)
- **Category:** Security
- **Location:** [`apps/api/src/middleware/impersonation.ts`](../../apps/api/src/middleware/impersonation.ts) lines 124–128
- **Issue:** While impersonating, the rebuilt principal unconditionally sets `canAccessPhi = true`, regardless of whether the target user would have PHI access on their own. The original finding asked for three things: document it as intentional break-glass, audit every PHI read during impersonation, and optionally derive the flag from target policy. The first two are done — there is an explanatory comment at the assignment, `phiElevated` is surfaced to the SPA ([`meController.ts`](../../apps/api/src/controllers/meController.ts) line 133, [`sessionPrincipal.ts`](../../apps/api/src/services/auth/sessionPrincipal.ts) line 166) and displayed in the impersonation banner ([`ShellSelector.tsx`](../../apps/web/src/shells/ShellSelector.tsx) line 178), and PHI reads are audited per AUDIT-002. The third was not done.
- **Impact:** Support impersonation grants full PHI visibility into the target org even when the impersonated user has none. This is now a visible, audited, documented break-glass rather than a silent elevation, which is the material improvement. The residual risk is that "see the UI as this user" and "see all PHI in this org" remain the same operation.
- **Evidence:** `p.canAccessPhi = true` is unconditional after target resolution; the preceding comment marks it deliberate. Cross-referenced as resolved-by-surfacing in [access-control-audit.md](access-control-audit.md) C9.
- **Reproduction:** Impersonate a non-admin user in a practice and call CDR patient detail — PHI is returned and the session reports `phiElevated: true`.
- **Recommended fix:** Either accept and close this permanently as product-intended break-glass, or derive `canAccessPhi` from the target's own effective access and require an explicit elevation step (with its own audit action) when an operator needs more. Do not leave it as an unresolved "optionally".
- **Confidence:** Confirmed

---

### AUDIT-015 — `guest-workflow-access` is enforced at claim but not on post-claim guest routes

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/routes/guest.ts`](../../apps/api/src/routes/guest.ts) lines 84–92 (claim, gated via `isFeatureEnabledForOrg`) · [`apps/api/src/app.ts`](../../apps/api/src/app.ts) line 299 (mount, ungated) · post-claim routes `/packet`, `/verify`, and item read/write in the same router · [`docs/guest-workflow-platform.md`](../guest-workflow-platform.md) lines 50–53
- **Issue:** The original finding was that the entire `/guest` surface ignored the org feature flag. Claim now checks `isFeatureEnabledForOrg(ownerOrgId, 'guest-workflow-access')` and returns a generic invalid-link problem when disabled. Routes reached _after_ a successful claim do not re-check, so an already-claimed guest session keeps working if the feature is disabled mid-flight.
- **Impact:** Disabling the feature for an org stops new claims but does not terminate guest sessions already in progress. This is defensible — arguably desirable — for patients mid-questionnaire, but it is currently an emergent property of where the check sits rather than a stated policy.
- **Evidence:** `isFeatureEnabledForOrg` appears once in the guest router, on the claim path. No feature resolution in the packet or verify handlers.
- **Reproduction:** Claim a grant, disable `guest-workflow-access` for the owner org, then continue calling `/guest/packet` — requests still succeed.
- **Recommended fix:** Decide and document the intended behaviour. If in-flight sessions should survive a feature flip, say so in the guest platform doc and treat this as closed. If not, check the flag in the guest principal resolver so it applies to every post-claim route uniformly.
- **Confidence:** Confirmed

---

### AUDIT-018 — API client has a timeout but still casts responses without runtime validation

- **Severity:** Low
- **Category:** Reliability / Security
- **Location:** [`packages/api-client/src/client.ts`](../../packages/api-client/src/client.ts) lines 70, 268–278 (timeout), line 293 (unvalidated cast)
- **Issue:** The original finding paired two problems. The timeout is fixed — a 30-second default `AbortSignal` is composed into every request via `composeAbortSignal`. The second half is not: successful response bodies are still `JSON.parse(bodyText) as T` with no schema check. Runtime validation via `parseWithSchema` exists but is used only in `auth.ts` and `cdr.ts`.
- **Impact:** No direct auth bypass. Schema drift between API and client surfaces as confusing downstream behaviour rather than a clear error at the boundary, and the type system reports safety it has not verified. Most exposed on PHI and session payloads, where a silently missing field can render as blank rather than as an error.
- **Evidence:** `as T` cast at the parse site; `parseWithSchema` imported in two of ~37 client modules.
- **Reproduction:** Point the client at a response missing a required field — the cast succeeds and the shape error surfaces later in React rendering.
- **Recommended fix:** Validate at least session, feature-access, and PHI-bearing payloads with the shared Zod schemas already in `@quiver/types`. Extending `parseWithSchema` to every module is the ideal; the ordering should follow blast radius. Tracked from the craftsmanship side as CRAFT-023 in [craftsmanship-audit.md](craftsmanship-audit.md).
- **Confidence:** Confirmed

---

### AUDIT-019 — `trust proxy` is set in both deployed environments but has no boot assert

- **Severity:** Low
- **Category:** Security
- **Location:** [`apps/api/src/app.ts`](../../apps/api/src/app.ts) lines 159–161 · [`infra/envs/test/ecs_service.tf`](../../infra/envs/test/ecs_service.tf) line 88 · [`infra/envs/prod/ecs_service.tf`](../../infra/envs/prod/ecs_service.tf) line 91
- **Issue:** The original finding recorded this as an unverified deploy-config risk. Re-verification settled it: `TRUST_PROXY = "1"` is set in the task environment for **both** test and prod, so `req.ip` should reflect the real client and per-IP rate limits should work as intended. What is still missing is the boot assert the original fix recommended — the app starts happily with `TRUST_PROXY` unset in a production-like environment, silently collapsing every client into one rate-limit bucket.
- **Impact:** Currently correct in both environments, so this is latent rather than live. A new environment, a task-definition edit, or a Terraform apply that drops the variable would degrade rate limiting with no signal. The failure is silent and would present as either ineffective limits or mass false-positive 429s.
- **Evidence:** Conditional `app.set('trust proxy', 1)` guarded on the env var; both env task definitions set it; no assert or warning on the unset path in non-dev.
- **Reproduction:** Start the API with `ENV_NAME=test` and no `TRUST_PROXY` — boot succeeds and `req.ip` reports the load balancer address.
- **Recommended fix:** Fail fast (or at minimum log at error level) when `TRUST_PROXY` is unset and the environment is not dev. This belongs with the boot-time config validation described as CRAFT-006 in [craftsmanship-audit.md](craftsmanship-audit.md).
- **Confidence:** Confirmed (code and deployed Terraform both read)

---

### AUDIT-021 — Operator docs Markdown / Mermaid XSS surface

- **Severity:** Low
- **Category:** Security
- **Location:** [`packages/core-ui/src/components/markdown/markdown-view.tsx`](../../packages/core-ui/src/components/markdown/markdown-view.tsx) lines 200–206 · [`mermaid.tsx`](../../packages/core-ui/src/components/markdown/mermaid.tsx) lines 44, 96
- **Issue:** Operator-authored markdown is rendered with `ReactMarkdown` + `remark-gfm` and no sanitizer. Mermaid output is injected via `dangerouslySetInnerHTML`, mitigated only by `securityLevel: 'strict'`. **This is the one finding from the original audit with no remediation in code** — neither DOMPurify nor `rehype-sanitize` was added.
- **Impact:** Stored XSS if a compromised operator account publishes hostile markdown or mermaid that escapes the renderer. Blast radius is limited to other platform operators viewing the docs route, but operator sessions are the highest-privilege sessions in the system, which is what keeps this on the list despite the narrow reach.
- **Evidence:** No `dompurify` or `rehype-sanitize` dependency or import in `packages/core-ui`; `dangerouslySetInnerHTML` still present in `mermaid.tsx`.
- **Reproduction:** As an operator, publish a docs page with crafted markdown or mermaid, then view it as another operator.
- **Recommended fix:** Add `rehype-sanitize` to the markdown pipeline (or DOMPurify on the rendered HTML) and keep authorship operator-only. Track Mermaid version advisories, since `securityLevel: 'strict'` is the only current control on that path.
- **Confidence:** High Confidence (risk is conditional on malicious operator content)

---

### AUDIT-023 — Concurrent guest draft saves are last-writer-wins

- **Severity:** Informational
- **Category:** Race Condition
- **Location:** Guest draft/submit paths; documented in [`docs/guest-workflow-platform.md`](../guest-workflow-platform.md) line 33
- **Issue:** Documented v1 policy: last-writer-wins on autosave, no soft lock. Concurrent tabs or devices can overwrite each other's drafts.
- **Impact:** Lost form answers for patients using multiple devices — data integrity, not confidentiality.
- **Evidence:** The operator doc states the policy explicitly; re-verified as still current.
- **Reproduction:** Open the same guest item in two browsers, save different drafts; the last save wins.
- **Recommended fix:** Accepted for v1. If it becomes a support burden, add `updatedAt` optimistic concurrency on `PUT .../response`.
- **Confidence:** Confirmed

---

### AUDIT-024 — CSRF mitigated by SameSite + CORS allowlist, with no CSRF token

- **Severity:** Informational
- **Category:** Security
- **Location:** [`apps/api/src/app.ts`](../../apps/api/src/app.ts) — session cookie `sameSite: 'lax'`; CORS via `isCorsOriginAllowed`
- **Issue:** No synchronizer CSRF token. Cross-origin credentialed requests require an allowlisted Origin, and `SameSite=lax` blocks cross-site cookie sends on POST from other sites.
- **Impact:** Residual CSRF risk is low for current browsers given the CORS allowlist plus `SameSite`. The exposure would grow if a classic HTML form were ever served from the API host, since that path bypasses CORS.
- **Evidence:** Cookie configuration and CORS callback re-read during verification; unchanged.
- **Reproduction:** From a disallowed origin, a credentialed `fetch` to `/api/*` fails CORS; a form POST from a third-party site omits the cookie under Lax.
- **Recommended fix:** Accepted as-is. Revisit if cookie-authenticated form posts are ever added on the API host.
- **Confidence:** High Confidence

---

## Systemic themes

1. **The mechanisms landed; the coverage is uneven.** Every structural control the original audit asked for now exists — PHI middleware, read auditing, a shared rate-limit store, Helmet, session regeneration, refresh-token encryption, atomic claims. The residual findings are almost entirely about applying an existing mechanism everywhere it belongs rather than building anything new (AUDIT-003, AUDIT-015, AUDIT-018).

2. **Guards mounted at the router are durable; checks written inside handlers are not.** CDR patient routes are safe because the router enforces PHI. Workflows and questionnaires are safe because someone remembered an `if`. The first survives a new route being added; the second does not. This is the single most transferable lesson from the remediation round.

3. **Latent config risk replaced live config risk.** `TRUST_PROXY` is set correctly in both environments today, so AUDIT-019 stopped being a live defect and became an unguarded invariant. Config that must be right but is never asserted is a recurring shape here, and it is why boot-time validation is a standing rule rather than a one-off fix.

4. **Impersonation is now honest about what it does.** The elevation is unchanged, but it is documented, surfaced to the UI as `phiElevated`, and audited. That is the difference between an invisible privilege escalation and a break-glass control.

5. **One finding never moved.** AUDIT-021 has had no code change. Low severity and operator-only reach are why it survived two rounds, which is exactly how low-severity findings become permanent.

---

## Priority remediation roadmap

| Priority | IDs                  | Theme                                                                                                                                          |
| -------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | AUDIT-003            | Mount PHI guards at the router for workflows and questionnaires; API-side guard for `bullseye.simulator`; delete or use the dead authz helpers |
| P1       | AUDIT-021            | Sanitize operator-authored markdown                                                                                                            |
| P2       | AUDIT-019            | Boot assert for `TRUST_PROXY` in non-dev environments                                                                                          |
| P2       | AUDIT-018            | Runtime response validation for session, feature-access, and PHI payloads                                                                      |
| P2       | AUDIT-013, AUDIT-015 | Settle both as explicit product decisions rather than open "optionally" items                                                                  |
| —        | AUDIT-023, AUDIT-024 | Accepted risks; revisit only if preconditions change                                                                                           |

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

Controls verified present as of 2026-08-20. The first group are the original audit's positive findings (previously AUDIT-025 through AUDIT-027), folded in here because they are controls to preserve rather than defects to fix.

**Authentication and tokens**

- OAuth `state` is HMAC-SHA256 with `timingSafeEqual` comparison and a 15-minute max age; `next` is restricted to path-relative SPA URLs or allowlisted hosts ([`oauthState.ts`](../../apps/api/src/services/auth/oauthState.ts), [`safeNextUrl.ts`](../../apps/api/src/services/auth/safeNextUrl.ts)).
- Guest magic-link tokens are 32-byte `randomBytes` base64url with only SHA-256 hashes stored; claim lookup is by hash ([`tokenUtils.ts`](../../apps/api/src/services/guest/tokenUtils.ts)).
- Sessions regenerate before `req.login` on both the OTP and OAuth callback paths, with encrypted refresh-token fields re-applied afterwards.
- Cognito refresh tokens are encrypted at rest with AES-256-GCM; plaintext is accepted only as a rollout fallback.
- Session cookies are `httpOnly`, `SameSite=lax`, `Secure` by default. Logout revokes the Cognito refresh token best-effort, destroys the session, and clears the cookie.

**Tenancy and PHI**

- Staff `/api` always runs principal, impersonation, and org-context middleware in that order.
- Customer-facing CDR, contacts, vendors, and locations queries scope by `effectiveOrgId` or an ops-scope org ID set.
- CDR source captures are loaded with an explicit `orgId` predicate.
- PHI reads on CDR patient, invoice, and payment paths write audit rows; `audit_log` is append-only.
- Guest item loads require `workflowAssignmentId: principal.assignmentId`, so there is no cross-assignment IDOR on numeric item ids.
- Guest packet withholds `recipientName` until step-up verification, except where policy is `none`.

**Abuse resistance and reliability**

- All production rate limiters use the MySQL-backed `TypeOrmRateLimitStore`, so limits hold across ECS tasks.
- Guest knowledge-factor verification persists failed attempts with a five-per-hour lockout, cleared on success.
- Guest claim increments use an atomic conditional `UPDATE ... WHERE use_count < max_uses`.
- Helmet supplies baseline security headers; CSP is deliberately disabled for the JSON-only API surface.
- Double-submit guards are widespread on admin mutations via `disabled={...isPending}` (sampled, not exhaustive). Server-side idempotency for grant issuance is still worth adding if duplicates ever appear in production.

**Client hygiene**

- Document downloads stream through an authenticated `GET /:slug/content` route with `DOCUMENT_CONTENT_READ` auditing; no presigned GET download URLs are minted.
- Document confirm compares the S3 `headObject` content type against the declared type after normalization.
- Org switch and logout both reset the React Query cache and hard-navigate; org-scoped query keys include `orgSlug`.
- The SPA stores no tokens or PHI in `localStorage` / `sessionStorage`, and no `console.*` PHI logging was found in `apps/web` or the client packages.

---

## Appendix: scope and limitations

- No dynamic penetration testing, dependency CVE scan, or full Terraform/IAM review was performed. Infrastructure posture is audited separately in [craftsmanship-audit.md](craftsmanship-audit.md) (CRAFT-024 onward).
- The 2026-08-20 re-verification was static code review plus deployed Terraform inspection. It did not exercise the fixes at runtime, so findings whose correctness depends on runtime behaviour (rate-limit store contention, session regeneration under concurrent logins) are confirmed by code path only.
- `infra/` encryption and bucket policies were confirmed to use the central CMK during the craftsmanship audit; SSE-S3 appears nowhere.
- `apps/apex` / `apps/care` guest delivery UIs remain out of scope; the guest **API** is in scope.
- Findings marked **Needs Verification** need environment confirmation or runtime reproduction beyond static analysis. No finding in the current set carries that label — AUDIT-019, the last one that did, was settled by reading the deployed task definitions.
