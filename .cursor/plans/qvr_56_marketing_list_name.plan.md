---
name: QVR-56 Marketing list name
overview: Plan only. No application code until this plan is approved. Show MarketingSupportList.name on list emails, the Apex guest page, and CSV downloads.
todos:
  - id: helpers
    content: Add marketingListName helpers, marketingListNameField, and contentDisposition, with unit tests.
    status: pending
  - id: api
    content: Validate names, pass listName through invite and marketing OTP mail, return it from guest start, and set CSV Content-Disposition.
    status: pending
  - id: apex-web
    content: Show the optional list name on Apex /m and the editor helper line; point download fallbacks at listFilename.
    status: pending
  - id: docs-tests
    content: Update marketing docs, run pnpm updocs, and land the acceptance tests below.
    status: pending
isProject: false
---

# QVR-56 — Marketing list name on emails, Apex, and downloads

**Status:** Plan only. No application code until this plan is approved. Mark Gidman merges. This pull request stays draft. Do not push to `master`.

**Baseline:** `master` @ `1d4adffa` (2026-10-14, `Merge pull request #14`). The locked spec is the source of truth. Two review nits are settled below and override the spec sentence they narrow.

**Settled nits:**

1. Add `marketingListNameField`. Do not change shared `nameField`.
2. The 120 cap counts Unicode code points with `.refine`. Do not use Zod `.max` (UTF-16 code units).
3. General `contentDisposition()` strips `"`, `\`, and control characters, not only `"`, CR, and LF. Marketing CSV headers still go through `marketingCsvDisposition`, which fails closed.

## Rules this implementation uses

- **R3.4.** Name normalization, filename slugging, and header building are pure functions. Services take the list name as a string. They do not read `Request`.
- **R4.5, R4.6, R4.10.** One Zod field in `packages/types`. Create and patch keep `parseBody` at the controller. Rebuild `@quiver/types` before API tests.
- **R4.8.** Delete `contentDispositionHeader` in `documentController.ts` once `contentDisposition` replaces it. Delete the hand-built CSV `Content-Disposition` lines.
- **R4.9, R5.4.** The guest start response schema lives in `@quiver/types`. `createMarketingGuestApi.start` parses it. `listName` is optional so an older API response still parses.
- **R10.1, R10.2, R10.5, R10.7.** Tests assert the acceptance behavior, including rejections. Clocks are injected. Fixtures use invented names only.
- **R9.3, R10.3.** There is no coverage gate on this master. The 90% floor below applies to the new modules, not to a repo-wide threshold.

No new ADR, migration, feature key, or infrastructure. Guest stays on `quiver.guest.sid` and `/guest`. Staff CSV stays on `requireFeature(..., 'marketing.support_lists')` and `requirePhiAccess()`.

## 1. What master does today

A person can hold more than one list. None of the list-specific surfaces show `MarketingSupportList.name`.

