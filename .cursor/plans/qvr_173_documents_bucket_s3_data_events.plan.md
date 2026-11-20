---
name: QVR-173 documents bucket data events
overview: GetObject data events for the test and prod documents buckets go on the existing org trail by an additive Management-account apply Mark owns. No app change. Prod waits on a green test join. Plan review R1 is folded. The repo procedure does not say evidence is live.
todos:
  - id: plan-review
    content: Bob and Blackhat approved with fold-ins. Radar's product-fit verdict is not posted yet.
    status: pending
  - id: repo-procedure
    content: Thomas lands the join runbook, the apply/rollback/re-verify procedure, and the selector check. No apply, and no claim that evidence is live.
    status: pending
  - id: mark-rulings
    content: Mark answers Q1, Q2, Q4, Q5, and Q6, or says to proceed on the card's recommendations.
    status: pending
  - id: readers
    content: Mark confirms the current Security-Audit readers are the right audience and does not widen query access.
    status: pending
  - id: test-apply
    content: Mark runs the additive read-merge-apply-verify for the test documents bucket only, and records pass/fail only.
    status: pending
  - id: re-verify
    content: Until the selector is imported, Mark re-verifies this card's selector and the pack-bucket selector with the check helper.
    status: pending
  - id: test-join
    content: Thomas mints and fetches in test. Mark polls the trail. Thomas drafts the redacted sample.
    status: pending
  - id: volume-gate
    content: Seven-day test GetObject count against the app-audit expectation, before any prod apply.
    status: pending
  - id: docs-live
    content: After the test join, Thomas updates the storage page so it no longer says evidence is still waiting. Prod wording waits for the prod verify.
    status: pending
  - id: evidence-verdict
    content: Blackhat records the evidence-adequacy verdict after the sample is on the card.
    status: pending
  - id: prod-apply
    content: Mark adds the prod selector only after the test join and the volume gate pass.
    status: pending
  - id: import-check
    content: When the org-security stack exists, import the selectors and fail the plan if the documents GetObject selector is missing or the pack selector is narrowed.
    status: pending
isProject: false
---

# QVR-173: Documents bucket S3 data events for agent download-link evidence

Bob and Blackhat approved plan review R1 with fold-ins. None were blocking. Radar's product-fit verdict was not on the card when this fold-in was written. This file still does not authorize an apply. The repo procedure, the join runbook, and the selector check may land before Mark answers. They must not say evidence is live, and they must not cover prod.

Base: master `268aaf6dc77c3afafbed446e916e62678101c037`. Citations are that tree. The board status when this plan was written is Planning the Build. The spec on the card is R2 (Blackhat yes, Bob ok with the three fold-ins, Radar signed off). There is no `docs/research/QVR-173.md` and there was no plan file for this card. Linear lists QVR-78, QVR-167, QVR-172, and QVR-187 as related. None is a blocks relation. The practical block on QVR-78 is the missing org-security stack, described below.

Owner is Radar. The assignee is Thomas. Mark owns the org trail, every Management-account apply, trail-bucket retention, and anything outside the workload stacks. Thomas owns the repo doc change and the test-app half of the join. Blackhat owns the evidence-adequacy verdict.

Radar's sign-off says to follow the card's recommendations unless Mark rules otherwise, and to keep the prod apply gated on Mark's answers. This plan is written to those recommendations. It does not treat silence as a ruling. No selector is applied until Mark answers Q1, Q2, and Q4, or explicitly says to apply the recommendations.

No account id, bucket name, ARN, hostname, URL, signature, or patient data belongs in this file, in the implementation diff, on the card, or in the evidence note. Buckets are `<documents-bucket-test>`, `<documents-bucket-prod>`, and `<documents-bucket-dev>`. The trail is `<org-trail>`. The log bucket is `<trail-log-bucket>`. The sanitize pack bucket is `<pack-bucket>`. Object-key prefixes in the check are `<documents-bucket-object-prefix>` and `<pack-bucket-object-prefix>`.

## Plan review R1

Bob approved with three fold-ins. Blackhat approved with three nits and no High or Medium findings. They are adopted here. They do not answer Q1, Q2, Q4, Q5, or Q6.

