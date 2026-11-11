# QVR-155 Marketing lists: choose which runs to include on the Apex download page

Plan only. No application code in this change. The implementation pull request builds this file and does not edit it.

Checked against master `a4a968d7677e722e2514873dc6d1627fa37dea91`. Line cites were read on that commit. There is no `docs/research/QVR-155.md` and no earlier QVR-155 plan on this commit. Do not recreate the research file. The spec for this plan is the card copy with `updatedAt` `2026-11-07T02:57:44.036Z`. Research PR #91 was closed unmerged. If a research brief or a merged plan appears and disagrees with this file, stop and ask. Do not pick one silently.

Bob `ab099af8` and Blackhat `a84e53de` are history. LeBron folded both into the card in `ea9a6d6f`. This plan covers that locked spec, including the empty-selection CSV, silent duplicate-slug dedupe, the invalid-link 400, the 90-day purge, the separate rate buckets, `RESTRICT` from history rows, and `earlierItems` accepting only `1`.

The card was grounded at `3fb6e910`. The cites below were re-read at `a4a968d7677e722e2514873dc6d1627fa37dea91`. The guest session shape from QVR-110 is already on this master (`marketingGuestHandlers.ts`, `guest.ts:483-487`).

## Open questions

None. Mark's three decisions and the PM calls in the card are the behavior. The engineering check below does not change them. Security choices are listed under Attack surface for Blackhat. They follow the locked spec and the existing guest and audit writers. They are not new rulings.

## Left to a human

The card copy has no step that starts with "Human step:". None are skipped.

Merging this pull request, and merging the later implementation pull request, stays with Mark. This plan does not merge, approve, or tag.

## Engineering check

The card asks planning to check how many membership rows have zero, one, or several runs with `evaluation_at = hit_at`. This checkout has no production database, so there is no live count.

The code path does not need that count. `run()` is the only insert (`marketingSupportListService.ts:495-507`). It sets `hitAt` and the run's `evaluationAt` from the same `clock` (`:443` and `:457`, written at `:504-505`). Re-match updates `lastRunId` only (`:487-490`) and leaves `hitAt` alone. Nothing in the app deletes a run. `MarketingSupportListRun` has an index on `(org_id, list_id)` and no unique key on `(list_id, evaluation_at)` (`MarketingSupportListRun.ts:17-18`). The run API takes a caller-supplied `evaluationAt` (`marketingSupportListService.ts:434`).

So all three backfill outcomes are reachable, and the migration handles each one as Req 3 states:

- One matching run: set it.
- Zero matching runs: leave null (Earlier items).
- Two or more runs with that `evaluation_at`: leave null (Earlier items). No tie-break.