| Surface | Where | Today |
| --- | --- | --- |
| Invite mail | `WorkflowEmailService.sendMarketingCsvInvite` | Subject `Your support list download`. Body starts `A marketing support list is ready for you to download.` Params are `{ to, linkUrl }`. SES `SendEmail` Simple, `Subject` and `Text` charset UTF-8. |
| Invite call | `createMarketingHandoff` → `issueDownload` | `list` is in scope. `MarketingInviteMailer.sendInvite({ to, linkUrl })` does not receive the name. Link stays `${apexBase}/m#${grantSlug}`. |
| Marketing OTP | `sendMarketingEmailOtp` in `marketingGuestOtp.ts` | Calls `workflowEmailService.sendVerificationOtp({ to, recipientName: 'there', code })`. That is the Care/visit template: subject `Your verification code`. |
| Guest start | `POST /guest/marketing/start` in `createGuestRouter` | After `loadMarketingGrantForSlug`, JSON is `{ grantSlug }`. Failures use `sendGuestLinkInvalid`. `withMinDuration` and `guestClaimRateLimitByIp` are on the route. |
| Guest CSV | `downloadGrantCsv` then `GET /guest/marketing/csv` | Filename `` `${list.slug}.download.csv` `` (the local is named `paused`). Header is a hand-built `attachment; filename="..."`. |
| Staff CSV | `buildMembershipCsv` then `downloadCsv` | Filename `` `${list.slug}.membership.csv` ``. Same hand-built header. |
| Apex `/m` | `MarketingDownloadPage` in `apps/apex/src/App.tsx` | Heading `Download support list` on the code step and the download step. `start()`'s body is ignored. Error phase is an alert with no heading. Empty hash says `Support list`. `index.html` title is `Arrow Apex`. The page does not set `document.title`. |
| Editor | `MarketingListEditor` basics tab | Name is a plain input. Save sends `name.trim() \|\| 'Untitled list'`. No helper line. |
| Documents | `contentDispositionHeader` in `documentController.ts` | Strips `"`, CR, and LF only. One call site, the file download. |

`loadMarketingGrantForSlug` returns the grant only. `assertMarketingGrantRetrievable` loads the list to reject a missing, deactivated, or paused list, then drops the row. Deactivated (`deactivatedAt`) and paused (`status === 'paused'`) both throw `MarketingHandoffError`, and the guest route turns every such error into the same invalid-link problem. There is no separate deleted flag.

Column `marketing_support_list.name` is already `varchar(120)`. MySQL counts characters, so 120 code points fit. No migration.

## 2. Helper APIs

One module, imported by the API, Apex, and web. No per-app copy.

`packages/types/src/marketingListName.ts`, exported from `packages/types/src/index.ts`.

Disallowed characters, shared by the schema and the display stripper:

- C0/C1, including CR, LF, tab, DEL, and U+0085: U+0000–U+001F and U+007F–U+009F
- U+2028 and U+2029
- bidi U+202A–U+202E and U+2066–U+2069
- zero-width U+200B–U+200D and U+FEFF

| Function | Behavior |
| --- | --- |
| `marketingListDisplayName(name)` | Strip the set above, collapse whitespace, trim. Empty result returns `your support list`. |
| `truncateForDisplay(text, max = 80)` | Graphemes via `Intl.Segmenter`. When it cuts, keep `max - 1` graphemes and append `…`. Do not cut a surrogate pair, emoji, or combining sequence. |
| `truncateToCodePoints(text, max)` | Walk graphemes. Keep the longest prefix whose code-point length is at most `max`. No ellipsis. `duplicate` uses this at 120. It is not `truncateForDisplay`. |
| `listFilename(name, now)` | Display-name the input, NFKD, drop non-ASCII, lowercase, turn each run outside `[a-z0-9]` into `-`, trim `-`, cap at 60, trim `-` again. Empty slug is `support-list`. Date is the civil date of `now` in `America/Chicago`. Result is `<slug>_<YYYY-MM-DD>.csv`. |
| `marketingListCopyName(storedName)` | `Copy of <stored name>`, NFC, strip the disallowed set, trim, then `truncateToCodePoints(..., 120)`. The `Copy of ` prefix keeps the result non-empty even when the stored name is only disallowed characters. |

English copy lives in this file:

- Invite subject: `Support list download: <truncateForDisplay(display name)>`
- Invite first line: `The marketing support list "<display name>" is ready for you to download.` The quoted name is the full display name, not the 80-grapheme cut.
- OTP subject: `Your verification code for <truncateForDisplay(display name)>`
- OTP naming line: `This code unlocks the marketing support list "<display name>".` The code and the 15-minute line stay under that line. The spec requires one naming line and does not give its sentence; this is that sentence. Dropping the code would make the email useless.
- Heading prefix: `Download support list`
- Editor hint: `Invited recipients see this name in emails, on the download page and in the file name.`

