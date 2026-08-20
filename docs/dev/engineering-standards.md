# Quiver Engineering Standards

**Date:** 2026-08-20  
**Status:** Active charter  
**Audience:** Anyone writing or reviewing code in this repository

This is the rulebook. Rules are numbered so a reviewer can cite one — "this doesn't satisfy **R3.2**" — instead of relitigating the principle in every pull request. That is the entire point of the numbering: it makes a review comment short, impersonal, and checkable.

**How to use it.** Rules are normative and use RFC 2119 language: **MUST** is a blocker, **SHOULD** is a strong default that needs a stated reason to skip, **MAY** is explicitly allowed. Every rule names its **enforcement tier**, which tells you how much to trust it:

| Tier             | Meaning                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Automated**    | A lint rule, type error, or CI check fails. You cannot merge a violation.                                                            |
| **Reviewable**   | No automation yet; a reviewer must catch it. The weakest tier — treat these as the rules most likely to erode.                       |
| **Aspirational** | The target state, with known existing violations tracked as a CRAFT finding. New code must comply; old code is fixed on the ratchet. |

**Existing violations.** This charter was written alongside [craftsmanship-audit.md](craftsmanship-audit.md), and a rule marked Aspirational has known violations recorded there. That is deliberate and honest: a charter that pretends the codebase already complies is a charter nobody trusts. Where a rule cross-references a CRAFT finding, the finding is the inventory of work outstanding.

**The ratchet.** For Aspirational rules the standing convention is: **new code complies, and code you substantially edit complies before you land the edit.** You are not required to fix unrelated violations in files you touch incidentally. This is what keeps the charter from being either a flag day or a fiction.

**Related documents:** [craftsmanship-audit.md](craftsmanship-audit.md) (structural findings) · [audit.md](audit.md) (security) · [audit-ui.md](audit-ui.md) (UI and accessibility) · [access-control-audit.md](access-control-audit.md) (authorization mechanics) · [README.md](README.md) (index)

---

## R1 — Repository and boundaries

The monorepo is intentional and permanent. These rules exist to keep it navigable, not to prepare it for a split.

**R1.1 — Dependencies flow one way: `packages/` → `apps/`.** A package **MUST NOT** import from any application. An application **MUST NOT** import from another application. Shared code goes in a package.  
_Tier:_ Reviewable (candidate for a `dependency-cruiser` check)

**R1.2 — `@quiver/types` is the single source of truth for domain vocabulary.** Entity shapes, request and response schemas, enums, and the feature catalog **MUST** live there. No other package or app may define a competing definition of a domain concept.  
_Tier:_ Reviewable

**R1.3 — Layer dependency order is `types` → `api-client` → `core-ui` → apps.** `packages/core-ui` **MUST NOT** import `@quiver/types`. Presentation primitives take props, not domain objects; components that need domain types belong in an app or in a domain-UI package.  
_Tier:_ Aspirational — 24 files currently violate this. See **CRAFT-020**. Enforce with `no-restricted-imports` once the domain directories move.

**R1.4 — Do not duplicate an application to vary its branding or copy.** Multiple deploy targets are a requirement; multiple copies of the source are not. Parameterize and mount twice.  
_Tier:_ Aspirational — `apps/care` and `apps/apex` are the same app twice. See **CRAFT-015**.

**R1.5 — Microservices require justification.** The API is one Express application by design. Splitting a service out **MUST** be justified by an independent scaling, isolation, or compliance requirement — never by code organization, which is what R3 is for. Running a _different process type_ from the same codebase (a worker, a scheduled task) is not a microservice and does not need this justification.  
_Tier:_ Reviewable

---

## R2 — TypeScript and lint baseline

**R2.1 — Every tsconfig MUST extend `@quiver/tsconfig/base`.** No app or package defines its compiler options independently. If you need an override, override the specific option and leave a comment saying why.  
_Tier:_ Aspirational — all four frontend app tsconfigs currently define options locally. See **CRAFT-001**.

**R2.2 — `strict` is non-negotiable and MUST NOT be disabled anywhere.** This includes `strictNullChecks`, which is the one that actually catches bugs.  
_Tier:_ Automated for `apps/api` and all packages; Aspirational for the frontend apps pending R2.1.