A later live count would not change the migration.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | Add nullable `first_added_run_id` on `marketing_support_list_membership`. Only the `run()` insert sets it. Re-match, activate, webhook send, and guest download do not assign it. The entity column is `update: false` and insertable, so a whole-entity `save()` cannot write it back to null. | Req 1. `MarketingSupportListMembership.ts:60-61` and `:92-94`. |
| D2 | Both foreign keys to a run are `ON DELETE RESTRICT`: membership `first_added_run_id`, and the per-run history row's `run_id`. Do not copy `last_run_id`'s `SET NULL`. | Req 2 and Req 4. AC11. |
| D3 | Backfill is its own migration, after the column exists and before the history tables. It updates only null `first_added_run_id`, and only when exactly one run has the same `org_id`, `list_id`, and `evaluation_at = hit_at`. It does not read `last_run_id`, `created_at`, `started_at`, or `finished_at`. Running it again changes nothing. | Req 3. AC10. |
| D4 | One guest-download row per guest CSV, repeats included. Columns: org, list, grant, time, `mode` (`full` or `runs`), `includes_earlier_items`, `row_count`. No email and no public slug. One child row per included run, with indexes on run and on download, and a unique pair of download and run. | Req 4. |
| D5 | Those rows are inserted inside the existing `downloadGrantCsv` transaction (`marketingHandoff.ts:578-645`), with activation and the delivery row. A throw restores none of them. | Req 5. AC8. |
| D6 | Retention anchor is the earlier of `expires_at` and `revoked_at`, or `expires_at` when `revoked_at` is null. The purge deletes when that instant is more than 90 × 24 hours before `now`. The daily job is a new EventBridge schedule at 03:00 `America/Chicago` in test and prod, same module as the other scheduled tasks. It deletes per-run rows, then download rows, then `marketing_guest_otp_attempt`, then the grant, in batches of 50. It does not delete list items, runs, delivery rows, or `audit_log`. | Req 6. AC16. |
| D7 | The hard delete in D6 is a named exception added to identity §2.8 in the implementation pull request. The exception names only those four deletes. `AGENTS.md` allows a hard delete only when that exception exists. The card's delete set is unchanged. | Identity §2.8 (`docs/identity-and-auth-architecture.md:227-239`). Blackhat review. |
| D8 | `GET /guest/marketing/runs?grantSlug=` sits next to the CSV route. It uses the same verified session slot. There is no history route. The response allowlist is exactly `runs`, `earlierItems`, and `lastDownloadedAt`. | Req 7 and Req 8. AC1. |
| D9 | A run is listed only when it first-added a still-live membership whose slug is in this invite's `memberSlugsJson`. Newest `evaluationAt` first, then higher run id. No 50 cap. Counts are those live snapshot rows only. | Req 9. AC9. `listRuns` stays `take: 50` (`marketingSupportListService.ts:713-720`). |
| D10 | `downloadedByYou` and `lastDownloadedAt` are this recipient on this list only. The join is the invite's normalized `recipientEmail` through the grant. Null email matches nothing. A null email does not join other null emails. Staff screens gain no history. | Req 10. AC5. |
| D11 | CSV query gains repeated `runSlug` and `earlierItems`. No selection means today's full snapshot and `mode: 'full'`. Any accepted `runSlug` or `earlierItems=1` is `mode: 'runs'`. Duplicates are removed, first occurrence kept, before the cap of 100 distinct slugs. `earlierItems` accepts only the string `1`, once. | Req 11. AC2, AC3, AC4. |
| D12 | A bad `runSlug`, a bad `earlierItems`, an unknown or out-of-snapshot slug, a slug outside this grant's org and list, or more than 100 distinct slugs fails the whole request with the same invalid-link 400 as `sendGuestLinkInvalid` (`marketingGuestHandlers.ts:33-40`). No history row and no audit row. A missing or malformed `grantSlug`, or a session miss, stays today's 401. | Req 12. AC4. QVR-110. |
| D13 | `assertMarketingGrantRetrievable` runs on every runs read and every CSV, including inside the download transaction (`marketingHandoff.ts:89-101` and `:584`). | Req 13. AC12. |
| D14 | Verify keeps `createGuestVerifyRateLimitByIp` at 20 per minute (`guestRateLimit.ts:31-41`). One new limiter, `createGuestMarketingReadRateLimitByIp`, at 60 per minute per IP, is the only limiter on both `GET /marketing/runs` and `GET /marketing/csv`. Same store, same invalid-link handler (`guestRateLimit.ts:7-17`). The CSV route has no limiter today (`guest.ts:487`). Do not put it on the verify limiter. | Req 14. AC13. |
| D15 | After verify, Apex loads the runs read and shows the picker. Full list is the default and sends no `runSlug` and no `earlierItems`. One click returns to Full list from a partial selection. The shortcut checks runs whose `evaluationAt` is strictly later than `lastDownloadedAt` and never checks Earlier items. No history disables it with the tooltip "No previous download". | Req 15 and Req 16. |
| D16 | A full download writes a per-run row for every first-added run that has at least one exported row, and sets `includesEarlierItems` only when an exported row has a null first-added run. A runs-mode download writes a per-run row for every selected run, including when `rowCount` is 0, and sets `includesEarlierItems` when the accepted request had `earlierItems=1`. A zero-row runs download still advances `lastDownloadedAt` and `downloadedByYou`. | Req 4, Req 17, Req 18. AC6, AC15. |
| D17 | The picker disables Download when the checked counts sum to 0, with the text "No items in this selection", and does not call the CSV route. A direct CSV call with a valid selection and zero exported rows returns 200, a header-only CSV, one download row, the per-run rows from D16, and an audit row with `rowCount: 0`. | Req 18. AC15. `buildCsv` already emits the header when there are no rows (`columnValues.ts:119-131`). |
| D18 | The handler passes audit `details` of exactly `grantSlug`, `maskedEmail`, `mode`, `runSlugs`, `includesEarlierItems`, and `rowCount`. The writer adds `requestId` (`AuditLogWriter.ts:112-121`). The test allows that one extra key and no others. The runs read writes no audit row. | Req 20. AC14. Identity §2.7. |
| D19 | CSV bytes, column keys, header order, and `listFilename` stay on the frozen invite. Staff `membership.csv`, `buildMembershipCsv`, and staff `runs` are not filtered by first-added run. | Req 21 and Req 22. AC2, AC17. |
| D20 | No new feature flag. `marketing.support_lists` remains the gate inside `assertMarketingGrantRetrievable`. A second flag is not in the spec, and the no-selection CSV is today's file. | `marketingHandoff.ts:93-94`. `marketing.ts:13-17` stays the staff gate. |
| D21 | Apex treats a 404 on the runs read as the current single Download button, so an Apex deploy ahead of the API still downloads the full file. The API with no selection stays compatible with the current client (`packages/api-client/src/guest.ts:151-155`). | Deploy. |
| D22 | Guest routes stay on `quiver.guest.sid` and `/guest`. They do not read `X-Org-Context` and do not gain `requirePhiAccess`. The runs payload has no patient fields. | ADR-0003. `marketingGuards.test.ts:29-41`. |

## Units

`guest.ts` is 509 lines. It gains two registration lines and no handler body. `marketingHandoff.ts` is 650 lines and `marketingSupportListService.ts` is 751. New rules go in new modules. `downloadGrantCsv` becomes a short caller. The transaction body moves to the new download module so the new functions stay at or under 60 lines. `run()` gains `firstAddedRunId: savedRun.id` on the insert and no other branch.

| Unit | File | Owns |
| --- | --- | --- |
| Membership column | `apps/api/src/entities/MarketingSupportListMembership.ts` | `firstAddedRunId`, `update: false`, `ON DELETE RESTRICT`. |
| Download row | `apps/api/src/entities/MarketingSupportListGuestDownload.ts` | The history row. No slug, no email. |
| Per-run row | `apps/api/src/entities/MarketingSupportListGuestDownloadRun.ts` | Download FK and run FK, both `RESTRICT`. |
| Runs read | `apps/api/src/services/marketing/marketingGuestRuns.ts` | Snapshot grouping, recipient flags, `lastDownloadedAt`. No `Request`. |
| Selection and history | `apps/api/src/services/marketing/marketingGuestDownload.ts` | Filter, activation inputs, history inserts, the moved CSV body. |
| Retention | `apps/api/src/services/marketing/marketingGuestRetention.ts` | Anchor, the 90 × 24 hour cutoff, batched delete order. |
| Purge process | `apps/api/src/jobs/marketing-grant-purge/run.ts` | Boot, call the service, log counts, shut down. |
| HTTP | `apps/api/src/routes/marketingGuestHandlers.ts` | Parse, call the services, map errors, audit the download. |
| Wiring | `apps/api/src/routes/guest.ts` | `GET /marketing/runs` and the existing CSV line, sharing one read limiter. |
| Limiter | `apps/api/src/middleware/guestRateLimit.ts` | The 60-per-minute factory. Verify stays 20. |
| Schemas | `packages/types/src/schemas/marketingSupportLists.ts` next to `marketingGuestCsvQuerySchema` (`:184-186`) | Selection query and the strict runs response. Exported from `packages/types/src/index.ts` beside the current guest marketing exports (`:1738-1744`). |
| Client | `packages/api-client/src/guest.ts` | `listRuns`, and `downloadCsv(grantSlug, selection?)`. `downloadCsv(grantSlug)` stays valid. |
| Picker | `apps/apex/src/MarketingRunPicker.tsx` | Checkboxes, Full list, shortcut, zero-row disabled state. |
| Page | `apps/apex/src/MarketingDownloadPage.tsx` | Verify, then the picker. Mounted at `App.tsx:388` on `/m`. The page is 221 lines. The picker is a separate component so the page stays under 300. |