- **Import.** A one-time apply that is never imported will drift. The import is its own later step, after the org-security stack exists. When the selectors are imported, a policy or plan check fails if this card's GetObject selector is missing or the `<pack-bucket>` selector is narrowed. The check is the helper under `infra/ops/documents-trail`. It is not `org-trail-check.sh`.
- **AC7.** The acceptance sentence on the card still reads as a ban on identifiers across the whole storage page. The inventory tables at `docs/operational-documents-storage.md:7-11`, `:19-24`, and `:69` stay. The check for this card is the new Fetch evidence section only. Radar should tighten that sentence on the card so a later reviewer does not bounce a correct page.
- **Readers.** Object keys will land in the trail logs. Before any apply, Mark confirms that the people who can already read `<trail-log-bucket>` in Security-Audit are the right audience. This card adds no reader, no query grant, no workgroup, and no results location.
- **BH173P-1.** At apply, the note is pass or fail only, with no identifiers, for log-file validation, for retention (still no expiration, or at least 365 days), and for the encryption state and the object-lock state then in force. Do not wait on QVR-78 for that note unless Mark says to. Do not change those settings.
- **BH173P-2.** Keys include an org slug, a host slug, and a sanitized filename (`DocumentStorageService.ts:28-47`). The filename and the host slug are potentially identifying in any posted extract. Query results are never pasted onto the card or into the repo.
- **BH173P-3.** Until the import, nothing periodic checks that the selector is still there. Mark re-verifies this card's selector and the `<pack-bucket>` selector with the same helper before any later trail change, and again at import. `org-trail-check.sh` stays the management-event check it is.

## What is blocked

**On Mark.**

- **Q1.** Read-only versus read and write. Recommendation: GetObject only. Blocks the selector that gets merged.
- **Q2.** Which environments. Recommendation: test and prod, test first. Dev is not in the merge unless he says so. Blocks which buckets are named.
- **Q4.** Where it is applied, and whether it waits on QVR-78. Recommendation: the existing org trail, from the Management account, with the additive procedure below, drafted now. His one-time pack-bucket pattern is enough if the apply is additive and the evidence note is posted. Blocks who runs the command and whether step "Test apply" waits for the org-security stack.
- **Q5.** Query path. Recommendation: Athena on `<trail-log-bucket>` in Security-Audit, using access that already exists. CloudTrail Lake is acceptable if he already has it. Event history does not include data events. Blocks the poll in the test join. No new table, workgroup, results location, or other resource is created in a workload stack, or anywhere else, to unblock this card.
- **Q6.** Whether a 365-day floor for mint-audit rows and the document row is standing policy. Recommendation: yes. Blocks that sentence in the doc. It does not block the apply, and it does not allow a hard-delete inside the floor while the question is open.

**On QVR-78** (still Reviewing Build Plan). There is no `infra/org-security/` tree. The planned management write role is specified with `UpdateTrail` on `<org-trail>` only, and the plan says that role cannot `PutEventSelectors` (`.cursor/plans/qvr_78.plan.md:186`, `:295`, `:687`). Trail-bucket lifecycle is that card's later row, with an open expiration choice whose floor is 365 days (`.cursor/plans/qvr_78.plan.md:76`, `:607-608`). This card does not edit that plan, that role, the trail's encryption, or the log-bucket lifecycle. Importing the selector into Terraform waits until that stack exists. A later trail resource must not write a partial selector set. `UpdateTrail` is not `PutEventSelectors`. If Mark's answer to Q4 is to wait, the apply waits with it. The recommendation is not to wait to draft, and this file is that draft.

## What master shows

The download behavior QVR-167 described is on this tree. The later presigned GetObject still never reaches the app.