**R2.3 — `any` is a blocker.** Use `unknown` and narrow, or define the type. If you genuinely need an escape hatch, use a single-line `@ts-expect-error` with a comment explaining why — it is at least greppable and it fails when the underlying problem is fixed.  
_Tier:_ Reviewable. The bar here is the codebase's own: zero `any` in frontend code and five in 103,903 lines of API code. Do not be the one who regresses it.

**R2.4 — Lint configuration MUST cover all applications uniformly.** Rule coverage is opt-out, not opt-in: a new app is covered by default. Scoping a rule set to a list of app paths is how apps end up unlinted.  
_Tier:_ Aspirational — `apps/care` and `apps/apex` currently get no `react-hooks` or `jsx-a11y` rules. See **CRAFT-002**.

**R2.5 — Do not disable a lint rule inline without a reason.** `// eslint-disable-next-line` **MUST** carry the rule name and a short justification on the same or preceding line. A bare disable is a blocker.  
_Tier:_ Reviewable

---

## R3 — Layering in `apps/api`

The intended design is thin controller → service owns rules → repository owns persistence. [`apps/api/src/controllers/cdrAppointmentTypeController.ts`](../../apps/api/src/controllers/cdrAppointmentTypeController.ts) is the **reference implementation**; read it before writing a new controller.

**R3.1 — Controllers handle HTTP only.** Parse and validate input, call a service, map the result to a response, send it. Nothing else.  
_Tier:_ Aspirational — see **CRAFT-009**.

**R3.2 — Controllers MUST NOT touch TypeORM.** No `AppDataSource`, no `getRepository`, no `createQueryBuilder` in a controller. Persistence goes behind a service or repository.  
_Tier:_ Aspirational — 32 of 41 controllers currently violate this. New controllers **MUST** comply; an edited controller has its persistence extracted first. See **CRAFT-009**.

**R3.3 — Org scoping MUST be structural, not remembered.** A repository helper that constructs an org-scoped query **MUST** take the org id as a required argument, so an unscoped query is not expressible. Do not rely on each call site remembering a `WHERE org_id = ?`.  
_Tier:_ Aspirational — this is the authorization-relevant half of R3.2 and the reason it matters more than tidiness. See **CRAFT-009**, **CRAFT-011**, and the row-scope sections of [access-control-audit.md](access-control-audit.md).

**R3.4 — Services own domain rules and MUST be callable without HTTP.** A service takes plain arguments and returns plain values. No `Request`, no `Response`, no status codes. If a rule can only be exercised through an Express handler, it is in the wrong place.  
_Tier:_ Reviewable

**R3.5 — Behaviour keyed off a discriminant MUST live in one place per variant.** Do not spread `switch` statements over the same union across a file or a class. Use a registry or a descriptor table so adding a variant is one new entry, not an archaeology exercise.  
_Tier:_ Aspirational — `CdrHarvestService` has three parallel switches on `HarvestKind`. See **CRAFT-010**.

**R3.6 — Every `switch` on a union MUST be exhaustive.** Include a `default` that assigns to `never`, so the compiler tells you when a variant is added. This is the cheap version of R3.5 and there is no excuse for skipping it.  
_Tier:_ Reviewable (candidate for `@typescript-eslint/switch-exhaustiveness-check`)

**R3.7 — A file over ~500 lines is a review signal.** Not a hard limit — there is no line count that makes code good — but a file that large usually has an extractable seam. Say what the seam is or split it.  
_Tier:_ Reviewable — eight controllers exceed 800 lines (**CRAFT-009**), four web components exceed 1,100 (**CRAFT-016**).

---

## R4 — Errors and validation

### Errors

**R4.1 — All error responses MUST be RFC 7807 problem documents.** Use `sendProblem`. Never hand-write an error body, and never let a raw Express error page escape — clients parse `application/problem+json` and an HTML response surfaces as an opaque failure.  
_Tier:_ Reviewable, with 629 existing call sites as precedent.

**R4.2 — A terminal error middleware MUST be the backstop.** Unhandled errors are logged once with a correlation id and returned as a generic problem document. Controllers **SHOULD NOT** wrap a call in `try`/`catch` only to rethrow.  
_Tier:_ Aspirational — no error middleware exists yet. See **CRAFT-013**.

**R4.3 — Stack traces MUST NOT reach a client in any deployed environment.** Including test. Log the detail, return the problem document.  
_Tier:_ Reviewable until R4.2 makes it structural.

