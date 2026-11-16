---
name: QVR-52 signature
overview: "S5 adds a typed-name signature item, a write-once attestation, proxy and minor rules, and a five-minute kiosk end. The branch starts at the QVR-51 tip and stacks on that pull request until it merges. Plan and implementation share one pull request. Round 1 fold-ins from Blackhat and Bob are in the body."
todos:
  - id: branch
    content: Cut galen/qvr-52-questionnaire-signature-field-type-typed-name from the QVR-51 tip and stack the PR on PR 111
    status: completed
  - id: item
    content: Signature item module, registry, statement v1, RFC 8785 canonicalizer, catalog publish for signature-type document keys, and the isPhi refusal
    status: completed
  - id: evidence
    content: Attestation and review tables, two hashes, X.15 triggers reusing quiver_consent_purge, locked attest, submit check, ack rows, proxy and minor rules
    status: completed
  - id: staff-kiosk
    content: Staff verify-on-read and review resolution, runner attest sequence, five-minute kiosk end that revokes the grant
    status: completed
  - id: map-docs-tests
    content: Proposed sanitize classifications with no determination row, operator docs and updocs, and the round 1 tests
    status: completed
isProject: false
---

# QVR-52 Signature field, proxy, and attestation

The branch is `galen/qvr-52-questionnaire-signature-field-type-typed-name`, cut from `galen/qvr-51-questionnaire-consent-item-type-versioned` at `ebfc4e72`. Pull request 119 targets that branch until QVR-51 merges, then retargets to master. This file and the implementation share that one pull request.

The implementation is on this branch. Pull request 119 targets master. Q1, Q2, and the sanitize map sign-off are still Mark's.

The brief is the S5 section of the Linear document "Questionnaire enhancements for intake: requirements", plus X.1–X.15. Mark locked signature Option A, one appointment per intake, and no writeback. Counsel sign-off on the wording, including ESIGN §7001(c), is a launch gate (BH-IQ-21), not a build gate. Round 1 (Blackhat BH52P-1 through BH52P-8, Bob M1, M1a, M2, M3, L1, L2, L3) is folded below. Mark ruled the verification snapshot on Nov 13, 2026 at 12:56 PM CT. Round 2 is the final plan round: Blackhat and Bob both returned OK with fold-ins on `089fed54`. F1, F2, F3, and N1 are folded below. Two rulings are still Mark's. They are named at the end. The rest of this plan is the build.

`schemaVersion` stays literal `1`. There is no second parser and no `platform_setting` flag. `intake.signature` is a feature key, default off, the same way `intake.consent` is off until a grant exists.

## Decisions

