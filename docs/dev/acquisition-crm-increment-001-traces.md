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
- `requireFeature` with `{ notFoundWhenDenied: true }` on `acquisition.crm` is 404 `/problems/not-found`, not 403 (`featureGuards.test.ts`).
- `pnpm --filter @quiver/api typecheck` passes after building `@quiver/types`.

## HTTP Done-when suite — CI truth

File: `apps/api/src/__tests__/acquisition/acquisitionDeal.api.integration.test.ts`. Gated on `process.env['QUIVER_INTEGRATION_DB'] === '1'`. Included in `apps/api` `test:integration`.

The first agent VM had no MySQL. The first CI integration job that included this file **did not execute the suite**. Do not treat those seams as passed.

### Run 33653159428 (commit `36d314d`, 2026-09-02)

- Job: **API integration tests** — https://github.com/arrow-audiology/quiver/actions/runs/33653159428
- Job env had `QUIVER_INTEGRATION_DB=1` and MySQL 8.4 (`quiver_integration`).
- Vitest collected the file: `apps/api/src/__tests__/acquisition/acquisitionDeal.api.integration.test.ts (10 tests | 10 skipped)`.
- Summary: `Test Files 8 failed | 1 skipped (9)` · `Tests 10 skipped (10)` · `tests 0ms`.
- The eight `tests/integration/**` files failed at **collect** on `Cannot find package '@aws-sdk/client-kms'` from `tests/integration/helpers/createIntegrationApp.ts`.
- **No Done-when HTTP case ran.** Including the old flag-off assertion (then 403). Seams are not claimed.

Likely skip cause: Turbo did not list `QUIVER_INTEGRATION_DB` on `test:integration`, so the vitest process never saw `1`. Vite can also replace `process.env.QUIVER_INTEGRATION_DB` at transform time; the gate now uses bracket access.

This revision lists the env on the Turbo task, uses bracket access, and adds `moduleDirectories` so `@aws-sdk/client-kms` resolves from `apps/api`. Whether that is enough is recorded from the next CI run on this branch — not from this paragraph.

## Attack surface named against what was built

- Staff `/api/acquisition-deals` — `requireFeature(acquisition.crm, { notFoundWhenDenied: true })`. Ungranted → 404, not 403. Not CORS-open to Apex.
- Seller `/acq` — cookie `quiver.acq.sid`, token hash SHA-256, revoke sets `revoked_at`.
- Seller PATCH allow-list — name/contact only; forbidden keys 403 before parse.
- No file upload. No PHI fields. No guest grant reuse. No `org_id` on the deal.