**R4.4 — Services signal failure with typed errors, not status codes.** Throw a domain error (`NotFoundError`, `ConflictError`); the middleware maps it to HTTP. This keeps R3.4 honest.  
_Tier:_ Aspirational — pending the R4.2 error hierarchy.

### Validation

This section supersedes the former `validation-zod-dry-note.md`, now folded in here.

**R4.5 — Zod is the only validation system.** Request schemas live in [`packages/types/src/schemas/`](../../packages/types/src/schemas) and are applied with `parseBody` / `parseQuery` from [`apps/api/src/util/zodBody.ts`](../../apps/api/src/util/zodBody.ts) (lines 114 and 143). Hand-rolled validation helpers are **prohibited** — the former `apps/api/src/schemas/` primitives (`isPlainObject`, `parseTrimmedString`, `forbidKeys`) were deleted in favour of Zod and **MUST NOT** be reintroduced in any form.  
_Tier:_ Automated in effect — the old helpers no longer exist.

**R4.6 — Every endpoint MUST validate its input at the edge.** Body, query, and params. 39 of 41 controllers already do.  
_Tier:_ Reviewable — two controllers remain uncovered. See **CRAFT-014**.

**R4.7 — A `PATCH` schema MUST reject an empty body.** Use `.refine` to require at least one key, as `patchOrgRequestSchema` in [`packages/types/src/schemas/orgs.ts`](../../packages/types/src/schemas/orgs.ts) does.  
_Tier:_ Reviewable

**R4.8 — Shared concerns use the shared helper, and the local copy is deleted.** Pagination, boolean query parsing, and similar cross-cutting parsers live in [`apps/api/src/util/requestQuery.ts`](../../apps/api/src/util/requestQuery.ts) or a shared schema. Adopting the shared helper while leaving a local duplicate in the same file is specifically what this rule prohibits.  
_Tier:_ Reviewable — see **CRAFT-014**.

**R4.9 — API responses SHOULD be validated at the client boundary.** Route responses through `parseResponse` with the schema that already exists in `@quiver/types`. Prioritize PHI-bearing and authorization-relevant modules. A bare cast asserts a shape nobody checked.  
_Tier:_ Aspirational — 31 of 36 client modules do not validate. See **CRAFT-023** and AUDIT-018 in [audit.md](audit.md).

**R4.10 — When you change a request shape, update `packages/types/src/schemas/*`.** Consumers use the built output, so in a clean checkout run `pnpm --filter @quiver/types build` before API tests.  
_Tier:_ Automated (type errors surface a mismatch)

---

## R5 — Package API design

**R5.1 — A package's `index.ts` is its public API, and it MUST be the truth.** Either export everything consumers legitimately need, or restrict subpaths via `exports` in `package.json`. What is prohibited is a barrel that describes an API nobody uses while every internal file is reachable.  
_Tier:_ Aspirational — `core-ui` exports seven symbols against 1,162 deep imports. See **CRAFT-019**.

**R5.2 — `export *` is prohibited in a package barrel.** Re-export by name or not at all. Re-exporting a dependency wholesale gives every symbol two import paths, defeats tree-shaking, and couples the two packages' public surfaces.  
_Tier:_ Aspirational — `packages/api-client/src/index.ts` line 1 re-exports all of `@quiver/types`. See **CRAFT-021**.

**R5.3 — One obvious way to import each symbol.** If a type is available from two packages, one of them is wrong.  
_Tier:_ Reviewable

**R5.4 — Types belong with the domain; transport belongs with the client.** Domain DTOs go in `@quiver/types` even when only the client currently uses them. `packages/api-client` holds request options, error shapes, and fetch logic.  
_Tier:_ Reviewable — auth DTOs are currently misplaced. See **CRAFT-021**.

**R5.5 — Do not add a parallel abstraction where an extension will do.** A second client, a second error type, or a second config loader **MUST** build on the first. Two independent implementations means every cross-cutting improvement has to be made twice and will not be.  
_Tier:_ Aspirational — `GuestApiError` and `createGuestApi` are parallel to `ApiError` and `ApiClient`. See **CRAFT-022**.

