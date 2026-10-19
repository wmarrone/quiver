# QVR-81 Layering remediation (plan only)

No application code in this change. The implementation is later, one pull request per slice below, after this plan is approved.

Checked against `origin/master` `68d37a9b`. Round 2 folds Bob `ff2ab97b` and Blackhat's review on PR 39 at `358a982e`. The research brief is `docs/research/QVR-81.md` (evidence, not this plan). Line cites below were re-read on this master. Fingerprints are measured by the lint rule when the guard lands. They are not copied from the brief's 406-line count.

Rulings R1–R28 and Bob's S1–S7 stand. This page does not restate the card.

## Round 2 folds

| Id | Where it lives in this plan |
| --- | --- |
| OQ1, Bob ff2ab97b #1, BH-81P-6 (session half) | [Session adapter](#session-adapter) |
| OQ2, Bob ff2ab97b #2, BH-81P-4, BH-81P-6 (problem-type half) | [Domain-error map](#domain-error-map) |
| Bob ff2ab97b #3 | [Eligibility slice](#eligibility-slice) |
| Bob ff2ab97b #4, BH-81P-5, R28 | [R28, the only body exception](#r28-the-only-body-exception) |
| Bob ff2ab97b #5 | [Coverage at review](#coverage-at-review) |
| Bob ff2ab97b #6 | [Guard proof](#guard-proof) |
| Bob ff2ab97b #7 | [Order 3](#orders-1-12) Noah certification paragraph |
| Bob ff2ab97b #8, BH-81P-1 (`canPhi`) | [Order 4](#orders-1-12) and AC13 |
| Bob ff2ab97b #9, R27 | Decision ledger and AC19 |
| BH-81P-1 (gate and key lists) | [QVR-82 gate](#qvr-82-gate) and AC15, AC18, AC19 |
| BH-81P-2 | [Door rule](#door-rule) and [M1 fingerprints](#m1-fingerprints) |
| BH-81P-3 | [Identity freeze](#identity-freeze) |

## Closed questions

M1–M6 are answered on the card. OQ1 and OQ2 are answered here.

**OQ1 is the narrow adapter.** The two session helpers move to `apps/api/src/http/sessionActiveOrg.ts`. A fifteenth express-list row is rejected. See [Session adapter](#session-adapter). The wrappers read only `req.session` (BH-81P-6). They never take a plain object a caller could build from the body or the query.

**OQ2 is a problem key, not a status or a URI.** `DomainError` carries an optional key from the closed list of all 19 `PROBLEM_TYPES` keys in `problemJson.ts` lines 3–23. The middleware maps that key through a fixed table. `CdrOrgNotEligibleError` keeps today's exact 422. See [Domain-error map](#domain-error-map).

## Decision ledger

| Lock | What the plan does |
| --- | --- |
| R1 | Layering only. QVR-82 stays its own card. The five request-middleware files stay on QVR-86. |
| R2 | The guard pull request replaces the stale "32 of 41 controllers" sentence in `docs/dev/engineering-standards.md` R3.2 with a pointer to the ESLint rule and the allowlist file. No new rule paragraph. `docs/dev/` is not in the operator-docs manifest, so this edit does not run `pnpm updocs`. |
| R3 | The handler ratchet is files. It starts at 38. Fingerprints are the M1 mechanism. ORM line counts are reported beside the file count and are not the ratchet. |
| R4, AC1, R27 | Orders 1–12 do not merge until QVR-82-AC4 is on the base branch and passing. The gate is a CI test, not a sentence. See [QVR-82 gate](#qvr-82-gate). Billing visibility stays exactly as QVR-82 leaves it (R27, rewritten AC19). |
| R20, R28 | R28 is the only exception to R20. It is its own stated commit inside the order 1 pull request. Every other change leaves response bodies byte-identical, denial documents included. |
| Slice 0 | Domain errors and the staff error middleware. It does not wait on QVR-82. It merges before the eligibility slice and before order 1. |
| M2 | Orders 1–12 are dedicated pull requests. They merge only after QVR-82, and only in order. |
| M1 | Best effort to extract a listed handler when some other card touches it. Mandatory: a listed handler cannot gain a fingerprint. New database access goes through a service. |
| M3, AC28 | Dropped. Reveal and rotate stay allowed while impersonating, and stay audited. |
| M4, AC29 | Dropped. An unknown org slug on active-org switch stays 404. A non-member stays 403. |
| M5, R27 | No extra billing redaction. Name, slug, CPT, and description stay as QVR-82 leaves them. |
| M6, R8, AC6 | QVR-86 exists. This card freezes the five middleware files and the identity helpers they rely on. The freeze is a CI diff check. |
| R24, AC21 | `requireOperator()` is added on the three impersonation mounts in `routes/me.ts`. Its own pull request, before order 6. Allowed callers see the same responses. It is not an extraction, so R4 does not make it wait on QVR-82. |
| AC30 | Could. Order 8 lifts one `resolveHost` only when every host arm's characterization stays byte-identical. Decrypt stays in the credential service. |
| AC31 | Could, and not a dedicated slice. The first later card that touches licenses, vendor contracts, or equipment writes the license characterization first and lifts the shared applies-to helper once. |

## Invariants

1. A controller or route handler parses input, reads the already-bound principal, calls a service, and writes the response. It does not call TypeORM. Passing `DataSource` into a service factory stays legal. A type-only entity import stays legal.
2. A service takes plain arguments and returns plain values. It does not import `express`, and it does not name `Express.Request` or `Express.Response`. The one exact-path exception is the pass-through in [Session adapter](#session-adapter). A service does not choose an HTTP status. An exported service function does not return `DataSource`, `EntityManager`, `Repository`, `QueryRunner`, or `SelectQueryBuilder`.
3. `TenantScope` is `{ orgIds: readonly [number, ...number[]]; nonclinical: NonclinicalScope }` plus a brand that only `tenantScope(principal)` can create. `nonclinical` is the union in `services/authz/resolveNonclinicalScope.ts` (`unrestricted`, `none`, `units`). An empty `orgIds` throws `DomainError` kind `forbidden` inside the factory and never reaches `scopedQuery`. There is no default org.
4. `tenantScope(principal)` reads the session principal only: `effectiveOrgId` for a single-org route, and the set `resolveOpsScopeOrgIds` already resolves from that principal for a portfolio route. It does not read `req.params`, `req.body`, `req.query`, or `X-Org-Context`. No slice widens a single-org route to a portfolio set.
5. `scopedQuery(em, Entity, scope)` is the only place a tenant predicate is applied. The predicate is in the `WHERE`. When `nonclinical.kind === 'units'`, the same helper also restricts to the granted unit ids. New and moved code does not write `orgId = :orgId` inline and does not load rows and filter them in JavaScript.
6. A tenant table is any entity with an org column, taken from entity metadata. A service query on a tenant table goes through `scopedQuery` or through a function that takes `OperatorScope`. Every raw `.query(` in a service is a fingerprint, whether or not it names an entity. The baseline stores fingerprints, not counts. A new file is never added. A new fingerprint fails. A file whose fingerprint set is empty fails until its entry is deleted.
7. `OperatorScope` is a brand that only `operatorScope(principal)` can create. That function calls `isOperator` (`services/authz/operatorAccess.ts` lines 12–14), which is false when `actingAsUserId != null`. It throws `DomainError` kind `forbidden` otherwise. It is not a `TenantScope` with empty `orgIds`. Operator-directory reads and the EHR slug lookup take it. Each call is a "deliberately unscoped" row in the parity table.
8. `GuestScope` is `{ assignmentId }` and a separate brand, built from the guest session. No staff service accepts it. No staff service that reads `effectiveOrgId` is imported by the guest router.
9. A method that returns or searches patient identity takes `canAccessPhi: boolean` with no default. Both `canPhi` parameters in `controllers/cdrInvoiceSerialize.ts` lose the default `true`: `serializeInvoiceLineItem` at line 37 and `patientSummaryRef` at line 82. Order 4 makes both required, with an `@ts-expect-error` test for each.
10. The service method that spans the use case opens the one transaction. Inner helpers take `em: EntityManager`. Controllers do not call `.transaction(`. A state-change audit is written in that transaction. A read or reveal audit is written before the response, and a failed write fails the request. Moved code has no `if (req.audit)`.
11. Response bodies stay byte-identical, including denial problem documents. Characterization tests `toEqual` the full problem body (`type`, `title`, `status`, `detail`) before the move and after it. R28 is the only exception.
12. No migration. A slice that needs one stops.
13. Fixtures are synthetic: made-up names, ids, amounts, and `example.test` domains. CI MySQL only. No PHI, practice names, account ids, hosts, ARNs, or secrets in tests or pull request bodies.
14. The five middleware files and the identity helpers in [Identity freeze](#identity-freeze) are not edited by a QVR-81 slice.

## Session adapter

OQ1. Its own commit in the guard pull request. `principal.ts`, `impersonation.ts`, and their test mocks stay byte-identical. They keep importing `sessionActiveOrgId` and `setSessionActiveOrgId` from `services/users/UserOrgMembershipService.ts`.

`apps/api/src/http/sessionActiveOrg.ts` exports:

- Plain functions that take the server-side session object (`{ activeOrgId?: number }`) and read or write `activeOrgId`.
- Thin Express wrappers with the names the middleware already imports. Each wrapper reads only `req.session` and calls the plain function. It does not read `req.body`, `req.query`, or `req.params`.

`UserOrgMembershipService.ts` deletes the two function bodies. It keeps a two-name pass-through:

```ts
// TODO(QVR-86): principal.ts and impersonation.ts still import these names here.
export { sessionActiveOrgId, setSessionActiveOrgId } from '../../http/sessionActiveOrg'
```

That file then contains no `Express.Request` text. The express rule's exception list is exactly one path, `apps/api/src/services/users/UserOrgMembershipService.ts`. `servicesNoExpress.test` fails if that list has any other entry, and fails if this path is removed while the pass-through still exists. A fifteenth importer row is not added. The 14 production importers stay the shrink-only importer list.

## Domain-error map

OQ2 and BH-81P-4. Slice 0.

`DomainError` has `kind` of `not_found`, `conflict`, `validation`, `forbidden`, or `unprocessable`, plus an optional `problem` key. The key is one of the 19 keys in `PROBLEM_TYPES` (`problemJson.ts` lines 3–23): `authRequired`, `forbidden`, `crossOrgDenied`, `phiRestrictedContext`, `operatingUnitScopeRequired`, `badRequest`, `conflict`, `notFound`, `upstreamError`, `domainNotAllowed`, `invalidRole`, `cdrOrgNotEligible`, `holdingCycle`, `guestLinkInvalid`, `guestVerificationRequired`, `guestVerificationFailed`, `validationFailed`, `internalError`, `rateLimited`. The class has no status field and no URI field.

The staff error middleware looks the key up in a fixed table with one row per key. The row stores the status, the URI from `PROBLEM_TYPES`, the title, and the detail that `sendProblem` and `problemFactories.ts` already send for that key. A missing key in the table fails the slice 0 test. The thrown `Error.message` is never copied into `title` or `detail`.

`cdrOrgNotEligible` maps to today's `problems.cdrOrgNotEligible` (`problemFactories.ts` lines 56–63):

- status 422
- type `/problems/cdr-org-not-eligible`
- title `Organization cannot store clinical data`
- detail `Clinical data may only be stored for Audiology Practice and ENT Practice organizations.`

The body contains no org id and no org type.

An unmapped error is status 500, `PROBLEM_TYPES.internalError`, title `Internal error`, with no stack and no error message in the body. The log line for that path carries the error name, the driver `code` or `errno`, the correlation id, and a stack. It never carries `Error.message`, `QueryFailedError.query`, or `QueryFailedError.parameters`. AC2 throws an error whose message contains a synthetic SQL fragment and a synthetic parameter, and asserts both are absent from the captured log line.

`/auth` errors do not go through this middleware. The four-argument middleware is registered on the `/api` mount only, after every `/api` router, and it is not inserted into `apiPrincipalStack` (`app.ts` lines 345–358). `/auth`, `/auth/assistant`, `/assistant/oauth`, `/guest`, `/mcp`, and `createNoahEsWebhookRouter` are sibling mounts. A throw on those mounts keeps today's handler. AC25 pins an `/auth` failure body and asserts it is not rewritten by this middleware. Slice 0 does not change the `/auth` success shape either (R5, R23).

`routes/noahEsWebhook.ts` keeps `finishWebhookError`: empty body, 413 when the payload is too large, 503 otherwise, not `application/problem+json`.

Slice 0 also snapshots the staff middleware order. The test reads the `/api` stack and expects `createPrincipalMiddleware`, then `createImpersonationMiddleware`, then `createOrgContextMiddleware`, then the routers, then this error middleware. Reordering the three identity middleware fails the snapshot.

## Eligibility slice

Bob ff2ab97b #3. After slice 0, before order 1. It does not wait on QVR-82. It is not one of the 38.

`CdrOrgNotEligibleError` is caught only in `controllers/cdrEhrUserController.ts`, at line 65 (`GET /api/cdr/ehr-users`) and line 100 (`PATCH /api/cdr/ehr-users`). The patient controller does not catch it. `cdrEhrUserController.ts` already calls `createCdrEhrUserService` and is not on the handler allowlist.

The first commit pins both routes through the real router on CI MySQL. An ineligible synthetic org gets `toEqual` of the 422 body above. The second commit rebases the class onto `DomainError` with `kind: 'unprocessable'` and `problem: 'cdrOrgNotEligible'`, deletes `status` and `problemType`, and lets the middleware write the response. The same `toEqual` passes unchanged. The controller's two `instanceof` catches go away in that commit because the middleware is now the writer. The screen callers are `UserList` (`useCdrEhrUsersList`) and `EditEhrUserDialog` / `EditUserDialog` (`usePatchCdrEhrUserMutation`) on `/users` and `/admin/orgs/:slug/users`.

## R28, the only body exception

R28. BH-81P-5, with Bob's log rule. Its own commit in the order 1 pull request, after the characterization commit and before the query move. The pull request body states the change. The move commit that follows leaves bodies byte-identical to the tree this commit produces.

Today `syncClinicalMeasures` (`cdrPatientController.ts` lines 629–639) has three arms:

- `Patient missing EHR id` → 422, `/problems/bad-request`, title equal to that string, no detail (lines 631–633). This arm stays byte-identical.
- `Org EHR connection not configured` → 409, `/problems/conflict`, title equal to that string, no detail (lines 635–637). This arm stays byte-identical.
- Anything else → 409, `/problems/conflict`, title `Clinical measures sync failed`, detail equal to `e.message` (line 639).

The third arm is R28. Status, type, and title stay. `detail` becomes the fixed sentence `The sync could not be started. Try again later.` The thrown message is not copied into the body.

The catch-all logs only these four fields: the error name, the driver `code`, the org id, and the correlation id. It does not log a stack, a driver message, SQL, parameters, or a patient slug.

Test, through the real router: `tests/integration/cdr/cdrChart.characterization.integration.test.ts`, title `QVR-81-R28 sync failure detail is generic`. Force the harvest call to throw an error whose message contains a synthetic host, a synthetic SQL fragment, and a synthetic id. `toEqual` the full response body against the generic problem. The captured log contains the four fields and contains none of the three synthetic strings.

The two exact-match arms get their own `toEqual` in the characterization commit and stay green across this commit and the move.

## Coverage at review

Bob ff2ab97b #5. QVR-80 owns CI coverage configuration. No slice edits `coverage` or `thresholds` in `apps/api/vitest.config.ts` or `apps/api/vitest.integration.config.ts`, except the Noah certification path update in order 3.

Each extraction pull request's body has a heading `## Coverage` and a per-file table for every new or changed production file: path, lines, branches. The builder produces it with Vitest CLI flags only, for example `pnpm exec vitest run --coverage.enabled true --coverage.reporter=text --coverage.include=<those files>`. Any listed file under 90% lines or under 90% branches blocks the merge. The same paths are appended to `apps/api/src/layering/coverageFiles.txt` (paths only, no percentages, no source) so QVR-80 can pick them up. That file is not a threshold config.

## QVR-82 gate

BH-81P-1. `apps/api/src/__tests__/layering/qvr82Ac4OnIntegrationTree.test.ts`, title `QVR-81-AC1 QVR-82-AC4 is on the integration tree`. It lands in the order 1 pull request and stays on every later pull request, so orders 1–12 cannot merge without it. The test fails unless some `it` under `tests/integration/**/*.test.ts` has a title starting with `QVR-82-AC4`, and unless `apps/api/vitest.integration.config.ts` still includes `tests/integration/**/*.test.ts` on both the assistant-coverage branch and the other branch. Guard, slice 0, the eligibility slice, and AC21 do not carry this test, because they are not orders 1–12.

AC15, AC18, and AC19 assert billing and chart JSON with `toStrictEqual` on the sorted key list, recursing into nested patient refs and line items. The surfaces are invoice list, invoice detail, line items, payment list, and payment detail, each for (a) a billing user without PHI access who holds the billing-name permission and (b) a user with PHI access. The non-PHI allowed keys are the billing fields plus the name and EHR id that QVR-82-AC4 returns. The characterization commit copies that key list from the QVR-82-AC4 response. A key that is not on the list fails the test, which is how DOB, address, contact, and clinical fields stay off the wire. This plan does not invent the key names. The permission key remains QVR-82's.

## Door rule

BH-81P-2. The handler rule is type-aware. It flags a call whose receiver's type is `DataSource`, `EntityManager`, `Repository`, `QueryRunner`, or `SelectQueryBuilder`, including `.manager.findOne`, `.manager.save`, `.manager.update`, `.manager.delete`, `.manager.insert`, `.manager.count`, `.manager.query`, `createQueryRunner()`, `queryRunner.query`, `const { manager } = ds`, `const r = ds.getRepository(...)`, and `ds['query']`. One RuleTester fixture per form. It also flags a value import of `typeorm`, of `db/data-source`, and of `entities/`, a dynamic `import()` or `require()` of those modules, and a barrel `export *` that reaches them. The rule resolves the module after re-exports.

A handler value-imports only from `services/**`, `util/**`, `types/**`, `middleware/problemJson`, `@quiver/*`, and `express`. A fixture controller that imports `cdr/adapters/suno/noahKbExportPatientResolve` fails. `util/**` is under the door rule.

The door rule covers every production file under `apps/api/src` except `controllers/**`, `routes/**`, `middleware/**` (the handler rule), `**/__tests__/**`, migrations, and `jobs/*/run.ts`. That includes `cdr/adapters/suno/*Resolve.ts`, `repositories/`, `session/`, `db/`, `services/**`, `util/**`, and `http/**`. Existing query sites in those trees are fingerprinted into the baseline when the guard lands. A new file is rejected from the baseline. An exported service function whose return type is `DataSource`, `EntityManager`, `Repository`, `QueryRunner`, or `SelectQueryBuilder` fails. A generic `query(sql)` passthrough fails the same way, and its `.query(` is a fingerprint.

`eslint.config.mjs` may exempt `routes/health.ts` and nothing else under `controllers/`, `routes/`, `middleware/`, or `services/`. `layeringConfigExemption.test.ts` reads the config's `ignores` and overrides and fails on any other exemption.

## M1 fingerprints

The handler allowlist is a committed JSON file of 38 objects, `{ path, fingerprints }`. A fingerprint is the rule id, the callee text, and the enclosing function name. CI fails when:

- the file gains a path
- a listed file has an empty fingerprint set (delete the entry in that pull request)
- a live fingerprint is absent from the recorded set (this is M1, including a swap that keeps the same count)
- a recorded fingerprint is absent from the live set and the pull request did not delete it in the same commit

The file count is printed on the pull request. The middleware fingerprint list is a second JSON file of exactly five paths and uses the same checker. The 38 does not include those five. Both files have their own lines in `.github/CODEOWNERS`. The owner on those lines is `@mark-arrowaud`, the only login that file names. Adding a path still requires Blackhat's review on the pull request. CODEOWNERS does not enforce the edit freeze. [Identity freeze](#identity-freeze) does.

Allowlisted files are linted on every run. They are not in an ESLint ignore. The checker compares their live fingerprints to the baseline.

`routes/health.ts` is an ESLint override with a comment that it is the `SELECT 1` probe. It is not a row in either list.

## Guard proof

Bob ff2ab97b #6. `apps/api/scripts/checkLayering.ts` runs in `.github/workflows/ci-pr.yml` as the step `layering guard`, in the `validate` job, after `pnpm lint`. It lints the real tree and runs the fingerprint checker, the express-exception checker, the door baseline, and the disable grep over `apps/api/src/controllers`, `routes`, and `middleware`.

`layeringAllowlist.test.ts` calls that same script's function and expects failure for:

- `cdrAppointmentTypeController.ts` (a clean controller, not one of the 38) with `getRepository` inserted into the source
- a listed file's fingerprint set with one extra fingerprint
- a fingerprint swap that keeps the count the same
- a service file outside the door baseline that contains a raw tenant query, and one that contains `.query(`
- an `eslint-disable`, `eslint-disable-line`, `eslint-disable-next-line`, and a block disable naming the rule, planted in a copy of a real file under each of the three directories

## Identity freeze

BH-81P-3. `apps/api/scripts/checkIdentityFreeze.ts` runs in the same `layering guard` step. It runs `git diff --name-only origin/master...HEAD` and fails unless the branch name or the pull request title contains `QVR-86`, when the diff touches any of:

- `apps/api/src/middleware/principal.ts`
- `apps/api/src/middleware/orgContext.ts`
- `apps/api/src/middleware/impersonation.ts`
- `apps/api/src/middleware/guestPrincipal.ts`
- `apps/api/src/middleware/assistantBearer.ts`
- `apps/api/src/services/auth/sessionPrincipal.ts` (this is the file on master; there is no `services/authz/sessionPrincipal.ts`)
- `apps/api/src/services/authz/resolveNonclinicalScope.ts`
- `apps/api/src/services/authz/operatorAccess.ts`
- `apps/api/src/services/authz/featureGuards.ts`
- `apps/api/src/util/principal.ts`
- `apps/api/src/services/users/UserOrgMembershipService.ts`

The guard pull request is the one exception for `UserOrgMembershipService.ts`: the script allows that path only when the diff is the [Session adapter](#session-adapter) pass-through and the file contains `TODO(QVR-86)`. A test locks the allowance to that shape. Every later QVR-81 pull request, including orders 1–12, fails if it touches the file. No slice shrinks the 14-file express list by editing `sessionPrincipal.ts`, `resolveNonclinicalScope.ts`, `operatorAccess.ts`, or `featureGuards.ts`. Those four leave the list only on QVR-86.

The five middleware files are also on the fingerprint list, so a new query in a sixth middleware file still fails AC6.

## Attack surface

| Surface | What stays true after the move |
| --- | --- |
| Chart reads (orders 1–3) | Org-B patient, visit, device, Noah-deleted chart, and bullseye patient load return 404 for an org-A principal. Bullseye's audit `resourceId` stays the same patient. `requirePhiAccess` stays on the route. Denial bodies `toEqual` today's problem document. |
| R28 | The sync catch-all stays 409 `/problems/conflict` with title `Clinical measures sync failed` and the fixed detail. The two exact-match arms stay byte-identical. The log is the four fields in [R28](#r28-the-only-body-exception). |
| Billing (order 4, R27, AC19) | Wrong-org is 404. A principal without PHI access who holds the billing-name permission gets the patient name and can search by name and EHR id, exactly as QVR-82-AC4. A principal without that permission gets redacted identity. DOB, address, contact, and clinical fields stay off the allowed key list. These routes still have no `requirePhiAccess`. Order 4 does not change visibility. |
| Users and memberships (orders 5 and 12) | An org-A admin cannot list or change an org-B membership. Operator-only routes still refuse a non-operator. The audit insert shares the transaction with the write. |
| Impersonation (AC21, order 6) | `requireOperator()` is on all three mounts. A non-operator gets 403. A platform-administrator target gets 403 and no `IMPERSONATION_STARTED`. Stop still requires a platform home admin, including while impersonating (`isPlatformHomeAdmin`), and writes `IMPERSONATION_STOPPED` only when a target was set. Reveal and rotate stay allowed while impersonating, and stay audited. |
| Active org (order 7) | Unknown slug stays 404. Non-member stays 403. `ACTIVE_ORG_CHANGED` is written only on success. |
| Credentials and documents (order 8) | Every host arm returns 404 for an org-B host. Decrypt runs only inside the credential service, at reveal. Ciphertext and plaintext appear in no log line, no audit `details`, and no response except the reveal body `{ username, password }` with `Cache-Control: no-store`. The reveal audit is written first and fails closed. The four `if (req.audit)` skips are not copied. |
| Auth (order 9) | Known user, unknown user, missing domain, deactivated user, and deactivated org each get 200 and `{ otpAttemptId: string \| null }` on OTP start. A tripped limiter, still mounted on the router, returns that same shape. `/auth` errors do not go through the staff error middleware. |
| EHR connection (order 10) | Slug lookup uses `operatorScope()` and is deliberately unscoped. A non-operator gets 403. No practice or guest module imports the service. |
| Guest (order 11) | The guest router imports no staff service that reads `effectiveOrgId`. Claim and verify act only on the session assignment. Another assignment id gets the same refusal as today. |
| Eligibility | `GET` and `PATCH /api/cdr/ehr-users` for an ineligible org stay the 422 body in [Domain-error map](#domain-error-map). |
| Handler and door lint | The [Door rule](#door-rule) forms fail. A new fingerprint fails. `eslint-disable` in all four forms fails the grep in all three directories. The ESLint config exempts only `routes/health.ts`. |

## Pull request sequence

The guard, slice 0, and the eligibility slice do not wait on QVR-82. Orders 1–12 merge only after the [QVR-82 gate](#qvr-82-gate) passes, and only in this order. One controller per pull request except the named groups. No pull request mixes the staff, guest, and auth planes.

Each extraction pull request has, in order: (a) the characterization commit, through the real router on CI MySQL, with no mocked `getRepository`, denial bodies included via `toEqual`; (b) for order 1 only, the R28 commit; (c) the move into the factory service; (d) deletion of that file's allowlist entry once its fingerprint set is empty; (e) the `## Coverage` table. The move leaves bodies byte-identical to the commit before it.

The pull request body has a heading `## Guard parity` and a table of every route guard, every in-handler check, and every audit action with its details, before and after. Deliberately unscoped reads and every `operatorScope()` call are rows. A guard that moves or changes is labeled a hard-stop divergence in that table. There is no pull request template in the repo. This card does not add one. QVR-79's template test, when it exists, can key on that heading. Until then, Blackhat's review is the AC16 check.

New services follow S1: `createXService(deps)` in `apps/api/src/services/<domain>/<entity>Service.ts`, verb-first methods. Existing classes are not restyled. `repositories/` stays the audit-log file it is. The door rule baselines that file. This card does not add a repository class.

### Guard (no query move)

- The handler rule and the door rule above.
- The 14-file express importer list: `equipmentImportService.ts`, `locationImportService.ts`, `opsScopeWriteTarget.ts`, `financialDashboardScope.ts`, `assistantRuntime.ts`, `AuditLogWriter.ts`, `guestAudit.ts`, `recordAuditEvent.ts`, `sessionPrincipal.ts`, `featureGuards.ts`, `nonclinicalGrantService.ts`, `operatorAccess.ts`, `resolveNonclinicalScope.ts`, `withinOrg.ts`.
- The [Session adapter](#session-adapter) commit.
- Handler allowlist (38) and middleware fingerprint list (5), the checkers, the disable grep, the config-exemption test, and the two CODEOWNERS lines.
- `docs/dev/engineering-standards.md` R3.2 status sentence, replaced by the pointer.
- `TenantScope`, `tenantScope`, `OperatorScope`, `operatorScope`, `GuestScope`, and `scopedQuery`, with their unit tests. No handler is switched to them here.
- The `layering guard` CI step.

`health.ts` is the only exemption. Slice 0 owns `DomainError`.

### Slice 0

The [Domain-error map](#domain-error-map), the `/api`-only middleware, the order snapshot, and AC2's log assertion. No controller is switched, except a test-only route that the integration test mounts and production does not. The five middleware files are untouched.

### Eligibility slice

[Eligibility slice](#eligibility-slice).

### AC21, before order 6

`routes/me.ts`: `requireOperator()` on `GET /impersonate/candidates`, `POST /impersonate`, and `DELETE /impersonate`. Handler checks stay. No query moves. The identity-freeze list does not include `routes/me.ts`.

### Orders 1–12

| Order | Moves | Service | Allowlist entries removed |
| --- | --- | --- | --- |
| 1 | `controllers/cdrPatientController.ts`, including R28's commit | `createCdrPatientService` with `listPatients`, `getPatient`, `listVisits`, `listDevices`, and `syncClinicalMeasures` | 1 |
| 2 | `controllers/cdrVisitController.ts` | `createCdrVisitService` with `listVisits` | 1 |
| 3 | `controllers/bullseyeController.ts`, `controllers/cdrNoahDeletedController.ts` | Patient load for the bullseye audit moves next to `loadBullseyeMeasureContext`. Chart lookup moves next to `listNoahDeletedRows` in `services/cdr/noahDeletedRead.ts`. That function gains `TenantScope`. It is not a new class. | 2 |
| 4 | `controllers/cdrInvoiceController.ts`, `controllers/cdrPaymentController.ts` | `createCdrInvoiceService`, `createCdrPaymentService`. Both `canPhi` defaults become required. | 2 |
| 5 | `controllers/userController.ts` | `createUserService`. Seven transaction blocks move as units. | 1 |
| 6 | `controllers/impersonationController.ts` | `createImpersonationService`. Platform-admin refusal and `IMPERSONATION_STARTED` move together. `middleware/impersonation.ts` stays. | 1 |
| 7 | `controllers/meController.ts` | `createMeService` for the session read and `setActiveOrg`. Unknown slug stays 404, then non-member stays 403. | 1 |
| 8 | `controllers/externalCredentialController.ts`, `controllers/documentController.ts` | `createExternalCredentialService` (decrypt only in `reveal`), `createDocumentService`. Storage stays `DocumentStorageService`. AC30's shared `resolveHost` is in this pull request only under the Could rule above. | 2 |
| 9 | `routes/auth.ts`, `routes/assistantAuth.ts`, `routes/assistantOauthToken.ts` | `createStaffAuthService`, `createAssistantAuthService`. Rate limiters stay on the routers. The staff error middleware stays off these routers. | 3 |
| 10 | `controllers/orgEhrConnectionController.ts` | `createOrgEhrConnectionService`. Slug lookup takes `OperatorScope`. May split into read, put, and sync pull requests if one characterization cannot cover the file. Each split deletes no allowlist entry until the fingerprint set is empty, and it deletes the fingerprints that left. | 1, when the file is clean |
| 11 | `routes/guest.ts`, `controllers/workflowsController.ts`, `routes/questionnaires.ts` | Guest methods take `GuestScope` and live under `services/guest/`. Staff workflow saves stay in `services/workflows/`. `createQuestionnairesController` moves to `controllers/questionnairesController.ts`. The route file keeps the `requireOperator()` mount. | 3 |
| 12 | `controllers/userOrgMembershipController.ts`, `controllers/authDomainController.ts`, `controllers/authDomainMembershipController.ts` | Factory methods beside the existing `UserOrgMembershipService` class. The class is not restyled. The pass-through stays. This pull request does not edit that file. Auth-domain writes go through `createAuthDomainService`. Operator routes keep `requireOperator()` and take `OperatorScope` for the unscoped reads. | 3 |

Order 3 keeps the Noah certification bar. `noahDeletedRead.ts` and `cdrNoahDeletedController.ts` stay on `noahEsCertCoverageInclude` in `apps/api/vitest.config.ts` (lines 20–21), at 90% branches via `vitest.integration.config.ts`. `cdrNoahDeletedController.test.ts` is on `noahEsCertTests` (`vitest.integration.config.ts` lines 13–15). If that test file is replaced, the same pull request points `noahEsCertTests` at the replacement and leaves the 90% branch threshold in place. That path update is the one allowed config edit. The replacement test still exercises the certification behavior the current file covers.

After order 12 the handler list has 20 paths left: the tail below. The middleware list still has 5.

### Tail (not scheduled)

These stay listed. M1 applies: their fingerprints cannot gain a member. Extraction is best effort when a later card touches the file, and that card uses the same characterization, parity table, full-body `toEqual`, and coverage table.

`orgController.ts`, `orgRelationshipController.ts`, `orgFeatureAccessController.ts`, `featureAccessInternalController.ts`, `orgLocationEhrController.ts`, `operatorBackgroundWorkController.ts`, `vcpPlannerController.ts`, `rptController.ts`, `locationController.ts`, `locationTagController.ts`, `operatingUnitController.ts`, `equipmentController.ts`, `contactController.ts`, `vendorController.ts`, `vendorContractController.ts`, `opsLicenseController.ts`, `orgProfileController.ts`.

Operator directories and the small operator slug lookups are deliberately unscoped and take `operatorScope()` when they move. They are not given an `effectiveOrgId` filter.

### Screens that call a handler this plan moves

Web, care, and apex have no data layer. They call `packages/api-client`. No screen changes in any slice. Success bodies stay byte-identical, and R28 is the only denial body that changes. Admin org routes under `/admin/orgs/:slug/clinical-review/...` render the same clinical-review components as the practice routes.

| Slice | Handler | Client | Screens |
| --- | --- | --- | --- |
| 0 | Staff `/api` error middleware. | Staff `/api` calls that today hit an unhandled throw. | No screen calls a new method. `/auth`, guest, and the NOAH ES webhook are outside this middleware. |
| Eligibility | `cdrEhrUserController` list and patch | `client.cdr` EHR-user list and patch | `UserList`, `EditEhrUserDialog`, and `EditUserDialog` on `/users` and `/admin/orgs/:slug/users`. |
| AC21, 6 | `impersonationController` via `routes/me.ts` | `client.me.listImpersonationCandidates`, `startImpersonation`, `stopImpersonation` | `ActAsUserDialog` and `ImpersonationBanner`, mounted from `ShellSelector`. `UserList` also calls `startImpersonation`. Screens: the shell on every signed-in page, `/users`, and `/admin/orgs/:slug/users`. |
| 1 | Patient list, detail, nested visits, nested devices, clinical-measures sync | `client.cdr.listPatients`, `getPatient`, nested visits and devices | `PatientList` on `/clinical-review`. `PatientDetailView`, `VisitsCard`, `DevicesCard`, `MeasuresCard` on `/clinical-review/:patientSlug`. `BullseyePatientPicker` and `BullseyeView` on `/bullseye`. `WorkflowSubjectPatientField` on `/workflows`. The sync is the operator clinical-measures action on the patient page. |
| 2 | Visit list | `client.cdr.listVisits` | `AppointmentList` on `/clinical-review/appointments`. |
| 3 | Noah-deleted list and chart. Bullseye patient load for the audit. | `client.cdr` Noah-deleted list and `getPatientNoahDeleted`. Bullseye compute and preview. | `NoahDeletedListPage` on `/clinical-review/deleted-in-noah`. `NoahDeletedSection` on the patient page and `/clinical-review/noah/:patientSlug`. `BullseyeView` on `/bullseye`. The simulator route posts measurements only and does not hit the patient query. |
| 4 | Invoice list, detail, line items. Payment list and detail. | `client.cdr.listInvoices`, `getInvoice`, line items, `listPayments`, `getPayment` | `InvoiceList` on `/clinical-review/invoices`. `InvoiceDetailView` on `/clinical-review/invoices/:invoiceSlug`. `LineItemList` on `/clinical-review/line-items`. `InvoicesCard` and `InvoiceLineItemsExpand` on the patient page. `PaymentList` on `/clinical-review/payments`. `PaymentDetailView` on `/clinical-review/payments/:paymentSlug`. `PaymentsCard` on the patient page. |
| 5 | User list, get, create, update, deactivate, home-org, invite-from-EHR | `client.users.*` except the membership methods, which are order 12 | `UserList` on `/users` and `/admin/orgs/:slug/users`. `AddUserForm`, `EditUserDialog`, `DeactivateUserDialog`. `ChangeHomeOrgDialog` on `/users/:userSlug` and the admin user page. `AssigneeSelect` and `EquipmentForm` call the user list and the EHR invite. |
| 7 | Session payload and active-org switch | `client.me` session read, `client.me.setActiveOrg` | `SelectOrgPage` on `/auth/select-org`. `ShellSelector` on every signed-in page. `useSession` on the shell. |
| 8 | Documents and external credentials, including reveal and rotate | `client.documents.*`, `client.externalCredentials.*` | `/operational/documents` (`OrgDocumentsView`). `/operational/facilities/external-credentials` (`OrgExternalCredentialsView`). `DocumentsPanel` and `ExternalCredentialsPanel` on `/operational/locations/:slug`, `/org-profile`, the location lists, `OpsLicenseList` (`/operational/licenses`), `VendorContractList` (`/operational/contracts`), `VendorList` (`/operational/vendors`), and `EquipmentManagementView`. |
| 9 | Staff OTP and assistant auth | `client.auth.otpStart`, `otpVerify`, `initiate`, `refresh` | `AuthInitiatePage` on `/auth/initiate`. `useSessionKeepAlive` on the shell. Settings → Assistant (`/settings/assistant`) links to `/auth/assistant/connect`. No staff screen calls the assistant token route. |
| 10 | Org EHR connection read, put, sync | Org EHR connection client methods used by the panels | `EhrConnectionPanel` on `/admin/orgs/:slug/ehr`. `FilePipelinePanel` on `/admin/orgs/:slug/file-pipeline`. |
| 11 | Guest claim and verify. Staff workflow assignment saves. Questionnaire admin. | `guestApi` in care and apex. `client.workflows.*`. `client.questionnaires.*` | Care `App` claim button and `GuestVerifyForm`. Apex `App` claim button, `GuestVerifyForm`, and `MarketingDownloadPage` at `/m`. Staff `/workflows` and `/workflows/:slug`. Admin `/admin/questionnaires`, `/admin/questionnaires/:slug/:version`, and the response routes under that slug. |
| 12 | Membership writes and auth-domain writes | `client.users` membership methods. `client.authDomains.*` | `UserMembershipsPanel` and `AddUserMembershipDialog` on `/users/:userSlug` and `/admin/orgs/:slug/users/:userSlug`. `AuthDomainMembershipsPanel` and `AddAuthDomainMembershipDialog` on `/admin/auth-domains/:slug`. Auth-domain list and org auth-domain page: `/admin/auth-domains` and `/admin/orgs/:slug/auth-domains`. |

Tail handlers are not moved here. Their screens stay callers of the listed files, under the fingerprint ceiling.

## Tests in and tests out

Characterization and denial tests that go through HTTP live in `tests/integration/**/*.test.ts`. That is the include list on `apps/api/vitest.integration.config.ts`, and it is what the integration job runs with `QUIVER_INTEGRATION_DB=1`. Lint and type tests live in `apps/api/src/__tests__/layering/` and run on `pnpm test`. The `layering guard` step runs `apps/api/scripts/checkLayering.ts` and `apps/api/scripts/checkIdentityFreeze.ts`.

Each `it` title begins with the criterion id. AC28 and AC29 are not given titles. Their ids are not reused.

### Tests in

| Id | File and title | Entry | Breaks if |
| --- | --- | --- | --- |
| AC1 | `qvr82Ac4OnIntegrationTree.test.ts` — "QVR-81-AC1 QVR-82-AC4 is on the integration tree" | Added in order 1. Scans `tests/integration/**/*.test.ts` and the integration include list. | No `it` title starts with `QVR-82-AC4`, or the integration include drops that tree. An extraction that changes the QVR-82-AC4 result still fails that test itself. |
| AC2 | `tests/integration/layering/staffErrorMiddleware.integration.test.ts` — "QVR-81-AC2 DomainError kinds map to problem+json, unmapped is 500" | Test route on the real `/api` stack. One throw per kind, plus an unmapped error whose message holds a synthetic SQL fragment and parameter. Full body `toEqual`. Log capture. | Middleware removed, a key's row changes, `DomainError` gains a status or a URI, the 500 body includes the stack or the message, or the log contains the SQL fragment or the parameter. |
| AC3 | `tests/integration/noah-es/noahEsWebhook.errors.test.ts` — "QVR-81-AC3 webhook errors stay empty-body 413 and 503" | Webhook POST with an oversized synthetic payload, and a synthetic handler that throws. | Webhook responses become problem documents, or a body contains error text. |
| AC4 | `layeringRule.test.ts` — "QVR-81-AC4 handler ORM calls fail, dataSource.manager.find fixture fails" | One fixture per type-aware form, plus dynamic import, `require`, barrel re-export, and the adapter import. Standards page must not contain "32 of 41". | A form is dropped, the glob shrinks to named files, or the exemption matches anything other than `health.ts`. |
| AC5, M1 | `layeringAllowlist.test.ts` — "QVR-81-AC5 added entry fails, clean entry fails, count reported" | The real checker. Insert `getRepository` into the clean appointment-type controller. Add a fingerprint. Swap a fingerprint. | An added path, an empty fingerprint set, or a new fingerprint is accepted. |
| AC6 | Same checker — "QVR-81-AC6 middleware list is separate, frozen at 5". `checkIdentityFreeze.ts` on a synthetic diff. | A sixth middleware path. A diff that names one of the five files. | The five merge into the 38, a sixth path is accepted, or a non-QVR-86 diff of a frozen file passes. |
| AC7 | `layeringDisableGrep.test.ts` — "QVR-81-AC7 every disable form fails in all three directories" | The CI grep, on copies of real files. | A directory or a disable form is missing. |
| AC8 | `servicesNoExpress.test.ts` — "QVR-81-AC8 express import and Express.Request type fail in services" | A value import, a type use, and the exception list. | The type clause is removed, the importer list grows, or the exception list has anything other than the one pass-through path. |
| AC9 | `tenantScope.test.ts` — "QVR-81-AC9 empty orgIds throws and never reaches scopedQuery" | Factory, a spy on `scopedQuery`, `@ts-expect-error` for `[]` and for a missing `nonclinical`, plus `tests/integration/layering/tenantScope.mysql.test.ts` for the unit-grant case. | `orgIds` is an unbounded array with no throw, the scope is optional, an empty list means all rows, or the units clause is dropped. |
| AC10 | `tenantScope.principal.integration.test.ts` — "QVR-81-AC10 a request naming another org can't add it to orgIds" | Order 1, then each later slice's routes. A literal `TenantScope` fails the type test. | The factory reads params, body, or query, or a single-org route receives a portfolio set. |
| AC11 | `operatorScope.test.ts` — "QVR-81-AC11 non-operator throws without route guard" | Direct call, a brand type test, and a denial on each moved operator route. | The check inside `operatorScope` is removed, or the brand is dropped. |
| AC12 | `scopedQueryOnlyDoor.test.ts` — "QVR-81-AC12 raw tenant-table query in a service fails" | Each call form, a returned `Repository`, a `query(sql)` passthrough, and a new fingerprint on the door baseline. | The check misses `EntityManager` or `.query(`, or a new file can be baselined. |
| AC13 | `@ts-expect-error` at `cdrInvoiceSerialize.ts` lines 37 and 82, and on identity-returning methods. "QVR-81-AC13 non-PHI principal gets redacted identity" in the chart and billing characterizations, using the allowed-key `toStrictEqual`. | Real chart and billing routes. | Either `canPhi = true` returns, or `canAccessPhi` becomes optional. |
| AC14 | "QVR-81-AC14 audit failure rolls back the change and fails reads closed" in each slice that moves an audit. `noAuditSkip.test.ts` greps `if (req.audit)` under `services/**` and in handlers removed from the allowlist. | Real router, forced audit failure on CI MySQL. | The audit runs after the commit, the read audit runs after the response, or a skip returns. |
| AC15 | `<area>.characterization.integration.test.ts` — "QVR-81-AC15 <area> wrong-org 404, redaction, refusal, audit" | The slice's real routes. Denial bodies use `toEqual`. Billing and chart payloads use the allowed-key `toStrictEqual`. The pull request lists the mutations and that each turned this test red. | A guard, predicate, redaction, or audit is removed, or a body changes outside R28. |
| AC16 | Reviewer check. Heading `## Guard parity`. | The pull request body. | A guard, check, or audit in the diff has no row. |
| AC17 | Allowlist file count, the `## Coverage` table, and the AC4 ban on handler `.transaction(`. | Each slice's pull request. | A slice merges out of order, an entry remains after the fingerprint set is empty, or a listed file is under 90%. |
| AC18 | `cdrChart.characterization.integration.test.ts` — "QVR-81-AC18 chart wrong-org 404 and bullseye audit resourceId" | `/api/cdr` patient, visit, and Noah-deleted routes, and the bullseye route. Orders 1–3 extend this file. Key lists included. | An `orgId` predicate is removed, including the Noah-merge survivor lookup and the measure query. |
| AC19 | `cdrBilling.characterization.integration.test.ts` — "QVR-81-AC19 billing wrong-org 404 and QVR-82 visibility parity" | Invoice and payment routes. Wrong-org is 404. The billing-name principal and the principal without that permission match QVR-82-AC4, including search by name and EHR id. Allowed keys only. | The org predicate is removed, the billing-name check or the other-demographics redaction changes, or `canPhi` is omitted. |
| R28 | Same chart file — "QVR-81-R28 sync failure detail is generic" | `syncClinicalMeasures` through the router. | The detail is the thrown message again, either exact-match arm changes, or the log contains the synthetic host, SQL, or id. |
| Eligibility | `tests/integration/cdr/ehrUsers.eligibility.integration.test.ts` — "QVR-81-AC2 ehr-users ineligible org keeps the 422 problem body" | `GET` and `PATCH /api/cdr/ehr-users`. The title carries AC2 because the body is the slice 0 map. The pin is this slice. | The 422 body gains an org id or an org type, or the status changes. |
| AC20 | `users.characterization.integration.test.ts` and `memberships.characterization.integration.test.ts` — "QVR-81-AC20 membership predicate and transactional audit" | `/api/users`, membership, and auth-domain routes. | The membership `orgId` predicate is removed, or the audit leaves the transaction. |
| AC21 | `impersonation.routes.test.ts` — "QVR-81-AC21 non-operator 403 at the router" | The three mounts. Full 403 body `toEqual`. | `requireOperator()` is removed from a mount. |
| AC22 | `impersonation.characterization.integration.test.ts` — "QVR-81-AC22 platform-admin target 403 with no audit" | Start and stop. | The platform-admin refusal or the in-service operator check is removed. |
| AC23 | `me.characterization.integration.test.ts` — "QVR-81-AC23 non-member switch refused, audit on success only" | `/api/me` and active-org. Unknown slug still 404. Both bodies `toEqual`. | The membership check is removed, the audit fires on refusal, or the unknown slug becomes 403. |
| AC24 | `credentialsDocuments.characterization.integration.test.ts` — "QVR-81-AC24 cross-org host 404 per arm, plaintext only in reveal body" | Documents and credentials, including reveal and rotate. Log capture searches for a synthetic secret. | A host arm loses its org check, decrypt moves out of reveal, `no-store` is dropped, or the reveal audit is skipped. |
| AC25 | `auth.characterization.integration.test.ts` — "QVR-81-AC25 known and unknown users share 200 and shape" | `/auth` OTP start and verify, and the assistant auth routes. One case throws on the auth router and asserts the staff middleware did not rewrite the body. | A branch returns a different status or shape, a limiter leaves the router, or `/auth` starts returning the staff problem map. |
| AC26 | `orgEhrConnection.characterization.integration.test.ts` — "QVR-81-AC26 non-operator 403, service only on operator router" | EHR connection read, put, and sync. An import-boundary test fails if a non-operator route imports the service. | `requireOperator()` or the check inside `operatorScope` is removed, or a practice or guest module imports the service. |
| AC27 | `guestPlane.boundary.test.ts` — "QVR-81-AC27 guest router imports no staff service". Plus `guest.characterization.integration.test.ts`. | `/guest` routes and the module graph. `createQuestionnairesController` lives under `controllers/`. | A staff service is imported on `/guest`, or the assignment check is removed. |
| Snapshot | `staffMiddlewareOrder.test.ts` — "QVR-81-AC2 staff identity middleware order is unchanged" | Slice 0. The three identity middleware, then routers, then the error middleware. | The order of principal, impersonation, or orgContext changes. |
| Config | `layeringConfigExemption.test.ts` — "QVR-81-AC4 eslint exemptions are health.ts only" | Parsed `eslint.config.mjs`. | Another path under the four globs is ignored. |
| AC30 | `resolveHost.test.ts` — "QVR-81-AC30 every host arm applies the scope" | Only if order 8 includes the shared helper. One synthetic cross-org row per arm. | Any arm drops its scope predicate. |
| AC31 | Not written on this card. The later card uses `opsLicense.characterization.integration.test.ts` — "QVR-81-AC31 license wrong-org 404 and unit narrowing". | Ops-license routes, when that card opens. | The applies-to org or unit predicate is removed. |

### Tests out

Mocked `getRepository` tests that only freeze call shape are replaced in the same pull request as the move and named under "Deviations from plan". They are not deleted quietly.

| Slice | Replaced or rewritten |
| --- | --- |
| 1–2, 4 | `cdrOffsetListPaging.test.ts`, `cdrPatientNestedLists.test.ts`, `cdrPatientClinicalMeasuresGate.test.ts`, `cdrStaysPracticeWide.test.ts`, `cdrVisitList.test.ts`. Paging rules that are real behavior move to the service test or the characterization. |
| 3 | `cdrNoahDeletedController.test.ts` stays on the Noah certification test list, or the list is updated to its replacement in the same pull request. `bullseyeController.test.ts` is rewritten against the service. The certification behavior in the Noah file stays covered at the 90% branch bar. |
| 5, 12 | `userOrgMembershipController.test.ts` and the users tests that mock repositories. `tests/integration/admin/users.test.ts` stays. |
| 6, 7 | `impersonationController.test.ts`, `meController.test.ts`. The middleware test mocks for `principal.ts` and `impersonation.ts` stay untouched, including through the session-adapter commit. |
| 8 | `documentController.test.ts`, `externalCredentialController.test.ts`. |
| 9 | `auth.router.test.ts` and `auth.callback.flow.test.ts` stay where they still assert router behavior the characterization does not cover. Assertions that only freeze a repository call are rewritten. |
| 10 | `orgEhrConnectionAutoSync.test.ts`, `orgEhrConnectionTest.test.ts`, `orgEhrInboundFiles.test.ts` stay as behavior tests when they hit the real service. Repository mocks inside them are rewritten. |
| 11 | `workflowsRecipientContact.test.ts` is rewritten against the service. `guestWorkflow.api.integration.test.ts` and `questionnaireCore.api.integration.test.ts` stay. |

`cdr.phiMount.test.ts` compares middleware layer counts and uses a fake `getRepository`. It is not the AC19 pin. This plan does not delete it.

## Out of this plan

- QVR-82's billing-name change, including the feature key and the allowed-key names. Order 4 copies them from QVR-82-AC4.
- QVR-86's middleware extraction, and any edit to the frozen files after the session-adapter commit.
- AC28 and AC29.
- The tail, until a later card touches a listed file.
- Web, care, apex, and ztheme source.
- `routes/health.ts`, except the commented exemption.
- Controllers that already delegate, except the eligibility rebase of `cdrEhrUserController.ts`.
- `jobs/*/run.ts`, migrations, and a new repository class. `repositories/auditLogRepository.ts` is baselined by the door rule and is not rewritten.
- A schema migration.
- A new problem-type URI. The table is the existing 19.
- A Vitest threshold edit, other than order 3's Noah certification path update.
- Terraform, AWS roles, and any live account.
