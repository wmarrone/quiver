---
name: QVR-52 signature
overview: S5 adds a typed-name signature item, a write-once attestation, proxy and minor rules, and a five-minute kiosk end. The branch starts at the QVR-51 tip and stacks on that pull request until it merges. Plan and implementation share one branch and one pull request.
todos:
  - id: branch
    content: Cut galen/qvr-52-questionnaire-signature-field-type-typed-name from the QVR-51 tip and stack the PR on PR 111
    status: completed
  - id: item
    content: Signature item module, registry, statement v1, RFC 8785 canonicalizer, and catalog publish for signature-type document keys
    status: pending
  - id: evidence
    content: Attestation and review tables, X.15 triggers reusing quiver_consent_purge, attest route, submit hash check, ack rows, proxy and minor rules
    status: pending
  - id: staff-kiosk
    content: Staff read-only view and review resolution, runner control, five-minute kiosk end and neutral screen
    status: pending
  - id: map-docs-tests
    content: Sanitize map version 12, operator docs and updocs, integration and canonicalization tests including the purge-user MySQL cases
    status: pending
isProject: false
---

# QVR-52 Signature field, proxy, and attestation

The branch is `galen/qvr-52-questionnaire-signature-field-type-typed-name`, cut from `galen/qvr-51-questionnaire-consent-item-type-versioned` at `ebfc4e72`. The pull request targets that branch (PR 111) until QVR-51 merges, then retargets to master. This file and the implementation share that one pull request. There is no plan-only pull request.

QVR-52 is Ready to Plan. Blackhat and Bob both closed it OK after BH-52-1. It stays blocked by QVR-51 until that card merges. This work does not move the Linear card.

The brief is the S5 section of the Linear document "Questionnaire enhancements for intake: requirements", plus X.1–X.15. Mark locked signature Option A, one appointment per intake, and no writeback. Counsel sign-off on the wording, including ESIGN §7001(c), is a launch gate (BH-IQ-21), not a build gate. This plan records the choices the brief leaves open.

`schemaVersion` stays literal `1`. There is no second parser and no `platform_setting` flag. `intake.signature` is a feature key, default off, the same way `intake.consent` is off until a grant exists.

## Decisions