**R5.6 — Breaking a package's public API requires a deprecation path.** Add the new form, mark the old one `@deprecated` with the replacement named, migrate consumers, then remove. Since consumers are in-repo, "migrate consumers" is a real and finite step — do it rather than breaking and fixing.  
_Tier:_ Reviewable

---

## R6 — Configuration

Twelve-Factor, applied per deployable. Anything that varies between deploys is environment, not code.

**R6.1 — All environment access goes through `config/env.ts`.** `process.env` **MUST NOT** appear outside that module.  
_Tier:_ Aspirational — 47 reads across 15 files bypass it. See **CRAFT-006**. Enforce with `no-restricted-properties` once the schema lands.

**R6.2 — Configuration MUST be schema-validated at boot, and the process MUST exit non-zero on failure.** One Zod schema, parsed once, reporting every problem at startup. A misconfiguration is a failed deploy, not a 500 on an unrelated request three hours later.  
_Tier:_ Aspirational — no boot validation exists. See **CRAFT-006**. This one rule also closes **CRAFT-007**, **CRAFT-008**, and gives AUDIT-019 its missing assert.

**R6.3 — Code defaults MUST NOT name a deployed environment.** No production hostnames, vendor endpoints, or sender addresses as fallbacks. Defaults are localhost-only or absent, so a missing variable fails loudly instead of silently selecting a real environment.  
_Tier:_ Aspirational — see **CRAFT-008**. The `us-east-2` region default is the **one documented exception**: it encodes the HIPAA region lock (R8.1), which is a compliance constraint rather than an environment fact.

**R6.4 — Configuration MUST NOT be resolved by string matching.** Selecting a value by substring over a list of origins is not configuration, it is inference, and it works right up until the ordering changes. Name the variable you need and read it.  
_Tier:_ Aspirational — `getGuestCareBaseUrl()` matches `.includes('care.')` over a list containing both test and production domains. See **CRAFT-005**, the highest-priority config item.

**R6.5 — Every environment variable the code reads MUST be in `.env.example`** with a safe placeholder and an indication of which environments require it. Once R6.2 lands, generate this file from the schema so it cannot drift.  
_Tier:_ Aspirational — 34 variables missing. See **CRAFT-007**.

**R6.6 — All deployed environments MUST set the same variable set.** If test sets a variable and prod does not, prod is exercising an untested fallback path. Asymmetry between environments defeats the purpose of having a test environment.  
_Tier:_ Reviewable — prod sets `GUEST_APP_ORIGINS` only while test sets all three. See **CRAFT-005**.

**R6.7 — Secrets come from Secrets Manager, never from the repository.** No credentials, keys, or tokens in code, in `.env.example`, or in Terraform variables files. Placeholders in committed files **MUST** be obviously fake.  
_Tier:_ Automated (secret scanning) plus Reviewable

---

## R7 — Observability and process discipline

**R7.1 — Use the structured logger; `console.*` is prohibited in `apps/api/src`.** Every log line carries a level, a request correlation id, and structured fields.  
_Tier:_ Aspirational — 77 `console.*` calls remain and there is no logger yet. See **CRAFT-025**. Add `no-console` for `apps/api/src` once the logger exists.

**R7.2 — PHI MUST NOT be logged.** This includes EHR patient identifiers, names, dates of birth, contact details, and clinical values — and it includes response body snippets, which can contain any of them. Log internal ids and counts, which is what debugging an ingest actually needs.  
_Tier:_ Reviewable, and the highest-consequence rule in this section. Known violations at [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) lines 1439–1441 and [`scripts/smoke.ts`](../../scripts/smoke.ts) line 31. See **CRAFT-025**. Once R7.1 lands, configure redaction so protection is the default rather than per-call-site.

**R7.3 — Long-running work MUST NOT be fire-and-forget on a request-serving process.** `void someAsyncWork()` in a handler is prohibited. Use a queue and a worker process, or the existing scheduled-task pattern in [`infra/modules/ecs_scheduled_precompute`](../../infra/modules/ecs_scheduled_precompute).  
_Tier:_ Aspirational — CDR harvest violates this. See **CRAFT-026**.

**R7.4 — Processes MUST shut down cleanly, and shutdown MUST account for in-flight work.** On `SIGTERM`: stop accepting new work, record in-flight work as interrupted **before** closing the database connection, drain within the platform stop timeout, then exit. Closing a connection out from under a running job converts a recoverable interruption into a silent partial write.  
_Tier:_ Aspirational — the current handler closes the HTTP server and destroys the data source without knowing a harvest is running. See **CRAFT-026**.

