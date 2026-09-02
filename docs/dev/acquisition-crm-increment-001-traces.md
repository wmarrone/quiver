# FEAT-36 increment 001 — seam traces

Recorded against the integration suite (`QUIVER_INTEGRATION_DB=1`) and the types/web unit suites. These are requirement checks, not a restatement of helpers.

## Staff board and create

- Two creates land in Market Participant / Active with disposition Unknown, `apexInvited=false`, no `orgId` / `ownerPracticeSlug`.
- Board columns are the seven locked stages. The word “purgatory” does not appear.
- Seeded DD steps: Confirm identity / contacts (run now) and Engage legal / accounting (queue).

## None path vs Unknown empty list

- Leave Qualified without LOI signed → 422 `loi_not_signed`.
- LOI signed + disposition Unknown + zero children → advance goes to ROFR wait (empty list is not None).
- Explicit `rofrDisposition: none` (“No ROFRs on this deal”) → next stage is Due Diligence, never ROFR wait → Close. Same slug the whole way.
- Adding a child then PATCHing disposition None → 422.

## Present path

- First child sets disposition Present.
- Two children: stays in ROFR wait until both Waived, then Due Diligence → Close. Same slug.

## Status vs column

- On Hold on Screened keeps the column Screened.
- Passed-Dead + reason + Revisit stays on the same stage.

## Exercised / Relapsed / DD posture

- Exercising a child sets Passed-Dead, reason `ROFR exercised`.
- Advance to Due Diligence while any child is Exercised → 422.
- After waive → Due Diligence, exercising then setting Active → 422.
- Relapsed cannot jump to Waived; Notice due (with a notice date) is the only reset. Child stays blocking.
- Run-now DD may go in-progress in ROFR wait. Queued cannot go in-progress until Due Diligence.

## Zero Apex and seller

- Never-invited deal reaches Close with `apexInvited=false`.
- Invite URL is `/s/{inviteSlug}?t=…` and does not contain internal stage names.
- Seller JSON has chrome (five facts), no `stage` / `notes`. Forbidden PATCH keys (`stage`, `status`, `rofrDisposition`, `notes`, `loiSigned`) → 403.
- Name/contact submit updates the deal and does not change stage.
- Revoke → GET `/acq/deal` and re-claim of the old token → 404.

## Flag off

- Staff routes without the grant → 403.
- Quiver SPA: nav hidden; `/acquisitions` renders “Not found”.

## Types (no DB)

- Empty children never equal None.
- Seller chrome never contains forbidden terms. “Closing” is not the internal `close` key.
- `acquisition.crm` defaults off for every role/org type, is not PHI, and is omitted from family overlays / platform-admin all-features.

## Command output

Filled after the test run on this branch.
