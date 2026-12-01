# QVR-52 (Questionnaire S5: Typed-Name Signature & Proxy Signer) + QVR-276 (Consent Feature Keys & Approval Cleanup)

## Summary of Scope

This plan reflects the simplified S5 implementation plus QVR-276 folded into the same PR:

### Kept from QVR-52
- `signature` item type (`namePath` prefill, unchecked attestation checkbox, versioned statement v1, proxy `relationship` + optional `authority` + `authorityDescription`).
- `isPhi: true` required on definitions containing signature questions; `isGuestVerified` required on guest submit.
- Single append-only `questionnaire_attestation` table (`1745645100143-QuestionnaireAttestation.ts`) with `UQ_questionnaire_attestation_response_question`, `excluded_document_keys` JSON, `BEFORE UPDATE` / `BEFORE DELETE` triggers (`SESSION_USER()` purge branch reusing `quiver_consent_purge`), `ON DELETE RESTRICT` FKs to `workflow_response` and `workflow_access_grant`, and safe `down()`.
- Atomic signature recording inside `POST /guest/items/:itemId/submit` (reusing S4 `consent_served` / `409 /problems/consent-version-changed`).
- Caregiver exclusion for `roi_hipaa` and `financial_agreement` when proxy lacks legal authority: omitted from `consent_versions`, recorded in `excluded_document_keys`, shown to staff as **"Obtain at visit"**.
- Known-minor rule only when linked patient DOB is present and `< 18` (UTC today, Feb 29 observed March 1 in non-leap years) → requires `parent_guardian` or `court_appointed_guardian` proxy (non-PHI 422 message). Null/unlinked/invalid DOB does not block adult self-signing.
- Read-only staff signature view on staff response detail gated by `canPrincipalAccessPhi(principal)`: shows signer, `nameEdited`, proxy info, timestamp, coarse `deviceClass`, signed documents, `"Obtain at visit"` for `excludedDocumentKeys`, and a visible **Unverified** badge when `verificationMethod` is `none` or `unverified`. No IP or user agent in staff response.
- Kiosk privacy: single-claim kiosk grant (`DEFAULT_KIOSK_GRANT_MAX_USES = 1`), 5-minute rolling kiosk session TTL (`DEFAULT_KIOSK_IDLE_MS`), revoke on logout/packet completion, shared `@quiver/core-ui` `useKioskIdle`, `useKioskHistoryGuard`, and `KioskNeutralScreen`.

### Folded from QVR-276
- Retired `intake.consent`, `intake.signature`, `consent.author`, `consent.approve`, and `consent.withdraw` from `@quiver/types`, routes, UI, nav, and docs.
- Dropped `POST /api/consent-documents/:slug/approvals`, client `approve()`, UI Approve button, and `ready_to_publish` draft state.
- Migration `1745645100144-RetireConsentFeatureKeysAndApproval.ts` makes `consent_document_version.approval_id` nullable (keeping FK & triggers untouched) and deletes rows for all 5 keys from `org_feature_grant`, `feature_default`, and `user_feature_assignment` (no-op `down()`).
- Guarded `/api/consent-records/*` with `requireFeature('guest-workflow-access')` + `requirePhiAccess()` + owner-org scoping.
- Guarded `/api/consent-documents/*` with `requireAdmin()`, enforcing own-org admin (`effectiveOrgId === homeOrgId && principal.stakeholderEntry !== true`) or platform operator for practice writes, and operator-only for platform scope.

### Cut / Deferred
- Removed `POST /guest/items/:itemId/attest`, 400ms debounced attest, `409 /problems/resign-required`, 50-row cap, superseded rows.
- Removed custom RFC 8785 JCS canonicalizer (`canonicalJson.ts`), `signer_hash`, `answers_hash`, verify-on-read mismatch logic, and duplicate `kind = 'ack'` rows.
- Removed `attestation_review` table, `/api/attestation-reviews/:slug/resolution` route, client, and Verified/Not verified buttons (deferred to S7 QVR-50).
- Removed `POST /guest/kiosk-activity`, `X-Quiver-Kiosk-Activity`, and `nextKioskExpiresAt` (`TIMESTAMPDIFF`).
