# Quiver Software Craftsmanship Audit

**Date:** 2026-08-20  
**Scope:** The full monorepo — `apps/api`, `apps/web`, `apps/care`, `apps/apex`, `apps/ztheme`, all of `packages/`, `infra/` Terraform, and `.github/workflows`  
**Lens:** SOLID, DRY, adherence to the stated security and architecture posture, Addy Osmani's API and interface design guidance, and the Twelve-Factor App  
**Depth:** Structural and design review. Security findings live in [audit.md](audit.md), UI and accessibility in [audit-ui.md](audit-ui.md), and authorization mechanics in [access-control-audit.md](access-control-audit.md); this document does not duplicate them and cross-references where a craftsmanship defect is the root cause of one.  
**Method:** Static analysis against the live tree, with counts measured rather than estimated. Findings are labeled **Confirmed** where the code was read directly and **Needs Verification** otherwise.

**Convention — this is a live open-findings document.** Findings confirmed remediated are **deleted**, not struck through. History lives in git (`git log --follow docs/dev/craftsmanship-audit.md`). A finding that reappears is filed under a **new** ID, so IDs are never reused.

**Related:** [engineering-standards.md](engineering-standards.md) is the companion charter — the rules a reviewer can cite by number. Every finding here maps to at least one rule there. Both are reached from [AGENTS.md](../../AGENTS.md), which is the entry point and names the charter as the live contract for code structure; this audit is a findings log, not a contract, so do not implement new behavior from it.

---

## Framing: what is deliberately not a finding

Three architectural choices are **fixed constraints**, not defects, and this audit judges the code against them rather than against a generic ideal.

1. **The monorepo is intentional and permanent.** Nothing here recommends splitting the repository. Shared types, a shared client, and a shared component library in one tree are the reason `packages/types` can be the single source of truth for a feature catalog that both the API and four frontends agree on. Findings about package boundaries are about making those boundaries _legible_, never about extracting them into separate repositories.

2. **Multiple deploy targets are a business and technical requirement.** One repository producing an API image, four independently hosted SPAs, and a scheduled precompute task is correct for this product. Twelve-Factor is therefore applied as **per-deployable discipline** — each artifact should have explicit config, stateless processes, and clean shutdown — and never as a mandate to split the repo or to make every deployable identical.

3. **Microservices are not a goal.** The API is a single Express application by choice. Findings about `apps/api` internals are about layering _within_ that application — thin controllers, services that own rules — not about decomposing it. This audit makes **no** recommendation to move work into a separate service or to introduce a queue.

4. **Cost is a constraint, and "good" often beats "best."** A recommendation that consumes a quarter of a small team's capacity is not a good recommendation, however correct it is in the abstract. Where a simpler option meets the requirement, this audit recommends the simpler option, and where the team has already made that call deliberately, the audit records it as an accepted tradeoff rather than filing it as a defect. The register lives in [engineering-standards.md](engineering-standards.md) § R0.

   This has one hard boundary, and it is worth stating because it is where the most serious finding in this document sits: a cheaper design may be less scalable, less elegant, or more manual, but it **may not lose data quietly**. When the audit says a cheap option is unacceptable, it is always because its failure mode is invisible — not because a more sophisticated design exists.

Where a stated internal rule is the yardstick, it is quoted rather than invented. The infrastructure findings measure against `.cursor/rules/aws-hipaa-cloud.mdc`: HIPAA workloads in `us-east-2` / `us-west-2`, S3 encrypted with the central CMK rather than SSE-S3, no `Resource: *` in IAM policies without necessity, and IAM roles rather than users or access keys.

---

## Executive summary

Quiver is a well-built codebase with an unusually strong foundation and a consistent, identifiable failure mode: **excellent primitives with incomplete enforcement.** The pattern recurs at every layer. `packages/tsconfig/base.json` is strict, and no frontend app extends it. ESLint has `react-hooks` and `jsx-a11y` configured, and two of four apps are outside the glob that applies them. `sendProblem` implements RFC 7807 correctly, and there is no error middleware to guarantee it is reached. `packages/types` is a real single source of truth, and `packages/api-client` re-exports all of it so every type has two import paths.

The highest-value findings are cheap. Four of the six High-severity items are configuration edits rather than refactors: adding `strict` to four tsconfigs (CRAFT-001), extending two ESLint globs (CRAFT-002), removing a cross-environment fallback in one config default (CRAFT-005), and replacing two `AdministratorAccess` attachments (CRAFT-024). Together those close roughly 86,000 lines of non-strict TypeScript, two apps with no hooks or accessibility linting, a latent production misroute, and a direct contradiction of the repository's own AWS rules.

The genuinely structural work is concentrated in three places. `apps/api` has inverted its intended layering: 32 of 41 controllers (78%) talk to TypeORM directly while `apps/api/src/repositories/` contains exactly one file, and eight controllers exceed 800 lines (CRAFT-009). `CdrHarvestService` is 1,837 lines with three parallel switches on the same discriminant, so adding a harvest kind means editing at least three sites in one class (CRAFT-010). And `apps/care` and `apps/apex` are the same application twice — six files each, five byte-identical, with `App.tsx` differing by exactly two lines out of 392 (CRAFT-015).

The most consequential finding is not a defect in isolation. CDR harvest runs in-process on the web-serving tasks — a deliberate, accepted tradeoff — but it is launched with no handle, and the shutdown handler closes the database connection without knowing a harvest is running. So a deploy mid-harvest does not merely interrupt a PHI ingest, it pulls the connection out from under it, leaving a run marked neither complete nor failed with no alert (CRAFT-026). The fix is not a queue and a worker service; it is making shutdown aware of in-flight runs — a run registry and one shutdown path, no new infrastructure. It is the one place where a craftsmanship issue has direct data-integrity consequences for clinical data.

| Severity      | Count  |
| ------------- | ------ |
| Critical      | 0      |
| High          | 7      |
| Medium        | 17     |
| Low           | 7      |
| Informational | 1      |
| **Total**     | **32** |

There are no Critical findings. Nothing in this audit is an exploitable vulnerability or an active data-loss bug; the security posture is audited separately and, as of the same date, has no open High findings either.

Two areas came in materially **better** than the audit expected and are worth stating up front, because both were flagged as suspected problems and disproved. Edge validation is broadly adopted — 39 of 41 controllers validate with Zod or shared schemas, so CRAFT-014 is a Low about residual gaps rather than a systemic hole. And production infrastructure is genuinely well protected: Aurora, the ALB, and the Cognito pool all carry deletion protection, the documents bucket cannot be force-destroyed, and `infra/envs/prod/README.md` documents the arrangement deliberately (CRAFT-028 is a narrow gap about forced _replacement_, not about missing protection).

---

## Baseline metrics

Measured 2026-08-20 with `rg --stats` and `wc`, excluding `node_modules` and build output.

| Measure                                                | Value                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| TypeScript / TSX                                       | 217,565 lines across 1,603 files                             |
| — `apps/api`                                           | 103,903 lines                                                |
| — `apps/web`                                           | 67,035 lines                                                 |
| — `apps/care` + `apps/apex`                            | 594 lines **each**, of which 5 of 6 files are byte-identical |
| Terraform                                              | 7,832 lines across 145 files                                 |
| Test files                                             | 354                                                          |
| Controllers in `apps/api`                              | 41, of which 32 (78%) use TypeORM directly                   |
| Controllers validating at the edge                     | 39 of 41                                                     |
| Files in `apps/api/src/repositories/`                  | 1                                                            |
| Controllers over 800 lines                             | 8 (largest: `vendorContractController.ts` at 1,170)          |
| `: any` in `apps/api/src`                              | 5                                                            |
| `any` in frontend code                                 | 0                                                            |
| `console.*` in `apps/api/src`                          | 77                                                           |
| `@quiver/core-ui` deep subpath imports                 | 1,162                                                        |
| `export` statements in `packages/core-ui/src/index.ts` | 4                                                            |
| Bare `@quiver/core-ui` imports in `apps/web`           | 0                                                            |
| `process.env` reads outside `config/env.ts` (non-test) | 47 across 15 files                                           |
| Frontend tsconfigs setting `strict`                    | 1 (`apps/ztheme/tsconfig.node.json`, a build-tooling config) |

Two figures deserve emphasis because they are the audit in miniature. **Zero `any` in frontend code** alongside **zero frontend apps compiling in strict mode** means the team writes careful TypeScript without the compiler verifying it. And **1,162 deep imports against 4 public exports** means `packages/core-ui` has a public API that essentially nothing uses.

---

## Architecture: layering and deploy targets

```mermaid
flowchart TD
  subgraph pkgs["packages/ — shared, no app may be imported by these"]
    types["@quiver/types<br/>schemas, feature catalog, normalizers"]
    client["@quiver/api-client<br/>typed fetch layer"]
    ui["@quiver/core-ui<br/>design system + primitives"]
    cfg["@quiver/tsconfig · eslint-config<br/>strict baseline"]
  end

  subgraph apps["apps/ — deployables"]
    api["apps/api<br/>Express + TypeORM"]
    web["apps/web<br/>staff SPA"]
    care["apps/care<br/>guest SPA"]
    apex["apps/apex<br/>guest SPA"]
    ztheme["apps/ztheme<br/>design showcase"]
  end

  subgraph targets["deploy targets"]
    ecs["ECS Fargate service<br/>API + in-process harvest"]
    sched["ECS scheduled task<br/>precompute"]
    cdn["CloudFront + S3<br/>static SPAs"]
  end

  types --> client
  types --> api
  types --> ui
  client --> web
  client --> care
  client --> apex
  ui --> web
  ui --> ztheme
  cfg -.->|"extended by packages, not by apps — CRAFT-001"| apps

  api --> ecs
  api --> sched
  web --> cdn
  care --> cdn
  apex --> cdn
  ztheme --> cdn

  care -.->|"duplicate of — CRAFT-015"| apex
  ui -.->|"1,162 deep imports bypass the 4-export public API — CRAFT-019"| web
  client -.->|"re-exports all of types — CRAFT-021"| types
```

The solid edges are the intended architecture and they are sound: types flow down, apps never import each other, and each deployable is built from shared packages. Every dashed edge is a finding. Read together they say the layering is right and the boundaries are not enforced.

---

## Findings

Findings are grouped by theme and ordered by severity within each group.

---

### CRAFT-001 — No frontend app compiles in strict mode

