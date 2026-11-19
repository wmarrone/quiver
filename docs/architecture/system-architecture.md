# Quiver — System architecture

**Last reviewed:** 2026-11-18 (America/Chicago) against master `8b8c0b2bb1b7589e14308a450ffb68597ac9bc60`.

**Rule.** This page is the stack authority. Precedence in [AGENTS.md](../../AGENTS.md) and [R1.6](../dev/engineering-standards.md) name it. It is repo-only. It is not an operator doc, and it must not be added to the operator-docs manifest.

It is not the authority on authz, PHI, tenancy, session, AWS region, encryption, or IAM. Those winning pages are [identity and auth architecture](../identity-and-auth-architecture.md), [aws-hipaa-cloud](../../.cursor/rules/aws-hipaa-cloud.mdc), and [secrets and encryption](../secrets-and-encryption.md). Feature work follows the AGENTS.md pointer table. It does not defer those subjects here.

**Background.** Domain language is [substrates.md](./substrates.md). That page is not a stack contract.

## Core stack

**Rule.**

| Layer                | Choice                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language             | TypeScript                                                                                                                                                          |
| Runtime and packages | Node 24 and pnpm                                                                                                                                                    |
| Monorepo             | Turborepo                                                                                                                                                           |
| Apps                 | `@quiver/api`, `@quiver/web`, `@quiver/care`, `@quiver/apex`, `@quiver/ztheme`                                                                                      |
| Styling              | Tailwind 4. No `tailwind.config`. No Tailwind-preset package. No parallel CSS-in-JS unless an ADR                                                                   |
| Components           | React, Vite, and shadcn on the `radix-ui` package, plus the Base UI combobox at `packages/core-ui/src/components/ui/combobox.tsx`. No per-feature component library |
| API                  | Node and Express                                                                                                                                                    |
| ORM                  | TypeORM                                                                                                                                                             |
| Primary datastore    | Amazon Aurora, MySQL-compatible. See the [Aurora module](../../infra/modules/aurora/main.tf)                                                                        |
| Auxiliary datastores | SQLite or DuckDB only for a targeted case. Each use needs a one-line rationale in the feature plan or an ADR. No tracked package manifest depends on either today   |
| Cloud                | AWS. Region and encryption live in [aws-hipaa-cloud](../../.cursor/rules/aws-hipaa-cloud.mdc)                                                                       |
| AI                   | AWS Bedrock when AI is in scope. AI is not current e1 scope. See the AI hard line in [AGENTS.md](../../AGENTS.md)                                                   |

The house packages are `@quiver/types`, `@quiver/api-client`, `@quiver/core-ui`, `@quiver/definitions`, `@quiver/email-branding`, `@quiver/cognito-email-otp-lambda`, `@quiver/eslint-config`, and `@quiver/tsconfig`. None of them is a Tailwind preset.

## Repository layout

**Rule.** `apps/` holds the five apps named above. `packages/` holds the eight shared packages named above. New UI uses Tailwind utilities and the shared design system. A new app or a second styling stack needs an ADR.

## API contract

**Rule.** Clients speak REST and JSON to Express. Error responses are RFC 7807 problem documents. The owner is `sendProblem` in [problemJson.ts](../../apps/api/src/middleware/problemJson.ts). The rule is [R4.1](../dev/engineering-standards.md). There is no OpenAPI file in the tree.

## Public identifiers

**Rule.** Tables may use numeric primary keys. URLs, path params, and request bodies address resources with a stable public identifier: a lowercase alphanumeric slug, ASCII `a–z` and `0–9` only. Slugs are opaque. Generation is 24 characters from `crypto.getRandomValues` ([slug.ts](../../packages/types/src/slug.ts)). They are not sequential integers. Human-readable names belong in display fields. Do not accept a client-supplied numeric primary key as the only locator for a protected read or write. Resolve slug to row in the service layer after authz. Uniqueness is a unique slug column. `POST /api/me/impersonate` accepts a numeric user id in the body today. The handler is limited to operators. This card does not change that route.

## Organizations

**Background.** The catalog below is **Rule.** Org types are `platform`, `investor`, `network`, `support_service`, `aud_practice`, and `ent_practice` ([orgTypes.ts](../../packages/types/src/orgTypes.ts)). Retired codes `buying_group` and `franchisor` must not be reused. Org type is not authorization. Features and the relationship graph win ([ADR-0004](../adr/0004-feature-catalog-authorization.md), [org multi-capacity and lifecycle](../org-multi-capacity-and-lifecycle.md)). Many-to-many links are explicit `org_relationship` rows.