1. **One new feature key, no new guard.** `intake.signature` joins `FEATURE_KEYS`, the workflows feature set, `PHI_FEATURE_KEYS`, and `PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS` in [packages/types/src/featureCatalog.ts](packages/types/src/featureCatalog.ts), [packages/types/src/featureAccessDecisions.ts](packages/types/src/featureAccessDecisions.ts), and [packages/types/src/featureAccessGrants.ts](packages/types/src/featureAccessGrants.ts). Staff routes use `requireFeature('intake.signature')` and `requirePhiAccess()`. Guest checks use `isFeatureEnabledForOrg`, the same helper as consent. No migration inserts a `feature_default` row. No `requireOrgType`.
2. **A signature question lists the documents it signs.** Consent questions stay acknowledgment-only. [assertCatalogConsentPublishable](apps/api/src/services/consent/consentDocumentService.ts) still rejects `treatment`, `financial_agreement`, `roi_hipaa`, and `assignment_of_benefits` on a `consent` item. A `signature` item carries `documentKeys`. Catalog publish accepts it only when each key has a published signature-type version. An org override must have the same `consent_type` as the platform version, the same rule consent open already uses. The same key on two signature questions is refused.
3. **A signature question requires an `isPhi` definition.** `isPhi` lives on `workflow_definition` and defaults to false ([questionnaireCatalogService.ts](apps/api/src/services/questionnaires/questionnaireCatalogService.ts) create path). The per-question `definitionIssues` callback cannot see it. `assertSignatureRequiresPhi(schema, isPhi)` runs beside `definitionIssuesFor` on catalog create, catalog publish, and add-item. A signature on a non-PHI definition is refused. Staff response read already returns 403 when `def.isPhi && !canAccessPhi` ([questionnaires.ts](apps/api/src/routes/questionnaires.ts)). Requiring `isPhi` is what keeps the signature answer off a response that staff without PHI access can open.
4. **Attest checks `isGuestVerified` itself.** [loadGuestItemDetail](apps/api/src/services/guest/guestPacketService.ts) gates only when `definition.isPhi` is set. Attest does not use that gate. It calls `isGuestVerified` and refuses an unverified guest even on a PHI form.
5. **Attest and submit are two steps, and the row is insert-only.** `POST /guest/items/:itemId/attest` prunes, hashes, and inserts. Submit recomputes. A mismatch, or signer fields that differ from the latest row, is `409` `/problems/resign-required` with the fixed message `re-sign required`. Re-attest inserts another row. The latest signature row for that question is the one that must match. A repeat attest with the same answers hash and the same signer fields returns the existing row. Problem bodies and logs do not echo the typed name or any proxy value.
6. **Acknowledgment agrees also write an attestation, at submit.** Kind `ack`. No typed name. The consent checkbox and `consent_decision` stay as S4 built them. The ack row adds device class and the verification snapshot, which `consent_decision` does not store. There is no separate ack widget. Signature rows snapshot at attest. Ack rows snapshot at submit. Both are permanent.
7. **The review queue is `attestation_review`, not S7's `intake_review_item`.** S7 owns field-change review and is out of scope. This table records "verify authority document at check-in", "staff to obtain at visit", and, under the proposal in Mark's rulings, "age unknown". Staff update that table. A resolution whose row is not `open` is `409`. The attestation row is never updated. S7 does not have to migrate these rows.
8. **The verification snapshot is the permanent E.6a evidence.** Mark ruled this on Nov 13, 2026 at 12:56 PM CT. The acceptable record is the method the guest actually completed, plus the time. Blackhat is the checker for whether that evidence is adequate. The row is write-once, so it is never updated to point at a QVR-22 verification record or an S7 kiosk hand-off record. Those later tables do not replace this snapshot for rows already written. The snapshot is the attribution evidence for the six-year life of the row.
   Successful verification deletes `guest_verification_attempt` and keeps the time only on the session (`verifiedAt` in [guest.ts](apps/api/src/routes/guest.ts)). `verifiedAt` is set for `email_otp`, `knowledge`, and `knowledge_and_otp` only after `isFullyVerifiedForPolicy` has passed, so the stored method is the method that completed, not a copy of a policy the guest has not finished. The assignment policy cannot change after create. The attestation stores `guest_grant_id`, `verification_method`, and `verified_at`. The grant id links the existing `GUEST_VERIFIED` and claim audit rows. It is not a public handle.
   - `email_otp`, `knowledge`, and `knowledge_and_otp`: `verification_method` is that completed policy, and `verified_at` is the session's `verifiedAt`. Attest refuses when `verifiedAt` is null.
   - `none`: the completed method is `none` (link possession). Claim sets `verifiedAt` with no factor check, so the stored time is when the session opened.
   - `kiosk` and `test`: the completed method is `kiosk` or `test`. Claim sets `verifiedAt` with no factor check ([guest.ts](apps/api/src/routes/guest.ts) claim). The stored time is when the session opened. A null `verified_at` is allowed only when that claim time is missing. On today's code the claim always sets it.
   - `unverified`: an acknowledgment on a non-PHI form can be submitted without verification, because the guest gate is PHI-only. That ack row stores method `unverified` and a null time. It does not store `email_otp` or `knowledge` for a check the guest did not complete. A signature row is never `unverified`, because attest requires `isGuestVerified`.
9. **Age errs toward requiring a proxy.** `workflow_assignment` has no appointment date. That link is S6 (QVR-49). `signatureAgeReferenceDate(now)` returns the UTC calendar date minus one day. Using the appointment date instead of today would be the product rule. Using today is fail-closed for a 17-year-old whose visit is after their 18th birthday, and fail-open on the evening before that birthday because UTC is already the next day. Subtracting one day removes the fail-open. The patient then stays on the proxy side until 00:00 UTC on the day after the birthday. That is about 19 hours into an Eastern standard birthday and about 14 hours into a Hawaii birthday. The window is longest in the East and shortest in Hawaii. That extra proxy time is accepted. The behavior is fail-closed. The row stores `age_reference_date`, so a later reader can see which date judged it. S6 replaces the function body with the linked appointment date. Existing rows keep the date they stored. LeBron added that replacement to QVR-49's done-when. This plan does not edit that card.
   Under 18 on that date: `proxy` is required, and the relationship must be `parent_guardian` or `court_appointed_guardian`. Exactly 18 may sign as themselves. A Feb 29 birthday is observed on March 1 in a non-leap year, so Feb 28 of that year is still under 18. Healthcare POA is not enough for a minor. State minor-consent exceptions stay with staff. A null DOB does not show under 18. The proposal for what staff see is in the rulings.