| Fact | Where |
| --- | --- |
| Route `GET /api/documents/:slug/download-url`, behind the facilities or equipment feature guard | `apps/api/src/app.ts:407`, `apps/api/src/routes/documents.ts:13-18`, `:26`, handler `apps/api/src/controllers/documentController.ts:97-98` |
| Mint heads the pinned version, then presigns a GET with disposition `attachment` and the download TTL | `apps/api/src/services/documents/documentContent.ts:161-178` |
| Download TTL is the upload TTL capped at 300 seconds | `apps/api/src/config/env.ts:609-621` |
| `presignGet` signs one `GetObject` command (version, content type, content disposition). It does not send it. The comment says not to log the URL | `apps/api/src/services/documents/DocumentStorageService.ts:116-144` |
| Mint audit is `DOCUMENT_CONTENT_READ` with `delivery: presigned_link`, slug, version id, and byte size. The details object has no storage key and no S3 request id | `documentContent.ts:179-192` |
| Assistant identity is added by the audit writer when the principal is an assistant token, not by the mint handler | `apps/api/src/services/audit/AuditLogWriter.ts:84-100`, `:146-147` |
| The writer also stores an API request id on every row. That id is not the later S3 request id | `AuditLogWriter.ts:103-108`, `:135-145` |
| Web `/content` heads the object, then `getObjectBytes` (full GetObject), and audits `delivery: stream` | `documentContent.ts:72-96`, `:121-135`; `DocumentStorageService.ts:245-256` |
| Confirm heads the object, then a ranged GetObject of the first 8 bytes (`bytes=0-7`) | `apps/api/src/services/documents/documentConfirm.ts:184`, `:206`; `DocumentStorageService.ts:176-189` |
| Version backfill heads once per unpinned row. No GetObject | `apps/api/src/services/documents/documentVersionBackfill.ts:44-45` |
| API, backfill, and reaper each construct the SDK client with the default credential chain | `app.ts:405-406`, `apps/api/src/jobs/document-version-backfill/run.ts:24`, `apps/api/src/jobs/document-reaper/run.ts:24` |
| Reaper lists versions and deletes versions. Pending rows are deactivated. The stray sweep stamps `version_swept_at` and does not deactivate the row | `documentReaper.ts:38-50`, `:93-102`, `:159-187`; role `infra/modules/documents_bucket/reaper.tf:1-18` |
| User delete sets `deactivatedAt` and does not call storage | `documentController.ts:199-214` |
| Storage key column stays on the row. Public get hides deactivated rows | `apps/api/src/entities/Document.ts:54-55`, `:68-69`, `:76-84`; `apps/api/src/services/documents/documentAccess.ts:52-65` |
| Key shape `org/{orgSlug}/{documentType}/{hostType}/{hostSlug}/{documentSlug}__{sanitizedFileName}` | `DocumentStorageService.ts:34-46` |
| Bucket module is versioned, SSE-KMS, TLS-only, multipart abort at 7 days, no object expiration, no CloudTrail | `infra/modules/documents_bucket/main.tf:29-46`, `:49-63`, `:79-106` |
| Wired in dev, test, and prod | `infra/envs/dev/documents.tf:1`, `infra/envs/test/documents.tf:1`, `infra/envs/prod/documents.tf:1` |
| No `aws_cloudtrail` resource and no event-selector resource in Terraform | search of `*.tf` on this SHA |
| Security baseline says the org trail is already org-managed and a per-account trail must not be added | `infra/modules/security_baseline/README.md:20` |
| GuardDuty S3 monitoring is a different switch. The detector toggle defaults off. The S3-data switch defaults on and does nothing until the detector is created. No env instantiates the module | `infra/modules/security_baseline/variables.tf:1-5`, `:18-22`; `main.tf:6-15` |
| Pack-bucket data events (read and write), log-file validation on, retention at least 365 days, owned by Mark, and no Terraform trail in this repo | `docs/adr/0019-sanitize-pipeline-simplification.md:35`; `docs/sanitized-data-operations.md:22` |
| The sanitize trail script checks that management events are on. It does not check the pack-bucket selector. A pass is not proof that selector survived | `infra/ops/sanitize/scripts/org-trail-check.sh:18-40` |
| Storage doc still says the fetch is unaudited until this card. The page is on the operator-docs manifest | `docs/operational-documents-storage.md:57`; `apps/api/src/operatorDocs/manifest.ts:179-182` |
| Audit inserts go through a repository that refuses update, delete, remove, and soft-delete | `apps/api/src/repositories/auditLogRepository.ts:5-19`; `AuditLogWriter.ts:169-174` |
| QVR-78 brief describes `<trail-log-bucket>` as having no lifecycle. This plan did not re-read AWS. The bucket is not in Terraform | `.cursor/plans/qvr_78_brief_v6.md:61` |

`presignGet` is local signing. The data event this card wants is the later GetObject that uses the link. HeadObject at mint time (`documentContent.ts:162`) is a different call, from the API process, and the GetObject-only selector does not record it.

## Claims that did not match

Checked against the same SHA. These do not change the goal. They change the wording the runbook and the docs step have to use.

1. **The reaper does not "only set deactivatedAt".** User delete does only that (`documentController.ts:199-200`). The pending reaper sets `deactivated_at` and then deletes every object version (`documentReaper.ts:95-102`). The stray sweep does not deactivate the row. It deletes versions other than the pinned one and sets `version_swept_at` (`documentReaper.ts:174-187`). In all three cases the row remains and `storage_key` stays on it. There is no hard-delete of a document row in application code. The pending reaper can remove the object versions the key points at. A join after that still finds the key, and the trail event is the evidence of the earlier fetch.

