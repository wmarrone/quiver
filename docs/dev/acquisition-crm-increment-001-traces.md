# FEAT-36 increment 001 — seam traces

Requirement checks, not a restatement of helpers. Recorded on this branch.

## Types (`pnpm --filter @quiver/types test`)

341 passed. Includes:

- Seven locked columns; Purgatory and DD-1…DD-4 are not stage values.
- LOI signed / NDA are not stages.
- Empty ROFR children never equal None. Unknown + zero children cannot leave ROFR wait. None after LOI goes to Due Diligence.
- Present leaves ROFR wait only when every child is Waived. Relapsed stays blocking.
- Exercised ROFR cannot coexist with Active + Due Diligence or Close.
- Run-now DD may go in-progress in ROFR wait; queued may not until Due Diligence.
- Seller chrome never contains forbidden terms. “Closing” is not the internal `close` key.
- Confidentiality only when asking or waiting; coverage None without requesting NDA stays Getting acquainted.
- Invite refused at Market Participant and Screened; allowed from Lead / Target.
- Book host is Network (not Practice Group) or Investor. Practice, Support Service, and Platform cannot host.
- `acquisition.crm` defaults off for every role and org type, is not a PHI feature, is not `platformStandalone`, and is omitted from family overlays / the platform-admin all-features helper.

## Web (targeted)

`buildShellNav.test.ts` and `featureRouteGuards.test.ts` passed. Nav shows Acquisitions in the portfolio shell when granted, not in the operator shell. Routes stay behind `acquisition.crm` with `notFoundWhenDenied`.

## API unit

- CORS: Apex origin allowed on `/acq` only; staff `/api/acquisition-deals` is SPA-only (`corsOrigin.test.ts`).
- Operator-docs manifest includes the architecture and operations pages and stays in sync (`manifest.test.ts`).
- `requireFeature` with `{ notFoundWhenDenied: true }` on `acquisition.crm` is 404 `/problems/not-found`, not 403 (`featureGuards.test.ts`).
- `pnpm --filter @quiver/api typecheck` passes after building `@quiver/types`.

## HTTP Done-when suite — CI truth

File: `apps/api/src/__tests__/acquisition/acquisitionDeal.api.integration.test.ts`. Gated on `process.env['QUIVER_INTEGRATION_DB'] === '1'`. Included in `apps/api` `test:integration`.

This VM has no MySQL. Traces below are from GitHub Actions only.

### Run 33653159428 (commit `36d314d`)

- https://github.com/arrow-audiology/quiver/actions/runs/33653159428
- Job env had `QUIVER_INTEGRATION_DB=1` and MySQL 8.4.
- File collected: `10 tests | 10 skipped`. `tests 0ms`.
- Eight `tests/integration/**` files failed collect on `@aws-sdk/client-kms`.
- **Suite did not execute.**

### Run 33654730929 (commit `ec0f608`)

- https://github.com/arrow-audiology/quiver/actions/runs/33654730929
- Turbo env + bracket access worked. The file **ran**.
- **9 passed**, including flag-off staff API **404 (not 403)**.
- **1 failed:** seller name/contact PATCH expected 200, got 404. Forbidden-key PATCHes 403 before the session is read; the MemoryStore cookie used `secure: true` from `sessionCookieConfig`, so the claim cookie did not stick on HTTP. That case is not claimed.
- Eight `tests/integration/**` files still failed collect on `@aws-sdk/client-kms`. The integration **job** is red for that reason. Do not treat the whole job as green.

Seams that actually ran on `ec0f608`: two creates, None vs Unknown, Present path, On Hold / Passed-Dead, Exercised ROFR, Relapsed staff-set, DD posture, flag-off 404. Invite + seller allow-list PATCH did not pass on that run.

### Run 33657111246 (commit `5b5a785`)