10. **Proxy PHI stays on the attestation.** E.4d. The attest body may carry `typedName` and `proxy`. The service writes those onto the attestation and strips them before `workflow_response.answers` is saved. The stored signature answer is `{ accepted: true }` only. The name at `namePath` stays, because that question is the earlier answer, not a copy of the signature. The answers hash is computed from the stripped, NFC-normalized answers. The signer columns are covered by a second hash, not by extending the E.5a payload.
11. **The purge account stays `quiver_consent_purge`.** Bob's build note is one shared constant. [CONSENT_PURGE_DB_USER](apps/api/src/services/consent/consentPurgeUser.ts) is interpolated into the new triggers. No second account, no Terraform user, no job, no schedule. The existing migrate-task refusal already covers this name.
12. **Canonical JSON is local code.** No `rfc8785` dependency. The serializer lives in `@quiver/types`. SHA-256 of those UTF-8 bytes uses `node:crypto` in the API. The types package does not take a Node crypto import.
13. **Kiosk idle is five minutes, and the deadline is on the grant.** Remote guest idle stays thirty. A kiosk grant is created with the four-hour `expires_at` cap ([createKioskGrant](apps/api/src/services/guest/workflowGrantService.ts)). The first claim tightens `expires_at` to five minutes from that claim, and not past the four-hour cap. User input sends `X-Quiver-Kiosk-Activity: 1` and moves `expires_at` forward by five minutes, still not past `created_at` plus the four-hour cap. Refetch and other background requests do not move it. [resolveSessionExpiry](apps/api/src/session/typeOrmSessionStore.ts) advances from cookie `maxAge` on touch, so a non-activity request sets `maxAge` to the time remaining until `expires_at`. Claim already refuses a grant whose `expires_at` has passed. A device that sleeps or a tab that closes sends no request, and the grant would otherwise stay claimable for the rest of the four hours and ten uses. The stored `expires_at` closes that. When a request does arrive after the deadline, the middleware also revokes the grant, clears the session, and returns 401. Logout of a kiosk does the same revoke. Today logout only clears the session ([guest.ts](apps/api/src/routes/guest.ts) `/logout`). Staff relaunch to resume. Packet completion still ends the kiosk session. Ending it on the first item of a multi-item packet would make the rest unreachable. No new grant column.

## Signature item

A `signature` module joins the registry in [packages/types/src/schemas/questionnaires/itemTypes/registry.ts](packages/types/src/schemas/questionnaires/itemTypes/registry.ts). `QUESTION_TYPES` and `definitionSchemas` in [packages/types/src/schemas/questionnaires.ts](packages/types/src/schemas/questionnaires.ts) gain the same key. `schemaVersion` stays `1`.

The definition is `questionBaseSchema` plus `namePath` and `documentKeys` (one or more document keys, each matching `questionIdField`). `namePath` must be an earlier addressable path whose answer is a string. That is a `free_text` question or a `free_text` sub-field. `definitionIssues` rejects anything else. There is no name item type today.

The attest body is `{ typedName, accepted, proxy }`. `typedName` is plain text, at most 200 characters. `accepted` is a boolean. `proxy` is null or `{ relationship, authority, authorityDescription }`.

- Relationship: `parent_guardian`, `court_appointed_guardian`, `caregiver`, `spouse_partner`, `adult_child`, `other`.
- Authority, optional: `parent_guardian_of_minor`, `court_appointed_guardian`, `healthcare_poa`, `other_legal_representative`.
- `authorityDescription` is plain text, at most 4,000 characters, required when an authority is set. The existing plain-text check used for respondent text applies.

`isEmpty` is true unless `accepted` is true. Required and empty fails submit with the fixed message `This question is required`. A blank typed name fails attest the same way. `prune` drops `typedName` and `proxy` and returns `{ accepted: true }` when accepted. Strings that remain in the hashed answers are NFC-normalized, and those normalized strings are what get saved. `formatAnswer` returns `Signed` or `Signed by a proxy` from the attestation, not from the answer object. It does not include the authority description, IP, or user agent. `scoringIssue` refuses a score term on the path. `optionCodes` is empty.

The attestation statement is a constant in `@quiver/types`, version `1`: typing the name and checking the box is the signer's electronic signature, with intent to sign the documents listed with it. The record stores that version id. The listed titles come from the published versions at render time. Counsel can replace the sentence before launch by bumping the version. The checkbox is rendered unchecked. `accepted` defaults absent.

`name_edited` is computed on the server at attest. It is true when the NFC-trimmed typed name differs from the NFC-trimmed string at `namePath` in the pruned answers. The client prefills from that path and clears the field when proxy mode is turned on. Turning proxy on does not by itself set the flag.

## What gets signed

On open of a packet that is not completed, the guest item payload gains `signaturePresentations`: for each signature question, each document key resolved the same way consent open resolves a key (org override whose published type matches, otherwise platform). Each entry has title, summary, body, version number, and content hash. While the response is `in_progress`, open inserts a `consent_served` row per document version, using the signature question id. That table already allows more than one version per question ([1745645100134-ConsentDocuments.ts](apps/api/src/migrations/1745645100134-ConsentDocuments.ts) indexes `(workflow_response_id, question_id)` and does not unique it).

