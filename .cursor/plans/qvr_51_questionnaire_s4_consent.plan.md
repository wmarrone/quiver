---
name: QVR-51 consent item
overview: "S4 adds versioned consent documents, an agree/decline consent item, append-only decisions and withdrawals, and a text copy the respondent can download in session. Checkbox-only is enforced by the locked version's consent type. Signature capture stays on QVR-52. This file and the implementation share one pull request. Round 1 and round 2 fold-ins are in the body."
todos:
  - id: documents
    content: Consent document, version, and approval tables, with the hash, the authoring routes, consent.author, and consent.approve
    status: pending
  - id: item
    content: Consent item type, served-version proof limited to open responses, and submit rules on the guest and test routes
    status: pending
  - id: evidence
    content: Append-only decisions, withdrawals, text copy, kiosk submit copy, and the marketing opted-out query
    status: pending
  - id: immutability
    content: X.15 triggers, RESTRICT foreign keys, removeItem refusal, and the next sanitize map version
    status: pending
isProject: false
---

# QVR-51 Questionnaire S4: consent documents and consent item

This file and the implementation share one pull request. There is no separate plan-only pull request. The first commits are the plan. Application code lands on this same branch.

Branch `galen/qvr-51-questionnaire-consent-item-type-versioned` starts at `origin/master` `66f08c13`. The file:line notes were read on `af1e9b60` before that cut, then checked again at `66f08c13` for the round 1 fold-ins. S0 through S3 are on this master: the item-type registry, `acceptVisibleAnswers`, and `staffAnswerRows`. The build re-cites every file:line on this branch before changing them.