`issueDownload`, webhook send, staff routes, and visit claim stay as they are.

## Data

### Column

`first_added_run_id` is a nullable `int`. Index `IX_mslm_first_added_run`. Foreign key `FK_mslm_first_added_run` to `marketing_support_list_run(id)` with `ON DELETE RESTRICT` and `ON UPDATE CASCADE`.

TypeORM: `update: false`, and insert left on. The house already uses the column flags at `ScheduledWorkItem.ts:78-79` for a different reason (both flags false). This column must still be inserted. A test that `save()`s a nulled property through the in-memory fake does not prove this, because that fake `Object.assign`s the whole row (`handoffAndScan.test.ts:186-191`). The proof is the MySQL test in AC10.

`run()` sets the column only in the `memberRepo.create({ ... })` at `marketingSupportListService.ts:495-506`. The re-match `save` at `:487-490` does not mention it. `activate` (`:649-652` and `:674-676`), webhook activation (`marketingHandoff.ts:353-356`), and guest activation (`:614-617`) do not mention it.

### Migrations

Numbers follow `1745645100122-QuestionnaireDotPathFormat.ts`. All three are `@migration-phase: expand`. No drop of a column the current code reads.

1. `1745645100123-MarketingMembershipFirstAddedRun.ts` adds the nullable column, the index, and the `RESTRICT` foreign key.
2. `1745645100124-MarketingMembershipFirstAddedRunBackfill.ts` runs the idempotent update. Export the SQL function and call it from `up`, so the MySQL test can run it again.
3. `1745645100125-MarketingGuestDownloadHistory.ts` creates the two history tables.

Backfill statement, in words: set `first_added_run_id` to the single run id where `marketing_support_list_run.org_id`, `list_id`, and `evaluation_at` equal the membership's `org_id`, `list_id`, and `hit_at`, and only where `first_added_run_id` is null and that count is 1. `datetime(3)` compared equal. A count of 0 or of 2 or more changes nothing.

`down()` drops the history tables, then the foreign key and the column. Prod runs migrations through the release migration task, the same note as `1745645100122`.

### History tables

`marketing_support_list_guest_download`

- `id`, `org_id`, `list_id`, `grant_id`, `downloaded_at` `datetime(3)`, `mode` `varchar(8)`, `includes_earlier_items` `tinyint(1)`, `row_count` `int`
- FKs to org, list, and grant, each `ON DELETE RESTRICT`
- Index on `grant_id`

`marketing_support_list_guest_download_run`

- `id`, `download_id`, `run_id`
- Unique `(download_id, run_id)`
- Index on `run_id`
- Both FKs `ON DELETE RESTRICT`

No slug. Nothing returns these rows to a client, so a public handle would be unused. No `recipient_email`. "Same recipient" is `grant.recipient_email` (`MarketingSupportListDownloadGrant.ts:31-33`).

The grant FK is `RESTRICT`, not `CASCADE`. Revoke and expiry do not delete the grant. The purge deletes children first, which is the explicit order Blackhat asked for. A mistaken `grant` delete while history exists fails closed.

### What a download writes

Inside the transaction, after the locked grant passes `assertMarketingGrantRetrievable`:

1. Load live memberships for the grant's org and list. Keep rows whose slug is in `memberSlugsJson` and whose `orgId` is the grant's org. That filter already exists (`marketingHandoff.ts:589-593`).
2. Full mode keeps that set. Runs mode keeps a row when its `firstAddedRunId` is one of the selected runs, or when `earlierItems` was accepted and `firstAddedRunId` is null.
3. Build the CSV from that set with the existing graph omission. A null graph skips the row and does not activate it. Each membership is pushed once.
4. Activate only the exported rows, channel `otp`, and only where `activatedAt` is null. Set `downloadedAt` only when it is null. Insert the delivery row with `kind: 'otp'` and the exported count. Those three behaviors stay (`:612-634`).
5. Insert the download row and the per-run rows in the same transaction (D16).

`runSlugs` on the audit are the run slugs of those per-run rows, ordered by `evaluationAt` descending and then run id descending.

A direct zero-row runs download still does steps 4 and 5. Step 4 inserts a delivery row with `rowCount: 0` and does not activate anyone. That matches today's empty export, which already writes a delivery row.

## Guest API

### Session

Same order as CSV today (`marketingGuestHandlers.ts:206-223`):

1. Parse `grantSlug` with the existing slug schema. Failure, a session miss, or `verifiedAt == null` is 401 `Guest session required`.
2. Then parse the selection. Failure is the invalid-link 400. Do not use `parseQuery`. That helper returns `/problems/validation-failed`, which is a different body (R4.5 still holds: the schema is Zod, and the handler chooses the problem).
3. Load by the session entry's `grantId`. If the loaded slug differs from the entry, 401.
4. The service calls `assertMarketingGrantRetrievable`. `MarketingHandoffError` stays the invalid-link 400 (`rejectUnlessMarketingHandoff`, `:71-76`).

