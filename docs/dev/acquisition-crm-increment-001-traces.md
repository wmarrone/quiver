# FEAT-36 increment 001 — seam traces

Requirement checks, not a restatement of helpers. Recorded on this branch.

## Types (`pnpm --filter @quiver/types test`)

335 passed. Includes:

- Seven locked columns; Purgatory and DD-1…DD-4 are not stage values.
- LOI signed / NDA are not stages.
- Empty ROFR children never equal None. Unknown + zero children cannot leave ROFR wait. None after LOI goes to Due Diligence.
- Present leaves ROFR wait only when every child is Waived. Relapsed stays blocking.
- Exercised ROFR cannot coexist with Active + Due Diligence or Close.
- Run-now DD may go in-progress in ROFR wait; queued may not until Due Diligence.
- Seller chrome never contains forbidden terms. “Closing” is not the internal `close` key.
- `acquisition.crm` defaults off for every role and org type, is not a PHI feature, and is omitted from family overlays / the platform-admin all-features helper.

## Web (`pnpm --filter @quiver/web test`)

452 passed. Includes:

- `/acquisitions` and `/acquisitions/:slug` are guarded by `acquisition.crm`.
- Nav hides Acquisitions unless the grant is on.
- `notFoundWhenDenied` renders “Not found”, not “Access denied”.

## API unit

- CORS: Apex origin allowed on `/acq` only; staff `/api/acquisition-deals` is SPA-only (`corsOrigin.test.ts`).
- Operator-docs manifest includes the architecture and operations pages and stays in sync (`manifest.test.ts`).
- `pnpm --filter @quiver/api typecheck` passes after building `@quiver/types`.

## HTTP seam file (gated)

`apps/api/src/__tests__/acquisition/acquisitionDeal.api.integration.test.ts` walks the Done-when list against a live MySQL (`QUIVER_INTEGRATION_DB=1`):

- two creates on Market Participant
- None path vs Unknown empty list
- Present path with two children
- On Hold / Passed-Dead + Revisit
- Exercised ROFR → Passed-Dead; Active refused in Due Diligence
- Relapsed stays blocking until Notice due
- DD posture lock
- zero-Apex Close
- seller PATCH 403 + revoke 404
- flag-off 403

This environment has no MySQL. The same file is included in `apps/api` `test:integration` so the CI integration job (MySQL 8.4, `QUIVER_INTEGRATION_DB=1`) runs the Done-when list. They skip when the flag is unset.

## Attack surface named against what was built

- Staff `/api/acquisition-deals` — `requireFeature(acquisition.crm)`. Ungranted → 403. Not CORS-open to Apex.
- Seller `/acq` — cookie `quiver.acq.sid`, token hash SHA-256, revoke sets `revoked_at`.
- Seller PATCH allow-list — name/contact only; forbidden keys 403 before parse.
- No file upload. No PHI fields. No guest grant reuse. No `org_id` on the deal.