**R7.5 — A failed background job MUST leave a record.** A run that neither completes nor fails is invisible, and invisible failures in clinical data ingest are the worst outcome in this system. Terminal states only.  
_Tier:_ Reviewable

**R7.6 — Assume every action is audited.** All infrastructure and data access is logged to the `AA-Org-Trail`. Write code on the assumption that any action is attributable and reviewable after the fact.  
_Tier:_ Reviewable (organizational control)

---

## R8 — Infrastructure

Per `.cursor/rules/aws-hipaa-cloud.mdc`. These are compliance rules, not preferences.

**R8.1 — HIPAA workloads MUST be in `us-east-2` or `us-west-2`.** `us-east-1` **MUST NOT** be used for the `AA-HIPAA-Production` account. The one exception is services that are global-only and require `us-east-1` by design — CloudFront certificates via ACM — which **MUST** be recorded in the exception register (R8.7).  
_Tier:_ Reviewable

**R8.2 — S3 buckets holding sensitive data MUST use the organization CMK.** `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`. SSE-S3 (`AES-256`) **MUST NOT** be used for sensitive data.  
_Tier:_ Reviewable

**R8.3 — IAM policies MUST NOT use `Resource: "*"` or `Action: "*"`** unless the API genuinely does not support resource-level permissions, in which case it goes in the exception register.  
_Tier:_ Aspirational — both GitHub deploy roles attach `AdministratorAccess`. See **CRAFT-024**. This is the largest open gap against this section.

**R8.4 — Identity is IAM Identity Center and IAM roles only.** No IAM users, no long-lived access keys, no access keys in code. Cross-account and CI access uses role assumption; GitHub Actions uses OIDC with environment-scoped `sub` claims.  
_Tier:_ Reviewable — currently satisfied, and worth protecting.

**R8.5 — Stateful production resources MUST carry both deletion protection and `lifecycle { prevent_destroy = true }`.** The two guard different failures: provider flags stop a `destroy`, and `prevent_destroy` stops a _forced replacement_ slipping through an approved plan. Applies to Aurora, the documents bucket, and KMS keys. Test compositions are exempt and intentionally destroyable.  
_Tier:_ Aspirational — the provider flags are in place, the `lifecycle` blocks are not. See **CRAFT-028**.

**R8.6 — Container base images MUST be pinned by digest.** A tag is mutable, so a tag makes the same commit produce different images over time. [`infra/containers/sftp-relay/Dockerfile`](../../infra/containers/sftp-relay/Dockerfile) is the pattern to copy.  
_Tier:_ Aspirational — the API Dockerfile uses a floating tag in all three stages. See **CRAFT-027**.

**R8.7 — Every exception to R8 MUST be registered.** An exception needs a comment at the code site _and_ an entry in the register below, stating what, why, and what compensating control applies. A shortcut that announces itself is acceptable; an undocumented one is not.  
_Tier:_ Reviewable

### Exception register