2. **The reaper is not the API task role.** List and delete run as the dedicated reaper role (`reaper.tf:15-18`). Mint, confirm, and web `/content` run in the API process (`app.ts:405-406`). The backfill job uses the same default client and is not wired as an env task (`document-version-backfill/run.ts:22-24`). The join does not need these to be the same role. HeadObject and `ListObjectVersions` are outside a GetObject selector. The reaper's deletes are writes and stay out of scope.

3. **The mint row does carry a request id.** It is the API request id the writer adds (`AuditLogWriter.ts:135-145`), not an S3 request id. The runbook must not join on it. The S3 request id appears only on the later trail event.

4. **A shipped migration did delete audit rows.** `apps/api/src/migrations/1745644800007-CollapseAppLayerAndImpersonation.ts:21` deletes `audit_log` rows whose resource type was `feature_access`. That is history, not a purge job. The running writer refuses deletes, and there is no purge job. The card's "no DELETE in application code" claim holds for the running app and does not hold for that migration.

5. **The storage page already contains identifiers AC7 forbids for the updated page.** The env table, the account table, and the local bucket assignment are on `docs/operational-documents-storage.md:7-11`, `:19-24`, and `:69`. This plan does not copy them and does not strip them. Stripping that inventory is a different docs change. The check for this card is the new section, spelled out under Docs.

6. **"The trail log bucket has no lifecycle" is a description, not a live read.** It is the QVR-78 brief's note at `.cursor/plans/qvr_78_brief_v6.md:61`. Mark reads the lifecycle again at apply time. This card does not change it.

The other claims in the spec match the lines in the table above. Live selectors could not be read from the repo, which the card already says. This plan does not run an AWS command.

## Order

1. **Plan review.** Bob and Blackhat are folded above. Radar's product-fit verdict is still open. Mark does not apply during review.
2. **Repo procedure.** Thomas. Join runbook, apply/rollback/re-verify procedure, and the selector check. No apply. The pages do not say evidence is live and do not cover prod.
3. **Mark's answers** for Q1, Q2, Q4, and Q5. Q6 can land with the later "evidence is on" sentence. Until Q1, Q2, and Q4 are answered, or Mark says to apply the recommendations, the apply does not start. Until Q5 is answered, the poll does not start.
4. **Readers.** Mark, before the test apply. Confirm the current Security-Audit readers. Do not widen query access.
5. **Test apply.** Mark. Additive procedure, `<documents-bucket-test>` only. Pass/fail note from BH173P-1.
6. **Re-verify.** Mark, after the test apply and before any later trail change, until the import. Same helper.
7. **Test join.** Thomas does the mint and the HTTP fetches. Mark polls. Thomas drafts the sample. A human posts it only after they OK the draft. No query paste.
8. **Volume gate.** Seven days after the test selector is delivering. Mark counts trail events. Thomas counts audit rows if he already has that read; otherwise Mark does. Prod does not start during this window.
9. **Live sentence.** Thomas, after AC2 and AC3 pass. The storage page may say test evidence is on. It must not say prod is on.
10. **Blackhat's verdict** (AC8), after the sample is on the card. Can overlap the volume window. It does not replace the volume gate.
11. **Prod apply.** Mark, only after AC2, AC3, and the volume gate. Fresh snapshot. `<documents-bucket-prod>` added. Test selector stays. That step is not written into the repo procedure yet.
12. **Prod sentence.** Thomas updates the same doc so it includes prod, then `pnpm updocs`.
13. **Import.** Mark, once the org-security stack exists. Not a reason to delay the documented test apply unless his answer to Q4 is to wait. The imported plan fails closed on a missing GetObject selector or a narrowed pack selector.

Rollback is not a numbered step. Mark can run it after any apply, using the snapshot taken immediately before that apply.

## Test apply (Mark)

Management account, on `<org-trail>` only. The action is read selectors, then put selectors. It is not `UpdateTrail`. It does not create a trail, stop logging, or turn off log-file validation. The write role QVR-78 plans does not exist yet, and it is not the principal for this step. Mark uses the Management-account pattern ADR-0019 already assigns him for the pack-bucket selector. This card does not add `PutEventSelectors` to a pipeline role. When the selector is later imported, that role gets `GetEventSelectors` and `PutEventSelectors` on `<org-trail>` only, not `cloudtrail:*`.

Thomas does not run this procedure.

Before step 1, Mark confirms the current readers of `<trail-log-bucket>` in Security-Audit are the audience that should see object keys. Keys include the org slug, the host slug, and the sanitized filename. If he cannot confirm that, he does not apply. He does not add a principal, a grant, a workgroup, or a results location in order to run the later poll.

### Read, merge, apply, verify

