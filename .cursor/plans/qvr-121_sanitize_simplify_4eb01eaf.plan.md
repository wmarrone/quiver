---
name: QVR-121 sanitize simplify
overview: "Implement QVR-121 on feature/deident-data-rollup (PR #69) in four ordered parts (C restore fixes, A local transform mode, B simplify, D one runbook), with a short pre-flight, an ADR, and review pauses after A and after B. Each commit keeps CI green. The Linear card plus Blackhat R1 (BH121-1..10) and Bob R1 (B1/B2-121, F1-F7) fold-ins are binding. classification-map.yaml must stay byte-identical."
todos:
  - id: preflight
    content: "Pre-flight (no code): confirm local MySQL 8.0 client (mysqldump) and a throwaway MySQL server are available, record a green baseline (typecheck, lint, unit with coverage, integration), record the map SHA-256"
    status: completed
  - id: c-restore-fixes
    content: "Part C commit 1: C1 (non-local host needs DB_SSL_CA_PATH, VERIFY_IDENTITY args on mysql import), C2, C3 (drop '/' from assertLocalHost, shared localHost.ts), C7 (dbPort helper) with unit tests"
    status: completed
  - id: c5-shared-guard
    content: "Part C commit 2: C5/F5 shared integration setup file registered in vitest.integration.config.ts refusing non-local DB_HOST and quiver/quiver_dev DB_NAME; logic in unit-tested localHost.ts; src/testSetup excluded from coverage"
    status: completed
  - id: a1-extract
    content: "A1: extract sanitizeConnection(conn, opts) with lazy pepper, source label and file/s3 pack kinds; existing runPipeline tests unchanged; manifest gains source field and restore prints it"
    status: completed
  - id: a2-local-cli
    content: "A2-A7: transform --local [--pack-out] with ordered guards (host, pepper>=32B, database not quiver/quiver_dev, no AWS client, aurora/rds probes), warning and --help, 0700/0600 pack output; update packageBoundary export assertion"
    status: completed
  - id: a8-a9-tests
    content: A9 refusal unit tests (incl. SDK-constructors-throw test) and A8 real-MySQL end-to-end test (spike the seeding helper first) with all assertions and pepper determinism; add CI step
    status: completed
  - id: pause-after-a
    content: "PAUSE 1: push C and A, report to Mark, wait for go-ahead before Part B"
    status: pending
  - id: adr
    content: ADR-0019 sanitize pipeline simplification recording every item in the ADR section below, with revisit triggers; ADR index row; replace the sanitize-CMK row in the R8.7 exception register (R0.5, R8.7)
    status: pending
  - id: b1-central-key
    content: "B1: delete sanitize KMS stack and variables, pepper secret on central key, scoped IAM encryption-context conditions, bucket policy denies, terraformContents tests"
    status: completed
  - id: b2a-audit-code
    content: "B2a: auditRecord.ts (shared checks and CloneKind moved here from auditRow.ts) and the audit log group (default encryption, prevent_destroy, 365d) with writer-scoped IAM and the full Deny list on four roles, added alongside the DynamoDB path; unit tests and a Terraform test per Deny"
    status: pending
  - id: b2b-audit-switch
    content: "B2b: runPipeline writes start line (fail closed) before the clone call and final line (every outcome) in finally, plus SIGTERM aborted handler (required); object tags at upload; tests for forced failure, failed start write, teardown failure in final line"
    status: pending
  - id: b3-fetch
    content: "B3 (before B2c so every commit compiles): fetch command replacing presign (purpose record before download, fail closed, both files, SHA-256 verify via temp+rename, 0600/0700, user agent, refuses any manifest whose source is not prod-clone) with tests; swap SDK deps and lockfile; update packageBoundary export assertion"
    status: completed
  - id: b2c-remove-dynamo
    content: "B2c: delete audit_table.tf, DynamoDB IAM statements and the four DenyAuditMutation statements, auditRow.ts, dynamodb env vars and SDK deps"
    status: pending
  - id: b4-b5-clone-limits
    content: "B4/B5: remove runLock and lock table; start refuses a live run task via ListTasks; the task refuses on any quiver-sanitize-* cluster AND on any other run task (ListTasks, own task ARN from container metadata excluded, refuses if metadata unreadable), task role gets read-only ecs:ListTasks; remove snapshot fallback (cloneCluster, provenanceGate, IAM) with named error and tests"
    status: completed
  - id: b6-b8-roles-reaper
    content: "B6/B8: consolidate IAM statements keeping four roles and all explicit Denies with a test; add/confirm reaper tests"
    status: completed
  - id: b7-trim-smoke
    content: "B7: delete practiceWalk; remove byte sampling (readBytes, assertBytes, byteSampleColumns, SmokeImage.bytes, the sampled filter) but keep the includeTable single-id filter at smokeRules.ts:84 and the path helpers; delete unused pathChanges, columnChanges, excludedJsonParents; keep shape, leak, schemaCheck and guard checks"
    status: completed
  - id: b9-b10-record-plan
    content: B9 first-run record template in docs/dev (includes trail selector present, log-file validation on, retention at least 365 days); B10 remove the QVR-19/20 plan file and keep needed decisions in README
    status: completed
  - id: pause-after-b
    content: "PAUSE 2: push B, report to Mark (Terraform cannot be applied; terraform validate only), wait for go-ahead before Part D"
    status: pending
  - id: d-runbook-docs
    content: "Part D: sanitized-data-operations.md (about 6 operator steps), consumer note, README links, manifest entry + pnpm updocs, docs.test.ts update, runbook.test.ts (command blocks, recording-Proxy env check, no-'--' filter form, hygiene grep)"
    status: completed
  - id: map-hash-guard
    content: Add temporary CI step (and local per-commit check) that the classification-map.yaml SHA-256 equals the d8df8177 value
    status: completed
  - id: remove-plan-files
    content: "BH121P-4: remove this plan file (.cursor/plans/qvr-121_*.plan.md) and the old QVR-19/20 plan before merge, as the last commit after the final review"
    status: pending
  - id: final-verify-handoff
    content: Final verification (typecheck, lint, unit with coverage, integration, terraform validate, hygiene greps), push the branch, and draft the Linear comment listing commits for parts A-D for Mark to approve
    status: completed
