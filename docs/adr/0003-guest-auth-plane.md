# ADR-0003 — Guest is its own auth plane and product surface

**Status:** Accepted  
**Date:** 2026-08-20  
**Deciders:** mark.gidman@aa

## Context

Arrow Care and Arrow Apex are used by people who are **customers of Quiver practice users**, not Quiver practice users themselves. They complete assigned intake and consulting work. They do not have a staff Cognito account, a home org membership, a feature checklist, or a reason to see the operator / practice / portfolio shells.

Two pressures follow from that, and they pull in the same direction:

1. **Auth, UX, and workflow are a different product.** A guest claims a magic link (or a kiosk grant), optionally verifies with email OTP and/or knowledge factors against `cdr_patient`, completes gated items, and ends the session. That is not "the staff app with some routes hidden."
2. **Shipping `apps/web` to those browsers is a security and performance cost with no product return.** The staff SPA is the full Quiver console — feature-gated nav, impersonation-aware session, org switcher, clinical tools. Putting that bundle on a patient-facing origin enlarges the attack surface a stranger can read and the payload they must download.

Staff identity is Cognito plus `quiver.sid` on `/auth` and `/api` ([`docs/identity-and-auth-architecture.md`](../identity-and-auth-architecture.md) §5). Guest is mentioned there only in passing (§6.3–6.5). The operator constants live in [`docs/guest-workflow-platform.md`](../guest-workflow-platform.md). The hard line is in [`AGENTS.md`](../../AGENTS.md).

## Decision

**Guest is a second product surface, not a feature flag inside the staff app.**

The plane is four isolations that must stay together:

| Layer     | Staff                                        | Guest                                                                             |
| --------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| Cookie    | `quiver.sid` (optional parent domain)        | `quiver.guest.sid` — host-only, no `SESSION_COOKIE_DOMAIN`                        |
| Mount     | `/auth`, `/api` + Passport / principal stack | `/guest` only — not under `/api`                                                  |
| Principal | Cognito-backed `Principal`                   | `GuestPrincipal` (`grantId`, `assignmentId`, `ownerOrgId`, `verifiedAt`, `kiosk`) |
| SPA       | `apps/web` on `cloudfront_web`               | `apps/care` and `apps/apex` on `cloudfront_care` / `cloudfront_apex`              |

Wiring is in [`apps/api/src/app.ts`](../../apps/api/src/app.ts): staff session on `['/auth', '/api']` (lines 220–222); guest session middleware (lines 224–238) with host-only cookie; `app.use('/guest', guestSessionMw, createGuestRouter(...))` at line 299. Cookie name defaults in [`env.ts`](../../apps/api/src/config/env.ts) line 216. Origins and idle TTL are the constants in [`docs/guest-workflow-platform.md`](../guest-workflow-platform.md). CloudFront modules are [`infra/envs/prod/cloudfront_web.tf`](../../infra/envs/prod/cloudfront_web.tf) (test matches).

`guest-workflow-access` in [`FEATURE_KEYS`](../../packages/types/src/featureCatalog.ts) gates whether a **practice** may issue guest work. It does not turn guest mode on inside `apps/web`.

**CRAFT-015 is not this decision.** Two deploy targets and two domains are required here. Duplicated SPA _source_ (`apps/care` ≈ `apps/apex`) remains a defect under **R1.4**. This ADR blesses two surfaces, not two copies of the code.

## Conditions this decision must meet

1. **No staff token reuse on guest paths, and no guest token on staff or product-agent paths.** [`AGENTS.md`](../../AGENTS.md) hard line. **Status: met** by separate cookie names, separate routers, and `GuestPrincipal` never going through the staff principal resolver (identity §6.5).

2. **Guest is not mounted under `/api`.** A future convenience refactor that nests `/guest` inside the staff session stack would collapse the plane. **Status: met** — `app.ts` line 299.