1. **Read.** `GetEventSelectors` for `<org-trail>`. Also read log-file validation and confirm it is on. Save the raw selector response as the pre-apply snapshot. Mark keeps that file off the repo, off the pull request, and off Linear. It will contain ARNs. A note that may be posted later says only how many selectors were saved and whether a `<pack-bucket>` selector was among them.
2. **Stop if the response is unexpected.** If both the basic list and the advanced list are non-empty, stop. If log-file validation is off, stop. Do not "fix" either condition inside this card.
3. **Merge, advanced selectors already in use.** Copy every existing advanced selector unchanged. Append one new selector, and no others.
4. **Merge, basic selectors in use.** Basic selectors cannot express `eventName` = GetObject, and a put of advanced selectors replaces the whole set. Translate every basic selector into advanced selectors that mean the same thing, then append this card's selector. Mark does not apply until each saved basic selector has a named advanced replacement.
   - Management events on becomes one advanced selector whose category is management events, with no event-source exclusion. The sanitize script fails if an advanced selector excludes either of the two sources named in `org-trail-check.sh:35-40`. Do not add those exclusions.
   - Each S3 data resource becomes its own advanced selector for that bucket's object prefix. Read-and-write stays read-and-write (no `eventName` filter, no read-only filter). Read-only or write-only stays that narrow. `<pack-bucket>` must come through this way if it is in the snapshot. ADR-0019 requires read and write for that bucket.
   - Any non-S3 data resource in the snapshot is translated for its own type. It is not dropped.
5. **This card's selector**, one per bucket, appended after the translation. For the test apply the only new selector is `<documents-bucket-test>`. Field selectors, all of them required:
   - event category equals data events
   - resource type equals S3 object
   - resource ARN starts with the object prefix of that one bucket
   - event name equals GetObject
   No other bucket. No `<documents-bucket-dev>` unless Q2 says so. No `<documents-bucket-prod>` in this apply. No write events, no HeadObject, no `ListObjectVersions`.
6. **Apply.** Put the merged advanced set. This replaces whatever was live. The snapshot from step 1 is the rollback source and is not edited.
7. **Verify.** Read the selectors again.
   - The new GetObject selector for `<documents-bucket-test>` is present.
   - No GetObject selector for `<documents-bucket-prod>` or `<documents-bucket-dev>` was added.
   - Every selector that was in the snapshot is still represented. The documents-trail check fails with `baseline-selector-missing` when any advanced selector from the snapshot is absent or changed. A basic snapshot is not compared selector by selector: pack coverage is compared, and management events must still be present. Rollback still compares the whole live set to the snapshot, including a basic snapshot restored in its original form.
   - Management events are still included.
   - The merged set does not add an event-source exclusion that fails `org-trail-check.sh`.
   - Log-file validation is still on.
   - The trail name is unchanged and no second trail was created.
   A pass from `org-trail-check.sh` is extra. It is not this check. That script does not look at `<pack-bucket>`.
8. **Record.** Pass or fail only, with no identifiers and no query paste: log-file validation, retention (no expiration, or at least 365 days), encryption state left as found, and object-lock state left as found. Also pass or fail that the selector verify in step 7 matched. Do not name the encryption algorithm or the lock mode on the card. Do not wait on QVR-78 for this note unless Mark says to. The raw snapshot stays with Mark.

## Rollback (Mark)

Use the snapshot taken immediately before the apply being undone. A prod rollback uses the pre-prod snapshot, which still contains the test selector. Do not restore the original pre-test snapshot to undo prod. That would also remove the test selector.

1. Put the saved selector document back in the form it was saved. A basic snapshot is restored as basic selectors, which removes the advanced set, including this card's selector. An advanced snapshot is restored as that advanced list.
2. Read the live selectors and compare them to that snapshot the same way apply is verified.
   - The live set matches the snapshot.
   - This card's selector for the bucket that apply added is gone. A prod rollback removes the prod selector and leaves the test selector in place, because that is what the pre-prod snapshot contains.
   - Every selector that was present before that apply is still present, including `<pack-bucket>`.
   - Log-file validation is still on. No trail was created or deleted.
3. If the compare fails, stop. Do not put a hand-built subset. The snapshot is the source.

## Re-verify (Mark)

Until the import below, nothing in this repo runs on a schedule to see that the selector is still present. `org-trail-check.sh` does not look at it and is not widened.