- **Severity:** High
- **Category:** Correctness gate
- **Location:** [`apps/web/tsconfig.app.json`](../../apps/web/tsconfig.app.json), [`apps/care/tsconfig.app.json`](../../apps/care/tsconfig.app.json), [`apps/apex/tsconfig.app.json`](../../apps/apex/tsconfig.app.json), [`apps/ztheme/tsconfig.app.json`](../../apps/ztheme/tsconfig.app.json) — none sets `strict`, and none extends [`packages/tsconfig/base.json`](../../packages/tsconfig/base.json), which does
- **Issue:** The repository has a strict TypeScript baseline in `@quiver/tsconfig` and `apps/api` plus every package extends it. All four frontend applications define their compiler options locally and omit `strict`, so roughly 86,000 lines of React compile without `strictNullChecks`, `noImplicitAny`, or `strictFunctionTypes`. `apps/web/tsconfig.json` is a references-only file, so nothing reintroduces strictness at a higher level.
- **Impact:** The largest and most user-facing part of the codebase has the weakest type checking. `strictNullChecks` is the material loss: an API field that becomes nullable is a compile error in `apps/api` and silently renders "undefined" in `apps/web`. This is also the mechanism by which AUDIT-018's unvalidated response casts become invisible — the cast asserts a type the compiler was never going to check the use of anyway.
- **Evidence:** `strict` appears in exactly one file under `apps/*/tsconfig*.json`: `apps/ztheme/tsconfig.node.json`, which configures Vite's own build tooling rather than application code. Grep across all four app tsconfigs confirms no `extends` of the shared base.
- **Recommended fix:** Make each `tsconfig.app.json` extend `@quiver/tsconfig/base` and delete the duplicated options. Expect a large error count on first run; the tractable path is to enable `strict` app by app, starting with `apps/care` and `apps/apex` (594 lines each, so effectively free), then `apps/ztheme`, then `apps/web` behind a temporary `// @ts-expect-error` budget that only shrinks. Do not add `strict` and then suppress with `any` — the frontend currently has zero `any` and that is worth protecting.
- **Confidence:** Confirmed

---

### CRAFT-002 — `react-hooks` and `jsx-a11y` never run on `apps/care` or `apps/apex`

- **Severity:** Medium
- **Category:** Correctness gate
- **Location:** [`eslint.config.mjs`](../../eslint.config.mjs) lines 14–18 — the React-specific block's `files` glob lists `apps/web/**` and `apps/ztheme/**` (plus the core-ui package) and omits `apps/care` and `apps/apex`
- **Issue:** The repository configures `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y` and applies them by glob. Two of the four React applications fall outside that glob, so they are linted only by the base TypeScript rules.
- **Impact:** The two apps with no hooks linting are the **unauthenticated, patient-facing guest intake SPAs** — the surface where a stale-closure bug or a missing dependency array would affect patients mid-questionnaire, and where an accessibility defect reaches the least technical users. `GuestVerifyForm.tsx` is exactly the kind of form `jsx-a11y` exists to check.
- **Evidence:** `eslint --print-config apps/care/src/App.tsx` reports 446 active rules with **0** `react-hooks/*` and **0** `jsx-a11y/*` among them.
- **Recommended fix:** Add `apps/care/**/*.{ts,tsx}` and `apps/apex/**/*.{ts,tsx}` to the existing glob. Better, invert the pattern: apply the React config to `apps/**` and opt _out_ the one non-React target, so a fifth frontend is covered by default rather than by remembering to edit a list. This is a two-line change; CRAFT-015 would make it moot for these two apps specifically, but the inverted glob is the durable fix.
- **Confidence:** Confirmed

---

### CRAFT-003 — No coverage thresholds anywhere, despite 354 test files

- **Severity:** Medium
- **Category:** Correctness gate
- **Location:** [`apps/api/vitest.config.ts`](../../apps/api/vitest.config.ts) — no `coverage` block; no `thresholds` configuration in any workspace vitest config
- **Issue:** The repository has substantial, genuinely good test coverage — 354 test files, including integration tests against entities and focused unit tests for the CDR adapters. None of it is measured. There is no coverage reporter configured and no threshold that can fail a build.
- **Impact:** Coverage cannot regress detectably. A large refactor that quietly drops a test file, or a new controller shipped with no tests at all, produces a green build indistinguishable from a well-tested one. The risk is highest exactly where this audit found the most structural debt: the 800-plus-line controllers are the least tested and the most likely to be edited under time pressure.
- **Evidence:** `vitest.config.ts` for `apps/api` defines `environment` and `setupFiles` only. Grep for `thresholds` or `coverage` across all vitest configs returns nothing.
- **Recommended fix:** Add a `coverage` block with `provider: 'v8'` and thresholds set to the **current measured value**, not an aspirational one, then ratchet toward the **90% target** in R10.3. Setting a threshold below where you already are is the only way to adopt this without a flag day; setting it at 90% on day one just means someone disables it. Use per-directory thresholds so `src/services/` and `src/cdr/` — where the domain rules live — carry a higher bar than controllers.

  One caveat that matters more than the number: a coverage gate alone will green-bar a suite that asserts nothing. Pair it with R10.1 (a behavior change ships with a test that would have failed without it) and R10.2 (test the requirement, not the implementation), or the metric will be satisfied by tests that cannot fail. Tests are cheap here, which is exactly why 90% is a reasonable bar rather than an ambitious one.

- **Confidence:** Confirmed

---

### CRAFT-004 — `format:check` exists but is not a CI gate

- **Severity:** Low
- **Category:** Correctness gate
- **Location:** [`package.json`](../../package.json) line 23 defines `"format:check": "prettier --check ."`; no workflow under [`.github/workflows/`](../../.github/workflows) invokes it
- **Issue:** Prettier is configured, `.prettierrc.json` and `.editorconfig` are committed, and a check script exists. Nothing runs it automatically.
- **Impact:** Minor and self-limiting — formatting drift produces noisy diffs that obscure real changes in review, and it makes the "is this line actually different?" question harder than it should be during audits like this one.
- **Evidence:** The script is present in the root `package.json`; grep for `format:check` across `.github/workflows/` returns no matches.
- **Recommended fix:** Add `pnpm format:check` to the lint job. It is fast, deterministic, and has no false positives. If the current tree is not clean, run `pnpm format` once as a single mechanical commit first so the gate starts green.
- **Confidence:** Confirmed

---

### CRAFT-005 — A config default couples test and production guest domains, and resolves by substring

- **Severity:** High
- **Category:** Configuration / Twelve-Factor
- **Location:** [`apps/api/src/config/env.ts`](../../apps/api/src/config/env.ts) lines 166–167 (the fallback list), 177–187 (`getGuestCareBaseUrl` / `getGuestApexBaseUrl`), 204 (delivery-app dispatch) · [`infra/envs/prod/ecs_service.tf`](../../infra/envs/prod/ecs_service.tf) line 94 · [`infra/envs/test/ecs_service.tf`](../../infra/envs/test/ecs_service.tf) lines 91–93
- **Issue:** Two defects compound. First, the hardcoded fallback for `GUEST_APP_ORIGINS` lists **both** environments' domains in one string: `care.arwaud.com` and `apex.arwaud.com` (test) alongside `care.arrowaud.io` and `apex.arrowaud.io` (production). Second, `getGuestCareBaseUrl()` picks a base URL out of that list by substring match — `origins.find((o) => o.includes('care.'))` — so it returns whichever care-ish origin appears first, which in the fallback ordering is the **test** domain.

  Production is correct today only because its task definition sets `GUEST_APP_ORIGINS` explicitly. Note the asymmetry: test sets all three variables (`GUEST_APP_ORIGINS`, `GUEST_CARE_BASE_URL`, `GUEST_APEX_BASE_URL`) while prod sets only `GUEST_APP_ORIGINS`, so prod depends on the substring resolution path that test bypasses.