Plan review rounds 1 and 2 are folded here. Round 2 (Bob F1, N1; Blackhat P2-1 through P2-4; LeBron's combined verdict) is the last plan round. Blackhat accepted the CI create-and-drop of `quiver_consent_purge` as root, with the test and deploy guards below. The builder writes no determiner row. Mark signs map version 10.

The brief is the S4 section of the Linear document "Questionnaire enhancements for intake: requirements", plus X.1–X.15. Mark locked signature Option A, one appointment per intake, and no writeback. This plan does not reopen those. It records the implementation choices the brief leaves to the builder.

`schemaVersion` stays literal `1`. There is no second parser and no `platform_setting` flag. `intake.consent` is a feature key, default off, the same way `guest-workflow-access` is off until a grant exists (`apps/api/src/migrations/1745645100032-GuestWorkflowAccessFeature.ts`).

## Decisions

1. **Four feature keys, no new guard.** `intake.consent` is the per-org flag (X.9). `consent.author` drafts and publishes. `consent.approve` is Compliance approval (C.12, LeBron's round 1 ruling). `consent.withdraw` is the staff withdrawal permission. Withdrawal is a patient-record action, so it does not reuse `consent.author`. Routes use `requireFeature`, `requireAnyFeature`, or `requireOperator`, plus `requirePhiAccess()` where the body has PHI. ADR-0004. No `requireOrgType`. Mark can override the approval split.
2. **Compliance approval is `consent.approve`, held apart from authoring.** Publish inserts a version only when an approval row exists for the current draft hash and the approver holds `consent.approve` and is not `draft_updated_by_user_id`. A second `consent.author` is not enough. A self-approval is refused. The approval stores the approver, the time, and the version it unlocks, and it is audited.
3. **Signature-class documents can be stored and cannot be placed on a form.** Acknowledgment types are `npp_receipt`, `marketing`, `photo_video`, and `informational`. Signature types are `treatment`, `financial_agreement`, `roi_hipaa`, and `assignment_of_benefits`. A consent item has no checkbox/signature switch. Catalog publish and open read the type on the published version, not the mutable draft (C.5a). Typed-name capture is QVR-52.
4. **The 4,000-character cap is for respondent text (X.5).** Consent title is at most 200 characters, summary at most 2,000, body at most 100,000. The respondent's answer is the enum `agree` or `decline`, not free text. No withdrawal note.
5. **The copy is `text/plain`, generated in the request.** No PDF library, no S3 object, no mail send (C.7a, X.13, R0). The practice copy is the same bytes on a staff route, scoped to the assignment's owner org, and it does not require `guest-workflow-access`. A kiosk receives the copy on the submit response. A later download is refused for that kiosk session. The admin test runner does not offer a download, because that path writes no decision row.
6. **Marketing and photo are a service result, not a route.** Absent, declined, withdrawn, test, or unsigned means opted out (BH-IQ-17). No marketing-list integration.
7. **The served row, the approval, the version, the decision, and the withdrawal are insert-only.** The mutable row is the document draft, and it has no trigger, so the sanitizer can still remap `org_id`. Triggers use one shared user name, `quiver_consent_purge` (Bob's build note). Nothing in Terraform, migrations, or deploy scripts creates that user.
8. **A catalog form references a platform document key.** An org may publish an override with the same key only when the override's published version has the same `consent_type` as the platform version. Open uses the org's latest published version when one exists and the types match, otherwise the platform version. A different type is refused.

## Documents and versions

`consent_document` is the mutable draft and the public handle.

- `slug` is the client handle. Opaque, unique, generated. Numeric ids stay off the API.
- `document_key` matches the question-id grammar in `packages/types/src/schemas/questionnaires/itemTypes/shared.ts` (`questionIdField`).
- `org_id` is null for a platform document. A stored generated column `org_scope_id` is `org_id` or `0`, with a unique key on `(org_scope_id, document_key)`, so two platform documents cannot share a key and MySQL's nullable unique does not have to. The column is generated, so the sanitizer does not write it. It has a named waiver.
- `consent_type` is one of the eight types above. The service refuses a change after insert. That rule is not a trigger. The evidence of type is the copy on the version row.
- `draft_title`, `draft_summary`, `draft_body` are plain text. The service rejects HTML and markdown markers the same way respondent text is stored as plain text. Render escapes. The draft is editable. Publishing does not clear it, so the next version starts from it.
- `draft_updated_by_user_id` is the last editor. It is a foreign key to `user` and is listed in `key_remap`.

`consent_document_version` is the published snapshot: `version_number` starting at 1, `document_key`, `consent_type`, title, summary, body, `content_hash`, `approval_id`, `author_user_id`, `published_at`. Unique on `(consent_document_id, version_number)`. No update and no delete. Title, summary, and body are the NFKC-trimmed strings that were hashed, so the stored text is the hashed text. `document_key` and `consent_type` are copied from the document at insert. Catalog publish and open read those columns. A raw `UPDATE` of either column signals with the rest of the row.

Canonical text is NFKC, trim, then `title`, `summary`, and `body` joined with a blank line (`\n\n`). `content_hash` is the lowercase hex SHA-256 of those UTF-8 bytes. The string function lives in `@quiver/types`. The API hashes it and stores the normalized fields. The client does not get to choose the hash that is stored.

`consent_approval` stores `consent_document_id`, `content_hash`, `approver_user_id`, and `created_at`. Insert-only. Publish requires an approval whose hash equals the canonical hash of the current draft, whose approver holds `consent.approve` on the document's org (the platform org for a platform document), and whose approver is not `draft_updated_by_user_id`. Editing the draft after that approval changes the hash, so publish refuses until a new approval matches. The published version's `approval_id` points at that row.

Foreign keys into these tables, and from version and approval back to the document, are `ON DELETE RESTRICT`.

## Authoring routes

New controller. It parses and calls a service. It does not touch TypeORM (R3.2). The service takes `orgId` as an argument for org documents (R3.3). Platform documents are a separate service function, and the route reaches it only after `requireOperator()`.

Another org's slug on GET, PUT, approve, and publish is `404`. A non-operator on a platform document is `403`.

| Method | Path | Gate |
| --- | --- | --- |
| GET | `/api/consent-documents` | `requireAnyFeature('consent.author', 'consent.approve')`. List is the effective org, plus platform documents when the caller is an operator. |
| POST | `/api/consent-documents` | `consent.author`. Body includes `documentKey`, `consentType`, title, summary, body. Platform create also requires `requireOperator()`. |
| GET | `/api/consent-documents/:slug` | `consent.author` or `consent.approve`, and the row's org is the effective org, or the row is platform and the caller is an operator. |
| PUT | `/api/consent-documents/:slug` | `consent.author`, same org scope. Replaces the draft fields. Does not write a version. |
| POST | `/api/consent-documents/:slug/approvals` | `consent.approve`, same org scope. Records approval of the current draft. |
| POST | `/api/consent-documents/:slug/publish` | `consent.author`, same org scope. Inserts the next version or `409`. |

Audit actions, ids only: `CONSENT_DOCUMENT_DRAFT_SAVED`, `CONSENT_APPROVAL_RECORDED`, `CONSENT_VERSION_PUBLISHED`. `details` carry the document slug, the approver id on approval, and, on publish, the version number. They do not carry title, summary, body, or hash.

The catalog changes in `packages/types/src/featureCatalog.ts` are `FEATURE_KEYS`, a `FEATURES` entry for each new key, and the `workflows` feature set (`features` is currently only `guest-workflow-access`). `packages/api-client` grows a `consentDocuments` group. The admin UI imports it.

`intake.consent` and `consent.withdraw` join `PHI_FEATURE_KEYS`. `consent.author` and `consent.approve` do not. Authoring and approving a template are not PHI reads. None of the four keys get a `feature_default` row.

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

Catalog publish (`questionnaireCatalogService`) loads each consent item's `documentKey`. Publish succeeds only when a platform document with that key has a published version whose `consent_type` is an acknowledgment type. The check reads the version row. A signature type, a missing key, or a key that exists only on an org fails publish. An org override whose published version has a different `consent_type` from the platform version is refused at publish of the override and at open. That is the checkbox-only rule. It is not a field on the question.

`staffAnswerRows` already falls through to `formatAnswer` for a scalar question (`apps/web/src/routes/admin/questionnaires/[slug]/responses/answerRows.ts`). The consent row shows the question prompt and `I agree` or `I decline`. The legal text is not repeated there. The copy route is the text.

The control map (`packages/core-ui/src/components/questionnaire/questionControlMap.ts`) gains `consent`. The control shows the title and summary, and a disclosure that reveals the body. Opening the disclosure is available before the choice. It is not required. A required item shows one control, "I agree". An optional item shows "I agree" and "I decline". The group is a fieldset named with the title. The choice's accessible name includes the title.

## Served version and submit

`consent_served` is insert-only: `workflow_response_id`, question id, `consent_document_version_id`, `content_hash`, `served_at`. `ON DELETE RESTRICT` to the response and to the version.

On `GET /guest/items/:itemId`, for each consent question, the service resolves the version (org override whose type matches, else platform) and inserts a served row only when the response is still `in_progress` and does not already have a served row for that version. A submitted response is not given a new served row, including when a newer version was published after submit and the guest reopens the confirmation. Guest GETs on a completed packet stay allowed for the rest of the packet (`apps/api/src/middleware/guestPrincipal.ts`). They do not write consent evidence. The item payload adds, per consent question, `title`, `summary`, `body`, `versionNumber`, and `contentHash` from the version the respondent can still decide, or from the version they decided when the response is already submitted.

The guest submit body carries `consentSeen`: a map from question id to `{ version, contentHash }`. Submit refuses unless every consent answer's seen version equals the current published version and a served row for this response has that version and hash. A newer publish while the draft was open, or a version that was never served, is `409` with problem type `/problems/consent-version-changed`. The problem body has no title, summary, body, or decision. The runner clears the consent answers and reloads the item.

`POST /api/questionnaires/:slug/:version/test-response` has no earlier GET. The service resolves the current version and compares `consentSeen`. A mismatch returns the same `409` and writes nothing. A match stores the questionnaire answers and writes no `consent_served` row and no `consent_decision` row. The admin test runner does not create permanent consent evidence.

A guest test assignment uses the guest open and submit path, so it does write served rows and decisions. Those responses are `is_test`. `effectiveConsentChoice` ignores them.

Both the guest submit and the admin test-response call one version check. `validateResponseForSubmit` still checks the answer shape. The version check is not inside the Zod schema, because the schema cannot see the served rows.

Adding an assignment item whose definition contains a consent question fails when the owner org has no enabled `intake.consent` grant. `isFeatureEnabledForOrg` is the check, the same helper guest claim already uses (`apps/api/src/routes/guest.ts`, `apps/api/src/services/featureAccess/isFeatureEnabledForOrg.ts`). A guest GET of such an item when the grant is off returns `403` and the body does not include the document text.

`deleteTestResponse` still deletes a test response that has no consent rows. When a served, decision, or withdrawal row points at the response, the route returns `409` with a problem that says the test response is kept because it holds consent evidence. It does not return `404`.

## Decisions, withdrawal, copy, marketing

`consent_decision` is insert-only. One row per response and question. Columns: response id, question id, version id, `content_hash`, `decision` (`agree` or `decline`), `withdrawable` (true only for an optional agree), `ip`, `user_agent`, `created_at`. IP and user agent are the X.1 evidence fields. They are not copied into audit `details`, logs, or the download. Foreign keys `ON DELETE RESTRICT`.

`consent_withdrawal` is insert-only. One row per decision (`unique` on `consent_decision_id`). Columns: decision id, `actor_user_id`, `created_at`. No note.

`POST /api/consent-records/assignments/:assignmentSlug/items/:itemId/withdrawals` with `{ questionId }`. This route is not mounted on the workflows router, so it does not require `guest-workflow-access`. Staff can record a withdrawal, and `effectiveConsentChoice` reflects it, when guest workflows are off (LeBron's round 2 call). The route requires `consent.withdraw` and `requirePhiAccess()`. The assignment is loaded with `getAssignmentBySlug` and the caller's owner org, so another org's assignment is `404`. The decision must be `withdrawable`. A second withdrawal, a required consent, or a decline is refused. Audit `CONSENT_WITHDRAWN` with the decision id and the version id. Not the decision value.

The copy is built from the version row and the decision. The title, summary, and body are the stored normalized text.

```
{title}

{summary}

{body}

Decision: I agree
Version: {versionNumber}
Content hash: {contentHash}
Recorded: {ISO timestamp}
```

`GET /guest/items/:itemId/consent-copy` returns `text/plain` and `Content-Disposition: attachment` after that guest's item is submitted, for a non-kiosk session, and only when the item belongs to `principal.assignmentId`. An item outside the packet is `404`. It does not send mail. A source test fails if the consent service directory imports the mail sender.

A kiosk submit includes the copy text on the submit JSON so the runner can offer the download from that response. `GET /guest/items/:itemId/consent-copy` is refused when `principal.kiosk` is set. Packet completion already ends the kiosk session (`apps/api/src/routes/guest.ts`).

`GET /api/consent-records/assignments/:assignmentSlug/items/:itemId/copy` is the practice copy. It is on the same consent router, not the workflows router, so guest workflows being off does not hide an existing copy. It requires `intake.consent` and `requirePhiAccess()`. The assignment is loaded with `getAssignmentBySlug` and the owner org. Another org is `404`. Audit `CONSENT_COPY_READ` with the response id and the version ids.

`effectiveConsentChoice(dataSource, orgId, patientId, consentType)` returns `opted_in` or `opted_out`. It is `opted_in` only when `consentType` is `marketing` or `photo_video` and the patient's latest submitted decision of that type, in that org, is `agree` with no withdrawal, on a response that is not `is_test`. No patient, a null `subject_patient_id`, a decline, a withdrawal, a test response, or no row is `opted_out`. No HTTP route. The patient id comes from `workflow_assignment.subject_patient_id` through the response's item.

## Immutability

The build numbers migrations after the highest timestamp already taken by master and by open, non-draft pull requests. At `66f08c13`, master's newest is `1745645100126-CdrAdjustmentTypeMapping`. Open pull request 110 adds `1745645100127` through `1745645100129`. This slice takes the next free numbers after those, and the build re-checks that list immediately before adding the files. `image-migrations.json` matches the migration head this pull request lands.

The migration creates `BEFORE UPDATE` and `BEFORE DELETE` triggers on `consent_document_version`, `consent_approval`, `consent_served`, `consent_decision`, and `consent_withdrawal`. `consent_document` has no trigger. Each `UPDATE` trigger always `SIGNAL SQLSTATE '45000'`. Each `DELETE` trigger signals unless `SUBSTRING_INDEX(SESSION_USER(), '@', 1)` equals `quiver_consent_purge`. The name is the exported constant `CONSENT_PURGE_DB_USER` in one module. The migration interpolates that constant into the trigger body. The test reads the trigger body and asserts the same literal. `CURRENT_USER()` is not used. Inside a trigger it is the definer.

The purge branch is delete-only. The test connects as `quiver_consent_purge` and asserts `UPDATE` still signals. It connects as `DB_USER` (root in CI, `.github/workflows/ci-pr.yml`) and asserts `UPDATE` and `DELETE` both signal, including an `UPDATE` of `consent_type` on a version row. Setup generates the password at run time and never writes it into the repo. It runs `DROP USER IF EXISTS` before `CREATE USER` and again in `finally`. It refuses to run unless the database host is the CI service or a local container (`127.0.0.1` or `localhost`), so a developer pointed at a deployed database cannot create the user there. The test grants `DELETE` on these five tables only. No migration, Terraform file, or deploy script creates the user, a purge job, or a schedule.

The release migration task (`apps/api/src/db/migrate.ts`) fails before it applies migrations when `mysql.user` contains `quiver_consent_purge` or an account with an empty user name. `SESSION_USER()` reports the name the client supplied, so an anonymous account could otherwise match a name the trigger did not expect. `docs/questionnaire-platform.md` says this user must never exist in a deployed environment and that creating it is a security event.

`down()` drops these triggers before it drops the tables only when the version, approval, served, decision, and withdrawal tables are empty. If any of those tables has a row, `down()` throws and drops nothing. Tests that need to clear their own rows use `TRUNCATE` or a schema reset before `down()`. They do not `DELETE`.

In a deployed environment, rollback is turning off the `intake.consent` grant and reverting the code. `down()` is not run once consent rows exist. Those rows are kept for at least six years (X.2).

`removeAssignmentItem` (`apps/api/src/services/workflows/workflowAssignmentService.ts`) refuses when the item has a `workflow_response` with status `submitted`, including a draft assignment a test builds that way. The existing draft-only refusal stays. A direct delete of `workflow_response` fails when a served row or a decision row points at it, because those foreign keys are `ON DELETE RESTRICT`. Cascades do not fire the triggers, so the restrict is what stops `workflow_assignment_item`'s existing `ON DELETE CASCADE` into `workflow_response`.

The triggers guard application bugs. The app user can drop them. That is the accepted threat note from X.15. This slice does not change the database user.

These are the first database triggers on master. The sanitize integration job (real-schema round trip and end-to-end) is a required pass on the implementation. The pack contains no consent triggers, because the sanitizer drops every trigger on a `delete_rows` table before it writes.

## Sanitize map

`infra/ops/sanitize/classification-map.yaml` gains entries in this change. At `66f08c13` the map is `map_version: 8`, and Mark has signed versions 7 and 8. The version skips any map version an open, non-draft pull request already holds, the same way migration numbers skip open pull requests. Pull request 110 holds version 9, so this slice takes version 10 unless that pull request is closed. The build re-checks open pull requests before editing the map. The version bump also updates the bindings in `infra/ops/sanitize/src/determination.test.ts`, `infra/ops/sanitize/src/map/loadMap.test.ts`, and `infra/ops/sanitize/src/isolate/preflight.test.ts`.

This slice does not write a determiner name. Mark signs the new version. The binding test stays red until that row exists. The coverage gate (unmapped columns) is the card's done-when and does not require that signature. The pack stays blocked until he records it, which is the existing rule (X.14, Inc-003).

- `consent_document` is `safe`. Draft title, summary, and body are `free_text_scrub`. `id`, `slug`, `org_id`, and `draft_updated_by_user_id` are listed in `key_remap`. `org_scope_id` is a named waiver, the same shape as `location_ehr_link.cdr_primary_ehr_id`, because it is generated and it is not a Quiver row id. Every new safe column is listed in `infra/ops/sanitize/image-safe-columns.json`. The slug gets a codebook entry in `infra/ops/sanitize/src/remap/codebooks.ts`. Platform rows use the null `org_id` path the map already allows for nullable foreign keys.
- The five insert-only tables are `delete_rows`, table-level and every column, same shape as `cohort_recompute_receipt`. The sanitizer already drops every trigger on a `delete_rows` table before it writes (`infra/ops/sanitize/src/sql/dropTriggers.ts`). No new drop mechanism. A sanitizer test names one of these triggers and asserts the drop, and asserts the packed dump has no consent trigger.

## UI

Admin list, draft, and publish live under the workflows area in `apps/web`, next to questionnaires. The page has loading, empty, and error states. Draft and publish are visible when `consent.author` is granted. Approve is visible when `consent.approve` is granted. The client methods are the ones the page imports.

The submitted staff response gains a download action that calls the copy method, and a withdraw action on a withdrawable decision. Withdraw is hidden without `consent.withdraw`. Both show an error from the problem body. They do not render IP or user agent.

`QuestionnaireRunner` shows a download after a successful submit when the schema contains a consent question and the parent supplies a copy. On a kiosk, the parent passes the copy text from the submit response and does not call the copy URL. On a non-kiosk guest session, the parent passes the copy URL. The admin test runner mounts the same runner (`apps/web/src/routes/admin/questionnaires/[slug]/[version].tsx`) and passes neither, so the test run has no download. That path writes no decision row, and a download would invent evidence. Care and Apex (`apps/care/src/App.tsx`, `apps/apex/src/App.tsx`) pass the copy through. No new Care or Apex screen. An old bundle that cannot parse `consent` already takes the `update-required` state (`parseQuestionnaireSchema` failure). The grant defaults off, so an org does not receive the item until `intake.consent` is turned on.

## Out of scope

Typed-name signature, proxy signer, and attestation (QVR-52). Final consent list and legal text (S8). Email of the copy. PDF. A marketing-list route or a change to support-list membership. Writeback to Suno or Noah. A purge user, job, or schedule in any deployed environment. Appointment linking (QVR-49). Prefill (QVR-50). Unfinished-draft retention (open decision 7) and the counsel ESIGN check, which Blackhat recorded as not build gates. Rewriting `guest.ts` into a new controller. Changing guest feature checks from `isFeatureEnabledForOrg` to a guest-role-only query. A trigger on `consent_document`.

## Tests

Answers, titles, and hashes are written in the test. No `_sandbox` or `_localdata`. Integration file: `tests/integration/questionnaires/consent.api.integration.test.ts`. Trigger file lives beside the other MySQL integration tests and opens its own connections.

| Id | What fails the guard |
| --- | --- |
| C1 | A required consent left unset, and a required consent sent as `decline`, are each `422` with `This question is required`. No decision row. |
| C2 | An optional `decline` submits. The decision row stores that version id and the hash of the canonical text. The version row's title, summary, and body are the normalized strings. An optional omit submits with no decision row. |
| C3 | Raw `UPDATE` and raw `DELETE` as `DB_USER` against the version, decision, and withdrawal tables each fail with the trigger `SIGNAL`. An `UPDATE` of the version's `consent_type` fails. The same `UPDATE` as `quiver_consent_purge` fails. `DELETE` as that user succeeds. The password is generated in the test. `DROP USER IF EXISTS` runs before create and in `finally`. The test refuses a host that is not CI or local. |
| C4 | Deleting the parent `workflow_response` fails. `removeAssignmentItem` on an item with a submitted response fails. |
| C5 | After open, a newer published version makes submit `409` `/problems/consent-version-changed`. The response stays in progress. A second open and an agree on the new version succeeds, and the stored hash is the new text. A GET after that submit, with a still newer version published, adds no served row. |
| C6 | A questionnaire whose consent item points at a signature-type version fails catalog publish. An acknowledgment type publishes. An org override whose version type differs from the platform version is refused. |
| C7 | A caller without `consent.author` receives `403` on publish. A caller with only `consent.author` receives `403` on approve. The last editor receives `409` on approve even with `consent.approve`. A different user with `consent.approve` can approve, and the author can then publish version 1. Another org's slug is `404` on GET, PUT, approve, and publish. A non-operator on a platform document is `403`. |
| C8 | Guest copy after submit is `text/plain` and contains the title and `Decision: I agree`. The consent service sources do not import the mail sender. The staff copy without `canAccessPhi` is `403` and writes no audit row that contains the body. A guest copy for an item outside the guest's assignment is `404`. A practice copy and a withdrawal for another org's assignment are `404`. A kiosk submit body contains the copy text, and a later kiosk GET of the copy is refused. |
| C9 | `effectiveConsentChoice` is `opted_out` when the patient has no row, a decline, a withdrawal, or only an `is_test` agree, and `opted_in` only for a current non-test marketing agree. |
| C10 | An org with no `intake.consent` grant cannot add the item. A guest GET is `403` and the body does not include the consent text. |
| C11 | The runner shows the title, the summary, and the body after the disclosure control is used. The agree control's accessible name includes the title. A required item has no decline control. |
| C12 | On empty tables, `down()` drops the triggers before the tables. When a version row exists, `down()` throws and the triggers remain. Test cleanup uses `TRUNCATE`. |
| C13 | Every new table is in the classification map at version 10 while pull request 110 is open, including `draft_updated_by_user_id` in `key_remap` and a waiver for `org_scope_id`. `image-safe-columns.json` lists the new safe columns. A repo search finds no Terraform, migration, or deploy script that creates `quiver_consent_purge` outside the test. The migrate task fails when that account or an anonymous MySQL account exists. The sanitize integration job passes, and the pack has no consent trigger. |
| C14 | The admin test-response path accepts a matching `consentSeen` and writes no served row and no decision row. `deleteTestResponse` on a guest-test response that holds a decision returns `409`, not `404`. |

## Docs

Update `docs/questionnaire-platform.md` with the consent item, the document key, version pinning at open, the acknowledgment types, the locked type on the version, and the statement that the copy is downloaded in session and is not emailed. Update `docs/features-roles-and-shells.md` with the four keys and the default-off grant. Do not link this plan, `AGENTS.md`, or `.cursor/`. Run `pnpm updocs`.

## Completeness

1. Document slugs and document keys are opaque. Version numbers are the public version handle, scoped to the document slug, the same way a questionnaire version is scoped to its slug. Response and item ids stay on the routes that already use them.
2. Authoring is `requireFeature('consent.author')`, approval is `requireFeature('consent.approve')`, platform create is also `requireOperator()`, withdrawal is `requireFeature('consent.withdraw')` plus `requirePhiAccess()`, and the practice copy is `requireFeature('intake.consent')` plus `requirePhiAccess()`. Neither staff route uses the workflows router. Guest copy stays on `/guest`.
3. The admin screens import the new `packages/api-client` methods. Guest copy uses the guest cookie and `/guest`, not the staff client.
4. Authoring has loading, empty, and error. The runner has the disclosure, the choice, the `409` reload, and the download when a copy is supplied. A kiosk downloads from the submit body. Care and Apex pass the copy through the runner they already mount. The admin test runner supplies no copy.
5. The two operator docs are updated and synced.
6. Decision and copy reads and the withdrawal write call `req.audit.log`. Approval and publish do too. `details` are ids and the action. No body, no decision value, no IP, no user agent.
7. C1 fails if a required decline submits. C6 fails if a signature type, or an override of a different type, can be placed on a form. C7 fails if the authoring grant can approve. C8 fails if a no-PHI staff session, another org, or a kiosk GET receives the copy. C10 fails if an org without the flag is served the body.

## Round 1 fold-ins

| Id | Where it landed |
| --- | --- |
| F1, P-1, P2-4 | Sanitize map. Version 10 while pull request 110 holds 9. The builder writes no determiner. Mark signs it. |
| N1 | Withdrawal and the practice copy are on `/api/consent-records`, not the workflows router. |
| P2-1 | Immutability. Runtime password, drop before and after, local or CI host only. |
| P2-2 | Immutability. `migrate.ts` fails if the purge user or an anonymous account exists. The operator doc says creating the user is a security event. |
| P2-3 | UI. The admin test runner does not offer a download. |
| F2 | Immutability. Migration numbers after master and pull request 110, re-checked before the files are added. |
| F3 | Sanitize map. `draft_updated_by_user_id` in `key_remap`, waiver for `org_scope_id`, image files, codebook. |
| F4, P-2 | Served version and submit, and Documents and versions. Served rows only while `in_progress`. Type and key copied onto the version. C5 and C6. |
| P-3, LeBron | Decisions 1 and 2. `consent.approve`. |
| P-4 | Authoring routes, copy, C7, C8. Owner org on the practice copy. |
| F5, P-5 | Served version and submit. Admin test-response writes no evidence. Guest test is ignored by the marketing query. Delete of evidence is `409`. C9 and C14. |
| P-6 | Immutability. Deployed rollback is the grant and a code revert. `down()` refuses when rows exist. C12. |
| P-7 | Copy and UI. Kiosk copy is on the submit response. Later GET is refused. C8. |
| P-8 | Documents and versions. Normalized text is what is stored. C2. |
| P-9 | Authoring routes. Catalog files. Staff consent routes are not on the workflows router (N1). |
| P-10 | Served version and submit. Flag off is `403`. C10. |
| P-11 | Immutability and C13. Sanitize integration job passes. The pack has no consent trigger. |
