# FEAT-36 increment 001 — decision ledger

Least-confident first. These are silent choices, not product inventions dressed as requirements.

## 1. Deal book is the effective Network (or Investor) org

PM locked this: `deal.org_id` is that Network. Not unscoped. Not a global book. Not Platform-org attach. Not Practice, Practice Group, or Support Service. No `ownerPracticeSlug`. No M&A role. Grant `acquisition.crm` on that org only. Anyone in that `X-Org-Context` (after the resolver) sees that org’s whole book. No admin vs user split. Other orgs 404.

Investor is included because the lock named it with Network / portfolio. Practice Group is a Network flag and is refused.

## 2. Seller auth is a new cookie, not the guest questionnaire plane

Master Apex auth is guest magic links for questionnaire packets (`quiver.guest.sid`, `/guest`). Reusing that grant table would mix sellers into INFRA-40. I reused the **token-hash + claim-cookie** pattern only: table `acquisition_deal_invite`, cookie `quiver.acq.sid`, router `/acq`. CORS for `/acq` uses the same Apex origins as `/guest`.

I would have asked: is a dedicated cookie acceptable, or did “reuse Apex auth” mean a guest grant type bound to a deal?

## 3. Flag-off: UI and staff API both 404

The done-when line says routes 404. The guard tree’s default is `requireFeature` → 403. I did not invent a third guard. Staff `/api/acquisition-deals` uses the existing `requireFeature` path with `{ notFoundWhenDenied: true }`, so a missing `acquisition.crm` grant is 404 `/problems/not-found` (same audit `AUTHZ_FORBIDDEN`). The Quiver SPA already 404s the same way. Seller PATCH of forbidden keys stays 403. Revoke of a seller invite stays 404.

`/acq` is not behind `acquisition.crm`. A claimed seller cookie stays live if staff later turns the flag off. Revoke still kills it. Staff revoke itself needs the grant back on. I did not invent a new guest platform or gate Apex on the staff flag.

## 4. Ownership type and source/channel are free text

No catalogs were specified. I stored optional strings and did not invent enums.

## 5. Deal owner is a display name, not a user picker

Smaller than coupling the CRM to the staff directory. `ownerName` is free text.

## 6. Invite does not send email

Staff get a URL to copy. No SES template for this increment.

## 7. No auto-Relapsed sweeper

Window running is already blocking. Relapsed is a staff-set status. The clock does not flip itself.

## 8. Present + zero children cannot leave ROFR wait

“Every child is clear” would be vacuously true on an empty list. That would let Present skip. I require at least one child, all Waived.

## 9. None-path move-back skips ROFR wait

Forward None never sits in ROFR wait. Backward from Due Diligence with disposition None returns to Qualified / pre-LOI, not ROFR wait.

## 10. Closed status is staff-set

Entering the Close column does not flip status to Closed. Staff set `status: closed` at any stage via **Mark Closed**. I did not invent an auto-close.

## 11. Confidentiality overlay (locked)

Confidentiality only while asking or waiting: (coverage Deal or Broker umbrella AND signed N) OR (coverage None AND staff marked requesting NDA). Coverage None and not requesting stays Getting acquainted. Staff mark is `ndaRequesting` on the staff PATCH allow-list. Seller chrome reads that mark. MySQL `tinyint(1)` comes back as `0`/`1`; the seller mapper treats `1` as true. No extra NDA stages, files, or ACL.

## 12. No invite at Market Participant or Screened (locked)

Invite from Lead / Target onward. Those two stages refuse. Existing wait chrome is leftover seller copy if a deal is moved back after invite; it is not a substitute for invite.

## 13. Passed-Dead reason is free text except ROFR exercised

No reason catalog was specified. Exercised ROFR writes the fixed string `ROFR exercised`.

## 14. No `req.audit.log` on seller claim

Seller claim has no staff principal. Staff mutations log deal slug + action only (no names, emails, or notes in `details`). No PHI exists to log.

## 15. One book per Network, no owner-only filter

Everyone with the grant in that Network (or Investor) context sees that org’s whole book. No per-deal ACL this slice.

## 16. Family overlays and platform-admin rematerialize cannot turn the flag on

`acquisition.crm` is omitted from wizard family overlays (same pattern as `bullseye.simulator`). `buildPlatformAdminGrantRows` leaves it disabled so a later `platformAdminAllFeatures` rematerialize cannot unflag production.

## 17. Audit `resourceId` is 0; slug lives in `details`

The audit writer takes a numeric `resourceId`. Deals are addressed by slug. I stored `0` plus `{ dealSlug }` (and stage/status when relevant). No names, emails, or notes.

## 18. Overview create form is thin

Create asks for codename, legal name, Lead/Target, owner, location count. Other identity fields are stored and shown on the overview; they can be PATCHed. I did not invent extra create catalogs.

## 19. Seller `/acq` session is invite-scoped, not flag-scoped