The runs read uses steps 1, 3, and 4 and has no selection.

### Selection schema

Extend `marketingGuestCsvQuerySchema`. A body of `{ grantSlug }` still parses, so today's client stays valid.

- `runSlug` absent becomes `[]`. One string becomes one entry. An array of strings stays an array. Anything else fails.
- Each entry must pass `slugField` (`packages/types/src/schemas/_fields.ts:18-26`): 1–24 alphanumeric characters. Trim is not applied. A padded or empty value fails.
- Drop duplicates, keep the first, then require length ≤ 100. 101 copies of one valid slug are one slug. 101 distinct slugs fail.
- `earlierItems` absent is false. The string `1` is true. An array, including `['1']` and `['1','1']`, fails. `yes`, `true`, `0`, and `1 ` fail.

Lookup, only after the schema succeeds, and only inside the transaction: each slug must be a run with this grant's `orgId` and `listId` that first-added at least one still-live snapshot membership. Any miss throws, the transaction rolls back, and the handler sends the invalid-link 400. A run that finished after the invite is not in the snapshot, so its slug fails even when the run row exists (AC4).

The 400 body is exactly this JSON, `application/problem+json`:

```json
{
  "type": "/problems/guest-link-invalid",
  "title": "Link unavailable",
  "status": 400,
  "detail": "This link is invalid, expired, or no longer available."
}
```

That is `sendProblem` (`problemJson.ts:34-51`) with `PROBLEM_TYPES.guestLinkInvalid` (`:17`). Tests assert those four literals. They do not import `PROBLEM_TYPES`.

### Runs response

```json
{
  "runs": [
    {
      "runSlug": "aaaaaaaaaaaaaaaaaaaaaaaa",
      "evaluationAt": "2026-11-01T15:04:05.006Z",
      "snapshotLiveCount": 2,
      "downloadedByYou": false
    }
  ],
  "earlierItems": { "snapshotLiveCount": 1, "downloadedByYou": false },
  "lastDownloadedAt": null
}
```

`earlierItems` is null when the live snapshot has no null first-added row. `lastDownloadedAt` is the latest `downloaded_at` among download rows whose grant has this list, this org, and this normalized email, or null. `downloadedByYou` on a run is true when any such download has a per-run row for that run. On Earlier items it is true when any such download has `includes_earlier_items`. A zero-row runs download still creates those rows (D16), so the next read shows them.

No other keys. The client parses with the strict schema (R4.9). Server code builds this object and does not spread a run entity. Staff `listRuns` and its serializer are not called.

`evaluationAt` is UTC ISO. The page formats it. Ordering in `runs` is `evaluationAt` descending, then run id descending. Equal timestamps stay stable.

### Rate limit

```ts
r.get('/marketing/runs', guestMarketingReadRateLimitByIp, marketingGuest.readRuns)
r.get('/marketing/csv', guestMarketingReadRateLimitByIp, marketingGuest.downloadCsv)
```

One `const guestMarketingReadRateLimitByIp = createGuestMarketingReadRateLimitByIp(dataSource)` in `guest.ts`. Two calls would be two stores, and express-rate-limit rejects a shared store. The key is `guest-marketing-read:ip:` plus the same `ipKeyGenerator` the verify limiter uses. `windowMs: 60_000`, `max: 60`, `standardHeaders: true`, `legacyHeaders: false`, `TypeOrmRateLimitStore`, and `guestLinkInvalidHandler`.

`marketingGuards.test.ts` asserts that one factory call, that both routes name that const, and that the verify lines still name `guestVerifyRateLimitByIp` only.

The marketing fake's `query` is a no-op (`handoffAndScan.test.ts:199`), so the real store never advances there (`TypeOrmRateLimitStore.ts:35-48` returns `totalHits: 1` when the row is missing). AC13 does not use that fake. It mounts the real factories on a small Express app whose `DataSource.query` applies the `rate_limit_hit` upsert from `TypeOrmRateLimitStore.ts:36-41`.

## Apex

After a successful verify, the page requests `listRuns(grantSlug)` and keeps the epoch guard already on the page (`MarketingDownloadPage.tsx:25-27` and `:106-119`).

- Loading: the existing spinner.
- Invalid-link 400, including a revoke during the session: the existing error copy, "This link is invalid, expired, or no longer available." (`:66`).
- 404: the current single "Download CSV" button, which calls `downloadCsv(grantSlug)` with no selection (D21).
- Any other failure: "Download unavailable." which the page already uses (`:144`).
- Success: the picker.

Picker, using `Checkbox` from `@quiver/core-ui/components/ui/checkbox` and `Tooltip` from `@quiver/core-ui/components/ui/tooltip`:

- Full list, checked on arrival. Download sends no selection.
- One checkbox per run. The label is the `evaluationAt` calendar date in the browser's local zone (`toLocaleDateString`). When two listed runs share that local date, append the local hour and minute so they can be told apart. Then the count, then "Downloaded by you" when the flag is true.
- Earlier items, only when `earlierItems` is not null, with its count and the same downloaded label.
- "Since my last download". Disabled when `lastDownloadedAt` is null, wrapped so the tooltip still reads "No previous download". When enabled, it leaves Full list and checks only runs with `evaluationAt` later than `lastDownloadedAt`. It does not check Earlier items. If that set is empty, Download is disabled.
- Checking a run or Earlier items leaves Full list. Clicking Full list clears those checks. That is the one click.
- The picker will not check a 101st run. It shows "Select at most 100 runs" and does not call the API. The server still returns the invalid-link 400 for a direct call with 101 distinct slugs.
- When the active choice sums to zero live rows, Download is disabled and the text is "No items in this selection". Full list uses every listed count. A custom choice uses the checked counts. The page does not create a file.