`packages/types/src/schemas/marketingSupportLists.ts`

`marketingListNameField`:

1. Trim and NFC-normalize. Do not collapse internal spaces on save. Collapse stays in `marketingListDisplayName`.
2. `.refine` on `[...value].length`: 1–120 code points. Not `.max`, and not `String.length`.
3. `.refine` rejects the disallowed set.
4. Messages, identical on the editor and the API: empty `name is required`, too long `name is too long`, disallowed `name contains characters that are not allowed`.

`createMarketingSupportListRequestSchema.name` and `patchMarketingSupportListRequestSchema.name` use this field. Patch stays optional. Do not edit `packages/types/src/schemas/_fields.ts`.

`apps/api/src/http/contentDisposition.ts`

- `contentDisposition(disposition: 'attachment' \| 'inline', filename: string): string`
  - Strip `"`, `\`, C0/C1 (U+0000–U+001F and U+007F–U+009F), U+2028, and U+2029.
  - Return `` `${disposition}; filename="${safe}"` ``.
  - Do not add `filename*`. Do not strip bidi or zero-width from document names. Do not invent a fallback name when the document name becomes empty.
- `marketingCsvDisposition(filename: string, now: Date): string`
  - Accept only `^[a-z0-9-]{1,60}_\d{4}-\d{2}-\d{2}\.csv$`.
  - Otherwise use `listFilename('', now)`, which is `support-list_<Chicago date>.csv`.
  - Pass that name through `contentDisposition('attachment', ...)`.

Example: `Hearing Aid Upgrades (2025+)` at a `now` whose Chicago date is 2026-10-14 becomes `hearing-aid-upgrades-2025_2026-10-14.csv`.

## 3. Touchpoints

Code order when implementation starts: helpers and their tests, then the API, then Apex, then the editor hint. One pull request.

### 3.1 Save path

| Step | File | Function |
| --- | --- | --- |
| Create body | `marketingSupportListController.ts` | `create` already `parseBody`s `createMarketingSupportListRequestSchema` |
| Update body | same | `update` already `parseBody`s the patch schema |
| Persist create | `marketingSupportListService.ts` | `create` stores `body.name` after that parse |
| Persist update | same | `update` assigns `body.name` when present |
| Copy | same | `duplicate` replaces `` `Copy of ${list.name}`.slice(0, 120) `` with `marketingListCopyName(list.name)`, then `marketingListNameField.parse` before insert |

`duplicate` is `POST /api/marketing/support-lists/:slug/duplicate` with no name in the body. There is no duplicate request schema. The copy helper plus one `parse` is the gate. Create and update stay on `parseBody` (R4.6). The service does not grow a second hand-rolled checker.

`marketingListCopyName` strips disallowed characters because rows saved before this change can still contain them, and the copy must parse. A current valid name stays valid: the prefix and a grapheme-safe cut cannot introduce a denied character.

### 3.2 Guest CSV invite email

| Step | File | Function |
| --- | --- | --- |
| Send | `WorkflowEmailService.ts` | `sendMarketingCsvInvite({ to, linkUrl, listName })` |
| Port | `marketingHandoff.ts` | `MarketingInviteMailer.sendInvite` gains `listName` |
| Call | same | `issueDownload` passes `list.name` into `mailer.sendInvite` |
| Default mailer | same | `defaultInviteMailer` forwards `listName` |

Subject and first body line come from section 2. The link paragraph, the "code is not in this message" line, and the 14-day line stay. Still SES Simple `Subject` and `Text`, charset UTF-8. No raw MIME. The catch that revokes a failed grant does not log the name, the subject, or the link.

### 3.3 Guest OTP email

| Step | File | Function |
| --- | --- | --- |
| New mail method | `WorkflowEmailService.ts` | `sendMarketingListOtp({ to, code, listName })` |
| Wrapper | `marketingGuestOtp.ts` | `sendMarketingEmailOtp(to, code, listName)` calls that method |
| Route | `guest.ts` | `POST /guest/marketing/verify/email/start` passes the name after `loadMarketingGrantForSlug` succeeds |

`sendVerificationOtp` is not called for marketing and its subject and body stay byte-for-byte. The marketing body is the naming line, then `Your verification code is: <code>`, then `This code expires in 15 minutes.`

### 3.4 `POST /guest/marketing/start`

| Step | File | Function |
| --- | --- | --- |
| Load | `marketingGuestOtp.ts` | `loadMarketingGrantForSlug` returns `{ grant, listName }` from the list row `assertMarketingGrantRetrievable` already accepted |
| Route | `guest.ts` | success JSON `{ grantSlug, listName }` |
| Schema | `schemas/marketingSupportLists.ts` | `marketingGuestStartResponseSchema`: `grantSlug` required, `listName` optional string |
| Client | `packages/api-client/src/guest.ts` | `createMarketingGuestApi.start` parses that schema |

`listName` on the wire is the stored column value, not a pre-truncated string. Each surface runs `marketingListDisplayName` before showing it. A check failure still calls `sendGuestLinkInvalid` and does not read the name out to the client. If the list row is gone on the success read, the route uses the same invalid response and does not send a fallback name.

`withMinDuration` and `guestClaimRateLimitByIp` stay. Do not add a faster failure path. The existing floor is a minimum wait, not a constant-time compare; tests compare JSON bodies, not durations.

Paused, deactivated (`deactivatedAt`, which is what master uses for delete), expired, revoked, unknown slug, empty slug, and feature-off already share that problem body. They keep sharing it, with no `listName` field.

### 3.5 Guest CSV download

| Step | File | Function |
| --- | --- | --- |
| Build | `marketingHandoff.ts` | `downloadGrantCsv` returns `listFilename(list.name, now)` |
| Header | `guest.ts` | `GET /guest/marketing/csv` sets `marketingCsvDisposition(file.filename, now)` |

`now` is the `Date` the transaction already uses for `activated_at`, passed into `listFilename`. Optional `now: Date = new Date()` on `downloadGrantCsv` lets tests inject a clock (R10.7). `buildCsv` is unchanged. A paused, deactivated, or deleted list still throws and the route still sends the invalid-link problem. No fallback filename in that case.

### 3.6 Staff CSV download

| Step | File | Function |
| --- | --- | --- |
| Build | `marketingSupportListService.ts` | `buildMembershipCsv` returns `listFilename(list.name, now)` with the same optional clock |
| Header | `marketingSupportListController.ts` | `downloadCsv` sets `marketingCsvDisposition` |
| Save | `packages/api-client/src/marketingSupportLists.ts` | `downloadMembershipCsv` fallback becomes `listFilename('', new Date())` |
| Browser | `editor.tsx` | `downloadCsv` already calls `triggerBlobDownload(file.blob, file.filename)` |

`fetchBinaryDownload` already prefers `Content-Disposition` over the fallback. The editor keeps using that returned name.

Guest client `createMarketingGuestApi.downloadCsv` fallback changes from `download.csv` to `listFilename('', new Date())`.

### 3.7 Apex `/m`

`MarketingDownloadPage` in `apps/apex/src/App.tsx`. Export it so the component test can render it without the visit routes.

- Keep `listName` from `start()`.
- Code step (`ready`) and download step (`verified`): heading `Download support list: <truncateForDisplay(display name)>`, as a React text node. `title` is the full display name.
- Missing or blank `listName`: heading `Download support list`, no name in `title`.
- Set `document.title` to the truncated display name on those two steps. On empty, error, and unmount, set it back to `Arrow Apex`.
- Error phase (failed start: invalid, expired, revoked, paused, and the same problem for deactivated) stays the alert only. No heading and no name.
- Empty hash stays `Support list` plus the existing instruction. No name.
- Do not use `dangerouslySetInnerHTML`. Do not put the name in the hash or the query. The hash remains the grant slug.

### 3.8 List editor

`apps/web/src/routes/marketing/lists/editor.tsx`, basics tab, the Name input inside `MarketingListEditor`.

- Helper line under the input, the exact sentence in section 2. No sentence about diagnoses or patient details.
- Before create or update, `marketingListNameField.safeParse`. Show the schema message on the field. Do not send the request when parse fails.
- Remove `name.trim() || 'Untitled list'`. An empty name must surface `name is required` instead of being saved as Untitled list.

### 3.9 Documents

`documentController.ts` file download calls `contentDisposition` and deletes `contentDispositionHeader`. Ordinary names such as `lease.pdf` keep `inline; filename="lease.pdf"`. Names that contain `\`, a C0/C1 control, or U+2028/U+2029 lose those characters. That is the settled nit, and it is wider than today's helper.

## 4. Deploy order

Ship web and Apex first, then the API. One pull request; the optional field is what makes the order safe.

- `marketingGuestStartResponseSchema` marks `listName` optional.
- The client parse accepts a body that only has `grantSlug`.
- Apex treats a missing `listName` as `Download support list` and does not put a name in the title.
- An API that starts sending `listName` before the new web/Apex is also safe: old clients ignore the extra JSON field, and old Apex keeps the generic heading because it never read the body.

Do not require `listName` in a later cleanup inside this change. The spec keeps it optional for one release.

## 5. Data handling

- The stored name is not PHI by the decision on this ticket. It still stays out of audit `details`, request logs, error logs, mailer failure logs, Apex URLs, query strings, and analytics.
- Do not add fields to `marketing_support_list.*` audit payloads. Invite details stay `{ grantSlug, maskedEmail }`. Download details stay `{ grantSlug, maskedEmail, rowCount }`.
- Do not put the name in the CSV body, a title row, webhook headers, or webhook payloads.
- Names are read live. An older invite can show a previous name. Do not snapshot the name onto the grant.
- Guest link stays `/m#<grantSlug>`.

