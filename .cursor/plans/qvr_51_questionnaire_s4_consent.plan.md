---
name: QVR-51 consent item
overview: "S4 adds versioned consent documents, an agree/decline consent item, append-only decisions and withdrawals, and a text copy the respondent can download in session. Checkbox-only is enforced by consent type. Signature capture stays on QVR-52. This file and the implementation share one pull request."
todos:
  - id: documents
    content: Consent document, version, and approval tables, with the hash, the authoring routes, and consent.author
    status: pending
  - id: item
    content: Consent item type, served-version proof, and submit rules on the guest and test routes
    status: pending
  - id: evidence
    content: Append-only decisions, withdrawals, text copy, and the marketing opted-out query
    status: pending
  - id: immutability
    content: X.15 triggers, RESTRICT foreign keys, removeItem refusal, sanitize map entries
    status: pending
isProject: false
---

# QVR-51 Questionnaire S4: consent documents and consent item

This file and the implementation share one pull request. There is no separate plan-only pull request. The first commit is the plan. Application code lands on this same branch.

Branch `galen/qvr-51-questionnaire-consent-item-type-versioned` starts at `origin/master` `66f08c13`. The file:line notes were read on `af1e9b60` before that cut. S0 through S3 are on this master: the item-type registry, `acceptVisibleAnswers`, and `staffAnswerRows`. The build re-cites every file:line on this branch before changing them.

The brief is the S4 section of the Linear document "Questionnaire enhancements for intake: requirements", plus X.1–X.15. Mark locked signature Option A, one appointment per intake, and no writeback. This plan does not reopen those. It records the implementation choices the brief leaves to the builder.

`schemaVersion` stays literal `1`. There is no second parser and no `platform_setting` flag. `intake.consent` is a feature key, default off, the same way `guest-workflow-access` is off until a grant exists (`apps/api/src/migrations/1745645100032-GuestWorkflowAccessFeature.ts`).

## Decisions