isProject: false
---

# QVR-121: sanitize pipeline simplify, local mode, one runbook

## Ground rules (from the card and the brief)

- Branch `feature/deident-data-rollup`, head `d8df8177` (checked: local tree is on it and clean). Paths below are relative to `infra/ops/sanitize/` unless prefixed `infra/`, `docs/`, `apps/`, `.github/`.
- Do not touch `classification-map.yaml`. Its SHA-256 at `d8df8177` is `f77d9cbe...b0d87`. Check it after every commit. Add a small temporary CI step that fails on any difference, marked for removal after merge.
- The fold-in comments override the brief where they conflict. The brief says "object tags are the audit record". The card now says **CloudWatch Logs, 365 days, is the audit record**. Tags are convenience only.
- Never run `terraform apply`. Never touch prod. No account IDs, ARNs, key IDs, hostnames or secrets in new docs, comments, the synced in-app copy or commit messages. Grep before every push (BH114-1).
- Delivery: the brief asks for one commit per step and a push to the branch, so I will commit and push. I will not merge or move the Linear card. I will draft the end-of-session Linear comment (commits per part A-D) and show it to you before posting.
- Quiver done bar: this is infra and CLI tooling, so types/route/guard/api-client/UI are N/A (stated explicitly in the PR). There is no `req.audit.log` here; the run and fetch audit records below are the equivalent. Docs go through `pnpm updocs`. Every behavior change ships a test that fails without it, plus refusal and denial cases (R10.1, R10.5). The PR description states which engineering-standards rules it exercises or excepts (R9.11).

## Pre-read findings (verified against the tree, not assumed)

These constrain the build and are reflected below.

- **Coverage gate:** `vitest.config.ts` enforces `perFile` 90% lines and 90% branches over `src/**/*.ts`, excluding only `*.test.ts` and `*.integration.test.ts`. Every new source file needs unit tests that reach that bar, and integration tests do not count. A file that only integration tests exercise (for example `src/testSetup/*`) must be excluded in the config or kept tiny with its logic in a unit-tested module.
- **Package boundary test** (`src/repo/packageBoundary.test.ts`): every source file must stay at or under 500 lines and every function under 60. It also imports `presign` from `cli.ts` and asserts it is a function, so B3 must update that assertion (`fetch`, and `transform` in A2). It also asserts the integration config keeps `fileParallelism: false`.
- **Round-trip script** (`ci/realSchemaRoundTrip.sh`) reads `pack.sql.gz` and `manifest.json` written by the real-schema test's own `putBody`. Local-mode file naming therefore cannot break it.
- **Watermark:** `_sanitize_clone_watermark.source_cluster` is a free `VARCHAR(128)` and `assertWatermark` only checks the run id. A `local` source label is safe.
- **Provenance gate:** the snapshot exception is just `snapshotClusterId` and a `snapshotOk` branch in `assertCloneGroup`. Removing it is small.
- **Smoke byte sampling:** `byteSample.ts` also exports `innerKeepPaths`, `jsonExtractPath` and `parentColumn`, which the path checks in `smokeRules.ts` use. Only `byteSampleColumns`, `readBytes`, `assertBytes`, the `bytes` half of `SmokeImage` and the `sampled` filter in `extractParents` are byte sampling. The file stays; the sampling goes.
- **Central key policy:** already grants the HIPAA-prod workload account `kms:Decrypt` and the rest via `ViaService`, with Secrets Manager and CloudWatch Logs in the allowed list. No edit to the key policy is needed for the pepper or the new audit log group.
- **Exception register (R8.7):** `docs/dev/engineering-standards.md` has a row for the sanitize pepper and audit CMKs. B1 removes those keys, so that row must be removed in the same PR, or the register describes keys that do not exist.
- **Operator docs manifest test** only checks slug uniqueness, so adding the entry has no count to update.
- **Local tooling:** `terraform`, `docker` (via Colima) and `pnpm` are present. `mysql` and `mysqldump` are **not** installed, and the Docker socket was not reachable from my sandbox. The integration suite and `packDump` need a MySQL 8.0 client (`mysqldump` is version-checked) and a throwaway server on port 3306. See pre-flight.