The completed-packet rule is the same one consent open uses. `packetOpen` is `assignment.status !== 'completed'` ([guest.ts](apps/api/src/routes/guest.ts)). It is checked for a signature item even when the schema has no consent question. The consent check sits inside the consent-items branch, so a signature-only item would not pass through it. On a completed packet, signature open does not call `ensureGuestItemResponse`, does not insert a served row, and does not include `signaturePresentations`.

The attest and submit bodies carry `signatureSeen`: document key to `{ version, contentHash }`. A missing served row, or a version that is not the current published version, is the existing `409` `/problems/consent-version-changed`. The problem body has no title, summary, body, or name. Care and Apex, on that 409, reload the item, drop the signature answer so the box is unchecked and the name is empty, show the documents from the reloaded payload, and require a new attest. A failed reload shows the error and does not leave the old box checked. That behavior lives in a helper with its own test. It does not depend on the untested inline handler in Care.

The E.5a payload is exactly these fields, after prune and NFC:

- `answers`: the stored answer object, including `{ accepted: true }` and excluding typed name and proxy fields.
- `questionnaireVersionId`: `workflow_assignment_item.definition_version`.
- `consents`: one entry per document the signer is allowed to sign, `{ documentKey, versionId, contentHash }`, sorted by `documentKey`.

The builder omits `prefill` and every server timestamp by not copying them. A test passes a blob that contains both and asserts they are absent. Version ids are numeric inside the hash and the database column. API responses use the document key and the version number.

A second hash, `signer_hash`, covers that row's own signer columns: kind, statement version, typed name, `name_edited`, proxy flag, relationship, authority, authority description, verification method, `verified_at`, `attested_at`, grant id, `age_reference_date`, and the kiosk flag. Same canonicalizer. It is not part of the E.5a payload. An acknowledgment row is hashed from its own columns. It does not copy the signature row's hash. Staff read recomputes both hashes for each row from the stored answers, the stored consent versions, and that row's signer columns. A mismatch shows a fixed "record does not match" state. The triggers still stop ordinary updates. This check is what a reader gets, because the app user can drop the triggers and the hash is not a MAC.

Canonical form is RFC 8785 plus NFC strings, in `@quiver/types`:

- Object keys sorted by UTF-16 code unit at every level. Arrays keep their order.
- No insignificant whitespace. UTF-8. Hash stored as lowercase hex.
- Non-finite numbers rejected. `-0` serializes as `0`. Numbers use `Number.prototype.toString` (so `1.0` and `1` are the same).
- Strings are NFC. Absent keys are omitted. Explicit `null` stays `null`.

Published RFC 8785 section 3 vectors are checked in, plus a golden payload with its expected SHA-256.

Hash input is the pruned answers, so a later prune cannot change it. The check runs on the server at submit and again on staff read.

A caregiver, spouse or partner, adult child, or other proxy with no authority selected cannot sign `roi_hipaa` or `financial_agreement`. Those keys are left out of `consents`. Any of the four authorities, including `other_legal_representative` with a description, can sign them. Treatment and assignment of benefits stay in the signed set. Submit still succeeds. Each excluded key becomes an `obtain_at_visit` review row. If every document on that question is excluded, no signature attestation is required for it. If any document remains, the signature is still required.

Any proxy signature (`proxy` not null, and at least one document signed) creates one `verify_authority` review row for that question.

## Attest and submit

`POST /guest/items/:itemId/attest` is on the guest router. The org must have `intake.signature` or the handler returns `403` and no statement text. `isGuestVerified` must be true, or the handler returns `403` `Verification required`. The assignment must be open (not completed, revoked, or past `expires_at`). The response must be `in_progress`. Those checks run inside the transaction after `SELECT ... FOR UPDATE` on the response row, and the insert happens in that same transaction. Submit takes the same lock before it sets `submitted`, so an attest cannot land after submit. The guest middleware lets a kiosk session through on a completed packet for methods other than the GET confirmation path ([guestPrincipal.ts](apps/api/src/middleware/guestPrincipal.ts)). Attest does not rely on that middleware.

The service applies the minor and authority rules, checks `signatureSeen`, NFC-normalizes, strips signer fields, computes both hashes, and inserts one `questionnaire_attestation` row of kind `signature` per signature question that still has a signable document. An unchanged latest row is reused.

Care and Apex call attest when the guest checks the box with a non-empty name, and again when the name or the proxy fields change after a successful attest. The admin test runner does not call attest. On attest success the box stays checked. On submit `409` the box clears and the guest sees `re-sign required`. On submit `422` the error summary takes focus, the other answers stay, and the body does not contain the typed name or proxy text.