- https://github.com/arrow-audiology/quiver/actions/runs/33657111246
- Spine file **ran**: 13 tests, **1 passed**, **12 failed**.
- The pass was flag-off staff API **404 (not 403)**.
- Creates returned **500**. Root cause: `AcquisitionDealNetworkBook1745645100086` was not registered in `data-source.ts`, so `org_id` never landed and inserts failed. Migration lint also failed (unregistered + `ADD COLUMN NOT NULL` without default).
- Eight `tests/integration/**` files still fail collect on `@aws-sdk/client-kms` (pre-existing; not this slice).
- Terraform prod validate failed talking to `registry.terraform.io` (connection reset). Test terraform passed. Not a product change.

### Run 33658277638 (commit `1ea67e2`)

- https://github.com/arrow-audiology/quiver/actions/runs/33658277638
- Migration lint green. Terraform prod and test green.
- Spine file **ran**: **12 passed**, **1 failed**.
- Observed green: two creates, None vs Unknown, Present path, On Hold / Passed-Dead, Exercised ROFR, Relapsed staff-set, run-now `done` before DD / queued refused, Close leaves Active + staff Closed at Market Participant, invite refuse then Lead/Target invite, staff router 401/400/missing-slug 404, flag-off 404, seller cookie survives flag-off until revoke, Network/Investor/Practice/Practice Group isolation.
- **1 failed:** after staff `ndaRequesting: true`, seller chrome stayed Getting acquainted. MySQL `tinyint(1)` returned `1`; `=== true` was false. Not claimed until the coerce lands.

### Run 33659084132 (commit `3475b15`)

- https://github.com/arrow-audiology/quiver/actions/runs/33659084132
- Migration lint green. Terraform green. Unit/lint/typecheck green.
- Spine file **13 passed / 13**. Confidentiality overlay after `ndaRequesting: true` is now observed. Invite, seller PATCH allow-list, Close≠Closed, staff Closed, 401/400/404, flag-off 404, seller-after-flag-off, Network isolation, and the DD done matrix all ran.

### Run 33660128595 (commit `91be17f`)

- https://github.com/arrow-audiology/quiver/actions/runs/33660128595
- Spine file **13/13** again. The `client-kms` alias worked: the eight other files **collected and ran**.
- Those 15 tests failed boot: `DOCUMENTS_BUCKET_NAME is required for operational document storage`. `createApp` now constructs document storage; integration env did not set the name. Not an increment-001 product miss. `2c4a5f8` sets a fake bucket name in `applyIntegrationAuthEnv` only.

This follow-up restores master’s AWS SDK vitest resolve (`inline` `/@aws-sdk\//` only — no `moduleDirectories`, no `client-kms` alias) and keeps the acquisition include. Overlay persist/read stays the `3475b15` tinyint coerce. Those eight files are still not claimed until a later green job.

### Run 33661426037 (commit `96ad27a`)

- https://github.com/arrow-audiology/quiver/actions/runs/33661426037
- Validate (lint/typecheck/build/unit) green. Migration lint green. Terraform test+prod green.
- Integration red at collect: the same eight `tests/integration/**` files failed `Cannot find package '@aws-sdk/client-kms'` from `createIntegrationApp.ts`. Master’s `inline` `/@aws-sdk\//` without `moduleDirectories` and without the `client-kms` alias does not load them. Overlay HTTP is unchanged (tinyint coerce on `3475b15`); this job did not re-claim it because collect failed the job.

### Run 33662525597 (commit `5294ba9`)

- https://github.com/arrow-audiology/quiver/actions/runs/33662525597
- Validate green. Migration lint green. Terraform test+prod green.
- Spine file **13/13** including Confidentiality after `ndaRequesting: true` and back to Getting acquainted.
- The eight `tests/integration/**` files **collected and ran**. 12 failed: staff session 401 (Secure cookie on HTTP) and `/auth/initiate` `{ redirectUrl: null }` after the shared IP limiter (5/60s) filled. Not overlay. Not a new auth product.