Hash change still resets the page before the new start returns. The picker state clears with the rest.

`downloadCsv(grantSlug)` with no second argument is Full list. The second argument is `{ runSlugs: string[]; earlierItems: boolean }`. The client appends each slug with `URLSearchParams` and appends `earlierItems=1` only when true. It does not send duplicates.

## Purge job

`purgeMarketingGuestRetention(dataSource, now)` lives in the retention module.

Anchor: if `revokedAt` is non-null and earlier than `expiresAt`, use `revokedAt`. Otherwise use `expiresAt`. Due when `anchor.getTime() < now.getTime() - 90 * 24 * 60 * 60 * 1000`. The cutoff is elapsed time, not a Chicago calendar date. The schedule's timezone is separate. Tests use 91 × 24 hours and 89 × 24 hours from a fixed `now`.

Each batch loads due grants, takes 50, and in one transaction:

1. Deletes per-run rows whose download belongs to those grants.
2. Deletes those download rows.
3. Deletes `marketing_guest_otp_attempt` rows for those grants (`FK_mgoa_grant` is `RESTRICT`, `1745645100105-MarketingGuestOtpGrant.ts:43`).
4. Deletes the grants.

Then it repeats until a batch is empty. A second call finds nothing. A failure mid-batch is safe to run again because each step deletes only rows that are still there, and a grant that still exists stays due.

The job does not touch `marketing_support_list_membership`, `marketing_support_list_run`, `marketing_support_list_delivery`, or `audit_log`. Audit rows may still mention the deleted grant id. They have no FK to the grant. That is the spec: audit is not purged.

Log one line of counts: grants, per-run rows, download rows, code attempts. No email, no slug, no CSV, no member id (R7.2). Follow the precompute job's stdout only because that job already does (`jobs/precompute/run.ts`). Do not log a row.

Schedule, test and prod, not `infra/envs/dev` (that env has no scheduled tasks):

- Module `infra/modules/ecs_scheduled_precompute`, same as `infra/envs/test/vcp_precompute.tf`.
- `job_name` `marketing-grant-purge`.
- `command` `["node", "dist/jobs/marketing-grant-purge/run.js"]`.
- `schedule_expression` `cron(0 3 * * ? *)`.
- `schedule_timezone` `America/Chicago`.
- `schedule_group_name` `${local.name_prefix}-marketing-grant-purge`, the dedicated group the module documents for a new job (`ecs_scheduled_precompute/variables.tf:16-20`).
- Task role is the API task role, as VCP precompute does. The job only talks to Aurora.
- Region is `local.aws_region`. Do not hardcode a region or a CMK id.

Log group `/aws/ecs/${var.name_prefix}/marketing-grant-purge` next to the precompute group (`infra/modules/observability/main.tf:187-191`), with the module's existing retention and `log_kms_key_arn`. Output the name and ARN. Add the ARN to `additional_log_group_arns` in `infra/envs/test/ecs_service.tf` and `infra/envs/prod/ecs_service.tf` (`test` list at `:69-76`). Without that, the task cannot create a log stream.

Package script `marketing-grant-purge:run`, beside `precompute:run` (`apps/api/package.json:20-21`). Tests call the service, not the script. No new environment variable. The hour, the batch size, and the 90-day span are constants.

This is one short Fargate task a day, the same shape as the other batch jobs (R1.5, R7.3). It is not a work-queue kind, and it does not get a second always-on worker.

## Audit and PHI

Download audit action stays `marketing_support_list.download`. Resource type stays `marketing_support_list_download`. `actorUserId` and `actorGrantId` stay null. `actorOrgId` and `effectiveOrgId` stay the grant's org. `requestPath` stays the path without the query (`AuditLogWriter.ts:109-110`).

`details` from the handler:

- `grantSlug` string
- `maskedEmail` string or null, from `maskMarketingEmail` (`marketingHandoff.ts:63-67`)
- `mode` `full` or `runs`
- `runSlugs` string array
- `includesEarlierItems` boolean
- `rowCount` number

The stored object also has `requestId`. AC14 fails if any other key appears, or if the JSON contains a patient given name, a membership slug, a CSV cell, or the full recipient email.

The runs read does not call `auditMarketingGuest`. A test counts audit rows before and after a successful read and expects the same count.

Guest CSV still contains the invited columns. That is the existing download, narrowed by the selection. The runs JSON does not contain those columns.

## Invariants

1. An item's first-added run is the run that inserted it, or null when the backfill could not choose one. Re-match does not move it.
2. The guest file is a subset of the invite snapshot. A run after issue is not listed and its slug is the invalid-link 400.
3. No selection reproduces today's CSV for the same snapshot, including graph omission, activation, `downloadedAt`, and the delivery row.
4. A selected item is exported once. An item first-added by R1 is not exported because R2 re-matched it.
5. One bad selection parameter fails the whole request and writes nothing.
6. History, activation, and the delivery row commit together or not at all.
7. Two downloads of one invite are two download rows. `downloadedAt` remains the first.
8. Recipient A does not see recipient B's `downloadedByYou` or `lastDownloadedAt`.
9. The runs read has no 50-row cap.
10. A referenced run cannot be deleted. An unreferenced run still can, so the proof is the FK and not a blanket deny.
11. Verify's 20-per-minute bucket does not move when the runs read or the CSV is called.
12. After the purge, a new invite to that email has `lastDownloadedAt: null`.
13. Staff `membership.csv` still contains live members with and without a first-added run.
14. Numeric ids stay on the server. The client sends slugs.