## 6. Docs

Update both operator docs, then `pnpm updocs`. Both are in the operator-docs manifest.

- `docs/marketing-support-lists-architecture.md`, Guest CSV retrieve: the invite, the code email, and the Apex page show the list display name. The file name is `<slug>_<YYYY-MM-DD>.csv` from that name in America/Chicago, not `<list slug>.download.csv`.
- `docs/marketing-support-lists-operations.md`, the CSV invite paragraph: recipients see the list name in the email, on the download page, and in the file name. Anyone who scripted `<slug>.download.csv` or `<slug>.membership.csv` has to expect `<list-name>_<YYYY-MM-DD>.csv`.

Master has no changelog file. That filename sentence in the operations page, and the same sentence in the implementation PR body, is the release note.

## 7. Tests mapped to acceptance

Synthetic names only. No production list names and no PHI. The spec example `Hearing Aid Upgrades (2025+)` is a fixture, not a copied customer name.

| Acceptance | Test |
| --- | --- |
| Two invites to the same address have different subjects, each containing that list's name | New `WorkflowEmailService` test, SES `send` mocked. Two calls, two subjects. |
| Marketing OTP names the list. Care/visit OTP is unchanged | Same file. Marketing command uses `sendMarketingListOtp` and the naming line. A snapshot (or exact string expect) of `sendVerificationOtp` still has subject `Your verification code` and the current body. |
| Hostile invite/OTP name is a clean truncated subject, SES Simple charset UTF-8 | Same file. Input includes `<script>`, quotes, bidi, U+2028, CR/LF, and a 120-code-point name. Assert `Subject.Charset` and `Body.Text.Charset` are `UTF-8`, and the command is `SendEmail` Simple (no raw MIME). |
| Apex shows the name on the code step and the download step; long name truncated; `title` is the full display name; hostile name is text; missing `listName` is the generic heading; error states show no name | New Apex component test. See section 7.1. |
| `start` returns `listName` only for a valid grant. Expired, revoked, paused, deactivated, unknown, and empty slugs return identical bodies with no `listName` | Extend the guest app in `handoffAndScan.test.ts`. Compare status and problem JSON. Include feature-off, which already uses `sendGuestLinkInvalid`. |
| Guest and staff CSV use `<slug>_<YYYY-MM-DD>.csv`, the header matches the disposition regex, and the body is unchanged | Same harness, with an injected `now`. Update the expect that is `` `${LIST_SLUG}.download.csv` ``. Assert `buildCsv` bytes for the same rows. |
| Document downloads keep `filename="..."` for ordinary names; `\` and other controls are removed | `documentController.test.ts` still expects `inline; filename="lease.pdf"`. Unit cases on `contentDisposition`. |
| API and editor reject the same bad names. A 120-code-point name is accepted. 121 is rejected. NFC is applied. `duplicate` never stores an invalid name | Schema tests in `packages/types`. One service test that `duplicate` of a normal name and of a legacy name containing CR and a trailing emoji stores a value that `marketingListNameField.parse` accepts, and that the cut is not `String.slice(0, 120)`. Editor test shows the same message string for a rejected name. |
| Editor shows the recipient-visibility helper, and not a diagnosis warning | Web test renders the name field and expects the exact hint sentence. Assert the field text does not contain `diagnosis` or `patient details`. |
| No list name in audit details, the guest URL, or logs | Guest and staff tests assert audit `details` and the invite link. The link is still `/m#<slug>`. Mailer tests assert the name is only inside SES `Subject` and `Text`. |