`submitGuestItem` in [apps/api/src/services/guest/guestPacketService.ts](apps/api/src/services/guest/guestPacketService.ts) recomputes the answers hash inside the same transaction as `consent_decision`, under the response lock. It also rejects when the submit body's signer fields differ from the latest row. Mismatch: `409`, response stays `in_progress`, no new ack row. Match: submit proceeds, and each agreed acknowledgment consent inserts kind `ack` with the answers hash, a signer hash computed from that ack row, device class, and the verification snapshot. When the guest is verified, the snapshot is the completed method and time from decision 8. When the guest is not verified, the method is `unverified` and the time is null. Ack rows are written only on the guest path.

`POST /api/questionnaires/:slug/:version/test-response` validates the answer shape and writes no attestation, no review row, and no extra served row. A guest test assignment uses the guest path and does write them. `deleteTestResponse` already returns `409` when consent evidence exists. The same `409` applies when an attestation or review row points at the response.

Device class is `kiosk` or `remote`, then `/`, then `edge`, `chrome`, `safari`, `firefox`, or `other`, matched in that order from the user-agent family token. No version, no new parser dependency. The raw user agent is stored on the attestation, capped at 512 characters, the same cap as `consent_decision`. It is not copied into audit `details`, logs, or problem bodies.

Audit on attest uses the guest audit path that already records `KIOSK_SESSION_ENDED`. Action `GUEST_ATTESTATION_RECORDED`. Details are the response id and the attestation slug. No name, no proxy text, no hash, no IP.

## Tables

`questionnaire_attestation` is insert-only. Slug is the client handle. Columns: response id, question id, kind (`signature` or `ack`), typed name, `name_edited`, `is_proxy`, proxy relationship, proxy authority, proxy authority description, `attested_at` (UTC, server clock), `age_reference_date`, definition version number, consent versions JSON (document key, numeric version id, content hash), answers hash, signer hash, statement version, delivery app, kiosk flag, IP, device class, user agent, `guest_grant_id`, verification method, `verified_at`. Proxy name is the typed name. It is not a second column. No `updated_at`.

`attestation_review` is the mutable staff queue. Slug is the client handle. Columns: response id, question id, document key (null for authority checks and for age unknown), reason (`verify_authority`, `obtain_at_visit`, or `age_unknown`), status (`open`, `verified`, `not_verified`), `resolved_by_user_id`, `resolved_at`, `created_at`. No proxy text on this table. Unique on response, question, reason, and document key so a second submit does not duplicate an open row.

Foreign keys from both tables to `workflow_response`, and from `guest_grant_id` to `workflow_access_grant`, are `ON DELETE RESTRICT`. Consent version ids inside the JSON are not foreign keys. The served rows already restrict the version. `resolved_by_user_id` references `user`.

`BEFORE UPDATE` on `questionnaire_attestation` always `SIGNAL SQLSTATE '45000'`. `BEFORE DELETE` signals unless `SUBSTRING_INDEX(SESSION_USER(), '@', 1)` equals `quiver_consent_purge`. `CURRENT_USER()` is not used. `attestation_review` has no trigger. The migration number is the next free timestamp after `1745645100134` and after any open pull request. Re-check that list before adding the file. `image-migrations.json` moves to that head.

`down()` drops the new triggers before the new tables, and throws without dropping anything when either new table has a row. Tests clear with `TRUNCATE`. Deployed rollback is turning off the `intake.signature` grant and reverting the code. `down()` is not run once attestation rows exist. Those rows are kept at least six years (X.2).

`removeAssignmentItem` already refuses a submitted response. The new restrict foreign keys make a direct delete of `workflow_response` fail too. The app user can still drop triggers. That is the X.15 threat note. This slice does not change the database user. Verify-on-read is the check that remains when the triggers are gone.

The release migration task already refuses to run when `quiver_consent_purge` or an anonymous account exists. No new guard.

## Staff and the runner

`POST /api/attestation-reviews/:slug/resolution` with `{ status: "verified" | "not_verified" }`. It is not on the workflows router. `requireFeature('intake.signature')` and `requirePhiAccess()`. The review is loaded through the assignment's owner org. Another org is `404`. A row that is not `open` is `409`. The attestation row is not written. Audit `ATTESTATION_REVIEW_RESOLVED` with the review slug and the status.

The staff response payload gains attestations and reviews when the caller has `intake.signature` and PHI access. The section recomputes both hashes and shows the mismatch state when either differs. IP and user agent are not in that payload. The page section is read-only for the signature and has verify / not verified actions on open review rows. Those actions are absent in the mismatch state. Loading and error use the problem body. The page imports the new `packages/api-client` methods. Callers without the grant, and callers without PHI access, do not receive the attestation section. A signature cannot be placed on a non-PHI definition, so the answer path is not a way around that.