After the test apply, and again before any later trail change (including a QVR-78 trail update), Mark reads the selectors and runs the check helper against the saved snapshot, `<documents-bucket-object-prefix>`, and `<pack-bucket-object-prefix>`. The helper fails if this card's GetObject selector is missing, if a wider data selector covers that prefix, or if the pack selector allows fewer reads or fewer writes than the snapshot. The output is pass or fail codes only. He does not commit the selector JSON.

The same helper is the import check. A passing `org-trail-check.sh` is not a substitute.

## Import (Mark, after QVR-78)

This step waits on the org-security stack. It does not wait in order to draft the check. If Mark's answer to Q4 is to apply now, the test apply still happens as a documented Management-account action, and this import follows when the stack exists.

1. Read the live selectors. Do not rebuild them from memory.
2. Import them into the org-security trail resource so a later plan owns the full set. A partial selector argument is a failed plan.
3. The role that writes selectors gets `GetEventSelectors` and `PutEventSelectors` on `<org-trail>` only. It does not get `cloudtrail:*`, and QVR-78's `UpdateTrail` grant is not widened to cover this.
4. The plan check runs the helper. It fails if `<documents-bucket-object-prefix>` has no exact GetObject selector, or if `<pack-bucket-object-prefix>` is narrower than the imported baseline. Prod's prefix is added to that check only after the prod apply has happened.

## Test join (Thomas, then Mark)

Runs only after the test verify passes and Q5 has a path. The path is the one Mark names. The recommendation is Athena on the existing org-trail logs in Security-Audit. If that path does not already exist, Mark says which existing path to use. This card does not create a table, a workgroup, a results bucket, or a Lake store.

Thomas uses one stored test document and the agent download path. He does not paste the link, the query string, or the body into chat, the repo, logs, or Linear.

1. Mint one link. Record mint time from the audit row, delivery, version id, document id or slug, and assistant identity.
2. In the same window, request web `/content` for that document once. That is an AuthHeader GetObject and must not count.
3. Fetch the minted link once, full GET, no Range. Discard the body.
4. Mark polls every 5 minutes for up to 20 minutes after the fetch. At 20 minutes with no qualifying event, AC2 fails. Do not widen the selector. Do not apply prod.
5. **AC2 passes** when exactly one trail event is a qualifying fetch for that mint, and the web `/content` event is not it. The mint-time HeadObject must be absent from the result, because the selector is GetObject only. If a HeadObject is present, the selector is wider than this plan and the check fails.
6. Fetch the same link a second time, still inside the TTL, full GET, no Range. If the TTL has already elapsed, stop and repeat from a new mint. Do not stretch the window.
7. Mark polls again, same 5-minute / 20-minute rule.
8. **AC3 passes** when that mint has two qualifying fetches with different request ids. The `/content` read is not one of them. A window that contains only the non-qualifying read does not pass AC3.

**Qualifying fetch.** All of these:

- `eventName` is GetObject
- key and version id match the document row
- event time is in the closed window from the mint row's created time through that time plus 300 seconds
- `additionalEventData.AuthenticationMethod` is QueryString

HeadObject is never a fetch. An AuthHeader GetObject is never a fetch, with or without a Range. Confirm's leading-bytes read is that second kind. A QueryString GetObject with `requestParameters.Range` still counts. `additionalEventData.bytesTransferredOut` against the object size can support the note. It is not required. The AC2 and AC3 fetches are full GETs, so the sample for those two should show Range absent.

**If AuthenticationMethod is absent.** Count the event only when the request shows query-string signing (algorithm or expiry fields) or the signed response-content-disposition that `presignGet` always sets (`DocumentStorageService.ts:133-140`). Record that the fallback was used. Do not write the signature, the URL, or the query string down. If the event cannot be classified without those, the check fails.

**Overlap.** Two mints of the same key and version with overlapping 300-second windows use signing time as the tie-break, matched to the mint timestamp at one-second resolution. If signing time is absent, the fetch is attributed to the set of mints in the window, not to one mint. This test does not require an overlap pair. No per-mint signed parameter is added. If the sample shows signing time missing, stop before any app change and bring it back to Mark and Blackhat.

**Document hop.** Read the `document` row by id, including rows with `deactivated_at` set. Take `storage_key` and `storage_version_id` from that row. Do not use `GET /api/documents/:slug`. That route hides deactivated rows (`documentAccess.ts:63-65`).

**Sample.** Thomas drafts it. It is posted only after a human OKs the draft. Fields: mint time, delivery, version id, document id or slug, assistant identity, storage key, trail event time, event name, request id, role name, key, version id, and whether AuthenticationMethod was QueryString, signing time was present, and Range was present. No signature, URL, file contents, account id, ARN, or bucket name. Redact the org slug, the host slug, and the filename. Role name only, not an ARN. Do not paste the query result onto the card or into the repo. The draft is a hand-copied field list.