Helper unit tests in `packages/types/src/__tests__/marketingListName.test.ts`:

- Display name strips the deny-list and falls back to `your support list`.
- Truncation at the 80-grapheme boundary for an emoji, a surrogate pair, and a combining sequence. A lone surrogate does not throw. A 120-code-point name is not cut by a UTF-16 slice.
- `listFilename`: punctuation and `../`; emoji; a name that is only non-Latin characters becomes `support-list`; a 60-character cap that would leave a trailing `-` trims it; `now` of `2026-10-15T04:30:00.000Z` (23:30 CDT, which is the next UTC day) produces the Chicago date `2026-10-14`.
- `marketingCsvDisposition`: regex pass, fail-closed fallback, and `contentDisposition` shape.

`marketingCsvDisposition` unit tests live in `apps/api/src/http/contentDisposition.test.ts` next to the helper.

Update existing spies in `handoffAndScan.test.ts` that mock `sendVerificationOtp` for the marketing code. Those calls move to `sendMarketingListOtp`. The test that forces a mail failure in production must reject the new method, or it no longer covers the 503 path. `MarketingInviteMailer` doubles gain `listName`.

### 7.1 Apex test runner

`apps/apex` has no test script, vitest config, or Testing Library. Add vitest, jsdom, and `@testing-library/react`, plus `"test": "vitest run"`, so `turbo run test` runs them. Mock `createMarketingGuestApi`. Do not assert against a live API.

