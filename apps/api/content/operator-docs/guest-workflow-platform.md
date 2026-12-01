# Guest Workflow Platform — Operator Constants

> Provisional defaults for INFRA-40 build-session decisions (see INFRA-40 §9).
> Last updated: 2026-06-26
>
> Guest is its own auth plane — separate cookie, `/guest` router, `GuestPrincipal`, and CloudFront apps for Care and Apex. That decision is ADR-0003.

## Time-to-live defaults

| Constant                          | Default                                 | Env override                                                                                                                                                   |
| --------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assignment completion deadline    | 14 days from issue                      | Set per assignment at create/issue                                                                                                                             |
| Guest session idle TTL            | 30 minutes (rolling touch)              | `GUEST_SESSION_MAX_AGE_MS` (wired in API `getGuestSessionMaxAgeMs`)                                                                                            |
| Kiosk idle                        | 5 minutes (rolling session TTL)         | Set on the kiosk session cookie at claim (`DEFAULT_KIOSK_IDLE_MS`); kiosk grants are single-claim (`max_uses = 1`) and revoked on logout or packet completion. |
| Kiosk grant TTL                   | 4 hours                                 | `GUEST_KIOSK_GRANT_TTL_MS` (wired in API `getGuestKioskGrantTtlMs` → `createKioskGrant`).                                                                      |
| Magic-link claim cap (`max_uses`) | 50 claims (abuse bound, not single-use) | Per grant at issue                                                                                                                                             |
| Guest email OTP TTL               | 15 minutes                              | Matches auth OTP pattern                                                                                                                                       |
| Guest verification attempt TTL    | 15 minutes                              | Same as email OTP                                                                                                                                              |

## Verification policy

| Policy              | Meaning                                  |
| ------------------- | ---------------------------------------- |
| `none`              | Link possession only                     |
| `email_otp`         | Email OTP to recipient                   |
| `knowledge`         | Knowledge factor vs `cdr_patient`        |
| `knowledge_and_otp` | Both factors (PHI remote intake default) |

**`none`:** Link possession only. Claiming the magic link (or kiosk / test grant) sets `verifiedAt` immediately; PHI items are not gated. Care/Apex do not show the verify form.

**Knowledge factors (PHI slice):** date of birth + last 4 digits of primary phone, matched against `cdr_patient` for the assignment's `subject_patient_id`. Source-agnostic (Suno or NOAH via CDR). Staff create/update **must** supply a subject patient (`subjectPatientSlug` or `subjectPatientId`) when the policy is `knowledge` or `knowledge_and_otp`; the API rejects those policies without a resolvable in-org patient.

**`WorkflowAssignment.recipientPhone`:** stored as E.164 when set (normalized in `workflowAssignmentService`). It is **not** used for delivery today (email / kiosk / link only) and is **not** the knowledge-factor source — verification always reads `cdr_patient.phone`. `recipientEmail` is normalized via `emailField` (trim + lowercase) on the same create/patch path.

**Lockout:** 5 failed verification attempts per grant per hour → uniform generic failure.

## Item & session policy

- **Submitted items:** locked after submit; not re-openable by recipient before packet completion.
- **Concurrent sessions:** last-writer-wins on autosave; no soft lock in v1.
- **Magic-link grants:** reusable until assignment completes, expires, or is revoked.

## SPA / delivery surfaces

- **Staff (`apps/web` `/workflows`):** create assignments with definition + verification policy pickers; issue / re-issue / remind / kiosk; revoke active grants; add/remove draft items.
- **Care / Apex:** claim magic link → optional email OTP / knowledge verify (`GuestVerifyForm`) → complete gated PHI items; **End session** calls `POST /guest/logout`.
- **Marketing CSV:** a separate purpose on the same guest cookie. The Apex shell page `/m` starts a session for a support-list invite, sends an email code only when the recipient asks, and downloads a server-built CSV. One guest session holds up to 16 grants, one per invite slug. The code email, the verification, and the CSV name that slug. Opening the link again clears verification for that slug until the code succeeds. A cookie from before this shape has to open the link again. That session cannot open a visit packet or a Care chart. Visit routes reject the purpose even if visit fields are also on the cookie. `audit_log.actor_grant_id` stays empty because that column points at a workflow grant. Verify and download record the list org, the marketing grant slug, the action, and the time, with a masked email and a row count only. Staff invite and revoke are staff audits.

## Audit

- Guest actor reference: nullable `audit_log.actor_grant_id` → `workflow_access_grant.id`.
- Owner org recorded as `actor_org_id` / `effective_org_id`.
- Item-level events use `resource_id` = `workflow_assignment_item.id`.

## Stub workflow definitions

`stub-consulting` and `stub-patient-intake` are stored as a questionnaire with one section and no questions. A guest consulting submit succeeds only when it has no unknown answer keys. The staff Workflows default remains `stub-consulting`.

**Questionnaire core (FEAT-26)** defines the real schema language, validation, scoring, and renderer. See [questionnaire-platform.md](./questionnaire-platform.md).

The **`test-all-types`** questionnaire (`test-all-types` v1) is seeded with a full schema exercising all seven launch question types.

## Feature flag

- Key: `guest-workflow-access`
- Default: disabled; enable via `org_feature_override` for pilot orgs.

## Guest origins (CORS)

Configure via `GUEST_APP_ORIGINS` (comma-separated):

- Test: `https://care.arwaud.com`, `https://apex.arwaud.com`
- Prod: `https://care.arrowaud.io`, `https://apex.arrowaud.io`

Guest session cookie (`quiver.guest.sid`) is **host-only** — no shared parent `SESSION_COOKIE_DOMAIN`.