## Attack surface

| Item | Control | Proof |
| --- | --- | --- |
| Guest learns another list's runs or another recipient's downloads | Query scoped by the session grant's org, list, and snapshot. Recipient join uses that grant's email. Null email matches no row. | QVR-155-AC4, AC5 |
| Partial CSV when one slug is bad | Schema or lookup failure throws before commit. | QVR-155-AC4 |
| Selection oracle via a distinct 404 | Every selection failure uses `sendGuestLinkInvalid`. | QVR-155-AC4 |
| Over-cap slug list | Dedupe, then 100, then 400. No per-slug existence leak past the cap, because the schema fails first. | QVR-155-AC4 |
| `earlierItems` smuggled as `true` or repeated | Schema accepts only `1`. | QVR-155-AC4 |
| Revoked or expired invite still listed or downloaded | `assertMarketingGrantRetrievable` on both routes and again inside the transaction. | QVR-155-AC12 |
| Runs read spends the verify budget | Separate key and one shared read limiter. | QVR-155-AC13 |
| Audit or log holds a patient name, member slug, CSV cell, or raw email | Handler key list. Purge logs counts. Runs read is not audited. | QVR-155-AC14 |
| `requestId` looks like an extra PHI field | It is the existing writer field (`AuditLogWriter.ts:118-121`). It is not a patient value. Blackhat review. | QVR-155-AC14 |
| Hard delete of a grant | Named exception, D7, only after the retention anchor, only in the stated order. Revoke alone deletes nothing. Audit, delivery, items, and runs stay. | QVR-155-AC16 |
| History CASCADE that deletes rows before 90 days | Grant FK and run FK are `RESTRICT`. | QVR-155-AC11, AC16 |
| First-added run cleared by a later `save()` | `update: false`. MySQL reload. | QVR-155-AC10 |
| Staff route reused for the guest picker | Guest router only. Staff `listRuns` unchanged. | `marketingGuards.test.ts` |
| Feature off, or `canAccessPhi` false on staff CSV | Existing gates. Guest has no staff principal and does not copy impersonation's PHI elevation. | QVR-155-AC12, AC17 |
| Apex deployed first | 404 falls back to the full-file button. | QVR-155-AC2 client case |

`canAccessPhi` is not a guest rule. The guest gate is the verified marketing entry plus `assertMarketingGrantRetrievable`.

## Acceptance criteria

Each row is the requirement. The change that makes it red is the current full-snapshot CSV, the missing runs route, or a first-added column that is never written. Fixture patients are synthetic. Given names below are the ones already in `handoffAndScan.test.ts`. This card does not use clinical reference data.

Slugs in HTTP tests stay inside `slugField`. Reuse `grantslugaaaaaaaaaaaaaa`, `listslugaaaaaaaaaaaaaa`, and `memberslugaaaaaaaaaaaa` from that file. New run slugs are 24-character literals such as `runsluga1a1a1a1a1a1a1a1a1`.