### 7.2 Web download

Api-client test: a `Content-Disposition` filename is the one returned, and a missing header falls back to `support-list_<Chicago date>.csv`, not `${slug}.membership.csv` or `download.csv`. Freeze the clock in that test.

The editor test above also mocks `downloadMembershipCsv` to return a known filename and expects the anchor `download` attribute to be that name.

### 7.3 Coverage floor

Measure with `@vitest/coverage-v8`. Do not set a repo-wide or package-wide 90% threshold. That gate does not exist (R9.3, CRAFT-003), and turning it on would fail unrelated files.

Hard floor, 90% statements, branches, functions, and lines, `thresholds.perFile: true`, include only:

- `packages/types/src/marketingListName.ts`
- `apps/api/src/http/contentDisposition.ts`

Run that coverage check as part of the types and API test scripts by scoping `coverage.include` to those files, so the threshold cannot fail the rest of the suite.

The spec also says 90% of every changed file. On this master that would mean `guest.ts`, `documentController.ts`, `editor.tsx`, `App.tsx`, `marketingHandoff.ts`, `marketingSupportListService.ts`, and `WorkflowEmailService.ts`, none of which are covered to 90% and several of which are mostly unrelated routes. This plan does not take that gate. The acceptance tests cover every new branch instead. If approval requires the literal whole-file floor, say so before implementation; the alternative is extracting those call sites into new files solely to satisfy the percentage.