3. **Guest audit names the grant, not a staff user.** `audit_log.actor_grant_id` → `workflow_access_grant.id`; owner org is `actor_org_id` / `effective_org_id` ([`docs/guest-workflow-platform.md`](../guest-workflow-platform.md) Audit). A marketing CSV session is a different purpose on `quiver.guest.sid`. Visit routes reject it. Its verify and download rows leave `actor_grant_id` null, because that foreign key is the workflow grant, and record the marketing grant slug instead. **Status: met.**

4. **CORS is limited to the Care and Apex origins** (`GUEST_APP_ORIGINS`). Test: `care.arwaud.com`, `apex.arwaud.com`. Prod: `care.arrowaud.io`, `apex.arrowaud.io`. **Status: met** when those env values are the only entries.

5. **Guest session cookie stays host-only.** Sharing a parent `SESSION_COOKIE_DOMAIN` with `quiver.sid` would let a guest origin participate in the staff cookie jar. **Status: met** — `app.ts` lines 233–237.

6. **PHI verification policy stays on the assignment**, not on a staff feature flag. Knowledge factors read `cdr_patient`; `canAccessPhi` on a staff principal is irrelevant to `/guest`. **Status: met.**

## Consequences

**Four frontends, two auth planes, one API process.** **R1.5** still holds: guest is a router and a cookie on the same Express app, not a second service. The isolation is identity and delivery, not compute. The monorepo register row already names four frontends; this ADR is why two of them are not `apps/web`.

**Staff feature resolution does not apply.** Guests resolve against the invited org + guest role ([`docs/features-roles-and-shells.md`](../features-roles-and-shells.md) §5.3; identity §6.5). A new guest capability is a grant/assignment rule, not a `FEATURE_KEYS` entry on the guest principal.

**Attack surface shrinks by omission.** Care and Apex do not ship the staff console, impersonation UI, or org switcher. That is the security argument. It is also the performance argument: guests download a small intake app.

**Operational cost is two extra distributions and two extra deploy steps** (`scripts/cd/deploy-guest-bundles.sh`, env READMEs). That is cheaper than a unified SPA plus a perfect hide-the-console discipline, and it is the cost we accepted.

**Source duplication is still a defect.** Closing CRAFT-015 (one parameterized guest app, two mounts) is compatible with this ADR and is the intended direction under **R1.4**. Collapsing Care and Apex onto `apps/web` is not.

## Alternatives considered

**A guest shell inside `apps/web` behind a flag.** Declined: different users, different session, different threat model. Hiding nav is not isolation. The staff bundle would still be on the guest origin.

**Shared parent cookie domain.** Declined: staff and guest cookies on a common parent would couple logout, CSRF, and XSS blast radius across products that must not share a principal.

**Guest routes under `/api` on the staff session stack.** Declined: the staff principal middleware, impersonation, and `X-Org-Context` resolver are the wrong substrate. A guest is not a user who forgot to log in.

**One CloudFront app with path-based Care/Apex.** Declined: we want separate origins, separate CORS, and a guest cookie that cannot be set for the staff app. Path-prefixing on one distribution would fight host-only cookies and would still ship one origin's worth of confusion. Two domains is the business requirement (CRAFT-015's recommended fix says the same).

**A separate guest API service.** Declined on **R1.5** / **R0.2**. Isolation of cookie, router, and principal is enough; a second deployable would not make the guest plane more separate in the ways that matter.

## Revisit triggers

Reopen this decision when any of these is observably true:

- **A single account identity must span staff and guest** — the same human is both a practice user and a Care/Apex recipient as one principal.
- **The threat model changes** such that shipping the staff SPA to guest browsers is acceptable and we are willing to pay the payload and analysis cost.
- **Care and Apex converge into one branded surface with one domain.** Two CloudFront apps would then be leftover, not required. (Two _source trees_ can already converge without reopening this.)
- **Guest work must run inside the staff session** (for example a kiosk that is also a logged-in front-desk console). That is a new product, not a reason to reuse `quiver.guest.sid` on `/api`.

Until then, guest stays its own cookie, router, principal, and CloudFront apps.