| Id | Entry | Outcome | Red if |
| --- | --- | --- | --- |
| QVR-155-AC1 | `createGuestRouter` via `guestApp` in `handoffAndScan.test.ts` | After verify, `GET /guest/marketing/runs?grantSlug=` returns 200. `runs` is R1, R2, R3 with `evaluationAt` newest first. Keys on the body are `runs`, `earlierItems`, `lastDownloadedAt`. Keys on a run are `runSlug`, `evaluationAt`, `snapshotLiveCount`, `downloadedByYou`. `earlierItems` is the object or null. Full list is the check that is on when the picker renders. The client `listRuns` parse accepts this body and rejects an extra key. | The handler returns staff `listRuns`, or the body has `matchCount`, `newHitCount`, `errorCode`, or an email. |
| QVR-155-AC2 | Same router, and `createMarketingGuestApi` | `GET /guest/marketing/csv?grantSlug=` with no `runSlug` and no `earlierItems` returns the same bytes as today's handler for the same fixture, including a member with a first-added run and a member with null. `downloadCsv(grantSlug)` still requests that URL and no other query key. | The no-selection path filters on `first_added_run_id`. |
| QVR-155-AC3 | Same router | R2 re-matched an item first-added by R1 (`lastRunId` is R2, `firstAddedRunId` is R1). `runSlug=R2&runSlug=R3` returns only live snapshot items first-added by R2 or R3, each once, and not the R1 item and not the null-run item. Adding `earlierItems=1` adds the null-run item, still once. | The filter uses `lastRunId`, or the R1 item is included because R2 touched it. |
| QVR-155-AC4 | Same router | A run created after issue is absent from the runs read. Its slug, a slug from another list, a slug from another org, 101 distinct slugs, `!!!`, `earlierItems=yes`, repeated `earlierItems`, and `runSlug` of valid R2 plus an unknown slug each return the literal invalid-link JSON above. The mixed call writes no download row, no per-run row, and no audit row. Two copies of R2 return the R2 file once. | Any of those is 404, 200, or a `/problems/validation-failed` body, or the mixed call leaves a history row. |
| QVR-155-AC5 | Same router | Invite 1 has a download history. R4 then finishes. Invite 2 uses the same email. Invite 2's runs read preselects only R4 under the shortcut rule (`evaluationAt` later than `lastDownloadedAt`) and does not mark Earlier items selected. A recipient with no history has `lastDownloadedAt: null`. The JSON has no "downloaded by anyone" key. A second email on the same list does not set `downloadedByYou` for the first. | The shortcut uses `downloadedAt` on the grant, or invite 2 cannot see invite 1's history. |
| QVR-155-AC6 | Same router | A full download, then a runs read, has `downloadedByYou: true` on every run that contributed an exported row, and on Earlier items only when a null-run row was exported. | Full mode marks a run that was not in the file, or fails to mark Earlier items that were. |
| QVR-155-AC7 | Same router | Two downloads of one invite insert two download rows. Each has the per-run rows for what that call included. The grant's `downloadedAt` equals the first call's time. Delivery rows still have `kind: 'otp'` and the same counts as before this card. | The second call overwrites one history row, or moves `downloadedAt`. |
| QVR-155-AC8 | Same router, fake transaction restored on throw | A save of the download row throws. The membership `activatedAt` is unchanged, the grant `downloadedAt` is unchanged, and there is no delivery row and no history row. | The fake keeps the activation after the throw. |
| QVR-155-AC9 | Same router | 51 runs that each first-added a live snapshot item are all in `runs`. Length is the literal `51`. | The read uses `take: 50`. |
| QVR-155-AC10 | `tests/integration/marketing/qvr155-guest-runs.test.ts` on MySQL | One matching `hit_at` sets that run. Zero matches stay null. Two runs with the same `evaluation_at` stay null. A second backfill changes no row. A TypeORM `save()` after assigning `firstAddedRunId = null` reloads the previous id. A guest download that saves the membership reloads the same id. | The backfill uses `last_run_id`, overwrites a non-null value, or the column is included in `UPDATE`. |
| QVR-155-AC11 | Same MySQL file | `DELETE` of a run that is some row's `first_added_run_id` fails. `DELETE` of a run named only by a per-run history row fails. `DELETE` of a run named by neither succeeds. | Either FK is `SET NULL` or `CASCADE`. |
| QVR-155-AC12 | Same router as AC1 | Verify, revoke the grant, then `GET` the runs read and the CSV. Both are the literal invalid-link JSON. The page, given that 400, shows "This link is invalid, expired, or no longer available." A feature-off grant does the same. | Either call returns 200 after revoke. |
| QVR-155-AC13 | Real limiter factories in `guestMarketingReadRateLimit.test.ts` | Runs and CSV share one 60-per-minute bucket. Request 61 is the literal invalid-link JSON. After 59 calls on that bucket, a route on the verify limiter still returns 200. Verify's own 21st call is the same invalid-link JSON. The literals are `60`, `61`, `20`, and `21`. | Both routes call `createGuestVerifyRateLimitByIp`, or the read limiter is constructed twice. |
| QVR-155-AC14 | Same router as AC1 | The stored download `details` keys are the six D18 keys plus `requestId`. A fixture patient name `Ada`, membership slug `memberslugaaaaaaaaaaaa`, the CSV cell `Ada`, and the full email are absent from `details` and from the purge count line. A runs read appends no audit row. | The handler spreads the run row or the membership into `details`. |
| QVR-155-AC15 | `MarketingDownloadPage` and the same router | No runs: the picker shows Full list and Earlier items, and no run checkbox. A checked set whose counts sum to 0 disables Download, shows "No items in this selection", and does not call `downloadCsv`. A direct CSV with a valid `runSlug` whose items are all deactivated returns 200, a body whose only line is the header from `columnKeysJson`, one download row, one per-run row, and an audit `rowCount` of the literal `0`. | The page still calls the CSV route for that empty choice, or the direct call returns 400. |
| QVR-155-AC16 | Retention service, and the MySQL file for the FK order | A grant whose earlier of expiry and revoke is 91 × 24 hours ago loses per-run rows, download rows, code attempts, and the grant. A grant at 89 × 24 hours keeps all four. A second purge deletes nothing. Memberships, runs, delivery rows, and audit rows remain. A new invite for that email then has `lastDownloadedAt: null`, and the shortcut is disabled. The test's delete log order is per-run, download, code attempt, grant. | Revoke alone deletes the grant, or the job deletes `audit_log`. |
| QVR-155-AC17 | Existing staff route `GET /api/marketing/support-lists/:slug/membership.csv` (`handoffAndScan.test.ts:1271-1287`) | With one member that has a first-added run and one that has null, the body still contains both names and the same single header `patient.given_name`. `canAccessPhi: false` stays 403. | Staff CSV starts dropping null first-added rows. |

AC8's fake change: snapshot the membership, grant, delivery, and history buckets at the start of `transaction`, and put them back when the callback throws. Today the fake commits as it goes (`handoffAndScan.test.ts:200-244`). Also teach that `save` to put a row with `mode` on the download table and a row with `runId` and `downloadId` on the per-run table. Otherwise a history row falls through to the membership bucket (`:233-239`).

AC11 and AC10 run under `tests/integration/**/*.test.ts`, which `vitest.integration.config.ts` already includes and which `globalSetup.ts` migrates. Register the fixture org name in `cleanupTestOrgs.ts`. The test calls `assertIntegrationDbSafe` the way the other integration files do.

## Tests in, tests out

| Test in, on this master | What it does now | Test out |
| --- | --- | --- |
| `handoffAndScan.test.ts` guest CSV cases | Full snapshot, no run query. | Keep them green (AC2). Add AC1 and AC3–AC9, AC12, AC14, AC15's direct call. |
| `handoffAndScan.test.ts:1271-1287` | Staff CSV contains `Ada`. | AC17. Add the null first-added member. |
| `marketingGuards.test.ts:30-34` | CSV route is present. Verify lines name the verify limiter. | Assert the runs route and the single read limiter (D14). |
| `marketingListNameDownload.test.ts` | `downloadCsv(grantSlug)` has one query key. | AC2 client assertion. Add `listRuns` and a selection URL. |
| `MarketingDownloadPage.test.tsx` | Verify, then one Download button. | AC1's picker default, AC5's disabled shortcut, AC12's message, AC15's empty states. Existing heading, empty, and error tests stay. |
| New `guestMarketingReadRateLimit.test.ts` | — | AC13. |
| New `tests/integration/marketing/qvr155-guest-runs.test.ts` | — | AC10, AC11, and the MySQL half of AC16. |
| New retention unit test next to the service | — | Anchor math and the 89-versus-91 outcomes on the fake repositories, so a MySQL miss is not the only proof of the predicate. |