- **Impact:** If `GUEST_APP_ORIGINS` were ever unset or misspelled in the production task definition, production guest magic links would be minted pointing at the **test** domain. Those links carry PHI-bearing workflow packets. The failure is silent — the API boots, the links generate, and they simply go to the wrong environment. That a production code path falls back to a test hostname is the specific problem; Twelve-Factor's separation of config from code exists to make this shape impossible.
- **Evidence:** The fallback string at line 167 contains all four hostnames. `getGuestCareBaseUrl` at 185 uses `.includes('care.')` over that list with no environment awareness. `terraform` for prod sets one of the three variables; test sets all three.
- **Recommended fix:** Three changes, in order of value. **(1)** Remove production hostnames from any code default — the fallback should be localhost-only, so a missing variable fails visibly in a deployed environment instead of silently resolving to a real domain. **(2)** Replace substring matching with explicit configuration: prod should set `GUEST_CARE_BASE_URL` and `GUEST_APEX_BASE_URL` the way test already does, and the getters should read them directly. **(3)** Fail boot in non-dev environments when they are absent (see CRAFT-006). The substring match is the part most likely to surprise someone later, because it works correctly right up until the origin ordering changes.
- **Confidence:** Confirmed (code and both environments' Terraform read directly)

---

### CRAFT-006 — No boot-time config validation; 47 `process.env` reads bypass `config/env.ts`

- **Severity:** Medium
- **Category:** Configuration / Twelve-Factor
- **Location:** [`apps/api/src/config/env.ts`](../../apps/api/src/config/env.ts) is the intended accessor; 47 `process.env` reads across 15 non-test files go around it, including [`apps/api/src/db/data-source.ts`](../../apps/api/src/db/data-source.ts) lines 167–179
- **Issue:** There is no schema validation of the environment at startup. The API boots with any combination of variables and discovers problems lazily, at the first request that needs one. The repository already depends on Zod and already uses it for request validation, so the tool for this is present and idiomatic here. Meanwhile `config/env.ts` is a convention rather than a boundary — a third of the files that need configuration read `process.env` directly.
- **Impact:** Misconfiguration surfaces as a runtime 500 on an unrelated request rather than a failed deploy. This is the mechanism behind three other findings: AUDIT-019 (`TRUST_PROXY` unset degrades rate limiting silently), CRAFT-005 (a missing guest origin resolves to the test domain), and CRAFT-008 (environment-specific defaults mask absent config). All three would be caught at boot by one schema.
- **Evidence:** No Zod schema or assertion block in `config/env.ts`; 47 direct `process.env` occurrences in 15 non-test source files.
- **Recommended fix:** Define one Zod schema for the whole environment, parse it once at startup, and exit non-zero on failure with the list of problems. Make the parsed object the only export, so `process.env` outside that module becomes a lint error. Mark variables required per environment rather than globally — `TRUST_PROXY` and the guest base URLs are required in test and prod and optional in dev. A `no-restricted-properties` ESLint rule on `process.env` outside `config/` prevents regression.
- **Confidence:** Confirmed

---

### CRAFT-007 — `.env.example` omits 34 variables the code reads

- **Severity:** Medium
- **Category:** Configuration / Twelve-Factor
- **Location:** [`apps/api/.env.example`](../../apps/api/.env.example) against the set of variables read across `apps/api/src`
- **Issue:** The example environment file has drifted well behind the code. Missing families include `SESSION_*`, `SUNO_*` (the EHR integration), `GUEST_*`, `TRUST_PROXY`, and `TOKEN_ENCRYPTION_KEY` — 34 variables in total.
- **Impact:** `.env.example` is the de facto onboarding document for local setup, so a new engineer's first experience is a sequence of runtime failures with no list of what is missing. `TOKEN_ENCRYPTION_KEY` is the sharpest case: it is now load-bearing for refresh-token encryption at rest (AUDIT-009), and an undocumented, unset encryption key is the kind of thing that gets worked around locally in ways that leak into a deployed environment.
- **Evidence:** Set difference between variables referenced in `apps/api/src` and keys present in `.env.example`.
- **Recommended fix:** Regenerate `.env.example` from the CRAFT-006 schema so it cannot drift again — if the schema is the single declaration, the example file becomes a build artifact rather than a hand-maintained list. Include every variable with a safe placeholder, and mark which are required in which environments. Never commit real values; the file is committed, so a placeholder that looks like a real key is worse than an obviously fake one.
- **Confidence:** Confirmed

---

### CRAFT-008 — Environment-specific knowledge baked into code defaults

- **Severity:** Medium
- **Category:** Configuration / Twelve-Factor
- **Location:** [`apps/api/src/config/env.ts`](../../apps/api/src/config/env.ts) — AWS region `us-east-2` (line 6), `https://prod.suno.tech` (line 131), `noreply@arrowaud.io` (line 235), plus the guest origins covered by CRAFT-005 (line 167)
- **Issue:** Several defaults encode facts about specific deployed environments: a region, a production vendor endpoint, and a production sender address. Twelve-Factor's config principle is that anything varying between deploys lives in the environment; a default that names production is config that has leaked into code.
- **Impact:** Lower than CRAFT-005 because these are individually benign and mostly correct. The region default is even aligned with the HIPAA rule requiring `us-east-2` or `us-west-2`. The real cost is that each one is a place where an unset variable produces plausible-looking wrong behaviour instead of an error — a test environment silently emailing from the production sender, or a local run reaching the production Suno endpoint.
- **Evidence:** The four literals cited above, read directly.
- **Recommended fix:** Keep the region default, since it encodes a compliance constraint rather than an environment fact, and document it as such in the charter. Make `SUNO_BASE_URL` and the sender address required in non-dev environments via the CRAFT-006 schema, and default them to obviously non-production values (or nothing) in dev. The test for whether a default is acceptable: if it were used by accident in the wrong environment, would anyone notice? `us-east-2` yes, `noreply@arrowaud.io` no.
- **Confidence:** Confirmed

---

### CRAFT-009 — Controllers own persistence; the repository layer is one file

- **Severity:** High
- **Category:** SOLID — Single Responsibility, Dependency Inversion
- **Location:** [`apps/api/src/controllers/`](../../apps/api/src/controllers) (41 files, 17,575 lines) against [`apps/api/src/repositories/`](../../apps/api/src/repositories), which contains exactly one file, `auditLogRepository.ts`
- **Issue:** The intended layering — HTTP concerns in controllers, domain rules in services, persistence behind repositories — exists in directory form but not in practice. **32 of 41 controllers (78%)** reference `AppDataSource`, `getRepository`, or `createQueryBuilder` directly, so a typical controller parses the request, authorizes, builds a query, maps entities to DTOs, and formats the response in one function. Eight controllers exceed 800 lines: `vendorContractController.ts` (1,170), `documentController.ts` (1,019), `externalCredentialController.ts` (1,008), `opsLicenseController.ts` (992), `locationController.ts` (943), `userController.ts` (878), `equipmentController.ts` (809), `orgEhrConnectionController.ts` (804).
- **Impact:** Three concrete costs. **Testing** — a domain rule reachable only through an Express handler needs a request, a response, and a live TypeORM connection to exercise, which is why the largest controllers are the least covered. **Duplication** — with no repository to hold a scoped query, the same org-scoping and soft-delete filters get rewritten per call site, and CRAFT-011 and CRAFT-012 are direct consequences. **Authorization risk** — this is the layer where org scoping is enforced, and 32 independent query-building sites is 32 chances to forget a `WHERE org_id = ?`. That is the same class of defect the access-control audit tracks as row-scope enforcement; a repository that cannot construct an unscoped query would make it structurally impossible rather than a matter of reviewer vigilance.
- **Evidence:** File counts and line counts measured directly; `rg -l 'AppDataSource|getRepository|createQueryBuilder' apps/api/src/controllers/` returns 32 of 41 files.
- **Recommended fix:** Do not attempt a sweeping refactor. [`cdrAppointmentTypeController.ts`](../../apps/api/src/controllers/cdrAppointmentTypeController.ts) is already the shape to generalize — thin handler, service owns the rules — so promote it to the documented reference implementation in the charter. Then adopt a **ratchet**: new controllers must be thin, and any existing controller being _substantially_ edited gets its persistence extracted first. Start with the org-scoped read path, since a single `scopedRepository(orgId)` helper removes the most duplicated and most security-relevant code. Address the eight 800-line controllers only as their features are touched.
- **Confidence:** Confirmed

---

### CRAFT-010 — `CdrHarvestService` is closed to extension: three parallel switches on one discriminant

- **Severity:** High
- **Category:** SOLID — Open/Closed, Single Responsibility
- **Location:** [`apps/api/src/services/cdr/CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts), 1,837 lines. `switch (kind)` at lines 231 (`hashForKind`), 1329, and 1358, plus the `HARVEST_ORDER` array at 113 and `ALL_KINDS_FOR_SUMMARY` at 124, plus the `isIncrementalKind` predicate at 189
- **Issue:** `HarvestKind` is the discriminant for the whole EHR ingest pipeline, and the behaviour keyed off it is spread across at least five locations inside one class rather than living with each kind. Adding a harvest kind means editing the union at line 85, both ordering arrays, the incremental predicate, and three separate switch statements — with no compiler guarantee you found them all unless every switch is exhaustive over the union.
- **Impact:** This is the highest-traffic integration path in the system and the one that moves PHI out of the EHR. The failure mode is a partially-registered kind: it appears in `HARVEST_ORDER` and runs, but is missed by `hashForKind`, so change detection silently misbehaves and either re-ingests unchanged data or skips changed data. That is a data-correctness bug in clinical data with no loud symptom. The 1,837-line class also concentrates the risk — it is simultaneously orchestrator, hasher, state machine, and persistence caller.
- **Evidence:** Line numbers above read directly from the file; `HarvestKind` union defined at line 85 and referenced at 99, 154, 230, 915, 1326, 1349.
- **Recommended fix:** Invert the shape — one module per harvest kind implementing a small interface (`hash(payload)`, `fetch(window)`, `isIncremental`, `order`), and a registry the orchestrator iterates. The orchestrator then contains no `switch` on kind at all, and adding a kind is one new file plus one registry entry. This is a genuine refactor, so do it in two steps: first extract the three switches into a single `HarvestKindDescriptor` lookup table (mechanical, low risk, immediately removes the "edit three sites" problem), then move each descriptor next to its adapter. As an interim guard, make every switch exhaustive with a `never` fallback so the compiler catches a missing kind today.
- **Confidence:** Confirmed

---

### CRAFT-011 — Host-resolution switch trees duplicated across two controllers

- **Severity:** Medium
- **Category:** DRY
- **Location:** [`apps/api/src/controllers/documentController.ts`](../../apps/api/src/controllers/documentController.ts) `switch (hostType)` at lines 134 and 255 · [`apps/api/src/controllers/externalCredentialController.ts`](../../apps/api/src/controllers/externalCredentialController.ts) `switch (hostType)` at lines 120 and 206
- **Issue:** Both controllers implement the same polymorphic concern — given a `hostType` and an id, resolve the owning entity, verify it belongs to the caller's org, and produce a label — as a `switch` over host types, twice each, for a total of four near-identical trees.
- **Impact:** A new attachable host type requires finding all four sites, and the org-ownership check is _inside_ each branch, so a missed branch is a cross-org read rather than a crash. This is the DRY violation with the clearest security consequence in the audit, and it is a direct symptom of CRAFT-009 — with no repository layer, there is nowhere for "resolve and scope a host" to live except inline.
- **Evidence:** The four `switch (hostType)` statements at the cited lines.
- **Recommended fix:** Extract one `resolveHost(hostType, id, orgId)` helper returning a discriminated result, and have both controllers call it. Make org scoping a required parameter rather than something each branch remembers, so the unscoped variant is not expressible. A registry keyed by host type is the natural end state, and it composes with the CRAFT-010 descriptor pattern.
- **Confidence:** Confirmed

---

### CRAFT-012 — Ops-scope "applies to" orchestration copy-pasted across three controllers

- **Severity:** Medium
- **Category:** DRY
- **Location:** [`apps/api/src/controllers/vendorContractController.ts`](../../apps/api/src/controllers/vendorContractController.ts), [`apps/api/src/controllers/opsLicenseController.ts`](../../apps/api/src/controllers/opsLicenseController.ts), [`apps/api/src/controllers/equipmentController.ts`](../../apps/api/src/controllers/equipmentController.ts) — the three largest operational controllers, at 1,170 / 992 / 809 lines
- **Issue:** All three entities share an "applies to" scope model (org-wide, operating unit, specific locations) and each controller reimplements the same sequence: validate the scope shape, reconcile the join rows against the submitted set, and re-derive the effective location list.
- **Impact:** Behavioural drift between entity types that users experience as inconsistency — a scope edit that correctly removes stale rows for equipment but leaves an orphan for licenses. Because the reconciliation also determines who can _see_ a record, drift here has authorization-adjacent effects. The three controllers being the three largest is not a coincidence; this shared concern is a meaningful fraction of each one's bulk.
- **Evidence:** Structural comparison of the scope-handling regions of the three controllers, which follow the same shape with entity-specific names.
- **Recommended fix:** One `OpsScopeService` owning validate, reconcile, and resolve, parameterized by the join entity. All three controllers then call three methods instead of carrying the logic. This is the highest-leverage single extraction available in `apps/api`: it removes the most duplicated lines and directly shrinks the three worst controllers.
- **Confidence:** Needs Verification (the pattern is clearly parallel across all three; the exact overlapping line ranges were not enumerated)

---

### CRAFT-013 — No central error middleware, so RFC 7807 compliance depends on every handler remembering

- **Severity:** Medium
- **Category:** SOLID — Single Responsibility; API consistency
- **Location:** No `ErrorRequestHandler` or four-argument `app.use` anywhere in `apps/api/src`; `sendProblem` used at **629** call sites; **0** `next(err)` calls in controllers against 158 service-level `throw`s
- **Issue:** The repository has a correct RFC 7807 implementation and uses it heavily — 629 call sites is real adoption, not a token helper. What is missing is the backstop. With no error middleware, an exception thrown below the controller (or any path where a `try`/`catch` is absent or incomplete) falls through to Express's default handler, which returns an HTML error page rather than a `application/problem+json` body.
- **Impact:** The API's error contract is _usually_ honoured, which is the hard case for clients: `packages/api-client` reasonably assumes a problem document, so an unexpected HTML response is a parse failure surfacing as an opaque frontend error rather than the real message. The 0-versus-158 ratio means every one of those 158 throws is relying on a caller's `catch` being present and correct. The default Express handler also leaks stack traces when `NODE_ENV` is not production, which matters for any non-prod environment reachable by testers.
- **Evidence:** Counts measured directly; no error-middleware registration found in `apps/api/src`.
- **Recommended fix:** Add one terminal error middleware that maps known error classes to problem documents, logs the rest with a correlation id, and returns a generic 500 problem document — never a stack trace. Then let controllers stop catching what they only rethrow. Pair it with a typed `AppError` hierarchy so services can express "not found" or "conflict" without importing HTTP concepts, which also removes the main reason services currently know about status codes.
- **Confidence:** Confirmed

---

### CRAFT-014 — Residual validation gaps: two controllers, hand-rolled pagination, a duplicated bool parser

- **Severity:** Low
- **Category:** DRY; input validation
- **Location:** [`apps/api/src/controllers/operationalImportController.ts`](../../apps/api/src/controllers/operationalImportController.ts) and [`apps/api/src/controllers/workflowsController.ts`](../../apps/api/src/controllers/workflowsController.ts) import no schema module · pagination parsed inline at [`apps/api/src/controllers/cdrPatientController.ts`](../../apps/api/src/controllers/cdrPatientController.ts) line 65 · a local tri-state boolean parser at [`apps/api/src/controllers/userController.ts`](../../apps/api/src/controllers/userController.ts) line 66 and [`apps/api/src/controllers/cdrEhrUserController.ts`](../../apps/api/src/controllers/cdrEhrUserController.ts) line 19, in files that **already import** the shared `parseBoolQuery`
- **Issue:** Edge validation is broadly and genuinely adopted — **39 of 41 controllers** import Zod or `@quiver/types` schemas, which is better than this audit expected. What remains is small and specific. Two controllers validate nothing at the edge. `cdrPatientController` parses `limit` by hand with `Math.min(parseInt(...) || 50, 100)`. And two controllers define a local `v === 'true' || v === true || v === '1'` helper while importing `parseBoolQuery` from [`apps/api/src/util/requestQuery.ts`](../../apps/api/src/util/requestQuery.ts) in the same file.
- **Impact:** Low, and mostly maintenance rather than risk. The hand-rolled pagination is correctly clamped, so it is a consistency issue rather than a resource-exhaustion one. The duplicated bool parser is the more interesting signal: the shared util was adopted without the local copy being deleted, which is the same "primitive added, old path left in place" pattern that produced CRAFT-019 and the partially-adopted UI findings.
- **Evidence:** Schema-import check across all 41 controllers returns exactly two files with no schema import; the cited line numbers read directly.
- **Recommended fix:** Delete the two local bool parsers and use the imported helper — a four-line change that makes the shared util the only implementation. Add a shared pagination schema (`limit`, `cursor`) to `packages/types` and use it in `cdrPatientController`. Add edge schemas to the two uncovered controllers, prioritizing `operationalImportController` since bulk import accepts the largest and least trusted payloads in the system.
- **Confidence:** Confirmed

---

### CRAFT-015 — `apps/care` and `apps/apex` are the same application twice

- **Severity:** High
- **Category:** DRY
- **Location:** [`apps/care/src/`](../../apps/care/src) and [`apps/apex/src/`](../../apps/apex/src) — identical file sets of six files each, 594 lines of TS/TSX per app
- **Issue:** The two guest intake SPAs are duplicates. Five of six files are **byte-identical** (`guestApi.ts`, `GuestVerifyForm.tsx`, `main.tsx`, `index.css`, `vite-env.d.ts`), and `App.tsx` — 392 lines in both — differs by exactly **two lines**: the `<h1>` brand text ("Arrow Care" versus "Arrow Apex") and one sentence of intake copy ("Patient guest intake" versus "Consulting guest intake"). Everything else, including the entire magic-link verification flow and the guest API client, is copy-pasted.
- **Impact:** Every guest-flow change must be made twice, and the two are already only _nearly_ identical, which is the state duplication decays through. These are the **unauthenticated, patient-facing** entry points that handle magic-link tokens — the surface where a fix applied to one app and not the other is most consequential. It compounds CRAFT-002: neither app is covered by hooks or accessibility linting, so the duplicated `GuestVerifyForm.tsx` is unlinted in both copies. It also interacts with CRAFT-005: `guestApi.ts` is duplicated on the client side of the same guest-URL resolution that has a cross-environment fallback on the server side.
- **Evidence:** `cmp` on all six file pairs — five identical, one differing; `diff apps/care/src/App.tsx apps/apex/src/App.tsx` reports two changed lines (48 and 50). Both apps measure 594 lines of TS/TSX.
- **Recommended fix:** Extract one guest application parameterized by brand. The two differing lines are pure content, so the cleanest form is a `packages/guest-app` (or a `GuestApp` component in `core-ui`) taking `{ brandName, intakeDescription }`, with `apps/care` and `apps/apex` reduced to a `main.tsx` that mounts it with different props plus their own Vite config and deploy target. Keeping two deploy targets is correct — two separate domains is the business requirement — but two deploy targets do not require two copies of the source. This is the single highest ratio of risk removed to effort spent in the audit: roughly 590 lines of duplication deleted for a change whose entire semantic diff is two strings.
- **Confidence:** Confirmed (file-by-file `cmp` and `diff`)

---

### CRAFT-016 — Four components over 1,100 lines

- **Severity:** Medium
- **Category:** SOLID — Single Responsibility
- **Location:** [`VcpPlanStructureTree.tsx`](../../apps/web/src/components/vcp/VcpPlanStructureTree.tsx) 1,344 · [`OrgCreateWizard.tsx`](../../apps/web/src/components/admin/orgs/OrgCreateWizard.tsx) 1,328 · [`VcpPlanProjectionDashboard.tsx`](../../apps/web/src/components/vcp/VcpPlanProjectionDashboard.tsx) 1,187 · [`LocationForm.tsx`](../../apps/web/src/components/locations/LocationForm.tsx) 1,172
- **Issue:** Each of these files combines data fetching, local form and selection state, business calculation, and presentation in one component. They are the frontend counterpart to CRAFT-009: not badly written, but doing too many jobs in one unit.
- **Impact:** Testing requires mounting the whole tree with a query client and mocked endpoints, so the _rules_ inside — plan structure validation, org-creation step sequencing, location field interdependencies — are effectively untestable in isolation. `OrgCreateWizard.tsx` carries the most weight, since it materializes the per-role feature grant checklist that the access-control audit treats as a source of truth; that logic being embedded in a 1,328-line component is why its behaviour was historically hard to reason about. These files are also the most likely to produce merge conflicts, being the ones most often edited.
- **Evidence:** Line counts measured directly across `apps/web/src/**/*.tsx`; the next largest non-test component is 749 lines, so these four are distinct outliers rather than the top of a smooth distribution.
- **Recommended fix:** Extract along the seam that already exists in each: move data fetching into a hook (`useVcpPlanStructure`, `useOrgCreation`), move pure calculation into a tested module under `src/lib/`, and leave the component rendering. Prioritize `OrgCreateWizard.tsx` because its embedded logic is authorization-relevant and pulling the grant-checklist derivation into a tested pure function is valuable independent of file size. There is no need to hit a line target; the goal is that the rules become reachable by a unit test.
- **Confidence:** Confirmed

---

### CRAFT-017 — Duplicated component families: seven deactivate dialogs, nine list shells

- **Severity:** Medium
- **Category:** DRY
- **Location:** [`apps/web/src/components/operational/`](../../apps/web/src/components/operational) — `Deactivate{Contact,Equipment,LocationTag,OperatingUnit,OpsLicense,VendorContract,Vendor}Dialog.tsx` at 62–71 lines each (464 lines total), and nine `*List.tsx` components totalling 2,220 lines
- **Issue:** Seven deactivate-confirmation dialogs differ only in entity name, mutation, and copy. They are within nine lines of each other in length because they are the same component seven times. The list components share the same skeleton — fetch, empty state, table, row actions, dialogs — with per-entity columns.
- **Impact:** Cross-cutting changes multiply. Adding a required "reason" field to deactivation, or fixing a focus-management bug in the confirmation flow, is seven edits with seven chances to miss one. This is the mechanism behind the partially-adopted UI findings: when a primitive improves, the fix lands in some copies and not others, which is exactly what UI-016's incomplete `accessibleName` adoption and UI-019's inconsistent pagination look like from the audit side.
- **Evidence:** Line counts above; the seven dialogs are structurally parallel on inspection.
- **Recommended fix:** The dialogs are the easy win — one `ConfirmDeactivateDialog` taking `{ entityLabel, itemName, onConfirm, isPending }` collapses 464 lines to roughly 70 plus seven call sites, with no behaviour change and no design decisions required. Do that first. The lists are a larger exercise: a `ResourceListView` taking a column definition and a query hook is the right shape, but it should be extracted from two or three lists first to find the real abstraction rather than designed up front. If the generic version needs more than a handful of escape hatches, the lists are more different than they look and are better left alone.
- **Confidence:** Confirmed

---

### CRAFT-018 — No query-key factory; React Query keys are built inline in 69 files

- **Severity:** Medium
- **Category:** DRY; correctness
- **Location:** 69 files under [`apps/web/src`](../../apps/web/src) specify `queryKey:` inline; no query-key factory module exists in `apps/web` or `packages/api-client`
- **Issue:** Every cache key is written by hand at its use site, and whether the active org context forms part of the key is decided independently each time. Invalidation targets are likewise hand-written and must match the query's key by convention alone, with no type checking.
- **Impact:** This is the finding most likely to cause a **user-visible correctness bug** rather than a maintenance cost. A key that omits org context lets data cached under one org render after switching to another — cross-tenant data bleed in the UI, which is precisely the class of defect AUDIT-004 and AUDIT-020 were filed and fixed for. Those fixes are enforced by every author remembering the convention across 69 files. The secondary cost is stale UI from a mutation invalidating a key that no longer matches.
- **Evidence:** 69 files match `queryKey:`; grep for a `queryKeys` or key-factory module across `apps/web/src` and `packages/api-client/src` returns nothing.
- **Recommended fix:** Add a single key-factory module where org context is a **required** argument of every org-scoped key builder, so an unscoped key is not constructible. Export it from `packages/api-client` alongside the fetchers it belongs to, so keys and requests stay together. Migrate incrementally, starting with keys touching PHI or org-scoped lists, and add an ESLint rule forbidding inline array literals in `queryKey` once the factory covers the common cases. A test asserting that every org-scoped builder's output contains the org id makes the guarantee explicit.
- **Confidence:** Confirmed

---

### CRAFT-019 — `packages/core-ui` has a public API that nothing uses

- **Severity:** Medium
- **Category:** Interface design — minimal, intentional public surface
- **Location:** [`packages/core-ui/src/index.ts`](../../packages/core-ui/src/index.ts) — four `export` statements covering seven symbols (`cn`, `Button`, `buttonVariants`, `FormattedEditableValue` and its props type, `defaultFormatEditValue`, `defaultParseEditValue`) — against **1,162** deep subpath imports across the repository and **zero** bare `@quiver/core-ui` imports in `apps/web`
- **Issue:** The barrel file describes a tiny, deliberate API. Actual consumption goes entirely around it: every consumer reaches into `@quiver/core-ui/src/components/...` directly, 1,162 times. `apps/web` — the largest consumer — never imports the package by its bare name at all.
- **Impact:** The package has no encapsulation, so every internal file is effectively public. Osmani's guidance here is that the public surface should be the smallest thing that satisfies consumers and that internals must be free to change; at 1,162 deep imports, _any_ file move inside `core-ui` is a breaking change across four apps. It also means the barrel is actively misleading: a reader looking for "what does core-ui offer" sees seven symbols and concludes the library is trivial. There is no versioning or deprecation story available while this holds.
- **Evidence:** `index.ts` read in full; deep-import and bare-import counts measured by grep across the repo.
- **Recommended fix:** Decide which direction is honest and commit to it. **Either** make the barrel real — export every intended component from `index.ts`, add `exports` restrictions to `package.json` so subpaths outside the declared entrypoints stop resolving, and migrate imports (large but mechanical, and codemoddable). **Or** declare subpath imports the supported interface, publish explicit `exports` subpaths per component group, and delete the misleading barrel. The first is better for long-term evolution and pairs with CRAFT-020. What is not viable is the status quo, where the stated API and the used API have almost nothing in common.
- **Confidence:** Confirmed

---

### CRAFT-020 — Domain concepts live inside the generic UI library

- **Severity:** Medium
- **Category:** Interface design — layering, dependency direction
- **Location:** [`packages/core-ui/src/components/`](../../packages/core-ui/src/components) — `arrowSpeechIndex/`, `audiogram/`, `bullseye/`, `org-network-graph/`, `questionnaire/` alongside the generic `ui/`, `charts/`, `data-table/`, `markdown/`. **24 files** under `packages/core-ui/src` import `@quiver/types`
- **Issue:** `core-ui` is presented as a design system but also contains Quiver-specific domain components. An audiogram, an Arrow Speech Index visualization, a bullseye chart, and a questionnaire renderer are product features, not primitives, and they pull the domain type package into what should be a presentation layer.
- **Impact:** The library cannot be reasoned about or reused as a design system, and it cannot be versioned independently of the domain — a change to a `@quiver/types` shape can break the component library. It also blurs where a reviewer should put a new component, which is how the directory got mixed in the first place. `audiogram` and `arrowSpeechIndex` are the clearest cases: they encode clinical semantics that belong with the clinical feature, not next to `Button`.
- **Evidence:** Directory listing of `packages/core-ui/src/components/`; 24 files matching `@quiver/types` within `packages/core-ui/src`.
- **Recommended fix:** Split along the dependency rule "presentation primitives may not import `@quiver/types`". Keep `ui/`, `charts/`, `data-table/`, `markdown/` in `core-ui` and move the five domain directories into either `apps/web` (if only web consumes them) or a new `packages/domain-ui` that is allowed to depend on both `core-ui` and `types`. Enforce with an ESLint `no-restricted-imports` rule banning `@quiver/types` from `packages/core-ui/src`, which makes the boundary self-policing rather than a convention. Do this before or with CRAFT-019, since deciding the public API is much easier once the package has one job.
- **Confidence:** Confirmed

---

### CRAFT-021 — `api-client` re-exports all of `types`, giving every type two import paths

- **Severity:** Medium
- **Category:** Interface design — one obvious way, tree-shaking
- **Location:** [`packages/api-client/src/index.ts`](../../packages/api-client/src/index.ts) line 1: `export * from '@quiver/types'`
- **Issue:** The client package re-exports its entire dependency. Every type in `@quiver/types` is therefore importable from two places with no indication which is intended, and a consumer that only wants a type gets the client package in its module graph.
  The problem is less the extra path than the ambiguity it creates: new code picks whichever path the surrounding file used, so the codebase accumulates both and neither can be deprecated without touching everything.
- **Impact:** Three costs. **Ambiguity** — Osmani's "one obvious way to do it" is violated at the most-used import site in the repo. **Bundling** — `export *` from a package with side-effect-free but numerous modules defeats reliable tree-shaking, so guest apps that need two types can pull the client barrel. **Coupling** — `@quiver/types` can no longer make a breaking change without it surfacing through `api-client`'s surface as well, and there is no deprecation policy to manage that.
- **Evidence:** Line 1 of `index.ts` read directly; the remainder of the file exports the client's own symbols explicitly, which is the correct pattern the first line breaks.
- **Recommended fix:** Delete line 1 and let consumers import types from `@quiver/types`, which they already depend on. Re-export only the handful of types that are genuinely part of the _client's_ contract (request options, error shapes), and do so explicitly by name. Also relocate the auth DTOs that currently live in `api-client` into `types`, where the rest of the domain vocabulary lives, so the client package contains only transport concerns. Add a lint rule or a `dependency-cruiser` check forbidding `export *` in package barrels to prevent recurrence.
- **Confidence:** Confirmed

---

### CRAFT-022 — Two client abstractions with two error types inside one package

- **Severity:** Low
- **Category:** Interface design — consistency
- **Location:** [`packages/api-client/src/guest.ts`](../../packages/api-client/src/guest.ts) (99 lines) defines `createGuestApi` and its own `GuestApiError`, parallel to [`packages/api-client/src/client.ts`](../../packages/api-client/src/client.ts)'s `ApiClient` and [`errors.ts`](../../packages/api-client/src/errors.ts)'s `ApiError`
- **Issue:** The package exposes two independent ways to call the API with two unrelated error types. Worth stating clearly, because it is easy to assume worse: the guest apps do **not** duplicate this client. [`apps/care/src/guestApi.ts`](../../apps/care/src/guestApi.ts) is six lines that import `createGuestApi`, and `App.tsx` imports `GuestApiError` from the package. The sharing is correct; the split is internal to `api-client`.
- **Impact:** Modest and mostly conceptual. Error handling cannot be written once — a shared utility that formats an API failure for display must handle both `ApiError` and `GuestApiError`, or silently mishandle one. Improvements to the main client (retry, correlation ids, problem-document parsing via `parseProblemBody`) do not reach the guest path, which is the unauthenticated patient-facing surface where good error messaging matters most.
- **Evidence:** `guest.ts` defines and exports `GuestApiError` independently of `errors.ts`; `apps/care/src/guestApi.ts` is a six-line re-export wrapper over the shared factory.
- **Recommended fix:** Make `GuestApiError` extend `ApiError`, or collapse to one error type with a flag for the guest context. Then have `createGuestApi` build on `ApiClient` with guest-specific auth rather than its own fetch, so problem-document parsing and any future transport concerns are shared. Small change, and it is a precondition for CRAFT-023 covering the guest path.
- **Confidence:** Confirmed

---

### CRAFT-023 — Runtime response validation is absent from 31 of 36 client modules

- **Severity:** Medium
- **Category:** Interface design — trust boundaries
- **Location:** [`packages/api-client/src/`](../../packages/api-client/src) — `safeParse` or `.parse(` appears only in `auth.ts` (2), `guest.ts` (2), `client.ts` (3), `parseResponse.ts` (1), and `binaryDownload.ts` (1). The other 31 modules — including `cdr.ts`, `locations.ts`, `users.ts`, `orgs.ts`, `documents.ts`, `vcp.ts`, `workflows.ts` — have zero
- **Issue:** Zod schemas exist in `packages/types` for these shapes and the infrastructure to validate is present in `parseResponse.ts`, but almost no module uses it. Responses are cast to their declared type and trusted.
- **Impact:** This compounds badly with CRAFT-001. A cast tells the compiler what to assume, and with `strictNullChecks` off in every frontend app, the compiler then does not check the _use_ of that assumption either. So an API field that becomes null passes through the cast unchallenged and reaches a component that never null-checks it, and the failure surfaces as a render crash or a silently blank value far from the cause. `cdr.ts` is the module that matters most — it carries patient and appointment data from the EHR ingest, so it is both the highest-volume and the highest-consequence place to be trusting an unvalidated shape. Without validation, a contract mismatch presents as a UI symptom rather than a data error, which is why this class of bug is expensive to trace.
- **Evidence:** Per-file counts of `safeParse|\.parse\(` across all 36 modules in `packages/api-client/src`, measured directly.
- **Recommended fix:** Validate at the boundary using the schemas that already exist. `parseResponse.ts` is the hook — route every module's responses through it with the relevant schema. Do not do all 31 at once: start with `cdr.ts` (PHI, highest volume), then the org and user modules that feed authorization decisions, then the rest as they are touched. In development, log validation failures loudly; in production, decide per module whether to fail or to degrade, because a hard failure on a trivially-changed field is its own outage. This finding overlaps AUDIT-018 in [audit.md](audit.md), which tracks the same gap from the security side; fixing it once closes both.
- **Confidence:** Confirmed

---

### CRAFT-024 — Both deploy roles attach `AdministratorAccess`

- **Severity:** High
- **Category:** Stated-posture adherence — least privilege
- **Location:** [`infra/envs/test/iam_github.tf`](../../infra/envs/test/iam_github.tf) line 35 and [`infra/envs/prod/iam_github.tf`](../../infra/envs/prod/iam_github.tf) line 41 — both `managed_policy_arns = ["arn:aws:iam::aws:policy/AdministratorAccess"]`
- **Issue:** The repository's own rule file, `.cursor/rules/aws-hipaa-cloud.mdc`, states that IAM policies must not use `Resource: *` unless absolutely necessary. `AdministratorAccess` is `Action: *` on `Resource: *` — the maximal form of what the rule prohibits — attached to the roles GitHub Actions assumes to deploy both environments, including the HIPAA production account.
- **Impact:** A compromise of the GitHub Actions OIDC path grants total control of the AWS account: read every S3 object, snapshot Aurora, rotate KMS keys, disable CloudTrail. In a HIPAA context the last one matters most, because the `AA-Org-Trail` audit assumption that the rest of the posture rests on becomes defeasible by the deploy role. The blast radius of a supply-chain compromise in a build dependency is the entire account rather than the deploy surface.
- **Mitigations that are real, and should be weighed:** this is not an open door. Both roles are assumable only via GitHub OIDC. Test trusts only `environment:test:ref:refs/heads/master`. Prod trusts only `environment:production:ref:refs/tags/v*`. The repository OIDC subject customization includes `repo`, `context`, and `ref`, and the environment-only subjects are removed. A prod deploy also requires the `release-tags` ruleset (only @mark-arrowaud may create `v*` tags). Production deploys only from `v*` tags on `master`: `release-prod.yml` checks that the tag is on `master` before AWS credentials are issued. The `test` environment deploys only from `master` and the `production` environment only from `v*` tags; neither allows administrators to bypass that deployment policy. `CODEOWNERS` defaults to `* @mark-arrowaud`. `.github/`, `.cursor/`, `.vscode/`, `.claude/`, `planning/`, and `tasks/` have no owner. Repo admins are `cravelight` (Mark's personal account) and `alyssaK26` (a dormant second admin, kept because the org requires two admins until an IT director is assigned). That second admin is an accepted risk; the account must have 2FA, and admin activity is reviewed in the audit log. The `production` environment has no required reviewers and no wait timer. The Terraform comments above each `sub_claims` block and above the `AdministratorAccess` attachment acknowledge the broad grant as temporary pending tightening. This is a documented, bounded shortcut rather than an oversight — which is why it is High rather than Critical.
- **Evidence:** Both policy attachments and both acknowledging comments read directly.
- **Recommended fix:** Generate the least-privilege policy from evidence rather than guessing at it. Run the existing deploy workflows, pull the actual API calls from CloudTrail (or IAM Access Analyzer's policy generation, which does this directly), and author a scoped policy from that set. Expect it to need ECR push, ECS register/update, S3 sync to the web buckets, CloudFront invalidation, Terraform state access in S3 and DynamoDB, and `iam:PassRole` narrowed to the specific task roles. Two documented exceptions will remain and should go in the charter's exception register rather than being quietly re-broadened: `ecr:GetAuthorizationToken`, which does not support resource scoping, and CloudFront and ACM operations that must target `us-east-1` despite the region lock. Do test first, let it run a full cycle, then apply the same shape to prod.
- **Confidence:** Confirmed

---

### CRAFT-025 — No structured logging; 77 `console.*` calls, and identifiers reach the logs

- **Severity:** Medium
- **Category:** Stated-posture adherence — observability, PHI handling
- **Location:** **77** `console.*` calls across `apps/api/src`; EHR identifiers logged at [`apps/api/src/services/cdr/CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) lines 1439–1441; a response body snippet logged at [`scripts/smoke.ts`](../../scripts/smoke.ts) line 31, which interpolates the first 400 characters of any unexpected response body into a failure message
- **Issue:** The API has no logging abstraction. Output goes to `console` as unstructured strings, with no level, no request correlation, no consistent field names, and no central place to apply redaction.
- **Impact:** Two distinct problems. **Operationally**, unstructured logs in CloudWatch cannot be queried usefully — with no request id, reconstructing one failed request's path across a 103,000-line API means grepping free text and guessing. This is the practical reason the CRAFT-026 silent truncation would go unnoticed. **For compliance**, the absence of a logging boundary means no enforcement point for "no PHI in logs." The harvest identifiers at 1439–1441 are the live example: EHR patient identifiers are arguably PHI under HIPAA even without a name attached, and once written to CloudWatch they inherit that log group's retention and access policy rather than the application's PHI controls.
- **Evidence:** 77 `console.*` occurrences counted in `apps/api/src`; the two cited logging sites read directly.
- **Recommended fix:** Adopt one structured logger (`pino` fits the Express and Fargate shape) with a request-scoped child logger carrying a correlation id, and pair it with the CRAFT-013 error middleware so unhandled failures are logged once, with context, in one place. Configure a redaction list for known-sensitive keys so protection is default rather than per-call-site. Then replace `console.*` mechanically and add a `no-console` ESLint rule for `apps/api/src` to prevent regrowth. Review the harvest identifier logs specifically: log the internal run id and record _counts_, which is what is actually needed to debug an ingest, rather than EHR identifiers.
- **Confidence:** Confirmed

---

### CRAFT-026 — In-process PHI ingest is untracked at shutdown, so a deploy truncates it silently

- **Severity:** High
- **Category:** Data integrity; disposability
- **Location:** [`apps/api/src/services/cdr/CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) line 295, `void this.executeHarvestBackground(org, connection, run, mode).catch(...)`, and the same shape at lines 333, 372, and 560 · [`CdrBillingCsvImportService.ts`](../../apps/api/src/services/cdr/CdrBillingCsvImportService.ts) line 78, [`CdrPaymentsCsvImportService.ts`](../../apps/api/src/services/cdr/CdrPaymentsCsvImportService.ts) line 76, [`CdrNoahKbExportImportService.ts`](../../apps/api/src/services/cdr/CdrNoahKbExportImportService.ts) line 74 · [`apps/api/src/index.ts`](../../apps/api/src/index.ts) lines 17–27 and 40–41, the shutdown handler
- **Not the finding — running ingest in-process is a deliberate, accepted decision.** It is recorded as [ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md), with the alternatives and the cost argument, and summarized in the accepted tradeoff register in [engineering-standards.md](engineering-standards.md) under **R7.3**. This audit does not relitigate it. Earlier drafts of this finding recommended moving to a queue; that recommendation is withdrawn. What this finding covers is the ADR's own unmet condition.
- **Issue:** What remains is the condition that makes the cheap option safe, and it is unmet at all seven launch sites. Each is launched with a bare `void` and **no handle**, so nothing can observe that ingest is running. The shutdown handler is the other half: on `SIGTERM` or `SIGINT` it closes the HTTP server _and calls `AppDataSource.destroy()`_, with no knowledge of in-flight runs and no wait for them.
- **Impact:** Because shutdown destroys the **database connection** while a harvest may be mid-write, an ECS deployment during a harvest does not merely stop ingest — it pulls the connection out from under it. The run is left in whatever partial state it reached, marked neither complete nor failed, with no retry and no alert. The data is clinical, so the visible symptom is a patient record that is quietly incomplete, and the operator has no signal distinguishing it from a successful harvest. Deploys are routine and harvests are long, so the overlap is a matter of when, not if. This is precisely the failure mode **R0.4** rules out: a cheap design may be less scalable, but it may not lose data quietly. Secondary effect: harvest CPU and memory contend with request serving, and since autoscaling cannot see that load, scale-in can terminate a task mid-harvest for the same reason.
- **Evidence:** All seven launch sites read directly; the shutdown handler read in full — it composes `closeHttp` and `closeDb` and awaits only those two.
- **Recommended fix:** One contained change, entirely within the accepted architecture. Track in-flight runs in a module-level registry; on `SIGTERM` stop accepting new ingest, then mark running rows interrupted **before** closing the connection.

  Two facts make this cheaper than it sounds. First, **do not try to drain**: `stopTimeout = 30` in [`infra/modules/ecs_service/main.tf`](../../infra/modules/ecs_service/main.tf) line 46 gives thirty seconds between `SIGTERM` and `SIGKILL`, which is nowhere near a harvest's runtime, so waiting for completion is not an option at any price — recording the interruption is the whole obligation. Second, the run table **already models degraded outcomes**: status carries `partial` alongside `running` / `succeeded` / `failed` (lines 472, 683, 776), the column is a `varchar(16)` with no database enum, and the field is typed `status: string` in `packages/types`, so an interrupted state is a label and a display case rather than a migration.

  That converts silent truncation into a recorded, retryable failure — nearly all of the available safety for a fraction of the cost of a worker service, which is the R0 argument in miniature. Add an alert on interrupted runs so the recorded state is actually seen. Revisit the process-type question only when a revisit trigger in ADR-0001 is hit.

- **Confidence:** Confirmed

---

### CRAFT-027 — API image uses a floating base tag while the other image is digest-pinned

- **Severity:** Low
- **Category:** Supply chain / reproducibility
- **Location:** [`apps/api/Dockerfile`](../../apps/api/Dockerfile) lines 6, 16, 40 — all three stages `FROM node:24-bookworm-slim` · contrast [`infra/containers/sftp-relay/Dockerfile`](../../infra/containers/sftp-relay/Dockerfile) line 2, `FROM drakkan/sftpgo:v2.7.4@sha256:fc324c58...`
- **Issue:** The API image's three build stages all reference a mutable tag, so the same commit produces different images over time depending on when it is built. The sftp-relay image in the same repository is pinned to a digest, so the good practice is already understood and applied inconsistently.
- **Impact:** Builds are not reproducible, and a base-image change arrives silently between two builds of identical source. That makes "it worked yesterday" hard to investigate and means a compromised or regressed upstream tag enters production without a diff. For a HIPAA workload the audit story also suffers: you cannot state precisely what was running from the commit alone.
- **Evidence:** Both Dockerfiles read directly; the contrast is within one repository.
- **Recommended fix:** Pin all three stages to a digest, matching what sftp-relay does, and let Dependabot or Renovate propose digest bumps as reviewable PRs. That keeps updates flowing while making each one explicit. Pinning the same digest across stages also improves layer caching.
- **Confidence:** Confirmed

---

### CRAFT-028 — Stateful resources rely on provider flags with no `lifecycle` guard

- **Severity:** Low
- **Category:** Infrastructure hygiene
- **Location:** No `prevent_destroy` in any `.tf` file. Protection is instead via resource flags: [`infra/envs/prod/aurora.tf`](../../infra/envs/prod/aurora.tf) line 29 `deletion_protection = true`, [`infra/envs/prod/ecs_alb.tf`](../../infra/envs/prod/ecs_alb.tf) line 16, [`infra/envs/prod/cognito.tf`](../../infra/envs/prod/cognito.tf) line 15 `"ACTIVE"`, `skip_final_snapshot = false` on prod Aurora, and [`infra/modules/documents_bucket/main.tf`](../../infra/modules/documents_bucket/main.tf) line 13 `force_destroy = false`
- **Issue:** Stating this precisely, because the naive version of this finding is wrong: **production is well protected.** Aurora, the ALB, and the Cognito pool all have deletion protection on, the documents bucket cannot be force-destroyed, prod Aurora takes a final snapshot, and [`infra/envs/prod/README.md`](../../infra/envs/prod/README.md) line 253 documents the whole arrangement and the deliberate friction it creates. The narrow gap is that these are _provider-side_ protections. They stop a `terraform destroy`, but they do not stop Terraform from **replacing** a resource when a change forces replacement, which is the more likely accident: an innocuous-looking attribute edit producing a replace plan on the Aurora cluster.
- **Impact:** Low. The residual scenario is a `-replace` or a forced-replacement plan applied from a laptop or from `release-prod.yml`. The `production` environment has no required reviewers and no wait timer, so that environment does not review the plan before apply. `lifecycle { prevent_destroy = true }` is the control that fails the plan. KMS keys are the other candidate, as their deletion window makes an accidental schedule painful to undo.
- **Evidence:** Zero `prevent_destroy` matches across `infra/`; all protection flags above read directly.
- **Recommended fix:** Add `lifecycle { prevent_destroy = true }` to the prod Aurora cluster, the documents bucket, and the KMS key. It is a two-line addition per resource with no runtime effect, and it converts a reviewable-but-missable plan into a hard failure. Leave test as it is — [`infra/envs/test/README.md`](../../infra/envs/test/README.md) states that composition is intentionally destroyable, and that is the right call for a test environment.
- **Confidence:** Confirmed

---

### CRAFT-029 — Toolchain versions disagree across Terraform, pnpm, and Turbo

- **Severity:** Low
- **Category:** Reproducibility
- **Location:** [`infra/modules/ecs_scheduled_precompute/versions.tf`](../../infra/modules/ecs_scheduled_precompute/versions.tf) line 2 requires `>= 1.5.0` while **all 19 other** Terraform compositions and modules require `>= 1.10.0` · [`package.json`](../../package.json) line 8 declares `pnpm@11.1.1` while [`apps/api/Dockerfile`](../../apps/api/Dockerfile) lines 7 and 17 activate `pnpm@10.33.2`, and [`.github/workflows/ci-pr.yml`](../../.github/workflows/ci-pr.yml) line 18 carries a comment asserting the `packageManager` field says `pnpm@10.33.2` · `package.json` line 47 pins `"turbo": "latest"`
- **Issue:** Three unrelated drifts with one shared cause — versions declared in more than one place. The Terraform floor is a lone outlier. pnpm differs by a **major version** between local development and the container that builds the production artifact, and the CI comment documenting it is stale, so a reader is actively misinformed. `turbo: "latest"` means the build orchestrator can change on any fresh install.
- **Impact:** Individually minor, collectively the reason "works locally, fails in CI" is hard to diagnose. The pnpm gap is the one with teeth: pnpm 10 and 11 differ in lockfile handling and hoisting defaults, so dependency resolution inside the production image is not guaranteed to match what was tested. `turbo: "latest"` makes builds non-reproducible by construction and can introduce a caching behaviour change with no commit to point at.
- **Evidence:** All version declarations read directly; the Terraform floor compared across all 20 `versions.tf` files.
- **Recommended fix:** Raise `ecs_scheduled_precompute` to `>= 1.10.0` — nothing in it needs the older floor. Derive the Dockerfile's pnpm version from `packageManager` via `corepack enable` without an explicit `prepare` pin, so there is one declaration, and delete the stale CI comment rather than correcting it. Pin `turbo` to an exact version and let Dependabot bump it. All three are one-line edits.
- **Confidence:** Confirmed

---

### CRAFT-030 — Deploy workflows duplicate ~150 lines, and the strongest checks skip the deploy path

- **Severity:** Medium
- **Category:** DRY; CI design
- **Location:** [`.github/workflows/deploy-test.yml`](../../.github/workflows/deploy-test.yml) (305 lines) and [`.github/workflows/release-prod.yml`](../../.github/workflows/release-prod.yml) (344 lines) share a large near-identical body; [`.github/workflows/ci-pr.yml`](../../.github/workflows/ci-pr.yml) is 97 lines
- **Issue:** The two deploy workflows implement the same pipeline — checkout, setup, build, ECR login, image build and push, task-definition render, ECS deploy, web bucket sync, CloudFront invalidation — with environment-specific values inlined, and no composite action or reusable workflow factoring the shared part. Separately, `terraform plan`, the integration tests, and the dependency audit are not gates on the deploy path.
- **Impact:** The duplication means a pipeline fix lands in one environment and not the other, and the two drift in exactly the way that makes test a less faithful rehearsal for prod — which is the entire purpose of having a test environment. The missing gates are the sharper half: a deploy can proceed while `terraform plan` would show unintended infrastructure changes, and a dependency advisory does not block a release. Combined with CRAFT-003's absent coverage thresholds, the deploy path is gated on less than the PR path, which is inverted from where the risk actually is.
- **Evidence:** Both workflows read; step sequences are parallel with differing values. Grep confirms `terraform plan`, the integration test task, and the audit step do not appear in either deploy workflow.
- **Recommended fix:** Extract the shared pipeline into a reusable workflow (`workflow_call`) parameterized by environment, leaving each caller to supply its own inputs, environment protection rules, and role ARN. This is the mechanism that keeps test a faithful rehearsal for prod, since both then execute the same steps by construction. Then add the missing gates: `terraform plan` with a failure on unexpected changes, integration tests before the ECS update, and `pnpm audit` at a severity threshold the team will actually hold to. Pair with CRAFT-004's `format:check` while editing these files.
- **Confidence:** Confirmed

---

### CRAFT-031 — One dependency range out of step, and `@types/*` in runtime dependencies

- **Severity:** Low
- **Category:** Dependency hygiene
- **Location:** [`apps/ztheme/package.json`](../../apps/ztheme/package.json) line 27 pins `zod: ^4.3.6` while `apps/api`, `apps/web`, `packages/types`, `packages/core-ui`, and `packages/api-client` all use `^4.4.3` · [`apps/api/package.json`](../../apps/api/package.json) lines 33–35 list `@types/cookie-parser`, `@types/express-session`, and `@types/passport` under `dependencies`
- **Issue:** Narrower than it first appears, and worth recording accurately. The React ranges that look divergent are not: `packages/core-ui` declares `react: ^19.0.0` as a **peer** dependency, which is deliberately permissive and correct, while apps pin `^19.2.5` as a direct dependency. That is the intended pattern, not drift. The genuine items are one stale `zod` range in `ztheme` and three type-only packages in `apps/api`'s runtime dependency list.
- **Impact:** Small. The `zod` skew risks two resolved versions in the lockfile, which for a library using `instanceof` checks or schema identity can produce confusing validation failures — relevant since Zod is load-bearing for both request validation and the CRAFT-006 config schema. The `@types/*` placement just adds weight to the production image, since types are erased at build; it also signals the wrong thing to anyone reading the manifest to understand runtime requirements.
- **Evidence:** All `react` and `zod` ranges enumerated across every workspace manifest; `dependencies` block of `apps/api/package.json` read directly.
- **Recommended fix:** Align `ztheme` to `^4.4.3` and move the three `@types/*` entries to `devDependencies`. Then add a `pnpm.overrides` entry or a syncpack check for the handful of packages that must be single-versioned — `zod`, `react`, `typescript` — so the next skew fails CI instead of being found by an audit.
- **Confidence:** Confirmed

---

### CRAFT-032 — No CONTRIBUTING and no PR template; standards exist only as config

- **Severity:** Informational
- **Category:** Engineering practice
- **Location:** No `CONTRIBUTING.md`, no `.github/PULL_REQUEST_TEMPLATE.md`. The de facto standards live in `.editorconfig`, `.prettierrc.json`, `eslint.config.mjs`, `packages/tsconfig/`, and `packages/eslint-config/`
- **Issue:** The repository's conventions are real and mostly good, but they are encoded exclusively as tool configuration. There is nowhere stating that controllers should be thin, that `sendProblem` is the error contract, that config access goes through `config/env.ts`, or why the region is locked to `us-east-2`. The reasoning behind choices like the feature-grant model or the guest magic-link design survives only in the code and in the docs under `docs/`.
- **Impact:** This is the root cause of the pattern running through the whole audit. Every "excellent primitive, incomplete enforcement" finding — CRAFT-001, 002, 014, 019, and the partially-adopted UI items — is what happens when a good convention is introduced without a written rule and without a gate. A new contributor infers conventions from whichever file they open first, which is why adoption is patchy rather than uniform. Tool config can enforce a rule but cannot explain it, so the _reason_ behind a constraint is lost and the constraint gets worked around in good faith.
- **Evidence:** Absence of all three files confirmed; the listed config files are present and carry the conventions.
- **Recommended fix:** This finding is closed by [engineering-standards.md](engineering-standards.md), the companion charter — numbered rules a reviewer can cite by number, each cross-referencing the CRAFT finding that motivated it, and reached from `AGENTS.md` so there is one entry point rather than two competing contracts. Add a short `CONTRIBUTING.md` pointing at `AGENTS.md` and at [docs/dev/README.md](README.md) rather than restating either, plus a PR template whose checklist cites rule numbers.

  [`docs/adr/`](../adr/README.md) now exists, with a template and [ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md), so the requirement this repository states in at least five places finally has somewhere to land. Keep the convention it sets: do not backfill by archaeology, and do write down a decision while the reasoning is still in someone's head.

  The charter is only worth writing if rules become gates, so each rule names how it is enforced — lint rule, CI check, or review convention — and the review-convention tier should be understood as the weakest.

- **Confidence:** Confirmed

---

## Systemic themes

Individual findings matter less than the four patterns they fall into. Each pattern explains multiple findings, and fixing the pattern is what stops new instances appearing.

### 1. Excellent primitives, incomplete enforcement

This is the dominant theme and it accounts for roughly half the findings. In every case the _right thing exists_ and nothing makes it mandatory:

| The primitive                                     | Where enforcement stops                                       |
| ------------------------------------------------- | ------------------------------------------------------------- |
| `packages/tsconfig/base.json` is strict           | No frontend app extends it (CRAFT-001)                        |
| `react-hooks` and `jsx-a11y` are configured       | Two of four apps are outside the glob (CRAFT-002)             |
| `sendProblem` implements RFC 7807, used 629 times | No error middleware guarantees it is reached (CRAFT-013)      |
| `util/requestQuery.ts` has `parseBoolQuery`       | Two controllers import it _and_ keep a local copy (CRAFT-014) |
| `core-ui/src/index.ts` declares a public API      | 1,162 deep imports bypass it (CRAFT-019)                      |
| `parseResponse.ts` can validate responses         | 31 of 36 client modules do not (CRAFT-023)                    |
| sftp-relay is digest-pinned                       | The API image is not (CRAFT-027)                              |

The tell is that these are not disagreements about what good looks like — the team clearly knows, because the good version is present. The gap is that a convention without a gate decays at exactly the rate new code is written by people who did not set the convention. This is why CRAFT-032 (no written standards) is the root cause rather than a footnote, and why the remediation ordering below front-loads gates over refactors.

### 2. Layering declared in directories, not enforced in code

`apps/api` has `controllers/`, `services/`, and `repositories/`, which describes a clean three-layer design. The `repositories/` directory contains one file while 32 controllers query TypeORM directly (CRAFT-009). The same shape recurs in `core-ui`, where the directory listing implies a design system and five domain directories sit inside it (CRAFT-020), and in the frontend, where four components over 1,100 lines do fetching, calculation, and rendering together (CRAFT-016).

The consequence is always the same: with no layer to hold shared logic, logic duplicates at call sites. CRAFT-011, CRAFT-012, CRAFT-017, and CRAFT-018 are all downstream of this — they are not independent DRY failures so much as the predictable result of having nowhere for the shared version to live. That is why the fix for CRAFT-009 is a `scopedRepository` helper rather than a controller-slimming exercise: give the logic a home and the duplication has somewhere to collapse into.

### 3. Config that knows about environments

Four findings share one cause: information about specific deployed environments living in code rather than in the environment. The guest-origin fallback naming both test and production domains and resolving between them by substring (CRAFT-005) is the sharpest instance, but the region, vendor endpoint, and sender defaults (CRAFT-008), the `.env.example` drift (CRAFT-007), and the absence of boot validation (CRAFT-006) are the same idea at lower stakes.

They compound in a specific way worth naming. Because there is no boot-time schema, a missing variable is not an error — it silently selects a default. Because the defaults name real environments, that silent selection produces plausible wrong behaviour rather than a crash. One Zod schema parsed at startup collapses all four: it makes absence loud, which removes the need for defaults to be safe.

### 4. The deploy path is gated less than the PR path

CI runs lint and tests on pull requests. The deploy workflows do not run `terraform plan`, integration tests, or a dependency audit (CRAFT-030), there are no coverage thresholds anywhere (CRAFT-003), and `format:check` runs nowhere (CRAFT-004). Meanwhile the two deploy workflows duplicate ~150 lines, so test drifts from prod and becomes a less faithful rehearsal of it.

This inverts risk against consequence. The two workflows should be one reusable workflow with different inputs, precisely so that the environment where mistakes are cheap executes the same steps as the one where they are not.

---

## Remediation roadmap

Sequenced by leverage rather than severity. The ordering principle is that gates come before refactors, because a gate stops the pile growing while a refactor only shrinks it.

### P0 — Close the gates and the two latent traps

Small, mostly configuration, disproportionate value. All of these are days rather than weeks.

| Finding       | Work                                                                                 | Why now                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **CRAFT-005** | Remove prod hostnames from the fallback; set the guest base URLs explicitly in prod  | A latent production misroute of PHI-bearing links; a one-line config edit                                   |
| **CRAFT-024** | Generate a least-privilege deploy policy from CloudTrail; keep an exception register | Direct contradiction of the repo's own AWS rule, on the HIPAA account                                       |
| **CRAFT-002** | Invert the ESLint glob to cover `apps/**`                                            | Two-line change; the uncovered apps are the patient-facing ones                                             |
| **CRAFT-006** | One Zod env schema, parsed at boot, exit non-zero on failure                         | Also closes CRAFT-007 and CRAFT-008, and gives AUDIT-019 its boot assert                                    |
| **CRAFT-001** | Extend the shared base in each app tsconfig                                          | Start with `care`/`apex` (594 lines, effectively free), then `ztheme`, then `web` behind a shrinking budget |
| **CRAFT-026** | Track in-flight ingest runs; mark them interrupted before closing the DB             | Converts silent PHI truncation into a recorded, retryable failure. No new infrastructure.                   |

CRAFT-004, CRAFT-029, and CRAFT-031 are one-line edits each and should be swept up alongside whatever P0 item touches the same file.

### P1 — Structural work, one seam at a time

Weeks, and each is independently shippable. None requires a freeze.

- **CRAFT-015** — extract one brand-parameterized guest app. Highest ratio of risk removed to effort in the audit: ~590 duplicated lines deleted, total semantic diff of two strings.
- **CRAFT-013** + **CRAFT-025** — error middleware and a structured logger, done together. They share the request-correlation plumbing, and each is half as useful alone.
- **CRAFT-009** — the `scopedRepository(orgId)` helper plus a ratchet: new controllers thin, edited controllers extracted. Do not attempt all 32.
- **CRAFT-010** — collapse the three `HarvestKind` switches into one descriptor table first (mechanical), then move descriptors next to their adapters.
- **CRAFT-030** — one reusable deploy workflow, then add the missing gates.
- **CRAFT-012** and **CRAFT-017** _(dialogs only)_ — the two highest-yield extractions: `OpsScopeService` shrinks the three worst controllers, and `ConfirmDeactivateDialog` collapses 464 lines to about 70 with no design decisions required.
- **CRAFT-018** — the query-key factory, with org context as a required argument. This one is a correctness fix disguised as a DRY fix; it protects the AUDIT-004/020 remediations structurally.

### P2 — Behind the charter

Everything remaining, sequenced after [engineering-standards.md](engineering-standards.md) is in place so new code stops adding to the pile: CRAFT-003, 011, 014, 016, 019, 020, 021, 022, 023, 027, 028, and the list half of 017. CRAFT-019 and CRAFT-020 should be done in that order — deciding `core-ui`'s public API is much easier once the package has a single job.

CRAFT-032 is mostly closed by writing the charter and establishing [`docs/adr/`](../adr/README.md), which is why it is not scheduled here. What remains of it is a `CONTRIBUTING.md` and a PR template, both of which point at existing pages rather than restating them.

---

## What looked healthy

An audit that only lists defects misrepresents the codebase. These are real strengths, several of them unusual, and the remediation work above should be careful not to damage them.

**Type discipline is a cultural strength, not just a configuration.** Zero `any` in frontend code and five in 103,903 lines of API code is exceptional. The significance is that this was achieved _without_ the compiler enforcing it in the frontend — the team writes careful types by choice. That is why CRAFT-001's fix must not be "enable `strict`, suppress with `any`": the discipline is the asset and the compiler should ratify it, not replace it.

**`packages/types` is a genuine single source of truth.** One vocabulary shared by the API and four frontends, with the feature catalog, normalizers, and schemas in one place, is the payoff the monorepo was chosen for. The findings about `api-client` re-exporting it (CRAFT-021) are about protecting this asset's boundaries, not about questioning it.

**RFC 7807 adoption is real.** 629 `sendProblem` call sites is not a token helper someone added and forgot — it is a convention that took hold. Standardizing on a correct, boring, spec-compliant error format is a choice many codebases never make.

**Edge validation is broadly adopted.** 39 of 41 controllers validate with Zod or shared schemas. This audit went looking for a systemic validation hole and did not find one.

**Infrastructure is thoughtful and documented.** Region lock aligned to the HIPAA rule, CMK encryption, IAM roles with OIDC rather than long-lived access keys, digest pinning on one container image, deletion protection across Aurora, the ALB, and Cognito, and — most tellingly — `infra/envs/prod/README.md` and `infra/envs/test/README.md` explaining _why_ prod resists destruction and why test does not. Terraform with per-module `versions.tf` and READMEs across 145 files is better documented than most application code anywhere.

**Test coverage exists in substance.** 354 test files including integration tests against entities and focused unit tests for the CDR adapters. CRAFT-003 is about measuring this, not about creating it.

**`cdrAppointmentTypeController.ts` is the reference implementation.** A thin controller delegating to a service that owns the rules — the pattern CRAFT-009 asks to generalize already exists in the repo, written by the same team. The target state is not imported from outside; it is one file away.

**Deliberate, documented shortcuts.** Both `AdministratorAccess` attachments carry comments acknowledging them as temporary. A shortcut that announces itself is categorically different from one discovered by an auditor, and it is the reason CRAFT-024 is High rather than Critical.

**The security and access-control posture has closed its headline risks.** Per the re-verification in [audit.md](audit.md) and [access-control-audit.md](access-control-audit.md) as of the same date, the original high-severity security findings and all ten access-control contradictions are resolved. This audit's findings are about maintainability, not about an insecure system.

---

## Appendix: scope, method, and limitations

### What was examined

The full monorepo as of 2026-08-20: all five applications, all packages under `packages/`, `infra/` Terraform across 145 files, `.github/workflows`, and root-level tooling configuration. Counts were measured with `rg --stats`, `wc`, `cmp`, `diff`, and `eslint --print-config` rather than estimated, and are reproducible from the commands implied by each finding's Evidence line.

### Confidence labels

**Confirmed** means the cited code, configuration, or command output was read directly during this audit. **Needs Verification** means the pattern was identified but not exhaustively enumerated. Only CRAFT-012 carries the latter label: the ops-scope duplication across the three controllers is clearly parallel on inspection, but the exact overlapping line ranges were not enumerated, so the "how many duplicated lines" claim is deliberately unquantified.

Five findings were verified with particular care because they are the ones most likely to be challenged: the tsconfig inheritance chain for CRAFT-001, `eslint --print-config` output for CRAFT-002, the `env.ts` fallback path read against _both_ environments' `ecs_service.tf` for CRAFT-005, file-by-file `cmp` plus `diff` for CRAFT-015, and both `iam_github.tf` policy attachments for CRAFT-024.

### Corrections made during the audit

Several initial hypotheses were disproved by the evidence and are recorded because a disproved suspicion is as useful as a confirmed one:

- **Validation was assumed to be a systemic gap.** It is not — 39 of 41 controllers validate at the edge. CRAFT-014 was reduced to a Low about residual gaps.
- **Production was assumed to lack destroy protection.** It does not — deletion protection is on across Aurora, the ALB, and Cognito, with `force_destroy = false` on the documents bucket, all deliberately documented. CRAFT-028 was narrowed to the forced-_replacement_ gap that resource flags genuinely do not cover.
- **The guest API client was assumed to be duplicated in the guest apps.** It is not — `apps/care/src/guestApi.ts` is six lines wrapping the shared `createGuestApi`. CRAFT-022 was reframed to the real issue, which is two client abstractions _inside_ `api-client`.
- **React version ranges looked divergent.** They are not — `core-ui`'s `^19.0.0` is a peer dependency and correctly permissive. CRAFT-031 was narrowed to one stale `zod` range and three misplaced `@types/*` entries.
- **The care/apex duplication was initially estimated at ~1,070 lines.** Measured, it is 594 lines per app across six files, five byte-identical, with a two-line diff in the sixth.

### What was not examined

- **Runtime behaviour.** No profiling, load testing, or execution against a live environment. Performance findings would require it and none are made here.
- **Database schema and migration quality.** Index coverage, query plans, and migration reversibility were not assessed. Given 32 controllers building queries directly (CRAFT-009), a dedicated data-layer review is likely worthwhile.
- **Dependency vulnerabilities.** No `pnpm audit` or SCA scan was run; CRAFT-030 notes the audit step is missing from the deploy path but does not report its findings.
- **Test quality.** Test files were counted, not read. 354 files says nothing about assertion strength, and CRAFT-003's absent thresholds mean neither does any other available number.
- **Accessibility and UI specifics.** Covered separately in [audit-ui.md](audit-ui.md).
- **Authorization correctness.** Covered separately in [audit.md](audit.md) and [access-control-audit.md](access-control-audit.md). Where a craftsmanship defect creates authorization _risk_ — CRAFT-009, CRAFT-011, CRAFT-018 — it is noted here and cross-referenced rather than re-analyzed.

### Boundaries of the exercise

Four constraints were treated as given rather than evaluated, per the framing section: the monorepo, multiple deploy targets, the avoidance of microservices, and cost as a first-class input. A reader looking for an argument about any of the four will not find one here. In particular, no finding recommends a new service, a queue, or a second runtime; where a simpler design meets the requirement, the simpler design is what the audit recommends.

Accepted tradeoffs recorded in [engineering-standards.md](engineering-standards.md) § R0, or as an ADR in [`docs/adr/`](../adr/README.md), were **not** re-audited as defects. Where such a decision appears in this document it is because a condition attached to it is unmet — CRAFT-026 is the only instance, and the unmet condition is that the failure is silent, not that the design is simple.

Finally, severity reflects **craftsmanship risk** — the likelihood that a defect causes a future bug, outage, or security regression — not current brokenness. Nothing in this document describes a system that is failing. It describes a well-built system whose conventions outpace its enforcement, which is a good problem to have and a cheap one to fix while the codebase is still this healthy.