`questionControlMap` gains `signature`. The control is a fieldset: document title and summary, a disclosure for the body, the statement, a name input, an unchecked checkbox, and the proxy group. The checkbox label includes the document titles. Prefill is passed in from the runner's current answers at `namePath`. Turning proxy on clears the name. Turning it off restores the prefill when the field is empty. Care, Apex, and the admin test runner pass `signaturePresentations` the same way they pass consent presentations.

An old bundle that cannot parse `signature` already takes the `update-required` state. The grant defaults off, so an org does not receive the item until `intake.signature` is on.

Adding an assignment item whose schema contains a signature question fails when the owner org has no enabled grant, and fails when the definition is not `isPhi`. A guest GET in the flag-off case is `403` and the body does not include the statement or the document text.

## Kiosk

The five-minute deadline is written onto the kiosk grant's `expires_at` at claim, not only into the session. The constant lives next to the thirty-minute guest idle in [packages/types/src/workflows.ts](packages/types/src/workflows.ts). Remote sessions keep `getGuestSessionMaxAgeMs()`.

When a request arrives after the deadline, or the guest logs out of a kiosk, the server calls `expireGrant` on that grant and then clears the session. A re-claim also fails when no request arrived and `expires_at` has passed, because claim checks that column. Packet completion keeps the current `KIOSK_SESSION_ENDED` audit, revokes the grant, and clears the session after the response body is ready. The submit body still carries the consent copy for that response.

Care and Apex share a kiosk-end helper in `core-ui`. On packet complete or when the idle timer fires, it clears answers, `signaturePresentations`, the prefilled name, consent copy text, and any other in-memory packet state, posts logout, and `history.replace`s a neutral screen that shows no answers and no document text. The idle timer resets on user input only. A refetch does not reset it. A `pageshow` from the back-forward cache and a `popstate` stay on that screen. Draft answers are not written to `localStorage` or `sessionStorage`. The claim response already includes `kiosk`. That boolean is not PHI.

## Sanitize map

[classification-map.yaml](infra/ops/sanitize/classification-map.yaml) is `map_version: 11` on this branch. Mark is reworking and signing that version. This slice does not add a determination row and does not sign one. The version number is the next free one after that rework. Re-check before editing the map. `delete_rows` below is a proposal for Mark. The coverage gate is unmapped columns.

Proposed `delete_rows` for `questionnaire_attestation`, table and every column: typed name, proxy relationship, proxy authority, proxy authority description, IP, user agent, device class, verification method, `verified_at`, consent versions JSON, answers hash, signer hash, `attested_at`, `age_reference_date`, `guest_grant_id`, and the remaining ids, slugs, flags, and version fields.

Proposed `delete_rows` for `attestation_review`, table and every column: `resolved_by_user_id`, document key, reason, status, timestamps, and the remaining ids and slugs.

The sanitizer already drops triggers on a `delete_rows` table. A sanitizer test names the attestation update trigger and asserts the packed dump has none.

X.8: this repo has no dependency-cruiser setup. A source test fails if the attestation service directory imports a CDR write module. The only CDR import allowed there is the `CdrPatient` read.

## Tests

No `_sandbox` or `_localdata`. Integration file: `tests/integration/questionnaires/signature.api.integration.test.ts`. The trigger cases extend the consent MySQL test's purge-user setup rather than creating another account. Canonical vectors live beside the types module and run under the types 90% include.

Add `itemTypes/signature.ts` and the canonicalizer to the include list in [packages/types/vitest.config.ts](packages/types/vitest.config.ts). Add the attestation service to the integration coverage include in [apps/api/vitest.integration.config.ts](apps/api/vitest.integration.config.ts) at 90% branches (X.10).