1. **One new feature key, no new guard.** `intake.signature` joins `FEATURE_KEYS`, the workflows feature set, `PHI_FEATURE_KEYS`, and `PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS` in [packages/types/src/featureCatalog.ts](packages/types/src/featureCatalog.ts), [packages/types/src/featureAccessDecisions.ts](packages/types/src/featureAccessDecisions.ts), and [packages/types/src/featureAccessGrants.ts](packages/types/src/featureAccessGrants.ts). Staff routes use `requireFeature('intake.signature')` and `requirePhiAccess()`. Guest checks use `isFeatureEnabledForOrg`, the same helper as consent. No migration inserts a `feature_default` row. No `requireOrgType`.
2. **A signature question lists the documents it signs.** Consent questions stay acknowledgment-only. [assertCatalogConsentPublishable](apps/api/src/services/consent/consentDocumentService.ts) still rejects `treatment`, `financial_agreement`, `roi_hipaa`, and `assignment_of_benefits` on a `consent` item. A `signature` item carries `documentKeys`. Catalog publish accepts it only when each key has a published signature-type version. An org override must have the same `consent_type` as the platform version, the same rule consent open already uses. The same key on two signature questions is refused.
3. **Attest and submit are two steps, and the row is insert-only.** `POST /guest/items/:itemId/attest` prunes, hashes, and inserts. Submit recomputes. A mismatch is `409` `/problems/resign-required` with message `re-sign required`. Re-attest inserts another row. The latest signature row for that question is the one that must match. A repeat attest with the same hash and the same signer fields returns the existing row.
4. **Acknowledgment agrees also write an attestation, at submit.** Kind `ack`. No typed name. The consent checkbox and `consent_decision` stay as S4 built them. The ack row adds device class and the verification snapshot, which `consent_decision` does not store. There is no separate ack widget.
5. **The review queue is `attestation_review`, not S7's `intake_review_item`.** S7 owns field-change review and is out of scope. This table records "verify authority document at check-in" and "staff to obtain at visit". Staff update that table. The attestation row is never updated. S7 does not have to migrate these rows.
6. **Verification is a snapshot, not a foreign key.** Successful guest verification deletes `guest_verification_attempt` and keeps the time only on the session (`verifiedAt`). QVR-22 is still Committed, and the kiosk hand-off record is S7 B.6a. The attestation stores `verification_method` and `verified_at` copied at attest or submit. Methods are the assignment policy (`none`, `email_otp`, `knowledge`, `knowledge_and_otp`), or `kiosk` when `principal.kiosk` is set, or `test` when the assignment is a test. No new verification table.
7. **Age uses today's UTC date.** `workflow_assignment` has no appointment date. That link is S6. One function, `signatureAgeReferenceDate`, returns the UTC date of the server clock. S6 replaces the body with the linked appointment date. A missing patient or a null `cdr_patient.date_of_birth` does not force proxy mode, because the source value does not show age under 18. The read is `CdrPatient` by `subject_patient_id` and owner org. No CDR write.
8. **The purge account stays `quiver_consent_purge`.** Bob's build note is one shared constant. [CONSENT_PURGE_DB_USER](apps/api/src/services/consent/consentPurgeUser.ts) is interpolated into the new triggers. No second account, no Terraform user, no job, no schedule. The existing migrate-task refusal already covers this name.
9. **Canonical JSON is local code.** No `rfc8785` dependency. The serializer lives in `@quiver/types`. SHA-256 of those UTF-8 bytes uses `node:crypto` in the API. The types package does not take a Node crypto import.
10. **Kiosk idle is five minutes. Remote guest idle stays thirty.** The cap is set on the guest session cookie when the grant is a kiosk. The session ends when the packet completes, which is the hook already in [apps/api/src/routes/guest.ts](apps/api/src/routes/guest.ts), or when that idle expires. Ending it on the first item of a multi-item packet would make the rest unreachable.

## Signature item

A `signature` module joins the registry in [packages/types/src/schemas/questionnaires/itemTypes/registry.ts](packages/types/src/schemas/questionnaires/itemTypes/registry.ts). `QUESTION_TYPES` and `definitionSchemas` in [packages/types/src/schemas/questionnaires.ts](packages/types/src/schemas/questionnaires.ts) gain the same key. `schemaVersion` stays `1`.

The definition is `questionBaseSchema` plus `namePath` and `documentKeys` (one or more document keys, each matching `questionIdField`). `namePath` must be an earlier addressable path whose answer is a string. That is a `free_text` question or a `free_text` sub-field. `definitionIssues` rejects anything else. There is no name item type today.

The answer is `{ typedName, accepted, proxy }`. `typedName` is plain text, at most 200 characters. `accepted` is a boolean. `proxy` is null or `{ relationship, authority, authorityDescription }`.

- Relationship: `parent_guardian`, `court_appointed_guardian`, `caregiver`, `spouse_partner`, `adult_child`, `other`.
- Authority, optional: `parent_guardian_of_minor`, `court_appointed_guardian`, `healthcare_poa`, `other_legal_representative`.
- `authorityDescription` is plain text, at most 4,000 characters, required when an authority is set. Stored escaped. The existing plain-text check used for respondent text applies.

`isEmpty` is true unless `accepted` is true and `typedName` is non-empty after trim. Required and empty fails submit with `This question is required`. `prune` is the identity. `formatAnswer` returns `Signed` or `Signed by a proxy`, plus the typed name, and does not include the authority description, IP, or user agent. `scoringIssue` refuses a score term on the path. `optionCodes` is empty.

The attestation statement is a constant in `@quiver/types`, version `1`: typing the name and checking the box is the signer's electronic signature, with intent to sign the documents listed with it. The record stores that version id. The listed titles come from the published versions at render time. Counsel can replace the sentence before launch by bumping the version. The checkbox is rendered unchecked. `accepted` defaults absent.

## What gets signed