The mint row's API request id stays off the join.

## Volume gate (Mark and Thomas)

After the test selector is delivering, wait seven days. Then, for that same window, in test only:

- Trail count: GetObject events on `<documents-bucket-test>`.
- Audit count: `DOCUMENT_CONFIRMED`, plus `DOCUMENT_CONTENT_READ` with delivery `stream`, plus `DOCUMENT_CONTENT_READ` with delivery `presigned_link`.

The expectation is the sum of those three audit counts. HeadObject and `ListObjectVersions` are on neither side. Confirm's ranged GetObject is the confirm term. Web `/content` is the stream term. An agent fetch that actually happened is the presigned term. Reuse inside the TTL raises the trail count above the mint count and is allowed inside the bound.

If the trail count is more than ten times the expectation and is also at least 1,000, stop. Do not apply prod. Review with Blackhat. The selector may then be narrowed, only with his agreement. It is not widened to another bucket, to HeadObject, or to `ListObjectVersions`.

The two numbers and pass or stop may be drafted for the card. No keys and no row dumps.

## Docs and runbook (Thomas)

The join stays on `docs/operational-documents-storage.md`, which is already the operator page (`manifest.ts:179-182`). The apply, rollback, re-verify, reader check, and import procedure go on a second operator page, `docs/documents-fetch-evidence-operations.md`, because those steps are Mark's and the storage page must not link at the check helper. The join rule is not copied onto that second page. Do not hand-edit `apps/api/content/operator-docs/`. Run `pnpm updocs` after either source edit and commit the synced copy.

Before the test join, both pages may describe the procedure. Neither says the selector is on, and neither covers the prod apply. The storage page keeps the sentence that the later fetch is not yet evidenced. The new Fetch evidence section holds the join, the overlap rule, the qualifying-fetch rule, the Range rule, the AuthenticationMethod fallback, the 300-second window, and the 5-minute poll up to 20 minutes. It also says the filename and host slug are potentially identifying, and that query results are not pasted to the card or the repo. Placeholders only. No new link to a repo-only path (`AGENTS.md`, `docs/architecture/`, `.cursor/`, or the infra tree).

The check helper lives at `infra/ops/documents-trail`. The committed selector template uses `<documents-bucket-object-prefix>` only. It does not include a prod prefix. The helper refuses a basic-selector document instead of translating it, refuses a set that would drop management events, and fails when the GetObject selector is missing or the pack selector is narrower than the baseline. `org-trail-check.sh` is not edited.

After AC2 and AC3 pass, replace the waiting sentence. Say fetch-level evidence is on for the test documents bucket, and that prod is not on until the test join and the volume gate have passed. After the prod verify, change that sentence so prod is included, and sync again.

**AC7 check.** This check covers the new Fetch evidence section and its synced copy, not the inventory tables already on the page. That section describes the join, the overlap rule, and the query procedure. Until the test join passes, the page may still say the fetch is not evidenced. The new text contains no secret, bucket name, account id, ARN, URL, or signature. The inventory tables stay (claim 5 above). Radar should tighten the card's AC7 sentence to this scope.

No download-path file changes. AC5 is that routes, TTL, presign, MCP tools, audit event types, and access rules are untouched, plus the existing download-url tests still passing (`documentController.test.ts:734-755` covers the pinned attachment link and the 300-second cap). There is no unit test today that asserts `delivery: presigned_link`. This card does not add one. The selector helper tests the merge and the fail-closed check. The check that would fail if the live selector or the join were missing is still AC2 and AC3.

AC4 is the same diff containing no `aws_cloudtrail`, plus Mark's verify step showing he put selectors on the existing trail and did not create one.

## Acceptance map

