# QVR-110 Marketing lists: isolate guest download sessions and hash navigation per grantSlug

Plan only. No application code in this change. The implementation pull request builds this file and does not edit it.

Checked against master `e10e31d2e146916cb6125745d99fa243d736127a` (merge of PR #61). Line cites were read on that commit. There is no `docs/research/QVR-110.md` and no earlier QVR-110 plan on this commit. The spec for this plan is the card copy with `updatedAt` `2026-10-27T11:46:36.183Z`. If a research brief or a merged plan appears and disagrees with this file, stop and ask. Do not pick one silently.

No reviewer verdicts and no LeBron decisions were attached to this run.

## Left to a human

The card copy has no step that starts with "Human step:". None are skipped.

Merging this pull request, and merging the later implementation pull request, stays with the designated Human Developer. This plan does not merge, approve, or tag.

## Open questions

None blocking. The card specifies the session shape, the three request bindings, the client methods, and the hash reset. Security choices below follow that spec and fail closed. They are listed under Attack surface for Blackhat's review.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | One marketing guest session holds many grants. `SessionData.marketingGrants` is a map of slug to `{ grantId, grantSlug, ownerOrgId, verifiedAt? }`. `guestPurpose` stays `'marketing_support_list'`. The single-slot fields `marketingGrantId` and `marketingGrantSlug` leave `SessionData`. | Card requirement 2. `express-session.d.ts:19-23`. |
| D2 | No read fallback to the old single-slot fields. A cookie that has only those fields is not a marketing session. The recipient opens the link again. | Fail closed. Avoids reintroducing Bug A. |
| D3 | `POST /guest/marketing/start` still calls `regenerateSession`. When `guestPurpose` is already `'marketing_support_list'`, the sanitized map is copied onto the new session before the started grant is written with `verifiedAt` absent. No other session fields are copied. A workflow or empty session does not copy a map. | Card requirement 2. `guest.ts:542-557`. `regenerateSession.ts:4-14`. |
| D4 | The map is capped at 16 entries. Upsert refreshes that slug to newest. The oldest other entry is dropped. Read and write go through one helper that uses own-property descriptors, skips `__proto__`, `constructor`, and `prototype`, and drops entries that fail the entry check. | Card requirement 2. Attack surface. |
| D5 | On email-start, verify, and CSV, a missing, blank, non-string, or non-slug `grantSlug` is `401` `/problems/auth-required` with title `Guest session required`. The same response is used when the slug is not in the map. | Card requirement 1. AC3. |
| D6 | Those three inputs are parsed with `slugField` from `@quiver/types`. A failed parse does not use `parseBody`'s 400. The body would tell a bad slug from a missing session. | R4.5. D5. |
| D7 | `MarketingGuestApi.startEmailOtp(grantSlug)`, `verify({ grantSlug, attemptId, code })`, and `downloadCsv(grantSlug)` send the slug. Workflow `createGuestApi` is unchanged. The only in-repo caller, `MarketingDownloadPage`, changes in the same implementation pull request. | Card requirements 3 and 4. R5.6. |
| D8 | The Apex page reads the hash on mount and on `hashchange`, resets the screen immediately, ignores in-flight work for the previous slug, and passes the slug in state into every later call. The hash is not an authorization check. | Card requirement 4. Bug B. |
| D9 | No new feature flag. `marketing.support_lists` stays the gate inside `assertMarketingGrantRetrievable`. A flag that keeps the single slot would keep Bug A. | `marketingHandoff.ts:89-94`. Attack surface. |
| D10 | No migration and no backfill. The map is JSON on the existing guest session row. | Deploy. |
| D11 | Update the guest-CSV paragraphs in the marketing architecture page, the marketing operations page, and the guest-workflow page. Then `pnpm updocs`. | Done bar. Those three files are on the operator-docs manifest. |
| D12 | Marketing HTTP moves to a new handler module. `guest.ts` keeps the four route registrations, including the rate-limit argument order the guard test matches. `guest.ts` shrinks. Visit routes stay. | R3.7. `guest.ts` is 691 lines. `marketingGuards.test.ts:29-32`. |
| D13 | A code checked against the wrong grant stays the existing invalid-link failure from `verifyMarketingEmailOtp`, not a new 401. Session miss is 401. OTP miss is the current 400. | `marketingGuestOtp.ts:52-60`. `guest.ts:608-611`. |
| D14 | Ship API and Apex in the same release. No column change, so there is no expand/contract migration. | Deploy. |
| D15 | `POST /guest/marketing/start` keeps today's invalid-link 400 for a blank or unknown slug. It does not gain the 401 used by the other three routes. | `handoffAndScan.test.ts:785-821`. |
| D16 | Verification is per map entry. Starting a slug clears `verifiedAt` on that entry only. | Card requirement 2. `guest.ts:552-557`. |
| D17 | Marketing writes clear workflow fields and the top-level workflow `ownerOrgId` and `verifiedAt`. Workflow `writeGuestSession` and `clearGuestSession` clear `marketingGrants` and `guestPurpose`. | Card requirement 2. `guestSession.ts:30-45` and `:95-104`. `guestPrincipal.ts:9-11`. |
| D18 | Verify and download audits stay as they are: `actorGrantId` null, org from the grant that was named, details limited to `grantSlug`, masked email, and (on download) `rowCount`. The audit path keeps the path and drops the query. | `AuditLogWriter.ts:109-110`. ADR-0013. |
| D19 | Guest stays on `quiver.guest.sid` and `/guest`. These routes do not read `X-Org-Context`. Visit routes still reject `guestPurpose === 'marketing_support_list'`. | ADR-0003. ADR-0013. `app.ts:265-278` and `:466`. |

## Units

`guest.ts` is 691 lines and does not gain the handler bodies. `guestSession.ts` is 104 lines and owns the map rule. The new handler file owns HTTP only.

| Unit | File | Owns |
| --- | --- | --- |
| Map rule | `apps/api/src/services/guest/guestSession.ts` | Snapshot, sanitize, cap, upsert, read by slug, clear. No `Request` or `Response`. |
| Session type | `apps/api/src/types/express-session.d.ts` | `marketingGrants` and `guestPurpose`. Drops `marketingGrantId` and `marketingGrantSlug`. |
| HTTP | `apps/api/src/routes/marketingGuestHandlers.ts` | Parse slug, call the map helpers and the existing OTP and CSV services, map errors to the current problem responses. |
| Wiring | `apps/api/src/routes/guest.ts` | The four `r.post` / `r.get` lines, rate limits, and `withMinDuration` on start. Substrings in `marketingGuards.test.ts:29-32` stay in this file. |
| Slug schema | `packages/types/src/schemas/marketingSupportLists.ts` next to `marketingGuestStartResponseSchema` (`:172-175`) | `slugField` for the three inputs. Exported from the barrel beside `marketingGuestStartResponseSchema` (`packages/types/src/index.ts:1711-1713`). |
| Client | `packages/api-client/src/guest.ts` | `MarketingGuestApi` method signatures and the CSV query. `createGuestApi` (`:99-108`) stays. |
| Page | `apps/apex/src/MarketingDownloadPage.tsx` | Hash listener, reset, epoch, and the slug passed into the client. Mounted at `App.tsx:388` on `/m`. |

`downloadGrantCsv`, `issueDownload`, webhook send, staff routes, and visit claim stay as they are. Grant rows are already one per invite (`marketingHandoff.ts:449-504` and `:552-635` on this master).

New functions stay at or under 60 lines. The page is 176 lines today. Keep it under 300. If the hash work would cross 300, move that work into `apps/apex/src/useMarketingGrantNavigation.ts` in the same implementation pull request and keep the page test on `MarketingDownloadPage`.

## Callers

### `POST /guest/marketing/start`

Unchanged contract: body `{ grantSlug }`, `200` `{ grantSlug, listName }`, invalid link `400` with the same body for every failure (`handoffAndScan.test.ts:785-821`). No mail (`:767-783`).

Before `regenerateSession` (`guest.ts:551`):

- If `req.session.guestPurpose === 'marketing_support_list'`, `snapshotMarketingGuestGrants` copies a sanitized map.
- Otherwise the snapshot is null. Regenerate drops whatever was on the old session, including a workflow claim.

After regenerate, assign the snapshot when it is non-null, then `writeMarketingGuestSession` with `verifiedAt: null` for `grant.slug` from `loadMarketingGrantForSlug`. Save the session. The key is `grant.slug`, not the raw body string.

### `POST /guest/marketing/verify/email/start`

Body `{ grantSlug }`.

1. Read the slug (D5, D6). Failure → 401. No database read and no mail.
2. `marketingGuestFromSession(session, grantSlug)`. Miss → 401. No database read and no mail.
3. Load the grant. Id mismatch with the entry → 401.
4. Existing OTP send. `sendMarketingEmailOtp` receives that grant's list name (`guest.ts:575-582`).

### `POST /guest/marketing/verify`

Body `{ grantSlug, attemptId, code }`.

1. Slug failure or session miss → 401, before `verifyMarketingEmailOtp`.
2. Call `verifyMarketingEmailOtp` with the entry's `grantId` (`marketingGuestOtp.ts:41-60` already filters `attemptId` and `grantId`). False → today's invalid-link 400 (D13).
3. On success, upsert that slug with `verifiedAt` set. Other entries stay. Audit with that grant's org and slug (`guest.ts:622-626`).

### `GET /guest/marketing/csv?grantSlug=`

1. Slug failure, session miss, or entry `verifiedAt == null` → 401.
2. `downloadGrantCsv(entry.grantId)`. If `file.grantSlug` differs from the entry, 401.
3. Audit and CSV headers stay (`guest.ts:651-661`), including `Cache-Control: no-store`.

`requireMarketingSession` (`guest.ts:530-540`) takes the slug. It no longer reads "whatever was written last."

### Apex `/m`

`MarketingDownloadPage` (`:33-49`) reads the hash once and never subscribes to `hashchange`. Buttons call `startEmailOtp()`, `verify({ attemptId, code })`, and `downloadCsv()` with no slug (`:98-148`).

Replace that mount effect:

- Parse `window.location.hash` by stripping one leading `#` and trimming.
- Subscribe to `window` `'hashchange'` and remove it on unmount.
- On mount and on every hash change, increment an epoch, set `phase` to `'empty'` when the slug is empty and `'loading'` otherwise, and clear `message`, `attemptId`, `code`, `sending`, `downloading`, and `listName`.
- Call `start` only when the slug is non-empty. Apply the response only if the epoch still matches.
- The same epoch guards the OTP, verify, and download completions. A stale download must not click a link.
- The three client calls receive the slug held in state.

Loading, empty, and error stay the copy already on the page (`:60-79`).

### Session helpers

`writeMarketingGuestSession` (`guestSession.ts:58-71`):

- Delete `guestGrantId`, `workflowAssignmentId`, `kiosk`, top-level `ownerOrgId`, top-level `verifiedAt`, `marketingGrantId`, and `marketingGrantSlug`.
- Set `guestPurpose` to `'marketing_support_list'`.
- Upsert one sanitized entry. Do not replace the map.
- Enforce the cap of 16 after the upsert. The slug just written is the newest and is not the one dropped.

`marketingGuestFromSession(session, grantSlug)` (`guestSession.ts:73-93`):

- Require a non-empty slug.
- Return null unless `guestPurpose === 'marketing_support_list'`.
- Return null when that slug is absent, when the entry fails the check, or when `entry.grantSlug` differs from the key.
- `verifiedAt` is a `Date` only when the stored string parses to a finite time. Any other value is unverified (`null`), not an `Invalid Date`.

`writeGuestSession` (`guestSession.ts:30-45`) and `clearGuestSession` (`:95-104`) delete `marketingGrants`, `marketingGrantId`, `marketingGrantSlug`, and `guestPurpose`. Claim already regenerates before `writeGuestSession` (`guest.ts:134-135`). The clear is still on the helper so a later workflow write cannot keep the map. Visit middleware keeps the purpose check (`guestPrincipal.ts:9-11`).

`snapshotMarketingGuestGrants` returns null when the purpose is not marketing. Otherwise it returns a new sanitized map and does not alias the live session object. Call it before `await regenerateSession(req)`.

Entry check: `grantId` and `ownerOrgId` are integers greater than zero, `grantSlug` passes `slugField` and equals the map key, `verifiedAt` is absent or a string. Dangerous keys are dropped before that check.

## Invariants

1. A CSV byte stream for slug A is built from the grant id stored on slug A's entry. Slug B's entry is not an input.
2. An entry with no successful verify cannot download, including when a different slug on the same cookie is verified.
3. Verify and the code email use the list name and recipient of the named slug.
4. A second browser that did not verify that slug gets 401 on that slug.
5. Starting slug B does not remove slug A's entry and does not copy A's `verifiedAt` onto B.
6. Starting a slug that is already verified clears that entry's `verifiedAt` and leaves every other entry's `verifiedAt` as it was.
7. `guestPurpose === 'marketing_support_list'` cannot pass the visit middleware, with or without visit fields present.
8. A workflow write or `clearGuestSession` leaves `marketingGuestFromSession` null for every slug.
9. The map never grows past 16. The slug just upserted remains.
10. `__proto__`, `constructor`, and `prototype` are not entries. A non-slug is not an entry.
11. An OTP attempt row is loaded with the entry's `grantId`. A code for grant A does not verify grant B and does not consume A's attempt.
12. Audit JSON for these routes has no patient name, no raw recipient address, and no list display name. `requestPath` has no query string.
13. The page hash cannot choose the CSV. The server looks up the slug on the cookie.
14. Numeric grant ids stay on the server session. The client handle is the grant slug.

## Traces

Bug A, after the change. One browser, two invites.

| Step | What happens |
| --- | --- |
| 1 | Tab 1 `POST /guest/marketing/start` `{ grantSlug: slugA }`. Purpose is not marketing, so nothing is copied. Regenerate. Map is `{ slugA: unverified }`. |
| 2 | Tab 2 start `{ grantSlug: slugB }`. Purpose is marketing, so the sanitized map is copied across regenerate. Upsert writes slug B unverified. Slug A is still unverified. |
| 3 | Tab 1 `POST /guest/marketing/verify/email/start` `{ grantSlug: slugA }`. The mailer gets List A's name and List A's recipient. |
| 4 | Tab 1 verify `{ grantSlug: slugA, attemptId, code }`. Only slug A's entry becomes verified. |
| 5 | Tab 2 verifies slug B the same way. Both entries are verified. |
| 6 | `GET /guest/marketing/csv?grantSlug=slugA` builds List A's file. The slug B URL builds List B's file. |

Bug B, after the change. One tab.

| Step | What happens |
| --- | --- |
| 1 | `/m#slugA` reaches `verified`. Download would call `downloadCsv('slugA')`. |
| 2 | Navigation to `/m#slugB` fires `hashchange`. Phase leaves `verified` before the new `start` returns. Epoch bumps. |
| 3 | A late `start('slugA')` response does not set the heading, the code, or the phase. |
| 4 | OTP, verify, and download for the rest of this visit send `slugB`. |

Lost update, two starts in flight on one cookie. Each request snapshots the same map, regenerates, and upserts only the slug it loaded. The last `Set-Cookie` wins. The grant that lost the race is absent. The next call for that slug is 401 until that tab starts again. The winner's snapshot does not contain a `verifiedAt` the loser wrote for a different slug, because the loser has not been saved onto the winner's session. The failure is a missing entry, not the other list's CSV.

A marketing session that then claims a visit link regenerates (`guest.ts:134`) and `writeGuestSession` clears the map (D17). Visit routes see a workflow principal. Marketing CSV for the old slugs is 401.

## Attack surface

| Item | Control | Proof |
| --- | --- | --- |
| Tab 2 overwrites tab 1's grant (Bug A) | Map keyed by slug. Start copies the sanitized map across regenerate. | QVR-110-AC1, AC2 |
| Same-tab hash keeps the old verified page (Bug B) | Reset plus epoch. Server still requires the slug. | QVR-110-AC7 |
| Missing slug, or a slug never started, downloads or emails a code | 401 before load and before mail. A real grant that was not started is still 401. | QVR-110-AC3 |
| Other browser uses the first browser's verify | Verification stays on the entry in that cookie. | QVR-110-AC4 |
| Code for grant A verifies grant B, or burns A's attempt | `verifyMarketingEmailOtp` filters on `grantId` (`marketingGuestOtp.ts:53`). The route passes the named entry's id. | QVR-110-AC10 |
| Visit cookie downloads a CSV, or a marketing cookie opens a packet | Purpose check (`guestPrincipal.ts:9-11`). Marketing write clears visit fields. CSV requires a marketing entry. | QVR-110-AC5, AC11 |
| Old single-slot cookie still authorizes the last grant | No fallback (D2). | QVR-110-AC12 |
| `__proto__` or another inherited key becomes an entry | Denylist plus own-property read (D4). | QVR-110-AC13 |
| Garbage `verifiedAt` counts as verified | Non-finite timestamps are unverified. | QVR-110-AC13 |
| Map grows without bound | Cap 16. Unit proof, not 17 starts in one minute: the claim limiter is 10 per minute per IP (`guestRateLimit.ts:21-22`) and would fail the test for a different reason. | QVR-110-AC14 |
| Two orgs on one cookie share an org id | `ownerOrgId` and the CSV grant id come from the named entry. Top-level `ownerOrgId` is cleared on marketing write (D17). | QVR-110-AC1 |
| Grant slug in the CSV query | The card requires the query. The slug is the invite fragment, not the email code. `buildAuditLogRowFromHttpRequest` stores the path without the query (`AuditLogWriter.ts:109-110`). The code stays in the POST body. CSV bytes stay out of `details`. | QVR-110-AC1 audit assertions. Blackhat review. |
| Concurrent start drops a grant | D3, as the card wrote it. Dropped slug fails closed. This plan does not skip regenerate on the second start. | Trace above. Blackhat review. |
| New flag left off, single slot still live | No new flag (D9). Existing `marketing.support_lists` checks stay, including the route cases in `handoffAndScan.test.ts:785-821` and the service cases at `:678-691`. | Those tests stay green. |
| PHI in the problem body or the audit | 401 title is `Guest session required`. Audits exclude patient given names, raw emails, and list names. | QVR-110-AC1, AC3 |
| Staff `X-Org-Context` or `/api` mount | Guest router only (`app.ts:466`). Handlers do not read the header. | `marketingGuards.test.ts:23-34` stays green. |

`canAccessPhi` is a staff-principal rule. These routes have no staff principal. The guest gate is the marketing session entry plus `assertMarketingGrantRetrievable` on the grant's org. This card does not add a staff route and does not copy impersonation's PHI elevation.

## Acceptance criteria

Each row is the requirement. The change that makes it red is the old single-slot session, the mount-only hash effect, or a client call that omits the slug.

| Id | Entry | Outcome | Red if |
| --- | --- | --- | --- |
| QVR-110-AC1 | `createGuestRouter` via `guestApp` in `handoffAndScan.test.ts` | One `supertest.agent`. Start and verify slug A (`List A`, patient given name Ada, org 7) and slug B (`List B`, patient given name Grace, org 8). `GET /guest/marketing/csv?grantSlug=slugA` is 200, `Content-Type` contains `text/csv`, disposition matches `filename="list-a_YYYY-MM-DD.csv"`, body contains `Ada` and not `Grace`. Slug B matches `filename="list-b_YYYY-MM-DD.csv"`, contains `Grace`, and not `Ada`. Download audits are `marketing_support_list.download` with `effectiveOrgId` 7 then 8, `details.grantSlug` the slug that was fetched, `actorGrantId` null. Audit JSON has no `Ada`, `Grace`, `List A`, `List B`, `a@example.com`, or `b@example.com`. | CSV follows the last `writeMarketingGuestSession`, or both downloads share one `ownerOrgId`. |
| QVR-110-AC2 | Same router | Start A, start B, do not verify B yet. `POST /guest/marketing/verify/email/start` `{ grantSlug: slugA }` causes `sendMarketingListOtp` to be called with list name `List A` and recipient `a@example.com`. Then verify B. `GET ...csv?grantSlug=slugA` is 401. `GET ...csv?grantSlug=slugB` is 200 and contains `Grace`. | Email start uses the last started grant, or A's download succeeds because B is verified. |
| QVR-110-AC3 | Same router | For email-start, verify, and CSV: omitted slug, `''`, `'   '`, a number, an array, `'not-a-slug'`, `'__proto__'`, a well-formed unknown slug, and slug B when only slug A was started. Each response is 401, `type` `/problems/auth-required`, `title` `Guest session required`. `sendMarketingListOtp` is not called. Bodies do not contain `List A`. | Any of those is 400, 200, or sends mail. A database load before the session check turns the unknown slug into the invalid-link 400. |
| QVR-110-AC4 | Existing test `handoffAndScan.test.ts:720-765` | Browser B still has to verify. Browser A's `GET ...csv?grantSlug=slugA` stays 401 after B verifies and downloads. Update B's OTP, verify, and CSV calls to pass the slug or this test fails closed for a different reason and stops proving isolation. | The CSV route ignores the query and uses the latest verify on any cookie. |
| QVR-110-AC5 | `marketingGuestSession.test.ts` through the helpers and `createGuestPrincipalMiddleware` | Two slugs on one session object keep independent `verifiedAt`. `writeGuestSession` and `clearGuestSession` make both lookups null and clear the purpose. A session with the marketing purpose, the map, and visit fields still gets 401 from the visit middleware and does not call `next`. | One `verifiedAt` on the session, or the middleware only rejects the old `marketingGrantId` field. |
| QVR-110-AC6 | `createMarketingGuestApi` in `marketingListNameDownload.test.ts` | `startEmailOtp(slug)` posts `{ grantSlug: slug }` to `/guest/marketing/verify/email/start`. `verify({ grantSlug, attemptId, code })` posts those three fields. `downloadCsv(slug)` GETs `/guest/marketing/csv?grantSlug=` plus the encoded slug. Filename assertions stay on literals already in that file (`:6-8`). | The client methods take no slug, so the new page cannot name a list. |
| QVR-110-AC7 | `MarketingDownloadPage` (`App.tsx:388` renders it) | From `#slugA` in `verified`, set the hash to `#slugB` and dispatch `hashchange`. The download button is gone before `start('slugB')` resolves. The heading becomes List B. A late `start('slugA')` result does not return the heading to List A. Later email, verify, and download calls receive `slugB`. Unmount, then a further `hashchange`, does not call `start`. An empty hash shows the existing empty copy and `APEX_DOCUMENT_TITLE`. | The effect dependency array is still `[]`, or a stale `then` applies. |
| QVR-110-AC8 | Existing suites | `marketingGuards.test.ts`, `pnpm --filter @quiver/api test`, `pnpm --filter @quiver/api-client test`, and `pnpm --filter @quiver/apex test`, plus lint and typecheck for those three packages, pass. The Archimedes calculator smoke test is QVR-99. If it fails, re-run it and cite QVR-99. Do not edit it. | A registration line the guard test matches was moved or reworded. |
| QVR-110-AC10 | Same router as AC1 | Start A and B. Email-start A. `POST /guest/marketing/verify` with slug B and A's `attemptId` and code is not 200. Slug B's CSV is 401. The same code then verifies slug A, and A's CSV contains `Ada`. | Verify looks up the attempt by id only and marks the wrong entry, or the failed cross check consumes A's row. |
| QVR-110-AC11 | Existing test `handoffAndScan.test.ts:844-849` | After `POST /test/visit-session`, `GET /guest/marketing/csv?grantSlug=grantslugaaaaaaaaaaaaaa` is 401. The query is required so the 401 is the visit session, not a missing slug. | The CSV route no longer cares that `guestPurpose` is `workflow`. |
| QVR-110-AC12 | Test app only, same file as AC1 | A test-only route on `guestApp` writes the old shape (`guestPurpose`, `marketingGrantId`, `marketingGrantSlug`, top-level `ownerOrgId`, top-level `verifiedAt`) and not the map. CSV with that slug is 401. The route is not added to `createGuestRouter`. | `marketingGuestFromSession` still returns the single slot. |
| QVR-110-AC13 | `marketingGuestSession.test.ts` | Writing `__proto__` or `constructor` does not create a readable entry. An entry whose `verifiedAt` is `'not-a-date'` reads back unverified. A 17th upsert drops the oldest slug and keeps the one just written. Re-upserting an older slug and then adding another drops the new oldest, not the refreshed slug. Slugs in this test are 24-character literals. The assertion uses the literal `16`, not an imported constant. | The map is a normal object assignment, or one shared `verifiedAt` string. |
| QVR-110-AC14 | Same unit file as AC13 | Covered by the cap assertions in AC13. Listed so the cap has an id. | The 17th entry is kept. |

AC9 is not used. AC8 is the existing-suite bar from the card.

Fixture ids are the ones already in `handoffAndScan.test.ts` (`grant` at `:446-461`, `LIST_SLUG` at `:259`, patient Ada at `:301`) plus a second org, list, patient, member, and grant. `slugField` allows 1–24 alphanumeric characters (`packages/types/src/schemas/_fields.ts:18-26`). The slugs already in that test file are shorter than 24 and stay valid. Do not rewrite them. New public slugs for list B, each 24 alphanumeric characters: `grantslugbbbbbbbbbbbbbbb`, `listslugbbbbbbbbbbbbbbbb`, `patientslugbbbbbbbbbbbbb`, `memberslugdddddddddddddd`. Org id 8, list id 2, patient id 2, grant id 10, email `b@example.com`, given name `Grace`. Both orgs have an enabled `marketing.support_lists` row. These are synthetic records. This card does not use clinical reference data, norms, or calibration values.

`marketingGuestFromSession` gains a slug argument. Update the call at `marketingGuestSession.test.ts:19-20` so the file typechecks. That existing two-cookie test stays: it still shows that verifying session B does not verify session A.

## Tests in, tests out

| Test in, on this master | What it does now | Test out |
| --- | --- | --- |
| `marketingGuestSession.test.ts:12-23` | Two session objects, one slug, no slug argument. | Pass a slug. Add AC5, AC13, and AC14 on one session object. |
| `marketingGuestSession.test.ts:25-58` | Visit middleware 401 when purpose is marketing and `marketingGrantId` is set. | Keep the 401. Put the grant on `marketingGrants` so the test fails if the middleware starts reading the removed field instead of the purpose. |
| `handoffAndScan.test.ts:720-765` | Second browser 401. OTP, verify, and CSV send no slug. | Pass the slug. This is AC4. |
| `handoffAndScan.test.ts:767-783` | Start does not send mail. | Unchanged. |
| `handoffAndScan.test.ts:785-821` | Every failed start shares one 400 body. | Unchanged (D15). |
| `handoffAndScan.test.ts:824-842` | Production OTP failure is 503 and has no `devCode`. The POST has no body. | Send `{ grantSlug }` after start, or the new 401 hides the 503. |
| `handoffAndScan.test.ts:844-849` | Visit session CSV with no query is 401. | AC11. Add the query. |
| New cases in that describe | — | AC1, AC2, AC3, AC10, AC12. |
| `marketingListNameDownload.test.ts:15-76` | `downloadCsv()` with no argument. Start body without `listName`. | AC6. Pass a literal slug into `downloadCsv`, `startEmailOtp`, and `verify`, and assert the URL and the JSON bodies. |
| `MarketingDownloadPage.test.tsx` | Hash is set before render. No `hashchange` test. | Existing heading, empty, and error tests stay. Add AC7. |
| `marketingGuards.test.ts:23-38` | Source assertions on `guest.ts` and `guestPrincipal.ts`. | Unchanged expectations (D12). |

HTTP tests keep using `createGuestRouter` and the in-file `guestApp` (`handoffAndScan.test.ts:694-717`). Do not mock `marketingGuestFromSession` or `writeMarketingGuestSession`. Mock `workflowEmailService`, which is the mail boundary the file already spies on.

The new supertest file is the existing one. The fake database is local to that file. A second harness would not be a second entry point.

## Docs

Behavior changes for a recipient who opens two invite links, so the operator-facing pages change.

- `docs/marketing-support-lists-architecture.md`, Guest CSV retrieve (`:38-40`). Say that one guest session holds up to 16 marketing grants, one entry per grant slug. Verify, the code email, and the CSV name the slug. Another invite in the same browser does not replace the rest. Opening a link again clears verification for that slug until the code succeeds. A cookie from before this shape has to open the link again. A second browser still enters the code. Visit routes still reject the purpose.
- `docs/marketing-support-lists-operations.md`, the CSV invite paragraph (`:22`). One sentence: two invite links in the same browser download the list named in that link, and each link is verified on its own.
- `docs/guest-workflow-platform.md`, the Marketing CSV bullet (`:46`). Same session rule, in shorter form. Visit rejection and `actor_grant_id` stay.

Do not link `AGENTS.md`, `planning/`, or `.cursor/` from those pages. Run `pnpm updocs` in the implementation pull request. ADR-0013 stays as written: verification is on the cookie, a second browser enters the code again, and the email code is not a path or query parameter. This plan does not change that decision.

## Done bar

| Bar | Implementation |
| --- | --- |
| Opaque slug | The client sends `grantSlug`. Grant ids stay on the session entry. New request schemas live in `@quiver/types` (D7). |
| Route and guard | Guest router, not a new guard and not `requireOrgType`. CSV remains PHI released only for the verified entry of that slug. |
| api-client | `MarketingGuestApi` methods gain the slug. `MarketingDownloadPage` is the caller. |
| UI | Loading, empty, and error stay. Hash change resets them. |
| Docs | D11, then `pnpm updocs`. |
| PHI audit | Verify and download already audit. Assertions in AC1. No patient values in `details`. |
| Denial test | AC3, AC4, AC10, AC11, AC12. |

## Deploy

No migration. Session rows are the TypeORM store from `createTypeOrmSessionStore` (`apps/api/src/session/typeOrmSessionStore.ts:10`), wired for the guest cookie at `app.ts:265-278`. The cookie value is the session id. The map lives in that row. Old rows without `marketingGrants` fail closed until the recipient loads `/m#<slug>`, which runs start and writes one entry.

Order: API and Apex together.

- API first, old Apex still open: email-start, verify, and CSV return 401 until the person reloads the page onto the new Apex. Start still works. No grant row is rewritten.
- Apex first, old API: the new client sends `grantSlug`, and the old API ignores it. Bug A and Bug B remain until the API is updated. No grant row is rewritten.
- Stop halfway: guests retry by opening the invite link. Nothing is dropped from the database. No backfill, so Mark's go for a data backfill does not apply.

`marketing.support_lists` stays off until someone enables it. This card does not enable it.

## Coverage

R10.3: this repo has no coverage gate that this card should change. Do not add one.

The implementation pull request runs API coverage on the new and changed files and puts the line and branch numbers in the pull request body:

`pnpm --filter @quiver/api exec vitest run --coverage src/services/guest/__tests__/marketingGuestSession.test.ts src/services/marketing/__tests__/handoffAndScan.test.ts src/routes/__tests__/marketingGuards.test.ts`

`apps/api/src/routes/marketingGuestHandlers.ts` and the changed lines of `guestSession.ts` need 90% lines and branches. Under 90% is not ready for review. Apex and `@quiver/api-client` do not have a coverage dependency. Do not add one in this card. AC6 and AC7 are the proof for those packages.

Coverage is not the proof that the bug is fixed. Reverting the map lookup, or leaving the hash effect on `[]`, turns AC1 and AC7 red.

## Out of scope

- `issueDownload`, the CSV builder, webhook delivery, and staff marketing screens.
- Visit claim, visit OTP, and `createGuestApi`.
- Rate-limit numbers.
- A new feature flag or a session-store replacement.
- Rewriting ADR-0013.
- Clinical reference tables. Not used here.
- QVR-99, the Archimedes calculator smoke test.
- Editing this plan from the implementation pull request.