Staff flag-off 404s `/api/acquisition-deals` and `/acquisitions`. It does not revoke an already-claimed Apex cookie. The kill switch is **Revoke**. No new guest plane.

## 20. Run-now vs queued DD done matrix

| Posture | `in_progress` / `done` before Due Diligence | In Due Diligence |
| ------- | ------------------------------------------- | ---------------- |
| Run now | Allowed                                     | Allowed          |
| Queue   | Refused (`queued_dd_locked`)                | Allowed          |

Prep notes on a queued step stay allowed. I did not invent extra postures.

## 21. Integration vitest keeps master’s AWS SDK inline; aliases existing `client-kms`

`apps/api/vitest.integration.config.ts` still includes `tests/integration/**/*.test.ts` plus this slice’s `apps/api/src/__tests__/acquisition/**/*.test.ts`. `server.deps.inline` stays master’s `/@aws-sdk\//`. `moduleDirectories` pointing at `apps/api/node_modules` stays out — run 33661426037 on tip `96ad27a` proved master’s inline alone still fails collect (`Cannot find package '@aws-sdk/client-kms'` from `tests/integration/helpers/createIntegrationApp.ts`). `createRequire` aliases every `@aws-sdk/*` already in `@quiver/api`’s package.json (`client-kms` and `client-s3` are not hoisted to the repo root). Unit vitest keeps master’s `apps/api` root, so those same packages resolve without aliases. No new KMS product, no new package.json dependency, no extra ACL.

Run 33662525597 collected those eight files. Overlay HTTP was 13/13. The eight then failed login: `SESSION_COOKIE_SECURE` defaults true so the staff cookie does not stick on HTTP supertest, and `rate_limit_hit` is shared (5 initiates / 60s / IP) so later files get `redirectUrl: null` (**R10.7**). Test-env only: `applyIntegrationAuthEnv` sets `SESSION_COOKIE_SECURE=false` and clears `SESSION_COOKIE_DOMAIN`; `createApp` reads `secure` at construction; setup deletes `rate_limit_hit` between tests; `createFetchForApp` reuses the login agent so ApiClient calls carry the cookie. `seedUser` writes the home `user_org_membership` row `resolveHomeOrgForUser` requires. Platform-org tests rematerialize real grants (ADR-0004). `createFetchForApp` accepts 204. KMS Encrypt/Decrypt is mocked in `createIntegrationApp` so OIDC create does not call AWS. Rate-limit product and staff cookie defaults are unchanged.

Run 33668377260 (`fea0585`) collected 28 tests: overlay HTTP 13/13; auth-flow and admin orgs/locations/relationships/auth-domains green; 5 failed in three master files. Test-env only, no product: `seedAuthDomain` writes the owner `auth_domain_org_membership` identity §6.6 requires for invite/create (`422 Domain not allowed` was the missing membership, not a new domain rule). `users.test` resolves the practice by slug before seed. `seedUser` sets membership `nonclinical_scope` to practice-wide so `GET /api/users` after `X-Org-Context` is not 403 from `assertNonclinicalAccess` (default 0 is none). `createCognitoProvisioningService` is `(region, pool, appClientId, sdkClient?)` — the helper had been passing `SecretsLoader` as the 4th arg, so verify/reconcile called `.send` on the secrets loader (502/500). The 4th arg is now the mocked Cognito client. EncryptedFieldService uses an identity `kms.send` stub. No extra ACL, no new KMS package, no prod unflag.

Run 33670069464 on tip `6905bb5` is the first full ci-pr green for this slice: validate, migration-lint, terraform test+prod, and integration **28/28** (Deal HTTP 13/13 plus the eight master files). Overlay assertions were not weakened. Production `acquisition.crm` stays default-off.

After master catch-up (`0c578c69`), FEAT-36 migrations were renumbered to `1745645100088-AcquisitionCrmDealSpine` (CREATE with `org_id`) and `1745645100089-AcquisitionDealNetworkBook` (expand-only, registered) so master’s 0085–0087 CDR/Sage files keep those numbers.

After a second master catch-up (`d2aac432`, migrations through 0095), FEAT-36 was renumbered again to `1745645100096-AcquisitionCrmDealSpine` (CREATE with `org_id`) and `1745645100097-AcquisitionDealNetworkBook` (expand-only, registered). Master’s 0085–0095 stay unchanged.

ci-pr 34735172311 on `1567b890` went red on integration only (validate / migration-lint / terraform green). Nine files raced `runMigrations()` on one empty `quiver_integration`; 0065 is the first `CREATE TABLE` without `IF NOT EXISTS` (`operating_unit` already exists). Deal’s `setup.ts` hook then hit the default 10s timeout (13 skipped). Harness-only: `fileParallelism: false`, `maxWorkers: 1`, `hookTimeout: 120_000`. No product change; 0065 itself is unchanged.

## Product holes I did not fill

- Ownership-type catalog
- Source/channel catalog
- Passed-Dead reason catalog
- Integration / “Joining Arrow”
- Deal room / files / TTM / EV / people