Do not assume Postgres-style row-level security. If DB-enforced row rules are introduced later for MySQL/Aurora, capture them in an ADR.

## Identity

**Background.** The lines in this section are **Rule** for what is built. The contract is [identity and auth architecture](../identity-and-auth-architecture.md). Do not restate IdP setup here.

Staff identity is one Cognito user pool and two app clients on it: staff `app` and `assistant` ([Cognito module](../../infra/modules/cognito/main.tf)). Login is a hand-rolled Cognito Managed Login code exchange. The SPA starts on email. Optional email OTP is [ADR-0002](../adr/0002-cognito-email-otp-lambda.md). Passport only holds the session. Guest access is a separate, non-Cognito plane ([ADR-0003](../adr/0003-guest-auth-plane.md), [guest workflow platform](../guest-workflow-platform.md)). MFA is `OPTIONAL` in test and prod ([test Cognito](../../infra/envs/test/cognito.tf), [prod Cognito](../../infra/envs/prod/cognito.tf)).

## Front ends

**Rule.** Product UI is Vite, React, Tailwind 4, and shadcn, shared through `@quiver/core-ui`. There is no `tailwind.config` to keep aligned.

## HIPAA and security (expectations for plans)

**Background.** Engineering expectations for plans. Not implemented controls.

- Use HIPAA-eligible AWS services where PHI is involved, and a BAA where required. Region, encryption, and IAM shape: [aws-hipaa-cloud](../../.cursor/rules/aws-hipaa-cloud.mdc).
- HITRUST is an expected target.
- Encryption and secrets: [secrets and encryption](../secrets-and-encryption.md) and [ADR-0005](../adr/0005-application-field-encryption.md).
- Least privilege is the expectation. The test and prod GitHub deploy roles attach AdministratorAccess today. That attachment is an open gap tracked by QVR-137. Assumption is limited to the OIDC subject for the test environment on master and the production environment on `v*` tags ([test deploy role](../../infra/envs/test/iam_github.tf), [prod deploy role](../../infra/envs/prod/iam_github.tf)). Scoping to that OIDC subject is not least privilege.
- PHI audit logging: the schema and the request binding exist ([AuditLog.ts](../../apps/api/src/entities/AuditLog.ts), [auditContext.ts](../../apps/api/src/middleware/auditContext.ts)). Call-site coverage is not confirmed here. No full-coverage claim. The audit contract is [identity and auth architecture](../identity-and-auth-architecture.md).
- No PHI in client logs is an expectation. That expectation is not confirmed.
- Raw PHI in a Bedrock prompt or retrieval is an expectation for a future feature plan. AI is not current e1 scope ([AGENTS.md](../../AGENTS.md)).

## AWS deployment

**Rule** for the defaults that match the tree.

- The API compute default is a long-lived Express service on ECS on Fargate ([ECS service module](../../infra/modules/ecs_service/main.tf)). Another compute model needs an ADR ([ADR index](../adr/README.md)). The accepted Lambda exception is [ADR-0002](../adr/0002-cognito-email-otp-lambda.md).
- CloudWatch today; tracing (e.g. X-Ray) and any third-party APM need an ADR.
- Trunk is `master`. Non-production deploys from master. Production deploys from `v*` tags. ECS rolls. Migrations expand, then contract. The release rules live in [engineering standards](../dev/engineering-standards.md).

**Background.** Bulk movement should stay near the data and avoid needless cross-region hops. Feature plans for large pipelines should name expected volume and the costly hop. That is an expectation for plans.

## Where the rest lives

**Background.** Link these. Do not restate them.

- Feature catalog: [featureCatalog.ts](../../packages/types/src/featureCatalog.ts) and [ADR-0004](../adr/0004-feature-catalog-authorization.md).
- Guest plane: [ADR-0003](../adr/0003-guest-auth-plane.md) and [guest workflow platform](../guest-workflow-platform.md).
- CDR, Suno file feed, and NOAH ES: the pages named in the AGENTS.md pointer table, including [Suno file feed](../suno-file-feed-architecture.md), [Suno CDR patient sync](../suno-cdr-patient-sync.md), [NOAH ES architecture](../noah-es-architecture.md), and [ADR-0015](../adr/0015-noah-es-webhook-event-receiver.md).
- Active GL: Sage, in the [systems registry](../registry/systems.md).
- Care Report is planned ([persona capabilities](../persona-capabilities.md)). This page does not describe it as a shipped surface.

## ADR queue

**Background.** No production preference between OIDC and SAML is recorded. Provider types include both families ([identity and auth architecture](../identity-and-auth-architecture.md)). This page states no retention number, no dashboard claim, and no non-AWS observability vendor.