On open, the guest item payload gains `signaturePresentations`: for each signature question, each document key resolved the same way consent open resolves a key (org override whose published type matches, otherwise platform). Each entry has title, summary, body, version number, and content hash. While the response is `in_progress`, open inserts a `consent_served` row per document version, using the signature question id. That table already allows more than one version per question ([1745645100134-ConsentDocuments.ts](apps/api/src/migrations/1745645100134-ConsentDocuments.ts) indexes `(workflow_response_id, question_id)` and does not unique it). A submitted response gets no new served row. The body is the version they signed when one exists.

The attest and submit bodies carry `signatureSeen`: document key to `{ version, contentHash }`. A missing served row, or a version that is not the current published version, is the existing `409` `/problems/consent-version-changed`. The problem body has no title, summary, body, or name.

The canonical payload is exactly these fields:

- `answers`: the pruned answer object, including the signature answer.
- `questionnaireVersionId`: `workflow_assignment_item.definition_version`.
- `consents`: one entry per document the signer is allowed to sign, `{ documentKey, versionId, contentHash }`, sorted by `documentKey`.

The builder omits `prefill` and every server timestamp by not copying them. A test passes a blob that contains both and asserts they are absent. Version ids are numeric inside the hash and the database column. API responses use the document key and the version number.

Canonical form is RFC 8785 plus NFC strings, in `@quiver/types`:

- Object keys sorted by UTF-16 code unit at every level. Arrays keep their order.
- No insignificant whitespace. UTF-8. Hash stored as lowercase hex.
- Non-finite numbers rejected. `-0` serializes as `0`. Numbers use `Number.prototype.toString` (so `1.0` and `1` are the same).
- Strings are NFC. Absent keys are omitted. Explicit `null` stays `null`.

Published RFC 8785 section 3 vectors are checked in, plus a golden payload with its expected SHA-256.

Hash input is the pruned answers, so a later prune cannot change it. The check runs on the server.

A caregiver, spouse or partner, adult child, or other proxy with no authority selected cannot sign `roi_hipaa` or `financial_agreement`. Those keys are left out of `consents`. Any of the four authorities, including `other_legal_representative` with a description, can sign them. Treatment and assignment of benefits stay in the signed set. Submit still succeeds. Each excluded key becomes an `obtain_at_visit` review row. If every document on that question is excluded, no signature attestation is required for it. If any document remains, the signature is still required.

Any proxy signature (`proxy` not null, and at least one document signed) creates one `verify_authority` review row for that question.

Under 18 at `signatureAgeReferenceDate`: `proxy` is required, and the relationship must be `parent_guardian` or `court_appointed_guardian`. Otherwise attest and submit are `422`. Healthcare POA is not enough for a minor. State minor-consent exceptions stay with staff.

`name_edited` is computed on the server. It is true when the NFC-trimmed typed name differs from the NFC-trimmed string at `namePath` in the pruned answers. The client prefills from that path and clears the field when proxy mode is turned on. Turning proxy on does not by itself set the flag. The flag is the comparison.

## Attest and submit

`POST /guest/items/:itemId/attest` is on the guest router. It requires a verified guest, the same PHI-item gate `submitItem` already uses. The org must have `intake.signature` or the handler returns `403` and no statement text. The service prunes, applies the minor and authority rules, checks `signatureSeen`, computes the hash, and inserts one `questionnaire_attestation` row of kind `signature` per signature question that still has a signable document. An unchanged latest row is reused.

`submitGuestItem` in [apps/api/src/services/guest/guestPacketService.ts](apps/api/src/services/guest/guestPacketService.ts) recomputes that hash inside the same transaction as `consent_decision`. Mismatch: `409`, response stays `in_progress`, no new ack row. Match: submit proceeds, and each agreed acknowledgment consent inserts kind `ack` with the same hash, device class, and verification snapshot. Ack rows are written only on the guest path.

`POST /api/questionnaires/:slug/:version/test-response` validates the answer shape and writes no attestation, no review row, and no extra served row. A guest test assignment uses the guest path and does write them. `deleteTestResponse` already returns `409` when consent evidence exists. The same `409` applies when an attestation or review row points at the response.