- S1. A required signature left unaccepted, or accepted with a blank name, is `422` with the fixed message `This question is required`. The body does not contain the typed name. No attestation row.
- S2. Prefill from the earlier free-text answer. A different typed name sets `name_edited` on the attestation. The same name leaves it false. The saved answers at the signature path are `{ accepted: true }`. Proxy-on in the client test clears the input.
- S3. The checkbox starts unchecked. An agreed acknowledgment from a verified guest writes kind `ack` with statement version, `attested_at`, device class, the completed verification method, and grant id. No typed name. Its `signer_hash` recomputes from that ack row and is not the signature row's hash. An agreed acknowledgment from an unverified guest on a non-PHI form stores method `unverified` and a null time.
- S4. Attest, change any other answer, submit. `409` `/problems/resign-required`, response still `in_progress`. Attest again and submit succeeds. Two signature rows exist. The latest answers hash matches. A raw `UPDATE` of the first row still signals.
- S5. A caregiver proxy with no authority submits. ROI and the financial agreement are absent from the stored consent list and each has an `obtain_at_visit` row. Treatment stays in the hash. A proxy with `healthcare_poa` and a description signs ROI, and a `verify_authority` row exists. The authority description is on the attestation and not in `workflow_response.answers`.
- S6. On the reference date, the day before the 18th birthday requires proxy with `parent_guardian` or `court_appointed_guardian`. The 18th birthday on that date does not. A Feb 29 DOB is still under 18 on Feb 28 of a non-leap year and is 18 on March 1. A fixed clock whose UTC date is already the birthday, on the evening before in the US, still requires proxy. The row stores `age_reference_date`. A null DOB does not force proxy and, under the proposal below, writes `age_unknown`.
- S7. App-user `UPDATE` and `DELETE` on `questionnaire_attestation` signal. `quiver_consent_purge` can `DELETE` and cannot `UPDATE`. The trigger body contains that literal. The test refuses a non-local host and drops the user in `finally`, reusing the consent setup.
- S8. Deleting the parent `workflow_response` fails. `removeAssignmentItem` on a submitted item fails.
- S9. RFC 8785 vectors pass. Non-finite numbers throw. Array order is kept. Consent entries sort by key. `prefill` and timestamps are absent. The golden hash is lowercase hex. `1.0` and `1` canonicalize the same. An absent key and an explicit `null` differ. A composed and a decomposed string canonicalize the same. The stored answers equal the normalized value that was hashed.
- S10. Catalog publish still rejects a consent item aimed at a signature type. A signature item aimed at a published `treatment` version publishes when `isPhi` is true. A mismatched org override type is refused. Create, publish, and add-item refuse a signature when `isPhi` is false.
- S11. An org without `intake.signature` cannot add the item. Guest GET is `403` and the body has no statement and no document text. The admin test-response path writes no attestation and no review row. An unverified guest is refused on attest.
- S12. Staff resolution without PHI access is `403`. Another org's review slug is `404`. A second resolution of a row that is no longer open is `409`. A verified resolution does not change the attestation row. Audit details have no name and no IP. Staff read shows the mismatch state when either stored hash does not recompute.
- S13. On empty tables, `down()` drops the triggers first. When an attestation row exists, `down()` throws and the triggers remain. Cleanup uses `TRUNCATE`.
- S14. The map lists both new tables at the next free version, with the columns named above. This change does not add a determination row. No Terraform, migration, or deploy script creates a purge user, job, or schedule. The attestation service sources do not import a CDR writer. The sanitize integration job passes, and the pack has no attestation trigger.
- S15. Runner: name prefill, proxy clear, unchecked checkbox, and the statement plus a document title. After a signature `consent-version-changed`, the helper reloads, clears the signature, and leaves the box unchecked. Attest success keeps the box. Submit `409` clears it.
- S16. A completed packet open writes no response, no served row, and no signature presentations. Attest after submit writes no row. The response lock is what the test holds across the submit.
- S17. Kiosk claim sets `expires_at` five minutes out, and not past the four-hour cap. A refetch leaves it. An activity request moves it. Logout and a request after the deadline each revoke the grant, and a re-claim of that token fails. With no request after claim, the clock passes `expires_at`, and a re-claim fails. The neutral screen has no answer text, no prefilled name, and no signature document text.

Browser check before calling the UI done: guest runner prefill, proxy clear, attest, and failed submit focus; staff response shows the signature, the mismatch state, and records verified without an edit control; kiosk path ends on the neutral screen, browser Back does not show the answers or the documents, and the same token cannot be claimed again. Care and Apex both, at desktop width. If the kiosk apps are not running, say what was not clicked.

## Docs

Update [docs/questionnaire-platform.md](docs/questionnaire-platform.md): the `signature` row in the type table, name prefill as an in-form path, the statement version, proxy authority stored only on the attestation, the under-18 rule and the reference date (UTC minus one day until the appointment link), attest-then-submit, verify-on-read, and staff verify without editing the signature. Update the consent paragraph that says signature types cannot be placed on a form: they are placed through a signature item on an `isPhi` definition, and a consent item still cannot point at them.

Update [docs/features-roles-and-shells.md](docs/features-roles-and-shells.md) with `intake.signature`, default off.

Update [docs/guest-workflow-platform.md](docs/guest-workflow-platform.md): kiosk idle is five minutes from last user input, stored on the grant at claim; refetch does not extend it; a later claim fails once that time has passed even if the browser sent nothing; remote guest idle stays thirty; logout, a request after the deadline, and packet completion revoke the kiosk grant; the screen that follows shows no answers.

Do not link this plan, `AGENTS.md`, or `.cursor/`. Run `pnpm updocs`.

## Out of scope

