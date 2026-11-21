# Documents fetch evidence

How the organization trail records a GetObject of an operational document, and how that selector is added without dropping selectors that are already there. The selector is not on. This page does not say fetch evidence is live, and it does not cover a production apply. The join rule, the overlap rule, and the poll live on the Operational documents storage page, under Fetch evidence. They are not repeated here.

Object keys include an org slug, a host slug, and a sanitized filename. Those segments can identify a clinic or a file. Query results stay off cards and out of the repo.

Placeholders only: `<org-trail>`, `<trail-log-bucket>`, `<documents-bucket-object-prefix>`, `<pack-bucket-object-prefix>`.

## Apply gates

Do not apply until Mark answers Q1, Q2, and Q4, or says to proceed on the recommendations. This procedure is test-only. Prod is not applied until AC2 and AC3 have passed and the seven-day volume check has passed. That check records a seven-day test GetObject count and the matching app-audit counts for the same window: `DOCUMENT_CONFIRMED`, plus `DOCUMENT_CONTENT_READ` with delivery `stream`, plus `DOCUMENT_CONTENT_READ` with delivery `presigned_link`. Expected volume is about one GetObject per confirm, one per web content download, and one per agent fetch, plus any reuse inside the 300-second TTL. If the GetObject count is more than ten times that audit-derived expectation and is also at least 1,000 events, stop and review with Blackhat. The selector may then be narrowed only with Blackhat's agreement. It is not widened to other buckets, to HeadObject, or to version listing. This page does not describe a prod apply. Import waits until the org-security stack from QVR-78 exists.

## Who reads the events

Before any selector is written, confirm that the people who can already read `<trail-log-bucket>` in Security-Audit are the audience that should see those keys. If that cannot be confirmed, do not apply. This change adds no reader, no query grant, no workgroup, and no results location.

## Additive apply

Mark runs this from the Management account, on `<org-trail>` only. It reads selectors and then puts selectors. It does not create a trail, stop logging, or turn log-file validation off. It is not an update of the trail's other settings. The test prefix is the only documents prefix in this procedure.

1. Read the current selectors. Also read log-file validation, retention, the encryption state, and the object-lock state. Save the raw selector response as the pre-apply snapshot. Keep that file off the repo and off any card. It will contain resource identifiers.
2. Stop if both the basic list and the advanced list are non-empty. Stop if log-file validation is off. Do not repair either condition here.
3. If the current selectors are advanced, copy every one unchanged and append one GetObject selector for `<documents-bucket-object-prefix>`. The documents-trail merge command does that append. It writes the merged document to a file you name, prints pass or a fail code, and does not put the selectors. It refuses a basic set instead of translating it, and it refuses a set that would drop management events.
4. If the current selectors are basic, translate each one into an advanced selector with the same scope before appending. Management events stay on, with no new event-source exclusion. A read-and-write data selector stays read-and-write. `<pack-bucket-object-prefix>` must come through with the same read and write scope the snapshot had. Do not apply until each saved selector has a named replacement.
5. The new selector is data events, S3 objects, that one object prefix, event name GetObject. No other bucket. No writes, no HeadObject, and no version listing.
6. Put the merged advanced set. That replaces the whole live set. The snapshot from step 1 is not edited.
7. Read the selectors again and run the documents-trail check against the snapshot, `<documents-bucket-object-prefix>`, and `<pack-bucket-object-prefix>`. Pass means the GetObject selector is present, nothing wider covers that prefix, and the pack selector still allows every read and write the snapshot allowed. It also fails with `baseline-selector-missing` when any advanced selector from the snapshot is absent or changed. A basic snapshot is not compared selector by selector: pack coverage is compared, and management events must still be present. Rollback still compares the whole live set to the snapshot. A pass of the management-event trail check is not this check. That script is not changed by this work.
8. Record pass or fail only, with no identifiers: log-file validation, retention (no expiration, or at least 365 days), encryption left as found, and object lock left as found. Do not wait on the baseline retention work for this note unless Mark says to. Do not change those settings.

From the repo, the check command is:

`pnpm --filter @quiver/documents-trail check -- check --live <saved-file> --baseline <baseline-file> --documents-prefix <documents-bucket-object-prefix> --pack-prefix <pack-bucket-object-prefix>`

The merge command, which only writes a file and does not put selectors, is:

`pnpm --filter @quiver/documents-trail check -- merge --baseline <baseline-file> --documents-prefix <documents-bucket-object-prefix> --out <merged-file>`

Repeat `--documents-prefix` for each prefix being added. The test procedure adds one. Both commands print `pass` or `fail` and a code. They do not print prefixes, paths, or selector bodies. Do not commit either file.

## Rollback

Use the snapshot taken immediately before the apply being undone.

1. Put that saved selector document back in the form it was saved. A basic snapshot is restored as basic selectors.
2. Read the live selectors and compare them to the snapshot. The live set matches. This card's GetObject selector is gone. Every selector that was present before the apply is still present, including the pack selector. Log-file validation is still on. No trail was created or deleted.
3. If the compare fails, stop. Do not put a hand-built subset.

## Re-verify

Until the selectors are imported, nothing in the repo checks on a schedule that they are still present. After the test apply, and again before any later trail change, repeat the read and the documents-trail check from the apply. Fail the same way: missing GetObject selector, a wider documents selector, a narrower pack selector, or an advanced selector from the snapshot that is absent or changed. Do not commit the selector JSON.

## Import

When the org-security stack exists, import the live selectors rather than rebuilding them from memory. The plan check is the same documents-trail check. It fails if the documents GetObject selector is missing or the pack selector is narrower than the imported baseline. The role that writes selectors can read them and put them on `<org-trail>` only. It does not receive a wildcard trail permission. A one-time apply that is never imported will drift, so this step stays on the list. It does not delay writing this procedure.