Device class is `kiosk` or `remote`, then `/`, then `edge`, `chrome`, `safari`, `firefox`, or `other`, matched in that order from the user-agent family token. No version, no new parser dependency. The raw user agent is stored on the attestation, capped at 512 characters, the same cap as `consent_decision`. It is not copied into audit `details` or logs.

Audit on attest uses the guest audit path that already records `KIOSK_SESSION_ENDED`. Action `GUEST_ATTESTATION_RECORDED`. Details are the response id and the attestation slug. No name, no proxy text, no hash, no IP.

## Tables

`questionnaire_attestation` is insert-only. Slug is the client handle. Columns: response id, question id, kind (`signature` or `ack`), typed name, `name_edited`, `is_proxy`, proxy relationship, proxy authority, proxy authority description, `attested_at` (UTC, server clock), definition version number, consent versions JSON (document key, numeric version id, content hash), answers hash, statement version, delivery app, kiosk flag, IP, device class, user agent, verification method, `verified_at`. Proxy name is the typed name. It is not a second column. No `updated_at`.

`attestation_review` is the mutable staff queue. Slug is the client handle. Columns: response id, question id, document key (null for authority checks), reason (`verify_authority` or `obtain_at_visit`), status (`open`, `verified`, `not_verified`), `resolved_by_user_id`, `resolved_at`, `created_at`. No proxy text on this table. Unique on response, question, reason, and document key so a second submit does not duplicate an open row.

Foreign keys from both tables to `workflow_response`, and from the attestation's consent version ids inside the JSON are not foreign keys (the JSON lists them; the served rows already restrict the version). The response foreign keys are `ON DELETE RESTRICT`. `resolved_by_user_id` references `user` and is listed in `key_remap` only if the table were `safe`. Both tables are `delete_rows`, so the remap list is the `delete_rows` shape used for `consent_decision`.

`BEFORE UPDATE` on `questionnaire_attestation` always `SIGNAL SQLSTATE '45000'`. `BEFORE DELETE` signals unless `SUBSTRING_INDEX(SESSION_USER(), '@', 1)` equals `quiver_consent_purge`. `CURRENT_USER()` is not used. `attestation_review` has no trigger. The migration number is the next free timestamp after `1745645100134` and after any open pull request. Re-check that list before adding the file. `image-migrations.json` moves to that head.

`down()` drops the new triggers before the new tables, and throws without dropping anything when either new table has a row. Tests clear with `TRUNCATE`. Deployed rollback is turning off the `intake.signature` grant and reverting the code. `down()` is not run once attestation rows exist. Those rows are kept at least six years (X.2).

`removeAssignmentItem` already refuses a submitted response. The new restrict foreign keys make a direct delete of `workflow_response` fail too. The app user can still drop triggers. That is the X.15 threat note. This slice does not change the database user.

The release migration task already refuses to run when `quiver_consent_purge` or an anonymous account exists. No new guard.

## Staff and the runner

`POST /api/attestation-reviews/:slug/resolution` with `{ status: "verified" | "not_verified" }`. It is not on the workflows router. `requireFeature('intake.signature')` and `requirePhiAccess()`. The review is loaded through the assignment's owner org. Another org is `404`. The attestation row is not written. Audit `ATTESTATION_REVIEW_RESOLVED` with the review slug and the status.

The staff response payload gains attestations and reviews when the caller has `intake.signature` and PHI access. IP and user agent are not in that payload. The page section is read-only for the signature and has verify / not verified actions on open review rows. Loading and error use the problem body. The page imports the new `packages/api-client` methods. Callers without the grant get the response they get today, without the attestation section.

`questionControlMap` gains `signature`. The control is a fieldset: document title and summary, a disclosure for the body, the statement, a name input, an unchecked checkbox, and the proxy group. The checkbox label includes the document titles. Prefill is passed in from the runner's current answers at `namePath`. Turning proxy on clears the name. Turning it off restores the prefill when the field is empty. Care, Apex, and the admin test runner pass `signaturePresentations` the same way they pass consent presentations. The admin runner does not call attest.