Do not mock `marketingGuestFromSession`, `assertMarketingGrantRetrievable`, or the new history writer. Mock `workflowEmailService`, which the guest tests already spy on. The rate-limit test's `DataSource` is the store boundary, not a mock of the limiter.

`pnpm --filter @quiver/api test`, `pnpm --filter @quiver/api-client test`, and `pnpm --filter @quiver/apex test` pass, plus lint and typecheck for those packages. The Archimedes calculator smoke test is QVR-99. If it fails, re-run it and cite QVR-99. Do not edit it.

## Docs

Behavior changes for the recipient and for operators who keep invites, so the operator-facing pages change. Do not link `AGENTS.md`, `planning/`, or `.cursor/` from them. Run `pnpm updocs` in the implementation pull request. Do not hand-edit `apps/api/content/operator-docs/`.

- `docs/marketing-support-lists-architecture.md`, Matcher (`:20`) and Guest CSV retrieve (`:38-40`). State that the inserting run is stored as the first-added run, that re-match does not move it, and that a null value is Earlier items. State the picker, the shortcut, the history row, the 90-day retention, the daily 03:00 `America/Chicago` purge and its delete order, the Full list fallback after a purge, and the two rate buckets (verify 20, runs plus CSV 60).
- `docs/marketing-support-lists-operations.md`, the CSV invite paragraph (`:22`). The recipient chooses runs on the Apex page at download time. Full list is the default. "Since my last download" is per email and starts when this ships. After the purge window, that shortcut says there is no previous download. Staff membership CSV does not gain a run picker.
- `docs/identity-and-auth-architecture.md` §2.8. One new row for the named exception in D7: the daily job hard-deletes per-run history, download history, `marketing_guest_otp_attempt`, and the download grant, only when the earlier of expiry and revoke is more than 90 days ago, and it does not delete list items, runs, delivery rows, or `audit_log`.

Those three sources are on `OPERATOR_DOCS_MANIFEST` (`apps/api/src/operatorDocs/manifest.ts`, marketing entries at `:215-223`, identity at `:74-78`). ADR-0013 stays as written. This plan does not change the partner-handoff decision.

## Done bar

| Bar | Implementation |
| --- | --- |
| Opaque slug | The client sends `grantSlug` and `runSlug`. Run ids and grant ids stay on the server. |
| Route and guard | Guest router. No new guard and no `requireOrgType`. Retrievable check on every read and download. |
| api-client | `listRuns` and the optional selection on `downloadCsv`. `MarketingDownloadPage` is the caller. |
| UI | Loading, empty, error, no runs, zero-row selection, and mid-session revoke. |
| Docs | The three pages above, then `pnpm updocs`. |
| PHI audit | Download only, D18. AC14. |
| Denial test | AC4, AC11, AC12, AC13, AC16, AC17's 403. |

## Deploy

Order:

1. Release migration task runs 0123, then 0124, then 0125, before the new API tasks serve traffic.
2. API and Apex ship together. Terraform for the purge schedule ships in the same implementation pull request and starts only when test and prod are applied through the normal release path. This plan does not apply Terraform.

Halfway:

- Stop after 0123: the new column is null. The old API does not select it. No membership write changes. Restarting the migration task continues with 0124.
- 0124 is idempotent. If the new API is serving, inserts already set the column, and the backfill only fills nulls, so it does not overwrite them. Do not shift traffic until 0124 has finished, or every existing item briefly shows as Earlier items.
- Stop after 0124, before 0125: first-added is filled, and the new history tables are absent. Do not start the new API in that state. The old API still serves the full CSV.
- New API before Apex: the current page calls CSV with only `grantSlug` and receives the full file.
- Apex before API: the runs read 404s and the page shows the current Download button (D21).
- Purge schedule not applied yet: history rows accumulate. Nothing is deleted early. The next applied schedule catches up, because the predicate is "older than 90 days," not "deleted on day 90."
- Purge dies mid-batch: the next run finishes the remaining due grants. Children are deleted before the grant, so a `RESTRICT` failure is not left behind by this job.

No contract migration. No column the current web reads is removed. The backfill writes only null first-added ids. Merging the implementation after this plan is the go for that write. It does not need a second backfill task.

`marketing.support_lists` stays off until someone enables it. This card does not enable it.

## Coverage

R10.3 has no repo-wide gate this card should lower. Do not add one. Do not add the new files to the assistant coverage allowlist.

The implementation pull request runs coverage on the new service files and puts the line and branch numbers in the pull request body. Each new file under `apps/api/src/services/marketing/` needs 90% lines and branches. The new lines in `marketingGuestHandlers.ts`, `guestRateLimit.ts`, and the membership entity need 90% of the changed lines. Under 90% is not ready for review. Apex and `@quiver/api-client` do not gain a coverage dependency. AC1, AC2, and AC15 cover them.

Coverage is not the proof. Reverting the snapshot filter, the `update: false` flag, or the separate limiter turns AC3, AC10, and AC13 red.

## Out of scope

- Run selection on the staff CSV or at invite time.
- A staff screen of guest download history.
- Adding items to an existing invite.
- A Run date column or any other CSV column change.
- Webhook delivery, run evaluation, and `lastRunId`.
- Seeding history from `downloadedAt` or from `audit_log`.
- Using `newHitCount`, the delivery table, or `audit_log` as the history.
- A new feature flag.
- Editing this plan from the implementation pull request.
- QVR-99.