### Run 33668377260 (commit `fea0585`)

- https://github.com/arrow-audiology/quiver/actions/runs/33668377260
- Validate green. Migration lint green. Terraform test+prod green.
- Spine file **13/13**. auth-flow 4/4. admin orgs / locations / relationships / auth-domains green.
- **23 passed / 5 failed** (9 files: 6 passed, 3 failed). Not overlay.
- `admin/users.test.ts`: 422 Domain not allowed — seeded `auth_domain` had no owner `auth_domain_org_membership` (identity §6.6).
- `auth-domains/cognito-sync.test.ts`: verify 502, reconcile 500 — `createCognitoProvisioningService` 4th arg was `SecretsLoader`, not the mocked Cognito client.
- `cross-org/access-resolution.test.ts`: GET `/api/users` 403 — seeded membership `nonclinical_scope` defaulted to none; `assertNonclinicalAccess` 403s before the list.

### Run 34735172311 (commit `1567b890`) — migrate race after 0095 catch-up

- https://github.com/arrow-audiology/quiver/actions/runs/34735172311
- Validate / migration-lint / terraform green. Integration red: nine files raced `runMigrations()` on one empty `quiver_integration`. 0065 `CREATE TABLE operating_unit` has no `IF NOT EXISTS`. Deal hook hit the default 10s timeout (13 skipped).

### Run 34735451655 (commit `ad305d43`)

- https://github.com/arrow-audiology/quiver/actions/runs/34735451655
- Validate, migration-lint, terraform test+prod, integration **28/28**. Spine **13/13**. Harness-only: `fileParallelism: false`, `maxWorkers: 1`, `hookTimeout: 120_000`. 0065 unchanged.

### Run 33670069464 (commit `6905bb5`)

- https://github.com/arrow-audiology/quiver/actions/runs/33670069464
- Validate (lint/typecheck/build/unit) green. Migration lint green. Terraform test+prod green.
- Integration **28/28** (9 files). Spine file **13/13** including Confidentiality after `ndaRequesting: true` and back to Getting acquainted. The eight `tests/integration/**` files collected and passed (auth-flow, admin orgs/locations/relationships/auth-domains/users, cognito-sync, cross-org).
- Claimed: overlay persist/read, AWS SDK `createRequire` aliases (no `moduleDirectories`), RateLimitHit query-builder teardown, session cookie on HTTP, home membership, practice-wide nonclinical scope, owner `auth_domain_org_membership`, Cognito factory arity, 204 `responseBody`.

### Run 33661426037 (commit `96ad27a`) — collect regression, already superseded

- https://github.com/arrow-audiology/quiver/actions/runs/33661426037
- Master’s inline-only restore (no `client-kms` alias, no `moduleDirectories`) failed collect on the eight `tests/integration/**` files: `Cannot find package '@aws-sdk/client-kms'`. Overlay HTTP did not re-run because collect failed the job. `5294ba9` restored the alias; later tips keep it and also alias the other `@quiver/api` AWS SDK packages (`client-s3` is likewise unhoisted). Deal HTTP 13/13 is claimed on later tips, not on `96ad27a`.

## Attack surface named against what was built

- Staff `/api/acquisition-deals` — `requireFeature(acquisition.crm, { notFoundWhenDenied: true })`. Ungranted → 404, not 403. Unauthenticated → 401. Bad create body → 400. Missing slug → 404. Rows use `org_id = principal.effectiveOrgId` on a Network or Investor. Other orgs 404. The client never sees `orgId`. Not CORS-open to Apex.
- Seller `/acq` — cookie `quiver.acq.sid`, token hash SHA-256, revoke sets `revoked_at`. Not gated by `acquisition.crm`; a claimed cookie survives staff flag-off until revoke.
- Seller PATCH allow-list — name/contact only; forbidden keys 403 before parse.
- No file upload. No PHI fields. No guest grant reuse. No `ownerPracticeSlug`.
