# Quiver — System Architecture

This document is the **default technical contract** for the product codenamed **Quiver**. Feature specs and implementation plans should **defer here** unless they explicitly record an exception or ADR (Architecture Decision Record).

**Audience:** engineers, planners, and AI agents building feature documentation and code.

**Domain language** (practices, locations, roles, clinical/business substrates) lives elsewhere—use it for terminology alignment, not for stack decisions:

- [substrates.md](./substrates.md) — human and technical substrates, clinical vs business systems

**Non-goals:** Content under `Software/` is **not** a source of truth for code, architecture, or UX; it is a prototype area for requirements exploration only.

---

## Core stack

| Layer                | Choice                                                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language             | TypeScript everywhere                                                                                                                                                                                      |
| Monorepo             | Turborepo                                                                                                                                                                                                  |
| Web UI styling       | [Tailwind CSS](https://tailwindcss.com/) — utility-first styling; shared theme tokens (colors, spacing, typography, radii) in the monorepo. No parallel CSS-in-JS stacks for product UI unless an ADR.     |
| Web UI components    | React + Vite + [shadcn/ui](https://ui.shadcn.com/) (Radix primitives; Tailwind-native patterns). Compose from the shared design system; do not introduce one-off parallel component libraries per feature. |
| API                  | Node.js + Express                                                                                                                                                                                          |
| ORM                  | TypeORM                                                                                                                                                                                                    |
| Primary datastore    | **Amazon Aurora (MySQL-compatible)** — treat as the main transactional system (cluster/endpoints/failover), not “generic RDS” as the mental model.                                                         |
| Auxiliary datastores | **SQLite** and/or **DuckDB** only for **targeted** cases (e.g. local/dev ergonomics, embedded analytics, OLAP-shaped workloads). Each use requires a one-line rationale in the feature plan or an ADR.     |
| Cloud                | AWS (deployment target)                                                                                                                                                                                    |
| AI                   | AWS Bedrock (when AI is in scope)                                                                                                                                                                          |

### UX and UI quality

Quiver assumes **high craft**: clear information hierarchy, accessible interactions, cohesive visual language, and polished **loading, empty, and error** states. Feature plans should call out **UX-critical flows** and **review expectations** (e.g. stakeholder-facing vs internal admin), not only happy paths.

---

## Repository layout (Turborepo)

Intended shape (exact package names may evolve):

- **`apps/`** — deployable surfaces (at minimum a Vite React web app; room for more apps later, e.g. extension build targets).
- **`packages/`** — shared libraries: types, API client, **Tailwind preset/theme**, **shadcn-based UI kit**, config, eslint/tsconfig bases.

**For agents:** New features should state which **app(s)** and **shared package(s)** they touch. Prefer shared types and clients over duplicated DTOs. New UI should use **Tailwind utilities and design tokens** plus **shadcn patterns**—not ad-hoc CSS or parallel stacks per feature.

---

## API and client contract

- **REST + JSON** between clients and Express.
- Prefer **OpenAPI** for documented endpoints where the surface is stable or shared across multiple clients (web, extension, future surfaces).
- **Errors:** Use a **single documented JSON error envelope** for application errors (stable `code`, human-readable `message`, optional `details`). Prefer **RFC 7807 Problem Details** (`application/problem+json`) where it reduces client ambiguity; if not used everywhere, document the chosen envelope in the OpenAPI spec.

**For agents:** Feature plans should list **resources**, **authorization rules**, **idempotency** where relevant, and **error shape** for new endpoints.

---

## Public identifiers (slugs vs internal IDs)

- **Internal storage:** Tables may use **numeric primary keys** (or other internal surrogates) in Aurora; that is an implementation detail.
- **Application and API surface:** Address resources in **URLs, path params, and request bodies** using a **stable public identifier**: a **lowercase alphanumeric slug** (ASCII `a–z` and `0–9` only—no uppercase, no predictable sequences).
- **Unguessable by design:** Public slugs must be **opaque and high-entropy** (e.g. generated with a CSPRNG), **not** sequential integers, **not** enumerable patterns, and **not** guessable from other fields. The goal is that an attacker cannot plausibly **spray IDs** in URLs or POST bodies and receive useful data. Human-readable names belong in **display fields**, not in the sole public key.
- **Never expose internal numeric IDs** to clients as the primary handle for protected resources, and **do not accept** client-supplied numeric primary keys as the only locator for authorization-sensitive reads or writes—resolve **slug → internal row** in the service layer after **authz**.
- **Uniqueness:** Enforce **globally unique** (or clearly scoped-unique, if documented) public slugs at the database layer where appropriate (`UNIQUE` on the slug column).

**For agents:** New resources should specify the **public slug column**, **generation strategy**, **uniqueness scope**, and how OpenAPI documents the slug—not the internal id.

---

## Data layer and organizations

- **Primary transactional store:** Aurora MySQL for TypeORM-managed application data scoped to **organizations**.
- **Organizations:** First-class entities identified by **`org_id`**. Each organization has a **type** (e.g. practice, affiliated entity, parent org—the exact taxonomy is a product decision). Rows that belong to a single organization carry **`org_id`**; enforce access and isolation in the **application layer** (plus migrations/constraints as appropriate).
- **Organization graphs:** Organizations can have **many-to-many relationships** with each other (e.g. affiliation, contract, ownership). Model these with explicit association or junction records—not implicit duplication of org rows. Feature plans should state **which org types** may link to **which**, and **cardinality or visibility rules** when they are non-obvious. Features that rely on cross-org access must say **which `org_id` owns persisted data** and **how** related orgs are authorized to read or act.
- **Do not assume** Postgres-style row-level security. If DB-enforced row rules are introduced later for MySQL/Aurora, capture in an ADR.
- **SQLite / DuckDB:** Use only where clearly justified; document **sync boundaries**, **PHI handling**, and **organization scope** if the store can hold sensitive data.

**For agents:** Assume persistence uses the **primary MySQL (Aurora)** database unless the feature explicitly uses something else. **Call out SQLite or DuckDB only when** the feature relies on them. Always state **organization scope** (including **org type** and **M2M** implications when relevant), **how `org_id` is established** (never from unchecked client input alone), and **indexes** on `(org_id, …)` for org-scoped queries.

---

## External integrations

Expect **substantial** push/pull integration with **external systems**: EHR/OMS, partner portals, manufacturer systems, payers, IdPs, and others—see [substrates.md](./substrates.md).

**For agents:** Integration features must specify **direction** (inbound vs outbound), **trigger** (scheduled, event-driven, manual), **idempotency**, **conflict handling**, **PII/PHI classification**, **audit trail**, and **failure modes** (partial sync, retries, dead-letter). Larger features should include a dedicated integration subsection or linked doc.

---

## Identity, SSO, and session model

### Why Amazon Cognito

Practices and **affiliated organizations** use different authentication mechanisms. We need **SSO** against **many external IdPs** (SAML/OIDC as supported by Cognito). Cognito is the **federation/broker** so application code does not implement N bespoke integrations to N IdPs.

### Minimum IdP coverage

At minimum, Quiver must support SSO for:

- **Google Workspace** domains
- **Microsoft 365** domains (identity typically **Entra ID / Microsoft Entra ID**, formerly Azure AD)

Treat these as **first-class** paths through Cognito. Onboarding, admin tooling, and tests must **not** assume a single enterprise IdP. Additional IdPs are **additive**.

### Sign-in experience: email first, then route by domain

- **Collect email before anything else.** The sign-in journey should begin with the user entering an **email address** (not a password field and not an IdP picker as the first step).
- **Domain drives the auth path.** After the email is known, its **domain** determines what happens next:
  - Domains tied to **federated SSO** (e.g. **Google Workspace**, **Microsoft Entra** for Microsoft 365) → send the user through the **third-party IdP** handoff (brokered by Cognito).
  - Domains configured for **native Cognito** authentication (e.g. email/password managed in the user pool, or Cognito-hosted flows for those identities) → continue with the **Cognito email/password** (or equivalent) path for that domain.
- **App + Cognito data must agree** on which domains map to **SSO vs native** flows; that mapping lives in **Aurora** (and Cognito federation config) as described below.
- **Hosted UI:** Use **Cognito Hosted UI** when it can support this **email-first, domain-routed** model cleanly. If Hosted UI cannot deliver the required UX, a **custom** login UI is acceptable—same routing rules apply. Do not default to custom UI without trying Hosted UI first.

### Two coordinated planes

Do **not** conflate these:

1. **Cognito (AWS)** — Federation **configuration**: identity providers, app clients, **Hosted UI** vs custom login (see **Sign-in experience** above), attribute mapping, etc., per product strategy.
2. **Quiver application data (Aurora)** — **Domain and organization mapping** and product semantics: which **email domains** (or other stable identifiers) map to which **organizations** (`org_id`, **type**, display metadata), **many-to-many links** between orgs where the product needs them, and onboarding lifecycle. Required to **route users to the correct organization(s)** and for UX/business rules Cognito alone does not store.

### Provisioning and sync

When onboarding or changing a practice/organization, **Cognito configuration and app-side mapping must stay aligned**. **Prefer programmatic provisioning:** use **AWS APIs** (Cognito and related IAM-safe automation) to create or update IdP federation and clients when adding or changing practices/orgs; avoid **manual console-only** steps as the default.

Feature plans for onboarding should name **which side** is updated (Cognito vs app DB), **idempotency**, and **rollback** on failure.

### Express integration

**Passport.js** and **OpenID Connect** (or Cognito-supported token validation flows) are the planned approach for validating tokens/sessions against the broker—document as patterns, not pinned versions.

**For agents:**

- Separate **authentication** (who; broker + IdP) from **authorization** (what **organization(s)** and **roles** the principal may exercise).
- Document **claim → organization resolution**, including **domain/email → `org_id`** rules and any use of **org type** or **org-to-org** relationships.
- Map **Cognito claims/groups** vs app-level **roles** in **one place** (e.g. an auth module)—do not scatter.
- Admin flows for “add practice” / “connect SSO” should assume **API-driven Cognito updates** unless an ADR says otherwise.

### Auth flow (conceptual)

Only **one** path from `domainRoute` applies per sign-in (federated **or** native), depending on the email domain.

```mermaid
flowchart TD
  userEmail[UserEntersEmail]
  domainRoute[RouteByEmailDomain]
  googleIdP[GoogleWorkspace]
  msIdP[Microsoft365_Entra]
  otherIdP[OtherFederatedIdPs]
  cognitoNative[CognitoNativeEmailPassword]
  cognito[AmazonCognitoBroker]
  app[QuiverWebOrClients]
  api[ExpressAPI]

  userEmail --> domainRoute
  domainRoute --> googleIdP
  domainRoute --> msIdP
  domainRoute --> otherIdP
  domainRoute --> cognitoNative
  googleIdP --> cognito
  msIdP --> cognito
  otherIdP --> cognito
  cognitoNative --> cognito
  cognito --> app
  app --> api
```

### Integrations and data (conceptual)

```mermaid
flowchart LR
  external[ExternalClinicalAndBusinessSystems]
  integration[IntegrationLayer]
  aurora[AuroraMySQL]

  external --> integration
  integration --> external
  integration --> aurora
  aurora --> integration
```

---

## Multiple front ends

- **Standard web:** Vite + React + Tailwind, **shadcn/ui** for components. Keep `tailwind.config` and CSS variables aligned across apps that share the design system.
- **Chrome extension (and similar):** Additional **clients of the same REST API**; reuse shared packages (types, API client, Tailwind theme tokens). The extension may not ship every web component verbatim; keep **interaction quality and visual sophistication** aligned with the main app. Account for **CSP**, **token storage**, and **minimal extension permissions**.

---

## HIPAA and security (planning-level)

This is **not** legal advice. Engineering expectations for plans:

- Use **HIPAA-eligible** AWS services where PHI is involved; maintain a **BAA** where required.
- **HITRUST certification** is an expected target. Prefer **AWS-managed building blocks** that reduce undifferentiated compliance toil and align with common HITRUST control expectations—e.g. **ECS on Fargate** (no self-managed EC2 cluster patching for that layer), managed databases, and other services that keep **clear boundaries, logging, and patching** under AWS’s shared responsibility model. Deviations (e.g. raw EC2 for core workloads) need an explicit **ADR** with control ownership spelled out.
- Encryption in transit and at rest; **least-privilege** IAM; **no secrets** in the repository.
- **Audit logging** for PHI access and security-sensitive admin actions (at minimum: actor, **organization context** (e.g. `org_id` or relevant org ids), resource type, action, timestamp—exact schema left to implementation). **PHI reads must be audited** the same way as writes; see [identity-and-auth-architecture.md](../../docs/identity-and-auth-architecture.md) §8.
- **Guest isolation:** guest / kiosk / Apex sessions use a separate cookie and `/guest` router, not the staff session and not `/api`. See [guest-workflow-platform.md](../../docs/guest-workflow-platform.md).
- **Minimum necessary** PHI in APIs and logs; **no PHI in client-side logs** by default.
- **Bedrock:** Treat **raw PHI in prompts or retrieval** as opt-in per feature, with an approved pattern (e.g. de-identification, dedicated environment, review) documented in the feature plan. **When AI is in scope** (not current e1 certification), a product agent acts as that human user — same permissions and logging, inference only in HIPAA-eligible Bedrock, no platform service-role bypass. See [AGENTS.md](../../AGENTS.md).

---

## AWS deployment (conceptual)

- **Database:** **Aurora** as the primary managed MySQL-compatible store (clusters, reader/writer endpoints, failover).
- **API compute:** Default assumption: the API runs as a **long-lived service** on **ECS on Fargate** unless an ADR chooses a different model (e.g. Lambda). **Fargate** is the preferred default for compute: serverless containers fit both **HITRUST-oriented** operations (no cluster node OS to manage) and predictable packaging of the Express stack.
- **Targeted compute exception:** **Elastic Beanstalk** may be used for **dedicated high-volume import/export workloads** when workload-specific machine tuning or transfer economics show a clear performance/cost advantage. Treat this as an explicit design decision per workload, not a silent default for core API runtime.
- **Networking and data transfer (cost and design):** The product will perform **substantial data ingestion and movement** (integrations, sync, analytics handoffs, etc.). Design **explicitly for data locality and path efficiency** to limit avoidable **network egress, cross-AZ, and cross-region** charges: keep processing **near** data stores where possible, prefer **private** connectivity patterns between AWS services in the same region, batch or compress payloads when crossing boundaries, and avoid “chatty” cross-VPC or internet round-trips for bulk flows. Feature plans for large pipelines should note **expected volume**, **egress/ingress path**, and **any** cost-sensitive hop (e.g. SaaS → VPC → S3 → Aurora). Treat surprise **throughput bills** as a design smell—address in architecture reviews.
- **Observability:** Initially use **AWS-native** metrics, logs, and tracing (e.g. **CloudWatch**, **X-Ray** where applicable) so telemetry stays largely inside the **HIPAA BAA** boundary and does not multiply subprocessors or compliance review surface. Third-party APM or log platforms are an explicit **ADR** if they would process **PHI-adjacent** operational data.

---

## Source control and release defaults

- **Branch strategy:** trunk-based development on `master`.
- **Environment promotion:** commits to `master` auto-deploy to non-production environments; production deployment is promoted from immutable **release tags** (e.g. `v*`) through protected approval gates.
- **Default runtime deployment mode:** **rolling zero-downtime deployment** for ECS/Fargate services (health-checked, multi-AZ).
- **Database release contract:** use **N-1 compatible** migrations (`expand -> migrate/backfill -> contract`) so old and new app versions can safely overlap during rolling deploys.
- **Blue/green strategy:** not required on day 1; keep an ADR path to adopt blue/green later where stricter release isolation is needed.

---

## Planning-to-build workflow

- Before implementation begins, plans may include **embedded scaffold templates** (Terraform files, GitHub workflow YAML, runbook stubs) so the project can move directly into build mode without additional architecture drafting.
- These embedded templates are planning artifacts only until build starts; once implementation starts, generated files should remain aligned with this architecture contract and any accepted ADRs.

---

## Checklist for feature planning agents

Every feature spec should address the following where applicable:

- **Organizations + authz:** **`org_id`**, **org type**, and authorization (including **many-to-many org relationships** when they affect access). For auth/onboarding, **email-first** sign-in, **domain → SSO vs native Cognito** routing, **domain or identifier → organization** mapping, and **Cognito vs app DB** responsibilities. If touching SSO, ensure **Google Workspace** and **Microsoft 365** are considered—not only one IdP.
- **API:** Resources, OpenAPI touchpoints, idempotency, error contract.
- **Public IDs:** **Lowercase alphanumeric opaque slugs** in URLs/bodies; **no** reliance on guessable or client-supplied **numeric** primary keys for protected access (see **Public identifiers**).
- **Data:** Entities, **`org_id`** (and **org–org** links when applicable), migrations/indexes (assume **primary MySQL/Aurora**; mention SQLite/DuckDB **only** if the feature uses an alternate store).
- **Integrations:** External systems, direction, triggers, idempotency, PHI, failure handling.
- **PHI:** Classification and logging/audit implications.
- **AWS:** Services touched (e.g. Cognito federation/provisioning APIs, Aurora, Bedrock). For **high-volume data** or **integration** features, note **network path**, **HITRUST-relevant** service choices, and **cost/throughput** assumptions.
- **Delivery:** Branch/release behavior (trunk + tags), deployment mode (rolling by default), and any CI/CD workflow or Terraform module touchpoints required for safe rollout.
- **UI/UX:** Tailwind + shadcn; loading/empty/error states; accessibility for user-visible flows.
- **Clients:** Impact on web vs extension (or other clients).

---

## Checklist for implementation agents

The planning checklist above is for specs. When **writing code**, follow [AGENTS.md](../../AGENTS.md). Do not call a change done until:

- **`@quiver/types`** exposes an opaque public slug; never a numeric id as the client handle.
- An **API route** exists with the correct guard (`requireFeature` / `requireFeatureOrOperator` / `requireOperator` / `requirePhiAccess` — see identity §6.1).
- A **`packages/api-client` method** exists that the UI actually imports, or the change is explicitly API-only with no UI.
- The **UI is wired**, including loading / empty / error for user-visible flows, or the same API-only note.
- An **operator or feature doc** is updated if behavior changed; run `pnpm updocs` when the edited file is copied into `apps/api/content/operator-docs/`.
- **PHI read or write** emits `req.audit.log` (actor home user, effective org, resource, action, timestamp) with no PHI in `details`.
- A **test would fail** if the guard, client, or UI call were missing — not only a unit test of a new helper — including a denial case where relevant.

---

## Open questions / ADR queue

Decisions to record explicitly rather than diverge silently:

- Per-organization vs pooled Cognito app clients.
- Preferred **OIDC vs SAML** (or hybrid) for Google vs Microsoft in production.
- Hosted UI vs custom login: only where **email-first / domain routing** cannot be met with **Cognito Hosted UI** (default is to use Hosted UI when feasible).
- Exact **domain and claim mapping** rules for **organization** resolution (`org_id`, **org type**, **M2M** edges).
- Observability: retention, dashboards, sampling, and alarms on top of the **AWS-native** default (see **AWS deployment**); any move to **non-AWS** observability vendors.
- E2E and contract testing strategy.
- Any change to default API compute, release/deployment model, or auxiliary datastore choices above.