## Pre-flight (no code, before commit 1)

- You make a MySQL 8.0 client available (for example Homebrew `mysql-client@8.0` on `PATH`) and start a throwaway MySQL 8.0 server on 3306 (and 8.4 on 3307 if the round-trip script is to be run locally). I will ask for command approval to reach Docker if needed.
- Record a green baseline: `typecheck`, `lint`, `test` (with coverage), `test:integration`. Any failure that exists before my change is noted and not mine.
- Record the map SHA-256 and `git rev-parse HEAD`.

## Rulings (Bob, Blackhat, LeBron, 2026-10-29 9:45-9:52 PM CT) folded in

The plan review is closed. No further plan review round. These rulings are binding and supersede the earlier draft wording.

- **CloudTrail data events:** option A. No Terraform trail. The runbook lists "enable S3 GetObject/PutObject data events with log-file validation and 365-day retention for the pack bucket on the org trail" as a one-time prerequisite owned by Mark. The first-run record (B9) carries one GetObject and one PutObject event id plus the BH121-3 checks (selector present, log-file validation on, retention at least 365 days). **BH121P-5:** the runbook allows no full `start` until that record shows all three.
- **Q1, one live run (send-back, now applied).** Keep the `start` check (`ecs:ListTasks` filtered by `startedBy`, reaper excluded) and keep the operator's `rds:*` Deny. The in-task check **also** calls `ecs:ListTasks` on the sanitize cluster and refuses if any **other** run task (run `startedBy`, excluding its own task ARN read from the ECS container metadata) is RUNNING or PENDING. It also refuses if the container metadata cannot be read. This is in addition to the `quiver-sanitize-*` cluster check; both may refuse. The task role gets read-only `ecs:ListTasks` scoped to the cluster. There is no "accepted race" wording anywhere. Test it.
- **Q2:** refuse on any `quiver-sanitize-*` cluster. The error names the blocking cluster and says the reaper clears expired clones hourly. A dead-reaper alarm is optional and not in scope.
- **Q3, audit-group Denies:** on all four roles (task, execution, scheduler, operator), Deny on the audit group of `logs:DeleteLogGroup`, `DeleteLogStream`, `PutRetentionPolicy`, `DeleteRetentionPolicy`, `AssociateKmsKey`, `DisassociateKmsKey`, `PutDataProtectionPolicy`, `DeleteDataProtectionPolicy`, `PutResourcePolicy`, `DeleteResourcePolicy`. Follow the `DenyAuditMutation` pattern (there are **four** existing `DenyAuditMutation` statements, in `iam.tf`, `iam_operator.tf`, `reaper.tf` and `cluster.tf`; they become the log-group Denies). `prevent_destroy` on the group. One Terraform test per Deny, plus a test for the 365-day retention.
- **BH121P-1, who writes:** only the task role writes the audit group, and only to `run/*` streams. Only the operator writes it, and only to `fetch/*` streams. The execution and scheduler roles get no write access. Test it, so the operator cannot forge run records.
- **BH121P-2, encryption:** the audit group uses CloudWatch Logs default encryption. No `kms_key_id`, no central key, no edit to the prod key policy.
- **Q4:** write the start record before the clone call, failing closed. Write the final record in `finally`. The SIGTERM "aborted" handler is **required** (delivery is still best effort). The runbook says a start line with no final line means the run failed. A reaper "reaped" line is optional and out of scope.
- **Q5, bucket policy:** (a) GetObject deny with `aws:PrincipalArn` `StringNotLike`, excluding the operator role and the existing break-glass role (identify it from the repo while doing B1; if none exists in Terraform, stop and ask Mark). (b) The task role only puts, so it has no `s3:GetObject` anywhere. (c) Deny `PutObject` when `s3:x-amz-server-side-encryption-aws-kms-key-id` is present (`...IfExists`) and is not the central key; the bucket default is SSE-KMS with the central key and bucket key on. (d) Deny `aws:SecureTransport = false` (already present; keep and test).
- **Q6 / BH121-9:** a `source: local` pack is local-only. `fetch` never pulls one from, and nothing ever uploads one to, the prod bucket. `fetch` refuses any manifest whose source is not `prod-clone`. `restore` prints the source prominently.
- **BH121P-3:** the source label is `prod-clone` everywhere, including the watermark and the manifest, replacing `quiver-prod-aurora` in the watermark call. Older packs print `unlabelled`.
- **Q7 / Bob:** keep the table filter at `smokeRules.ts:84` (the PR #69 fix for tables with no id column). Drop only the sampled filter and byte sampling. Delete the unused `pathChanges`, `columnChanges` and `excludedJsonParents`. Moving the kept helpers into a path-named module is optional.
- **Q9:** the migrate step stays real. If the seeding fallback is used, it changes only how rows are seeded, still on the migrated schema, and the PR says so plainly.
- **Q10, C3:** a leading-slash host is **refused** (fail closed, with a test), not treated as local.
- **Q11:** `SANITIZE_DB_HOST` (default `127.0.0.1`) goes through `assertLocalHost`, so it is loopback only. Local mode refuses an unset or `quiver`/`quiver_dev` database.
- **Roles:** keep four (task, execution, scheduler-invoke, operator), per BH121-6. The brief's "one task role and one operator role" line is superseded. B6 is statement consolidation plus tests that every explicit Deny survives.
- **Compile order (Bob Q8):** in B2a move the shared checks and `CloneKind` from `auditRow.ts` into `auditRecord.ts`. Do B3 (fetch replaces presign) **before** B2c, because `presign.ts` and `runPipeline.ts` import `auditRow.ts`. Every commit compiles.
- **BH121P-6:** `runbook.test.ts` also rejects literal pepper or password values in both runbook copies.
- **BH121P-4:** remove this plan file and the old QVR-19/20 plan before merge (see the last todo).
- **Hygiene scope (Bob F7):** the "no DynamoDB / presign left" grep covers code and Terraform only. The ADR and the runbook name them on purpose.

## Review pauses

1. **After C and A:** push, then stop and report. These are the security-relevant restore fixes and the local mode; they are reviewable without Terraform.
2. **After B:** push, then stop and report. Part B is mostly Terraform that cannot be applied or planned against real state locally, so `terraform fmt` and `validate` plus the contents tests are the only checks. This is the part to read most carefully.
3. **After D:** final verification, push, Linear comment draft.

I continue past a pause only when Mark says so. (The plan review is closed; the pauses are about the built code and the Terraform, not the plan.)

## Part C: restore fixes (two commits)

Files: `src/cli.ts`, `src/restore/restorePack.ts`, `src/restore/devOperator.ts`, `src/localHost.ts` (new), `src/pack/mysqldumpArgs.ts`, `vitest.integration.config.ts`, `vitest.config.ts`.

- **C1 + BH121-10:** `cli.restore` reads `DB_SSL_CA_PATH` and passes it into `restorePack` (so the doc-test Proxy sees the read). A non-local host without a CA is refused before any work. With a CA, the `mysql` import gets `--ssl-mode=VERIFY_IDENTITY --ssl-ca=...`. Extend `tlsClientArgs(caPath, mode = 'VERIFY_CA')` so mysqldump stays `VERIFY_CA`. Tests cover the refusal and the exact arg list.
- **C2:** `--dev-operator` with no value or no `@` throws before any connection or import. Unit test.
- **C3:** drop `/` from `assertLocalHost`, so a leading-slash host is refused (fail closed). Move it to `src/localHost.ts` (also used by A3 and C5). Test that a socket path is refused.
- **C7:** one `dbPort()` helper using `envOr('SANITIZE_DB_PORT', '3306')`, used by both `openDevConn` and `restore`. Empty port gives 3306. `SANITIZE_DB_PASSWORD` stays required and non-empty, and the runbook says so. Unit tests for both (F6).
- **C5 + F5:** one shared setup file `src/testSetup/localOnly.ts`, registered in `vitest.integration.config.ts` `setupFiles`. The refusal logic lives in `src/localHost.ts` (unit tested); the setup file is a few lines that call it, and `src/testSetup/**` is added to the coverage `exclude` in `vitest.config.ts`. It refuses a non-local `DB_HOST`, and also a `DB_NAME` of `quiver` or `quiver_dev` since the suite drops `DB_NAME`. No per-file copies. A test asserts the integration config registers the setup file. CI uses a local service container, so it stays green. Remove any ad hoc DROP guards already inside files. Keep `fileParallelism: false`.

## Part A: local transform mode

- **A1** (own commit, existing `runPipeline` tests unchanged apart from imports): new `src/sanitizeConnection.ts` exporting `sanitizeConnection(conn, opts)` with the body of `afterConnect`: live schema, preflight, `coverageGate`, `jsonPathWalk`, early return for `stopAfter: 'coverage'`, smoke pre-image, `writePhases`, `assertSmokeRules`, `schemaCheck`, then `packDump`. Keep it under the 60-line function cap by splitting into small named steps.
  - `opts`: `mapPath`, `determinationPath`, `getPepper: () => Promise<string>` (lazy, so `--stop-after coverage` still never reads the secret), `runId`, `asOf`, `populations`, `source` (`'prod-clone' | 'local'`), `pack: { kind: 's3', ... } | { kind: 'file', outDir }`, plus clone and dump fields. It fills a result object (`jsonWalkMs`, `smoke`, `packKey`, `packSha256`) that `runPipeline` copies into `RunState`.
  - **BH121-9 / BH121P-3:** the watermark source comes from `opts.source` (`writePhases` gets a source param; the prod default becomes `prod-clone`, so update the tests that expect the old literal). The manifest gains `source`. `restore` prints the source prominently, and `unlabelled` for older packs.
- **A2:** `transform --local [--pack-out <dir>]` in a new `src/local/transformLocal.ts`. It builds the file pack named `local-<runId>.sql.gz` and `local-<runId>.manifest.json` (dir 0700, files 0600). `transform` without `--local` is an error. Only the file pack kind is accepted. It contains no transform logic of its own. Update the `packageBoundary` export assertion to include `transform`.
- **A3-A6, every refusal before any write, in this order:**
  1. host is local (shared `localHost`)
  2. `SANITIZE_LOCAL_PEPPER` is at least 32 bytes
  3. `SANITIZE_DATABASE` is set, and is not `quiver` or `quiver_dev`
  4. no AWS client is constructed (nothing from the SDK is instantiated in this path)
  5. connect, then run only probes: `@@aurora_server_id` must fail with unknown-variable errno 1193 (any other outcome refuses); `@@hostname`, `@@version_comment` and `@@version` must not match `/rds|aurora|amazonaws/i`
- **A7:** one-line warning on start and in `--help`: "local mode is for synthetic data only; never load a prod copy into it". Add `--help` handling to `main`.
- **A9 (unit):** one test per refusal using a recording fake connection. Assert zero non-probe statements. F4 test: mock all five `@aws-sdk/client-*` constructors to throw, then run local mode successfully on a fake connection. These tests also carry the new files over the 90% per-file bar.
- **A8 (real MySQL):** new `src/sanitizeConnection.realSchema.integration.test.ts`, gated by `SANITIZE_REAL_SCHEMA=1`.
  - **Spike first.** Seeding synthetic rows into the real migrated schema means satisfying many NOT NULL columns. Before writing the assertions, build a minimal seeding helper for the six tables and confirm it inserts cleanly. If seeding proves unreasonable, fall back to the card's alternative ("seed a schema covered by the map") and say so in the PR; I do not widen scope silently.
  - It runs on a freshly migrated throwaway database. CI gets one extra step that creates `quiver_sanitize_e2e`, runs `migration:run` with that `DB_NAME`, then runs the test. It does not reuse the DB the round-trip script restores from. If the second migration is slow in CI, running it last on the same DB after the round trip is the cheaper alternative.
  - It seeds synthetic rows in `cdr_patient`, `user`, `org`, `auth_domain`, a JSON-path table and a polymorphic table. It runs `sanitizeConnection` with the file pack.
  - Assertions: DOB moved to the first of the month and capped at 90; ZIP3 below the floor is nulled; fakes match `src/smoke/fakeFormatRegex.ts`; `delete_rows` tables are empty; secrets are nulled; surrogate ids changed and foreign keys still join; non-Platform `auth_domain` rows are `*.example.com` / `cognito_native`; no `_sanitize_` table appears in the pack (gunzip and scan).
  - Determinism: reseed and run three times with pepper P, P, Q. Output is equal for P/P and different for P/Q.
  - Update the CI step to list the new file by path (never `--`). Note the card asked for "the same `DB_*` env as the existing suite"; the `SANITIZE_REAL_SCHEMA` gate is an addition because this test needs the migrated schema, and the PR says so.

## ADR and register (R0.5, R8.7)

- New `docs/adr/0019-sanitize-pipeline-simplification.md`, status Accepted, with the standard sections, costs and revisit triggers. It records:
  - Mark's acceptance of weaker separation of duties on the central key (2026-10-29), scoped by IAM conditions, the secret's resource policy and the bucket policy, with the central key policy untouched.
  - The DynamoDB lock and audit tables removed; the 14-day pack expiry; the 365-day CloudWatch run and purpose records replacing them.
  - The four-role minimum.
  - The explicit Denies plus `prevent_destroy` on the audit group, and the writer split (task writes `run/*`, operator writes `fetch/*`).
  - Byte sampling dropped (B7).
  - `fetch` replacing `presign` (no presigned URLs).
  - `--local` mode: no AWS clients, synthetic data only, and its guards.
  - The restore rule: non-local hosts need a CA plus `VERIFY_IDENTITY`.
  - The one-live-run rule (start check, plus the in-task clone and task checks).
  - Snapshot fallback deferred.
  - No map change, so no re-sign.
  - The org-trail prerequisite.
  - Revisit triggers, for example: a second operator group or any audit finding on shared-key access; a need for concurrent runs; copy-on-write unavailable on two consecutive attempts; the org-trail selector cannot be enabled.
- Add the ADR row to `docs/adr/README.md`. Remove the sanitize pepper/audit CMK row from the R8.7 exception register in `docs/dev/engineering-standards.md` in the B1 commit. Keep the `rds:DescribeDBClusters` row.
- `docs/adr/` and `docs/dev/` are not in the operator-docs manifest, so no `pnpm updocs` for these.

## Part B: simplify

**B1, central key (BH121-4, BH121-7).** Delete `infra/security-audit/sanitize_kms.tf`, the `sanitize_apply_role_arns` variable and any outputs. Remove `pepper_kms_key_arn` and `audit_kms_key_arn` from `infra/envs/sanitize/variables.tf`. Do not edit the central key policy.
- `pepper_secret.tf`: the secret is always created (no `count`), `kms_key_id = local.central_cmk_arn`. Keep the resource policy that denies everyone except the task role.
- `iam.tf`: remove the dynamic sanitize-key statements. Add a task-role `kms:Decrypt` with `ViaService = secretsmanager` and `kms:EncryptionContext:SecretARN` equal to the pepper secret's ARN. The operator's central-key decrypt gains `kms:EncryptionContext:aws:s3:arn` equal to the pack bucket's ARN.
- `distribution.tf` bucket policy (Q5): deny `s3:GetObject` with `aws:PrincipalArn` `StringNotLike` excluding the operator role and the existing break-glass role; the task role only puts and holds no `s3:GetObject` anywhere (test it); deny `PutObject` when `s3:x-amz-server-side-encryption-aws-kms-key-id` is present (`...IfExists`) and is not the central key; keep the `aws:SecureTransport = false` deny and test it. The bucket default stays SSE-KMS with the central key and bucket key on.
- Docs: remove the exception-register row (see ADR section); grep for other mentions of the sanitize pepper or audit key.
- Tests (`src/infra/terraformContents.test.ts`): `sanitize_kms.tf` is gone; the strings `pepper_kms_key_arn`, `audit_kms_key_arn` and `sanitize_apply_role_arns` appear nowhere; the pepper secret uses the central key; every central-key statement has `ViaService`. Rewrite the existing assertions that expect the sanitize keys.

**B2, audit record in CloudWatch Logs (BH121-1/2, B2-121), three commits so each stays green.**
- **B2a (additive):** new `aws_cloudwatch_log_group` for audit: 365 days, **default CloudWatch Logs encryption (no `kms_key_id`, no central key)**, `prevent_destroy`. Outputs for group name and bucket name. Writers: only the task role gets `logs:CreateLogStream` and `logs:PutLogEvents`, only on `run/*` streams; only the operator gets them, only on `fetch/*` streams; the execution and scheduler roles get no write access. All four roles get an explicit Deny on the audit group of `DeleteLogGroup`, `DeleteLogStream`, `PutRetentionPolicy`, `DeleteRetentionPolicy`, `AssociateKmsKey`, `DisassociateKmsKey`, `PutDataProtectionPolicy`, `DeleteDataProtectionPolicy`, `PutResourcePolicy`, `DeleteResourcePolicy` (the `DenyAuditMutation` pattern). The operator also gets an explicit Deny on `s3:PutObject*`, `s3:PutObjectTagging`, `s3:DeleteObject*` and `s3:PutBucket*`. Tests: one per Deny action, one for each writer boundary (operator cannot write `run/*`, task cannot write `fetch/*`, execution and scheduler cannot write), one for 365-day retention, one for `prevent_destroy`. New `src/audit/auditRecord.ts` with `@aws-sdk/client-cloudwatch-logs`: one JSON line per event to a per-run or per-fetch stream. **Move the shared checks and `CloneKind` from `auditRow.ts` into `auditRecord.ts` in this commit**, so deleting `auditRow.ts` in B2c cannot break `presign.ts` or `runPipeline.ts`. Unit tests only; nothing is wired yet.
- **B2b (switch):** `runPipeline` writes a start line before the clone call, failing closed, and a final line from the `finally` path on every run (success, failure, `--stop-after`). A SIGTERM handler writes a best-effort `aborted` final line (required). The runbook says a start line with no final line means the run failed. The final line carries the old audit-row fields plus `outcome`, `stopAfter`, teardown result and `packSha256|null`. The task sets run id, map version/hash, commit, clone kind, as-of and smoke tags on the pack and manifest at upload (`s3:PutObjectTagging` on `packs/*`). Tests: a forced failure after the clone step still writes the final line; a failed start-line write blocks the clone; a teardown failure appears in the final line.
- **B2c (remove, after B3):** delete `audit_table.tf`, the DynamoDB statements, the four `DenyAuditMutation` statements (replaced by the log-group Denies from B2a), `auditRow.ts` and its test, the dynamodb env vars, and the DynamoDB client from `RunEnv` and `cli.ts`. Update `terraformContents.test.ts` where it loops over role files asserting `dynamodb:*` Denies; those assertions become the log-group Deny assertions.

**B3, `fetch` replaces `presign`.** New `src/fetch/fetchPack.ts`; delete `src/aws/presign.ts` and its test, and remove the `pepper: ''` field.
- CLI: `fetch --run <id> --purpose <p> --out <dir>`. Env: bucket, audit log group.
- Order: `purposeCheck`; refuse if either output file exists; create the dir 0700; read the manifest first and **refuse any manifest whose `source` is not `prod-clone`** (a local or unlabelled pack is never fetched); write the purpose record (operator from `sts:GetCallerIdentity`, run id, purpose, UTC time) **before** any GetObject and fail closed; set S3 client user agent `quiver-sanitize-fetch/<runId>` for correlation; download manifest and pack to temp files at 0600 while hashing; compare SHA-256 to the manifest; rename into place only after a match.
- On failure (mismatch, partial download, any error): delete the temp files, exit nonzero, no file at the final path, and log a failure outcome line. The purpose record stays.
- Add `@aws-sdk/client-sts`. Remove `@aws-sdk/client-dynamodb`, `lib-dynamodb` and `s3-request-presigner` from `package.json` and update `pnpm-lock.yaml`. Update the `packageBoundary` export assertion.
- Tests (aws-sdk-client-mock): record-write failure means no GetObject; mismatch leaves nothing; existing-file refusal; a `local` or unlabelled manifest is refused before any record or download; file and dir modes; user agent set.

**B4, drop the lock, add the one-live-run rule (Q1, Q2).** Delete `src/isolate/runLock.ts` (and test), `lock_table.tf`, the `LockTable` statement and `SANITIZE_LOCK_TABLE`.
- `start`: `ecs:ListTasks` on the cluster, filtered by `startedBy`, and refuse if any are RUNNING or PENDING. `startRun` sets `startedBy` for run tasks, so the hourly reap task never blocks it. The operator role gets `ecs:ListTasks`, scoped to the cluster, and keeps its `rds:*` Deny.
- In the task, before the clone call, **both** checks run:
  1. `ecs:ListTasks` on the sanitize cluster, filtered by the run `startedBy`; refuse if any **other** task is RUNNING or PENDING, excluding its own task ARN read from the ECS container metadata endpoint. If the metadata cannot be read, refuse.
  2. Replace the limit-15 `assertCapacity` with a refusal when any `quiver-sanitize-*` cluster exists. The error names the blocking cluster and says the reaper clears expired clones hourly.
- The task role gets read-only `ecs:ListTasks`, scoped to the cluster. Update the `cloneCluster` tests (the old limit-15 case goes away).
- Tests: a second `start` while one is live is refused; the task refuses when another run task is live; the task excludes its own ARN; the task refuses when metadata is unreadable; the task refuses when a clone exists and names it; both refusing is fine. A Terraform test checks the task role's `ecs:ListTasks` is read-only and cluster-scoped.

**B5, defer the snapshot fallback.** In `cloneCluster.ts` remove `restoreSnapshot` and `latestSnapshotId`. When copy-on-write is unavailable, throw a named error and make no snapshot call. In `provenanceGate.ts` remove `snapshotClusterId` and the `snapshotOk` branch. Remove `rds:RestoreDBClusterFromSnapshot`, the snapshot resources and `RdsDescribeSnapshots` from IAM. `CloneKind` becomes `'clone'`. Update the asserts in `terraformContents.test.ts` and the affected unit tests.

**B6, roles.** Consolidate statements in `iam.tf`, `iam_operator.tf`, `reaper.tf` and `cluster.tf`. Keep four roles. The scheduler role keeps only `ecs:RunTask` and `iam:PassRole`. Test that all Deny statements still exist (`DenyProdTestSecrets`, `DenyProdTestRds`, `DenyIamDbAuth`, `DenyStartTask`, operator `DenyAllClusters`, plus the new log-group Denies).

**B7, trim smoke.** Delete `src/smoke/practiceWalk.ts`, its calls in `runPipeline.ts`/`sanitizeConnection.ts`, and the practice-walk tests in `edges.test.ts`, `helpers.test.ts` and `branchCoverage.test.ts`. Remove byte sampling from `smokeRules.ts` (`readBytes`, `assertBytes`, the `bytes` half of `SmokeImage`, and the `sampled` filter in `extractParents`) and `byteSampleColumns` from `byteSample.ts`. **Keep** the `includeTable` single-id-column filter (`smokeRules.ts:84`, the PR #69 fix for tables with no id column) and `innerKeepPaths`, `jsonExtractPath` and `parentColumn`, which the path checks use. Delete the unused `pathChanges`, `columnChanges` and `excludedJsonParents`. Moving the kept helpers into a path-named module is optional. Keep shape and leak checks, `schemaCheck` and the guard checks. Deleting code must not drop coverage under the per-file 90% bar; trim or move the now-orphaned tests rather than leave dead helpers.

**B8, reaper.** Code unchanged. Add or confirm tests that an expired sanitize clone is deleted, a non-sanitize or prod/test-named cluster is never touched, and teardown failure fails the run (BH121-8). Runbook notes the 2-hour TTL against the hourly reaper.

**B9, first-run record.** New `docs/dev/sanitize-first-run-record.md` as a template: date, operator, the four checks, CloudTrail event ids for the denied prod write, one GetObject and one PutObject, and the BH121-3 checks (data-event selector present for the pack bucket, log-file validation on, retention at least 365 days). No ARNs or account ids.

**B10.** `git rm .cursor/plans/qvr_19_qvr_20_sanitize_pipeline.plan.md`. Keep only the decisions the code depends on, in `README.md`. The card says to move it to Spec Docs or Linear. I cannot upload there, so save a copy first if you want one; it stays in git history. Confirm no other file links to it before deleting.

## Part D: one runbook

- New `docs/sanitized-data-operations.md` with the card's section order: who and acceptable use; prerequisites (including the org-trail data-event step); test locally first; apply once; pepper out of band; image push and digest pin; first `start --stop-after probe` plus the recorded check; `start`; `fetch`; `restore`, `--verify-only` and `--dev-operator` with the TLS rule; when a run fails; deleting a pack and local-pack handling (C6); maintenance.
  - Test locally first: a MySQL 8.0 client and a Docker MySQL server, a throwaway database created first, never `quiver_dev`, `transform --local`, and `pnpm --filter @quiver/sanitize test:integration realSchema` with no `--`. It says honestly what passing proves, including the A8 assertions, and that CI's schema gate is what proves the migrated schema.
  - The apply order moves out of `infra/envs/sanitize/README.md` into the runbook, rewritten as about six steps: apply, pepper, image digest, `start` (first with `--stop-after probe` plus the record), `fetch`, `restore --dev-operator`.
  - **BH121P-5:** the runbook allows no full `start` until the first-run record shows the org-trail data events are on, log-file validation is on and retention is at least 365 days. It says a start line with no final line in the audit log means the run failed.
  - Also covers: C4 (dev-operator links the lowest-id active Platform user; re-running re-imports), D3 restore facts (`DROP TABLE IF EXISTS`, no `CREATE DATABASE`, the database must exist, tables not in the pack are left alone, S3 key names), and the `SANITIZE_DB_PASSWORD` non-empty rule.
- `docs/dev/sanitized-data.md` becomes a short consumer note. It keeps the barrier heading, the five layers, `CloneGroupId is not an independent barrier`, the acceptable-use phrases, `--dev-operator`, `impersonation` and `classification-map.yaml`. `infra/envs/sanitize/README.md` and `infra/ops/sanitize/README.md` link to the runbook for procedure, using code-span paths.
- In-app: add `{ slug: 'sanitized-data-operations', title: 'Sanitized data — operations', sourceFile: 'sanitized-data-operations.md', group: 'operations' }` to `apps/api/src/operatorDocs/manifest.ts`, then run `pnpm updocs`. The runbook must not link to files outside the manifest (use code-span paths).
- Doc tests:
  - Update `src/docs/docs.test.ts` (the five-start-variables check now reads the runbook).
  - New sibling `src/docs/runbook.test.ts`: a command block exists for `start`, `start --stop-after probe`, `fetch`, `restore --verify-only`, `restore`, `restore --dev-operator` and `transform --local`, all in the pinned form `pnpm --filter @quiver/sanitize exec node ./dist/cli.js <cmd>`.
  - Env-var check: run each command against mocks with `process.env` swapped for a recording `Proxy`, then assert every recorded `SANITIZE_*` and `DB_*` name appears in the runbook. No regex over `cli.ts`.
  - The local-test line uses `test:integration realSchema` with no `--`.
  - Hygiene check: scan both the runbook and `apps/api/content/operator-docs/sanitized-data-operations.md` for 12-digit account ids, key UUIDs, `arn:aws` and platform domains.
  - **BH121P-6:** the same test rejects literal pepper or password values in both runbook copies (for example an assignment of `SANITIZE_LOCAL_PEPPER=` or `SANITIZE_DB_PASSWORD=` to anything other than a placeholder).

## Verification per commit

- `pnpm --filter @quiver/sanitize typecheck`, `lint`, `test` (with the coverage thresholds), and `test:integration` against the throwaway MySQL 8.0. `terraform fmt -check -recursive` and `terraform init -backend=false && terraform validate` in `infra/envs/sanitize` and `infra/security-audit` (Terraform is installed locally; CI runs the same).
- Map hash unchanged after every commit.
- Final: grep the tree and the commit messages for account ids, ARNs, key ids and hostnames. Confirm `rg` finds none of the removed names (`DynamoDB`, `SANITIZE_LOCK_TABLE`, `SANITIZE_AUDIT_TABLE`, `presign`, `sanitize_apply_role_arns`, `pepper_kms_key_arn`, `audit_kms_key_arn`) in **code and Terraform**. The ADR and the runbook name them on purpose, so they are excluded from that check.

## Items that stay with you (not buildable by me)

- Confirming option A (org-trail selector) is the trail choice.
- Written confirmation on the card or PR that no `terraform apply` has run for `infra/envs/sanitize` or the sanitize KMS in `infra/security-audit` (BH121-7).
- Enabling the S3 data events on the org trail, and filling in the first-run record after the first apply.
- Making a MySQL 8.0 client and a throwaway server available (pre-flight).
- Merge, and any Linear status move. Bob and Blackhat review the delta after I push.

## Audit flow after the change

```mermaid
flowchart LR
  start[start command] -->|"ListTasks check"| task[sanitize task]
  task -->|"ListTasks and RDS checks"| clone[clone]
  task -->|"start line, fail closed"| auditLog[audit log group 365d]
  task -->|"final line, every outcome"| auditLog
  task -->|"SSE-KMS pack plus tags"| bucket[pack bucket]
  fetchCmd[fetch command] -->|"purpose record before download"| auditLog
  fetchCmd -->|"GetObject, user agent carries run id"| bucket
  bucket -.->|"data events"| orgTrail[org trail]
```