An old bundle that cannot parse `signature` already takes the `update-required` state. The grant defaults off, so an org does not receive the item until `intake.signature` is on.

Adding an assignment item whose schema contains a signature question fails when the owner org has no enabled grant. A guest GET in that case is `403` and the body does not include the statement or the document text.

## Kiosk

In the guest session middleware, a kiosk principal sets `req.session.cookie.maxAge` to five minutes. The constant lives next to the thirty-minute guest idle in [packages/types/src/workflows.ts](packages/types/src/workflows.ts). Rolling touch still extends it while the kiosk is in use. Remote sessions keep `getGuestSessionMaxAgeMs()`.

When a kiosk packet completes, the submit path keeps the current grant expiry and `KIOSK_SESSION_ENDED` audit, and also clears the guest session the way `POST /guest/logout` does, after the response body is ready. The submit body still carries the consent copy for that response.

Care and Apex, which are two copies of the same guest app, share a small kiosk-end helper in `core-ui`: on packet complete or on five minutes without input, clear in-memory answers, `POST /guest/logout`, and `history.replace` a neutral screen that says the session has ended and shows no answers. A `pageshow` from the back-forward cache and a `popstate` stay on that screen. Draft answers are not written to `localStorage` or `sessionStorage`. The claim payload already knows kiosk on the server; the packet payload gains a `kiosk` boolean so the client can start the idle clock. That boolean is not PHI.

## Sanitize map