| Exception                                         | Scope                                  | Justification                                                           | Compensating control                                                                                                                                             |
| ------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ecr:GetAuthorizationToken` on `Resource: "*"`    | Deploy roles                           | The API does not support resource-level permissions for this action     | Action is read-only and grants only a short-lived registry token                                                                                                 |
| CloudFront and ACM operations in `us-east-1`      | Web distribution certificates          | CloudFront requires certificates in `us-east-1`; global service         | No PHI in scope; certificate metadata only                                                                                                                       |
| `AdministratorAccess` on both GitHub deploy roles | `infra/envs/{test,prod}/iam_github.tf` | **Temporary**, acknowledged in-code, pending least-privilege derivation | OIDC with environment-scoped `sub` claims; required reviewers on prod. Tracked as **CRAFT-024** — this entry is a remediation commitment, not a permanent grant. |
| `us-east-2` as a code default                     | `config/env.ts` line 6                 | Encodes the R8.1 region lock rather than an environment fact            | Wrong value would be immediately visible; narrow exception to R6.3                                                                                               |

---

## R9 — CI gates and pull requests

**R9.1 — Typecheck, lint, and tests MUST pass before merge.**  
_Tier:_ Automated

**R9.2 — `format:check` MUST be a CI gate.** Fast, deterministic, no false positives.  
_Tier:_ Aspirational — the script exists and runs nowhere. See **CRAFT-004**.

**R9.3 — Coverage MUST be measured with thresholds that only ratchet upward.** Set the initial threshold at the currently measured value, not an aspirational one, or the gate never gets adopted.  
_Tier:_ Aspirational — no coverage configuration exists. See **CRAFT-003**.

**R9.4 — The deploy path MUST be gated at least as strictly as the PR path.** `terraform plan` with a failure on unexpected changes, integration tests before the ECS update, and a dependency audit at an agreed severity. Gating the low-consequence path more tightly than the high-consequence one is backwards.  
_Tier:_ Aspirational — see **CRAFT-030**.

**R9.5 — Test and prod MUST execute the same pipeline.** One reusable workflow, environment-specific inputs. Duplicated workflows drift, and when they drift test stops being a rehearsal for prod.  
_Tier:_ Aspirational — ~150 duplicated lines across the two deploy workflows. See **CRAFT-030**.

**R9.6 — Toolchain versions MUST be declared once and pinned.** Terraform floors agree across modules; the pnpm version derives from `packageManager`; `turbo` is pinned to an exact version. `"latest"` is prohibited for any build tool.  
_Tier:_ Aspirational — see **CRAFT-029**.

**R9.7 — Shared dependencies MUST be single-versioned.** `zod`, `react`, and `typescript` resolve to one version across the workspace. Note that a permissive **peer** dependency range is correct and not a violation — `core-ui` declaring `react: ^19.0.0` as a peer is the intended pattern.  
_Tier:_ Aspirational — one stale `zod` range. See **CRAFT-031**.

**R9.8 — `@types/*` belong in `devDependencies`.** Types are erased at build; shipping them inflates the production image and misrepresents what the service needs at runtime.  
_Tier:_ Reviewable — three misplaced in `apps/api`. See **CRAFT-031**.

**R9.9 — `_sandbox/` MUST NOT be referenced from tests or production code.** It is gitignored, may contain PHI-bearing captures, and does not exist in CI. Use inline synthetic fixtures, or committed minimal JSON under `__tests__/` with fake identifiers. Never copy a production Hub or Suno response into a test without redacting PHI.  
_Tier:_ Automated in effect (CI has no `_sandbox/`, so a reference fails the build)

**R9.10 — Database changes are migrations only.** `synchronize` stays `false`. Migrations live in [`apps/api/src/migrations/`](../../apps/api/src/migrations).  
_Tier:_ Reviewable

**R9.11 — A pull request SHOULD state which rules it is exercising or excepting.** If you are knowingly leaving an Aspirational violation in place, say so — it is a much shorter conversation than the reviewer finding it.  
_Tier:_ Reviewable

---

## Adopting this charter

The rules above describe a target state. The path is deliberately incremental.

**Now.** Rules already at the Automated tier are in force. Reviewable rules are in force for new code as of this document's date. Aspirational rules apply to new code and to code you substantially edit, per the ratchet.

**Next, in this order.** Convert Reviewable rules to Automated where a mechanism exists, because the Reviewable tier is where standards quietly erode. The highest-value conversions, cheapest first:

1. `no-restricted-properties` on `process.env` outside `config/` — enforces **R6.1**
2. `no-restricted-imports` banning `@quiver/types` in `packages/core-ui` — enforces **R1.3**
3. `no-console` in `apps/api/src`, once the logger exists — enforces **R7.1**
4. `switch-exhaustiveness-check` — enforces **R3.6**
5. `format:check` in CI — enforces **R9.2**
6. `dependency-cruiser` for the R1 boundary rules and the R5.2 `export *` ban
7. Coverage thresholds at the measured baseline — enforces **R9.3**

Each is a small change that removes a class of review comment permanently, which is a better use of reviewer attention than catching the same violation repeatedly.

**Keeping this document honest.** When a CRAFT finding is closed, promote its rule from Aspirational to Automated or Reviewable and delete the cross-reference — the same delete-when-fixed convention the audits use. A charter that accumulates stale Aspirational rules stops being a description of the codebase and becomes a wish list, and the moment reviewers notice that, they stop citing it.