## 8. Where the spec does not match this master

1. **`nameField` is in 8 schema modules, not 9.** Importers: `vendors.ts`, `orgs.ts`, `externalCredential.ts`, `contacts.ts`, `marketingSupportLists.ts`, `locationTags.ts`, `operatingUnits.ts`, `locations.ts`. The decision is unchanged: do not edit `nameField`.
2. **There is no duplicate request schema.** The spec says create, update, and duplicate schemas use the new field. Duplicate has no body. Section 3.1 uses `marketingListCopyName` plus `marketingListNameField.parse` inside `duplicate()`.
3. **`normalizeText` does not NFC-normalize, and it collapses whitespace.** `nameField` then measures UTF-16 `.length`. The new field trims, NFC-normalizes, and counts code points. It does not collapse internal spaces. Display still collapses. A name saved as `North  Clinic` stays two spaces in the column and one space on screen.
4. **`loadMarketingGrantForSlug` does not return the list.** The list row is loaded and discarded inside `assertMarketingGrantRetrievable`. Section 3.4 returns the name from that successful read.
5. **Guest start has no response schema.** The client casts `{ grantSlug: string }` and does not parse. This change adds the schema and parses it, with `listName` optional.
6. **`sendMarketingEmailOtp` is the Care template.** Tests spy on `sendVerificationOtp` for the marketing code (`handoffAndScan.test.ts`). Those spies have to move, or the Care snapshot and the marketing 503 path both lie.
7. **Apex has no test runner and does not set `document.title`.** Section 7.1 adds the runner. The page will set the title on the named steps and restore `Arrow Apex` otherwise. The spec's "if Apex sets document.title" is this new assignment.
8. **Document header strip is wider than the spec sentence and wider than master.** Master strips `"`, CR, and LF. The spec sentence repeats that. The settled nit also strips `\`, the rest of C0/C1, and U+2028/U+2029. `lease.pdf` is unchanged.
9. **Empty editor names become `Untitled list`.** Removing that fallback is required so the editor can show `name is required`.
10. **OTP naming sentence is not in the spec.** Section 2 locks `This code unlocks the marketing support list "<display name>".` and keeps the code and the expiry.
11. **No changelog file.** The filename warning goes in the operations doc and the implementation PR body.
12. **90% of every changed file is not enforceable here.** Section 7.3 is the floor this plan will actually run.
13. **`deleted` is `deactivatedAt`.** The identical-response test uses a deactivated list for the spec's deleted case. Feature-off already shares the invalid body; the test includes it so a later branch cannot attach `listName` to that failure.
14. **Guest CSV local is named `paused` but it is the active list row.** The filename reads `list.name` from that row. No rename of the local is required.
15. **Staff download already saves the client filename.** The behavior change is the server filename and the api-client fallback, which the editor already passes through.

## 9. Non-goals

- CSV body, column headers, and webhook payloads stay as they are.
- List slugs and `/m#<grantSlug>` stay as they are.
- No name snapshot on the grant.
- No HTML mail and no i18n.
- No staff screen changes beyond the helper line and name validation on the editor.
- No `filename*` parameter.
- No repo-wide coverage gate.