1. **Three feature keys, no new guard.** `intake.consent` is the per-org flag (X.9). `consent.author` is the dedicated authoring permission (C.12, and the example in X.3). `consent.withdraw` is the staff withdrawal permission. Withdrawal is a patient-record action, so it does not reuse `consent.author`. Routes use `requireFeature` or `requireOperator` plus `requirePhiAccess()` where the body has PHI. ADR-0004. No `requireOrgType`.
2. **Compliance approval is a second person with the same authoring key.** Publish inserts a version only when an approval row exists for the current draft hash and the approver is a different user who holds `consent.author`. There is no third key. A self-approval is refused.
3. **Signature-class documents can be stored and cannot be placed on a form.** Acknowledgment types are `npp_receipt`, `marketing`, `photo_video`, and `informational`. Signature types are `treatment`, `financial_agreement`, `roi_hipaa`, and `assignment_of_benefits`. A consent item has no checkbox/signature switch. The document's type is the switch (C.5a). Typed-name capture is QVR-52.
4. **The 4,000-character cap is for respondent text (X.5).** Consent title is at most 200 characters, summary at most 2,000, body at most 100,000. The respondent's answer is the enum `agree` or `decline`, not free text. No withdrawal note.
5. **The copy is `text/plain`, generated in the request.** No PDF library, no S3 object, no mail send (C.7a, X.13, R0). The practice copy is the same bytes on a staff route.
6. **Marketing and photo are a service result, not a route.** Absent, declined, withdrawn, or unsigned means opted out (BH-IQ-17). No marketing-list integration.
7. **The served row, the approval, the version, the decision, and the withdrawal are insert-only.** The mutable row is the document draft. Triggers use one shared user name, `quiver_consent_purge` (Bob's build note). Nothing in Terraform, migrations, or deploy scripts creates that user.
8. **A catalog form references a platform document key.** An org may publish an override with the same key and the same consent type. Open uses the org's latest published version when one exists, otherwise the platform version.

## Documents and versions

`consent_document` is the mutable draft and the public handle.

- `slug` is the client handle. Opaque, unique, generated. Numeric ids stay off the API.
- `document_key` matches the question-id grammar in `packages/types/src/schemas/questionnaires/itemTypes/shared.ts` (`questionIdField`).
- `org_id` is null for a platform document. A stored generated column `org_scope_id` is `org_id` or `0`, with a unique key on `(org_scope_id, document_key)`, so two platform documents cannot share a key and MySQL's nullable unique does not have to.
- `consent_type` is one of the eight types above and does not change after insert.
- `draft_title`, `draft_summary`, `draft_body` are plain text. The service rejects HTML and markdown markers the same way respondent text is stored as plain text. Render escapes. The draft is editable. Publishing does not clear it, so the next version starts from it.
- `draft_updated_by_user_id` is the last editor.

`consent_document_version` is the published snapshot: `version_number` starting at 1, title, summary, body, `content_hash`, `approval_id`, `author_user_id`, `published_at`. Unique on `(consent_document_id, version_number)`. No update and no delete.

Canonical text is NFKC, trim, then `title`, `summary`, and `body` joined with a blank line (`\n\n`). `content_hash` is the lowercase hex SHA-256 of those UTF-8 bytes. The string function lives in `@quiver/types`. The API hashes it. The client does not get to choose the hash that is stored.

`consent_approval` stores `consent_document_id`, `content_hash`, `approver_user_id`, and `created_at`. Insert-only. Publish requires an approval whose hash equals the canonical hash of the current draft, whose approver holds `consent.author` on the document's org (the platform org for a platform document), and whose approver is not `draft_updated_by_user_id`. Editing the draft after that approval changes the hash, so publish refuses until a new approval matches.

Foreign keys into these tables, and from version and approval back to the document, are `ON DELETE RESTRICT`.

## Authoring routes

New controller. It parses and calls a service. It does not touch TypeORM (R3.2). The service takes `orgId` as an argument for org documents (R3.3). Platform documents are a separate service function, and the route reaches it only after `requireOperator()`.

| Method | Path | Gate |
| --- | --- | --- |
| GET | `/api/consent-documents` | `requireFeature('consent.author')`. List is the effective org, plus platform documents when the caller is an operator. |
| POST | `/api/consent-documents` | `consent.author`. Body includes `documentKey`, `consentType`, title, summary, body. Platform create also requires `requireOperator()`. |
| GET | `/api/consent-documents/:slug` | `consent.author`, and the row's org is the effective org or the row is platform and the caller is an operator. |
| PUT | `/api/consent-documents/:slug` | Same scope. Replaces the draft fields. Does not write a version. |
| POST | `/api/consent-documents/:slug/approvals` | Same scope. Records approval of the current draft. |
| POST | `/api/consent-documents/:slug/publish` | Same scope. Inserts the next version or `409`. |

Audit actions, ids only: `CONSENT_DOCUMENT_DRAFT_SAVED`, `CONSENT_APPROVAL_RECORDED`, `CONSENT_VERSION_PUBLISHED`. `details` carry the document slug and, on publish, the version number. They do not carry title, summary, body, or hash.

`packages/api-client` grows a `consentDocuments` group. The admin UI imports it.

No seed of legal text. Compliance copy is S8.

## Consent item

A `consent` module joins the registry in `packages/types/src/schemas/questionnaires/itemTypes/registry.ts`. The definition is `questionBaseSchema` plus `documentKey`. There is no mode flag and no embedded legal text. `schemaVersion` stays `1`.

`addressablePaths` is the question id only. The answer schema is `z.enum(['agree', 'decline'])`. `isEmpty` is true for anything other than those two strings. `prune` is the identity. `formatAnswer` returns `I agree` or `I decline`. `optionCodes` is those two strings, so a later question can use `showIf` with `equals` `agree`.

Required means the question's existing `required` flag.

- Required and missing, or required and `decline`: submit is `422`, message `This question is required`, and no decision row is written.
- Optional and missing: submit succeeds, and no decision row is written.
- Optional and `decline`: submit succeeds, and a decline decision is written.
- `agree`: a decision is written.

A scoring term whose path is a consent question fails schema parse. Consent is not a score.

Catalog publish (`questionnaireCatalogService`) loads each consent item's `documentKey`. Publish succeeds only when a platform document with that key has a published version and its `consent_type` is an acknowledgment type. A signature type, a missing key, or a key that exists only on an org fails publish. That is the checkbox-only rule. It is not a field on the question.

`staffAnswerRows` already falls through to `formatAnswer` for a scalar question (`apps/web/src/routes/admin/questionnaires/[slug]/responses/answerRows.ts`). The consent row shows the question prompt and `I agree` or `I decline`. The legal text is not repeated there. The copy route is the text.

The control map (`packages/core-ui/src/components/questionnaire/questionControlMap.ts`) gains `consent`. The control shows the title and summary, and a disclosure that reveals the body. Opening the disclosure is available before the choice. It is not required. A required item shows one control, "I agree". An optional item shows "I agree" and "I decline". The group is a fieldset named with the title. The choice's accessible name includes the title.

## Served version and submit

`consent_served` is insert-only: `workflow_response_id`, question id, `consent_document_version_id`, `content_hash`, `served_at`. `ON DELETE RESTRICT` to the response and to the version.

On `GET /guest/items/:itemId`, for each consent question, the service resolves the version (org override, else platform) and inserts a served row when the response does not already have a served row for that version. The item payload adds, per consent question, `title`, `summary`, `body`, `versionNumber`, and `contentHash`. Those fields are absent when the flag is off.

The guest submit body carries `consentSeen`: a map from question id to `{ version, contentHash }`. Submit refuses unless every consent answer's seen version equals the current published version and a served row for this response has that version and hash. A newer publish while the draft was open, or a version that was never served, is `409` with problem type `/problems/consent-version-changed`. The problem body has no title, summary, body, or decision. The runner clears the consent answers and reloads the item.

`POST /api/questionnaires/:slug/:version/test-response` has no earlier GET. The service resolves the current version, compares `consentSeen`, and inserts the served row only when they match, in the same transaction as the decision. A mismatch writes nothing and returns the same `409`. The next call with the current version succeeds.

Both paths go through one service function. `validateResponseForSubmit` still checks the answer shape. The version check is not inside the Zod schema, because the schema cannot see the served rows.

Adding an assignment item whose definition contains a consent question fails when the owner org has no enabled `intake.consent` grant. `isFeatureEnabledForOrg` is the check, the same helper guest claim already uses (`apps/api/src/routes/guest.ts`, `apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts`). A guest GET of such an item when the grant is off returns `403` and does not include the document text.

`deleteTestResponse` returns false (the route stays a not-found or conflict, matching the current boolean) when a served, decision, or withdrawal row points at the response. Consent evidence is not removed by the test-response delete. Responses with no consent rows still delete.

## Decisions, withdrawal, copy, marketing

`consent_decision` is insert-only. One row per response and question. Columns: response id, question id, version id, `content_hash`, `decision` (`agree` or `decline`), `withdrawable` (true only for an optional agree), `ip`, `user_agent`, `created_at`. IP and user agent are the X.1 evidence fields. They are not copied into audit `details`, logs, or the download. Foreign keys `ON DELETE RESTRICT`.

`consent_withdrawal` is insert-only. One row per decision (`unique` on `consent_decision_id`). Columns: decision id, `actor_user_id`, `created_at`. No note.

`POST /api/workflows/assignments/:assignmentSlug/items/:itemId/consent-withdrawals` with `{ questionId }`. Gate: `requireFeature('consent.withdraw')` and `requirePhiAccess()`. The decision must be `withdrawable`. A second withdrawal, a required consent, a decline, or another org is refused. Audit `CONSENT_WITHDRAWN` with the decision id and the version id. Not the decision value.

The copy is built from the version row and the decision:

```
{title}

{summary}

{body}

Decision: I agree
Version: {versionNumber}
Content hash: {contentHash}
Recorded: {ISO timestamp}
```

`GET /guest/items/:itemId/consent-copy` returns `text/plain` and `Content-Disposition: attachment` after that guest's item is submitted. It does not send mail. A source test fails if the consent service directory imports the mail sender.

`GET /api/workflows/assignments/:assignmentSlug/items/:itemId/consent-copy` is the practice copy. Gate: `requireFeature('intake.consent')` and `requirePhiAccess()`. Audit `CONSENT_COPY_READ` with the response id and the version ids.

`effectiveConsentChoice(dataSource, orgId, patientId, consentType)` returns `opted_in` or `opted_out`. It is `opted_in` only when `consentType` is `marketing` or `photo_video` and the patient's latest submitted decision of that type, in that org, is `agree` with no withdrawal. No patient, a null `subject_patient_id`, a decline, a withdrawal, or no row is `opted_out`. No HTTP route. The patient id comes from `workflow_assignment.subject_patient_id` through the response's item.

`intake.consent` and `consent.withdraw` join `PHI_FEATURE_KEYS` in `packages/types/src/featureAccessDecisions.ts`. `consent.author` does not. Authoring a template is not a PHI read. None of the three keys get a `feature_default` row.

## Immutability

Migration creates `BEFORE UPDATE` and `BEFORE DELETE` triggers on `consent_document_version`, `consent_approval`, `consent_served`, `consent_decision`, and `consent_withdrawal`. Each `UPDATE` trigger always `SIGNAL SQLSTATE '45000'`. Each `DELETE` trigger signals unless `SUBSTRING_INDEX(SESSION_USER(), '@', 1)` equals `quiver_consent_purge`. The name is the exported constant `CONSENT_PURGE_DB_USER` in one module. The migration interpolates that constant into the trigger body. The test reads the trigger body and asserts the same literal. `CURRENT_USER()` is not used. Inside a trigger it is the definer.

The purge branch is delete-only. The test connects as `quiver_consent_purge` and asserts `UPDATE` still signals. It connects as `DB_USER` (root in CI, `.github/workflows/ci-pr.yml`) and asserts `UPDATE` and `DELETE` both signal. Setup creates the user, grants `DELETE` on these five tables only, and a `finally` block drops the user. No migration, Terraform file, or deploy script creates it, a purge job, or a schedule.

`down()` drops these triggers before it drops the tables. Tests that need to clear rows use `TRUNCATE` or a schema reset. They do not `DELETE`.

`removeAssignmentItem` (`apps/api/src/services/workflows/workflowAssignmentService.ts`) refuses when the item has a `workflow_response` with status `submitted`, including a draft assignment a test builds that way. The existing draft-only refusal stays. A direct delete of `workflow_response` fails when a served row or a decision row points at it, because those foreign keys are `ON DELETE RESTRICT`. Cascades do not fire the triggers, so the restrict is what stops `workflow_assignment_item`'s existing `ON DELETE CASCADE` into `workflow_response`.

The triggers guard application bugs. The app user can drop them. That is the accepted threat note from X.15. This slice does not change the database user.

## Sanitize map

`infra/ops/sanitize/classification-map.yaml` gains entries in this change. `map_version` becomes `7`.

- `consent_document` is `safe`. Draft title, summary, and body are `free_text_scrub`. `id`, `slug`, and `org_id` are listed in `key_remap`. Platform rows use the null `org_id` path the map already allows for nullable foreign keys.
- The five insert-only tables are `delete_rows`, table-level and every column, same shape as `cohort_recompute_receipt`. The sanitizer already drops every trigger on a `delete_rows` table before it writes (`infra/ops/sanitize/src/sql/dropTriggers.ts`). No new drop mechanism. A sanitizer test names one of these triggers and asserts the drop.

`infra/ops/sanitize/src/determination.test.ts` binds the committed map hash for version 6 to Mark's determination. Changing the map without a version 7 row signed by Mark fails that test. This slice does not write a determiner name. The PR adds the map entries and the version bump. Mark adds the version 7 determination before the binding test is expected to pass. The coverage gate (unmapped columns) is the card's done-when and does not require that signature. The pack stays blocked until he records it, which is the existing rule (X.14, Inc-003).

## UI

Admin list, draft, approval, and publish live under the workflows area in `apps/web`, next to questionnaires. The page has loading, empty, and error states. It is visible when `consent.author` is granted. The client methods are the ones the page imports.

The submitted staff response gains a download action that calls the copy method, and a withdraw action on a withdrawable decision. Withdraw is hidden without `consent.withdraw`. Both show an error from the problem body. They do not render IP or user agent.

`QuestionnaireRunner` shows a download after a successful submit when the schema contains a consent question and the parent passes the copy URL. Care, Apex, and the admin test runner already mount the runner (`apps/care/src/App.tsx`, `apps/apex/src/App.tsx`, `apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx`). Those three pass the URL. No new Care or Apex screen. An old bundle that cannot parse `consent` already takes the `update-required` state (`parseQuestionnaireSchema` failure). The grant defaults off, so an org does not receive the item until `intake.consent` is turned on.

## Out of scope

Typed-name signature, proxy signer, and attestation (QVR-52). Final consent list and legal text (S8). Email of the copy. PDF. A marketing-list route or a change to support-list membership. Writeback to Suno or Noah. A purge user, job, or schedule in any deployed environment. Appointment linking (QVR-49). Prefill (QVR-50). Unfinished-draft retention (open decision 7) and the counsel ESIGN check, which Blackhat recorded as not build gates. Rewriting `guest.ts` into a new controller. Changing guest feature checks from `isFeatureEnabledForOrg` to a guest-role-only query.

## Tests

Answers, titles, and hashes are written in the test. No `_sandbox` or `_localdata`. Integration file: `tests/integration/questionnaires/consent.api.integration.test.ts`. Trigger file lives beside the other MySQL integration tests and opens its own connections.

| Id | What fails the guard |
| --- | --- |
| C1 | A required consent left unset, and a required consent sent as `decline`, are each `422` with `This question is required`. No decision row. |
| C2 | An optional `decline` submits. The decision row stores that version id and the hash of the canonical text. An optional omit submits with no decision row. |
| C3 | Raw `UPDATE` and raw `DELETE` as `DB_USER` against the version, decision, and withdrawal tables each fail with the trigger `SIGNAL`. The same `UPDATE` as `quiver_consent_purge` fails. `DELETE` as that user succeeds. The `finally` block drops the user. |
| C4 | Deleting the parent `workflow_response` fails. `removeAssignmentItem` on an item with a submitted response fails. |
| C5 | After open, a newer published version makes submit `409` `/problems/consent-version-changed`. The response stays in progress. A second open and an agree on the new version succeeds, and the stored hash is the new text. |
| C6 | A questionnaire whose consent item points at a signature-type document fails catalog publish. An acknowledgment type publishes. |
| C7 | A caller without `consent.author` receives `403` on publish. The author of the draft receives `409` on a self-approval. A different user with `consent.author` can approve, and publish then inserts version 1. |
| C8 | Guest copy after submit is `text/plain` and contains the title and `Decision: I agree`. The consent service sources do not import the mail sender. The staff copy without `canAccessPhi` is `403` and writes no audit row that contains the body. |
| C9 | `effectiveConsentChoice` is `opted_out` when the patient has no row, a decline, or a withdrawal, and `opted_in` only for a current marketing agree. |
| C10 | An org with no `intake.consent` grant cannot add the item, and a guest GET does not return the body. |
| C11 | The runner shows the title, the summary, and the body after the disclosure control is used. The agree control's accessible name includes the title. A required item has no decline control. |
| C12 | `down()` drops the triggers before the tables. The test cleanup that removes its own rows uses `TRUNCATE`. |
| C13 | Every new table is in the classification map. A repo search finds no Terraform, migration, or deploy script that creates `quiver_consent_purge` outside the test. |

## Docs

Update `docs/questionnaire-platform.md` with the consent item, the document key, version pinning at open, the acknowledgment types, and the statement that the copy is downloaded in session and is not emailed. Update `docs/features-roles-and-shells.md` with the three keys and the default-off grant. Do not link this plan, `AGENTS.md`, or `.cursor/`. Run `pnpm updocs`.

## Completeness

1. Document slugs and document keys are opaque. Version numbers are the public version handle, scoped to the document slug, the same way a questionnaire version is scoped to its slug. Response and item ids stay on the routes that already use them.
2. Authoring is `requireFeature('consent.author')`, platform create is also `requireOperator()`, withdrawal is `requireFeature('consent.withdraw')` plus `requirePhiAccess()`, the practice copy is `requireFeature('intake.consent')` plus `requirePhiAccess()`, and guest copy stays on `/guest`.
3. The admin screens import the new `packages/api-client` methods. Guest copy uses the guest cookie and `/guest`, not the staff client.
4. Authoring has loading, empty, and error. The runner has the disclosure, the choice, the `409` reload, and the download. Care and Apex pass the copy URL through the runner they already mount.
5. The two operator docs are updated and synced.
6. Decision and copy reads and the withdrawal write call `req.audit.log`. `details` are ids and the action. No body, no decision value, no IP, no user agent.
7. C1 fails if a required decline submits. C6 fails if a signature type can be placed on a form. C7 fails if the authoring grant is missing. C8 fails if a no-PHI staff session receives the copy. C10 fails if an org without the flag is served the body.