[classification-map.yaml](infra/ops/sanitize/classification-map.yaml) is `map_version: 11` on this branch, with a draft determination. This slice takes version 12 unless an open pull request already holds it. Re-check before editing. Update the bindings that pin version 11 (`determination.test.ts`, `loadMap.test.ts`, `preflight.test.ts`, and the version 11 draft row's successors). Add a draft determination row in the same shape as version 11. Mark replaces `draft` with his signature. The builder does not sign it. The coverage gate is unmapped columns. The pack stays blocked until he signs, which is the existing rule.

Both new tables are `delete_rows`, table and every column, same shape as `consent_decision`. The sanitizer already drops triggers on a `delete_rows` table. A sanitizer test names the attestation update trigger and asserts the packed dump has none.

X.8: this repo has no dependency-cruiser setup. A source test fails if the attestation service directory imports a CDR write module. The only CDR import allowed there is the `CdrPatient` read.

## Tests

No `_sandbox` or `_localdata`. Integration file: `tests/integration/questionnaires/signature.api.integration.test.ts`. The trigger cases extend the consent MySQL test's purge-user setup rather than creating another account. Canonical vectors live beside the types module and run under the types 90% include.

Add `itemTypes/signature.ts` and the canonicalizer to the include list in [packages/types/vitest.config.ts](packages/types/vitest.config.ts). Add the attestation service to the integration coverage include in [apps/api/vitest.integration.config.ts](apps/api/vitest.integration.config.ts) at 90% branches (X.10).

- S1. A required signature left unaccepted, or accepted with a blank name, is `422` `This question is required`. No attestation row.
- S2. Prefill from the earlier free-text answer. A different typed name sets `name_edited`. The same name leaves it false. Proxy-on in the client test clears the input.
- S3. The checkbox starts unchecked. An agreed acknowledgment writes kind `ack` with statement version, `attested_at`, device class, and verification method. No typed name.
- S4. Attest, change any other answer, submit. `409` `/problems/resign-required`, response still `in_progress`. Attest again and submit succeeds. Two signature rows exist. The latest hash matches. A raw `UPDATE` of the first row still signals.
- S5. A caregiver proxy with no authority submits. ROI and the financial agreement are absent from the stored consent list and each has an `obtain_at_visit` row. Treatment stays in the hash. A proxy with `healthcare_poa` and a description signs ROI, and a `verify_authority` row exists.
- S6. DOB that is under 18 on the fixed clock requires proxy with `parent_guardian` or `court_appointed_guardian`. A 19th birthday on that clock does not. A null DOB does not.
- S7. App-user `UPDATE` and `DELETE` on `questionnaire_attestation` signal. `quiver_consent_purge` can `DELETE` and cannot `UPDATE`. The trigger body contains that literal. The test refuses a non-local host and drops the user in `finally`, reusing the consent setup.
- S8. Deleting the parent `workflow_response` fails. `removeAssignmentItem` on a submitted item fails.
- S9. RFC 8785 vectors pass. Non-finite numbers throw. Array order is kept. Consent entries sort by key. `prefill` and timestamps are absent. The golden hash is lowercase hex. `1.0` and `1` canonicalize the same. An absent key and an explicit `null` differ. A composed and a decomposed string canonicalize the same.
- S10. Catalog publish still rejects a consent item aimed at a signature type. A signature item aimed at a published `treatment` version publishes. A mismatched org override type is refused.
- S11. An org without `intake.signature` cannot add the item. Guest GET is `403` and the body has no statement and no document text. The admin test-response path writes no attestation and no review row.
- S12. Staff resolution without PHI access is `403`. Another org's review slug is `404`. A verified resolution does not change the attestation row. Audit details have no name and no IP.
- S13. On empty tables, `down()` drops the triggers first. When an attestation row exists, `down()` throws and the triggers remain. Cleanup uses `TRUNCATE`.
- S14. Map version 12 lists both new tables. No Terraform, migration, or deploy script creates a purge user, job, or schedule. The attestation service sources do not import a CDR writer. The sanitize integration job passes, and the pack has no attestation trigger.
- S15. Runner: name prefill, proxy clear, unchecked checkbox, and the statement plus a document title. Kiosk helper: after the idle callback, the neutral screen is showing and the answer text is gone.

Browser check before calling the UI done: guest runner prefill, proxy clear, and failed submit focus; staff response shows the signature and records verified without an edit control; kiosk path ends on the neutral screen and browser Back does not show the answers. Care and Apex both, at desktop width. If the kiosk apps are not running, say what was not clicked.

## Docs

Update [docs/questionnaire-platform.md](docs/questionnaire-platform.md): the `signature` row in the type table, name prefill as an in-form path, the statement version, proxy authority, the under-18 rule and the UTC-today stand-in until appointment link, attest-then-submit, and staff verify without editing the signature. Update the consent paragraph that says signature types cannot be placed on a form: they are placed through a signature item, and a consent item still cannot point at them.

Update [docs/features-roles-and-shells.md](docs/features-roles-and-shells.md) with `intake.signature`, default off.

Update [docs/guest-workflow-platform.md](docs/guest-workflow-platform.md): kiosk idle is five minutes; remote guest idle stays thirty; the kiosk session ends on packet complete or that idle, then a neutral screen.

Do not link this plan, `AGENTS.md`, or `.cursor/`. Run `pnpm updocs`.

## Out of scope

Drawn signature, flattened PDF, an e-sign vendor, amendments. S6 appointment linking, other than the single date function S6 will replace. S7 prefill, `intake_review_item`, and the kiosk hand-off record. A durable guest-verification table. Counsel ESIGN sign-off and final legal text (S8). Writeback to Suno or Noah. A purge user, job, or schedule. Changing the thirty-minute remote guest idle. Rewriting `guest.ts` into a new controller. A new npm canonical-JSON package. A second purge account name.

## Completeness

1. Attestation and review slugs are the client handles. Document keys and question ids stay the authoring handles. Numeric version ids stay inside the hash and the row.
2. Resolution is `requireFeature('intake.signature')` plus `requirePhiAccess()`, on its own router. Guest attest and submit stay on `/guest`.
3. The staff page imports the api-client methods. Care and Apex call `/guest`, not the staff client.
4. The runner has the statement, the unchecked box, prefill, proxy clear, the `409` re-sign path, and loading, empty, and error on the staff review actions. Kiosk ends on a neutral screen.
5. The three docs above are updated and synced.
6. Attest and resolution call audit with ids and the action. No typed name, proxy text, IP, user agent, or document body in `details`.
7. S1 fails if a blank signature submits. S5 fails if a caregiver with no authority signs ROI. S6 fails if an under-18 patient signs as themselves. S7 fails if the app user can update the row. S11 fails if an org without the grant is served the document text.