| AC | Step | Check |
| --- | --- | --- |
| 1 | Test apply, and prod apply later. Rollback section if a restore is exercised | Live selectors match the merge. Snapshot retained off-repo. Prior selectors, including `<pack-bucket>`, remain. A restore matches its snapshot, this card's added selector is gone, and prior selectors remain |
| 2 | Test join steps 1–5 | Exactly one qualifying fetch for one full GET, inside 20 minutes. HeadObject absent. AuthHeader GetObject not counted. Sample has the required fields and the three presence flags |
| 3 | Test join steps 6–8 | Second qualifying fetch, different request id. The non-qualifying read does not satisfy the check |
| 4 | Docs diff and Mark's verify | No new `aws_cloudtrail` in the diff or in a workload account |
| 5 | Docs diff | No change to routes, TTL, presign, MCP tools, audit event types, or access rules. Existing download-url tests still pass |
| 6 | Mark's lifecycle read at apply time, and the doc sentence after Q6 | Trail retention is at least 365 days (no expiration, or an expiration of at least 365). The diff adds no hard-delete of mint-audit rows or document rows. The standing-policy sentence waits on Q6 |
| 7 | Docs | The new Fetch evidence section and its operator copy, not the existing inventory tables. Radar tightens the card sentence to that scope |
| 8 | After the sample is posted | Blackhat writes the evidence-adequacy verdict on the card |
| 9 | Prod apply | That apply has not been run, and is not run, until AC2 and AC3 have passed in test. The volume gate is an additional stop in front of the same apply |

## Open questions

Kept open. The text next to each one is the card's recommendation, not a ruling.

1. **Q1, Mark.** Read-only versus read and write? Recommendation: GetObject only.
2. **Q2, Mark.** Which environments? Recommendation: test and prod, test first. Dev is not required.
3. **Q3.** Closed on the card. Blackhat's R1 questions are answered: the join is adequate HITRUST evidence with the fold-ins already in the spec, and 365-day trail retention is adequate. AC8 is still his verdict on the posted sample.
4. **Q4, Mark.** Where is it applied, and does it wait on QVR-78? Recommendation: org trail from the Management account, additive procedure, without waiting to draft. His one-time apply pattern is enough if it stays additive and the sample is posted.
5. **Q5, Mark.** Query path? Recommendation: Athena in Security-Audit on the existing trail logs. Lake if he already has it. No new workload-stack infra, and no new query resource created for this card.
6. **Q6, Mark.** Confirm the 365-day floor for mint-audit rows and the document-row hop as standing policy? Recommendation: yes.

## Risks

- A selector put replaces the whole set. A merge that forgets `<pack-bucket>`, or a basic-to-advanced translation that narrows it from read-and-write to GetObject, breaks the sanitize evidence ADR-0019 requires. The snapshot and the verify step are the control. The sanitize script will not catch that mistake.
- Translating basic selectors is easy to get wrong. Mark compares each saved selector to its replacement before he applies. An unexpected mixed basic-and-advanced response stops the apply.
- QVR-78's later trail resource can drop selectors it does not own if it sets them to a partial list. `UpdateTrail` itself does not. The import has to ignore selector attributes or write the full set, and the role that writes them gets only `GetEventSelectors` and `PutEventSelectors`.
- Trail retention below 365 days, if QVR-78's open expiration choice were ever set that low, would break the trail half of AC6. This card does not change that setting. The planned floor is already 365.
- Data events can lag. The 20-minute fail is deliberate. A miss is a failed check, not a reason to widen the selector.
- The mint row has no S3 request id, and two overlapping mints of the same key and version cannot be split without signing time. The runbook attributes that fetch to the set. Adding a per-mint parameter would be an app change and is a stop, not part of the implementation.
- The storage page already publishes identifiers. A reviewer who reads the card's AC7 as "scrub the whole page" will send a correct docs change back. The check in this plan is the new section only, and Radar still needs to tighten the sentence on the card.
- A one-time apply that is never imported will drift. The re-verify is manual until the import check exists. Forgetting either one leaves a dropped pack selector unnoticed. `org-trail-check.sh` will not catch it.
- Object keys in the trail logs include org slug, host slug, and filename. Widening who can query `<trail-log-bucket>` would publish those keys to a new audience. This card does not add a reader.
- The seven-day count can delay prod. That delay is the cost bound. It is not skipped because the test join was green.

## Not in scope

- Malware scanning (QVR-172).
- TTL, reuse policy, or single-use links.
- App-side logging of the GetObject or of the URL.
- A per-mint signed parameter, unless the test sample shows signing time is missing and Mark and Blackhat then ask for one. The default change adds none.
- Account-wide or org-wide S3 data events, and a dev-bucket selector unless Q2 says so.
- GuardDuty S3 monitoring.
- Write data events, HeadObject, and `ListObjectVersions`.
- QVR-78 encryption, CMK, and retention work, except the no-overwrite rule in both directions. This includes not granting `PutEventSelectors` by widening that card's `UpdateTrail` role into `cloudtrail:*`.
- Document disaster recovery (QVR-187).
- Changes to the documents bucket module's encryption, lifecycle, or IAM.
- Editing `org-trail-check.sh`. That script stays the management-event check it is.
- A new CloudTrail trail, Athena table, workgroup, results location, or Lake store.