Drawn signature, flattened PDF, an e-sign vendor, amendments. S6 appointment linking, other than `signatureAgeReferenceDate` and the stored `age_reference_date` that S6 will stop writing for new rows. S7 prefill, `intake_review_item`, and the kiosk hand-off record. A durable guest-verification table. Counsel ESIGN sign-off and final legal text (S8). Writeback to Suno or Noah. A purge user, job, or schedule. Changing the thirty-minute remote guest idle. Rewriting `guest.ts` into a new controller. A new npm canonical-JSON package. A second purge account name. A determination row. Extending the E.5a payload with the signer columns.

## Completeness

1. Attestation and review slugs are the client handles. Document keys and question ids stay the authoring handles. Numeric version ids and the grant id stay inside the row and the signer hash.
2. Resolution is `requireFeature('intake.signature')` plus `requirePhiAccess()`, on its own router. Guest attest and submit stay on `/guest`. Attest requires `isGuestVerified`.
3. The staff page imports the api-client methods. Care and Apex call `/guest`, not the staff client.
4. The runner has the statement, the unchecked box, prefill, proxy clear, the attest call, the `409` re-sign path, the version-changed reload, and loading, empty, and error on the staff review actions. Kiosk ends on a neutral screen and the grant is revoked.
5. The three docs above are updated and synced.
6. Attest and resolution call audit with ids and the action. No typed name, proxy text, IP, user agent, or document body in `details`, logs, or problem bodies.
7. S1 fails if a blank signature submits. S5 fails if a caregiver with no authority signs ROI, or if proxy text is saved on the response. S6 fails if the evening before an 18th birthday, in UTC, can sign as themselves. S7 fails if the app user can update the row. S10 fails if a non-PHI definition can hold a signature. S11 fails if an unverified guest can attest.

## Mark ruled

**Verification snapshot (Q3), Nov 13, 2026, 12:56 PM CT.** Yes. The method the guest actually completed, plus the time, is the permanent attribution evidence for a signature. Write-once rows are not linked to QVR-22 or S7 later. Blackhat checks that the evidence is adequate. Decision 8 is that ruling.

## Still for Mark

These two are proposals in this plan. They are not locked rulings.

1. **Null DOB (Q1).** The spec's condition is "if the DOB shows under 18." A null DOB does not. The plan does not force proxy, and it writes an `age_unknown` review row so the missing date is visible to staff. The signature is not blocked. Mark can require proxy instead, or drop the review row and accept the silent reading. Round 2 left this default in place.
2. **Age stand-in before S6 (Q2).** The reference date is UTC minus one day. The patient stays on the proxy side for most of the local birthday, about 19 hours in Eastern standard time and about 14 hours in Hawaii. The plan does not hold `intake.signature` until the appointment link ships. Mark can still hold the grant. Round 2 left this default in place.

## Round 1 fold-ins

- BH52P-1. Decisions 3 and 4. S10 and S11.
- BH52P-2. Signature open uses `packetOpen`. Attest and submit lock the response. S16.
- BH52P-3. Decision 13. The grant is revoked on logout, idle, and packet completion. Activity extends the deadline. Refetch does not. The neutral screen clears presentations and the prefilled name. S17.
- BH52P-4. `signer_hash` beside the E.5a answers hash. Staff read recomputes both. Stored answers are the NFC values that were hashed. S9 and S12.
- BH52P-5. Decision 10. Signer text is stripped before save. Problem bodies do not echo it. S2 and S5.
- BH52P-6. A resolution that is not open is `409`. S12.
- BH52P-7. `guest_grant_id`. `verified_at` is required except for kiosk and test. Decision 8.
- BH52P-8. Sanitize map. No determination row. `delete_rows` is a proposal. The version waits on Mark's version 11 rework.
- M1. Decision 9. The 18th birthday, Feb 29, and the UTC evening are pinned. `age_reference_date` is stored. LeBron added the replacement to QVR-49's done-when. N1 states the proxy window as most of the local birthday.
- M1a. Ruling 1.
- M2. Decision 8. Mark ruled Q3 on Nov 13, 2026. The stored method is the one the guest completed, and the snapshot is permanent.
- M3. Same as BH52P-2. S16.
- L1. The version-changed helper. S15.
- L2. When Care and Apex call attest, and what `409` and `422` do. S15.
- L3. The status line at the top of this file.

## Round 2 fold-ins

Blackhat and Bob cleared the plan on `089fed54`. These four are the remaining lows.

- F1. Decision 13 and the Kiosk section. The idle deadline is the kiosk grant's `expires_at`, so a claim fails after it passes even when the browser sent no request. S17.
- F2. Decision 8 and submit. An ack from an unverified guest stores `unverified` and a null time. S3.
- F3. `signer_hash` is computed per row. An ack row does not copy the signature row's hash. S3.
- N1. Decision 9 and Q2. The proxy window is about 19 hours in Eastern standard time and about 14 hours in Hawaii, longest in the East.
