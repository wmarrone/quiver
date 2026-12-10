# Agent contract

This file is the entry point for Cursor agents, cloud agents, and humans who launch them. The pages it points at are the **contract**. Do not re-derive authorization, public slugs, the organization graph, or shells from code archaeology, from a chat transcript, or from a parallel “agent-only” architecture.

These same pages are operator and developer documentation. Allowlisted files under `docs/` are copied into `apps/api/content/operator-docs/` and served in-product at `/admin/docs`. Keep one architecture. Do not fork a second copy for agents.

**Implement from architecture, not from operations or from the findings log.**

- `docs/identity-and-auth-architecture.md` is the live identity, session, org-graph, guard, and audit contract. Implement from it.
- `docs/identity-and-auth-operations.md` is the admin and ops guide (screens, runbooks, plain-language org vocabulary). Do not implement from it.
- `docs/dev/engineering-standards.md` is the live **code-quality** contract — layering, validation, config, observability, testing, and CI rules, numbered so a reviewer can cite one. Implement from it. It defers to this file and to identity architecture on anything authz, PHI, or tenancy related, so the two cannot disagree.
- `docs/dev/audit.md` and the other `docs/dev/*audit*.md` files are **findings logs**: what is still open, not how the system works. They are not the live contract. Do not implement new behavior from them. Use identity §8 for audit.

Always-on Cursor rules that stay thin and unchanged: `.cursor/rules/aws-hipaa-cloud.mdc` and `.cursor/rules/no-sandbox-in-tests.mdc`. Linear cards and delivery stages live in `.cursor/rules/quiver-delivery.mdc` (always on). Path-scoped rules under `.cursor/rules/quiver-*.mdc` point back here and at the pages below. A short completeness skill lives at `.cursor/skills/quiver-completeness/SKILL.md`. Thin Antigravity adapters under `.agents/` (`rules/*.md`, `skills.json`, `skills/load-card/`) inline those same `.cursor/rules/*.mdc` files via `@[...]` includes and register `.cursor/skills/` and `.claude/skills/` in place as the single source of truth — update rules in `.cursor/rules/`, not in `.agents/`.

## Starting a change

1. Identify the product area from the pointer table and **open those pages**. Do not skip this because a human pasted a file path later.
   Every change is also subject to `docs/dev/engineering-standards.md` — how code is layered, validated, configured, logged, and tested. Cite its rule numbers (`R3.2`, `R9.3`) in review rather than restating the principle.
2. If the change is authz, session, org graph, guards, audit, `X-Org-Context`, or impersonation, implement from `docs/identity-and-auth-architecture.md` — not from `docs/identity-and-auth-operations.md` and not from `docs/dev/audit.md`.
3. Keep the public identifier an opaque slug in `@quiver/types`. Feature keys live there; org type is not a permission.
4. Wire the stack in order: types → route + guard → `packages/api-client` → UI import (or an explicit API-only note) → docs / `pnpm updocs` → PHI audit → a denial test that would fail if the guard, client, or UI call were missing.
5. **Never commit or push to `master`. Never merge your own PR.** That holds in every mode. How you _deliver_ depends on how you were launched:
   - **Attended** (a human is in the session): leave the change in the working tree. The diff they read is the review. Do not create a branch, commit, or open a PR unless asked — packaging is theirs to decide.
   - **Unattended** (cloud or background agent): a feature branch and one coherent PR are the only handoff you have. Use them.

   To get CI, mark the PR ready (a push to a ready PR also runs CI); don't re-run a run that started as a draft. A red `ci-pr gate` on a draft is expected. Do not try to fix it.

   An approved human reviews and merges either way. Attendance changes the handoff, never the done bar.

6. Stop when the done bar is true. Do not announce done after a helper unit test alone.

## Pointer table

Read the page in the right-hand column **before** changing the area on the left. If two rows apply, read both.

| If you touch                                                                   | Read first                                                                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any feature / stack / slugs / `org_id`                                         | `docs/architecture/system-architecture.md`                                                                                                        |
| Code structure, layering, validation, config, logging, tests, CI, dependencies | `docs/dev/engineering-standards.md`                                                                                                               |
| Auth, session, org graph, guards, audit, `X-Org-Context`, impersonation        | `docs/identity-and-auth-architecture.md`                                                                                                          |
| Features, shells, operator vs customer                                         | `docs/features-roles-and-shells.md` and `docs/adr/0004-feature-catalog-authorization.md`                                                          |
| Org types, hats, BA/CE, anti-patterns                                          | `docs/org-multi-capacity-and-lifecycle.md`                                                                                                        |
| Guest / kiosk / Apex unauthenticated                                           | `docs/guest-workflow-platform.md` and `docs/adr/0003-guest-auth-plane.md`                                                                         |
| AWS / IAM / KMS                                                                | `AWS_ARCHITECTURE.md`, `.cursor/rules/aws-hipaa-cloud.mdc`, `docs/secrets-and-encryption.md`, and `docs/adr/0005-application-field-encryption.md` |
| Local prod Terraform / `pnpm release` / ECS image pins                         | `AWS_ARCHITECTURE.md` (local prod Terraform) and `docs/sftp-relay-operations.md`                                                                  |
| Personas / who the UI is for                                                   | `docs/persona-capabilities.md` and `docs/registry/`                                                                                               |
| Financial dashboards / month-to-date invoiced, delivered, collected            | `docs/financial-month-to-date-architecture.md` and `docs/financial-month-to-date-operations.md`                                                   |
| An accepted tradeoff, or a stack / datastore / compute decision                | `docs/adr/` — read the relevant ADR, and add one if you make such a decision                                                                      |
| A specific product area (CDR, questionnaires, IWMS, documents, Bullseye, etc.) | that feature’s own `docs/*-architecture.md` and `docs/*-operations.md`                                                                            |
| Suno nightly file feed / CDR ingest channels                                   | `docs/suno-file-feed-architecture.md` (file feed) and `docs/suno-cdr-patient-sync.md` (HTTP harvest companion)                                    |
| NOAH ES direct connection / webhook receiver / event drain                     | `docs/noah-es-architecture.md`, `docs/noah-es-connection-operations.md`, and `docs/adr/0015-noah-es-webhook-event-receiver.md`                    |
| Clinical measures / Bullseye and ASI inputs / which NOAH source to use         | `docs/adr/0016-noah-es-primary-clinical-source.md` and `docs/noah-clinical-measures.md`                                                           |
| Marketing support lists / patient outreach lists                               | `docs/marketing-support-lists-architecture.md` and `docs/marketing-support-lists-operations.md`                                                   |
| A Linear card, delivery stage, research brief, or plan/build pull request      | `.cursor/rules/quiver-delivery.mdc`                                                                                                               |

## Linear cards and delivery

Attended sessions use Linear. Stages, Mark's gates, who acts at each stage, artifacts, and what may be written on a card live in [`.cursor/rules/quiver-delivery.mdc`](.cursor/rules/quiver-delivery.mdc). Do not re-derive them here.

When I name a card, fetch it from Linear, read its comments and linked cards, open its research brief and plan if they exist, and summarize where it stands before doing anything.

Connect with your own Linear account (OAuth). [`.cursor/mcp.json`](.cursor/mcp.json) has the server URL only. `/load-card` runs that read-and-summarize. Only Mark merges. Agents never move a card into or past Ready to Plan, Build Plan Approved, Review & Merge, Released, or Done.

## Implementation done bar

Do not call a change done until all of the following are true. “The helper works in isolation” is not done.

1. **`@quiver/types`** — the public handle is an opaque slug. Never use a numeric id as the client handle.
2. **API route** with the correct guard (decision tree below).
3. **`packages/api-client` method** that the UI actually imports — or an explicit note that this change is API-only and has no UI.
4. **UI wired**, including loading / empty / error for user-visible flows — or the same API-only note.
5. **Operator or feature doc updated** if behavior changed. Root `pnpm updocs` is the alias for `pnpm --filter @quiver/api docs:sync`. Either name is fine; do not invent a third pipeline. Run it when you change a doc that is copied into `apps/api/content/operator-docs`.
6. **PHI read or write** emits `req.audit.log` (actor home user, effective org, resource, action, timestamp). No PHI in `details`.
7. **A test that would have failed without this change.** Test the requirement, not the implementation — a test written to mirror the code you just wrote passes whether or not the business rule is satisfied. For authz work that means a test that fails if the guard, client, or UI call were missing, plus a denial case (missing feature, wrong org, `canAccessPhi=false`, retired type rejected) where relevant. Not only a unit test of a helper you just wrote. See `R10` in `docs/dev/engineering-standards.md` for the general rule, the negative-case requirement, and the coverage bar.

## Guard decision tree

Copy this tree into any new route. It is also in identity §6.1.

- **Customer capability** → `requireFeature` or `requireAnyFeature`. There is **no operator variant** — `requireFeatureOrOperator` and `requireAnyFeatureOrOperator` were deleted. Operators hold real Platform-org grants and pass the same gate; a non-impersonating operator administers via `X-Org-Context` only when their own checklist grants that key. If an operator is blocked, the fix is a grant, not a guard. See `docs/adr/0004-feature-catalog-authorization.md`.
- **Platform-only** (orgs, relationships, feature-access admin, internal) → `requireOperator`.
- **Response or side effect includes PHI** → also `requirePhiAccess()`.
- **Never invent a third guard.** Never “trust the SPA.”
- **Do not use `requireOrgType` as authz.** Features and the relationship graph win. Org type is not a permission.

## Hard lines

These are not style preferences. Violating them creates a HIPAA or tenancy defect.

- **`X-Org-Context` is a request to switch.** The server binds `effectiveOrgId` only after `CrossOrgAccessResolver`. Never read that header in a controller to pick a row. Never let a tool or agent set it beyond the human session.
- **Guest is a separate cookie** (`quiver.guest.sid`), a separate router (`/guest`), and has no staff principal. Do not reuse guest tokens for staff or product-agent paths. Do not mount guest under `/api`.
- **Soft-delete** org graph, grants, and audit-adjacent rows. No hard-delete unless a named exception already exists in the identity doc.
- **Do not initiate impersonation from an agent path.** Act-as is break-glass; `canAccessPhi` is elevated and must stay audited.
- **`canAccessPhi === false` means no PHI in the response** (redact or 403). Hiding a nav item is not enough. Do not copy impersonation’s `canAccessPhi = true` elevation onto any other path (including a future product-agent path).
- **No PHI in client logs, audit `details`, error payloads, or CRM copies.** Minimum necessary. Link to CDR rather than duplicating clinical payloads.
- **Stale React Query is a PHI display bug.** Org switch and logout must reset the cache (`resetAllQueries` / the existing reset path). Honor this whenever you touch session or org context, including API-only work that changes those surfaces.
- **When AI ships (not current e1 scope):** the agent path is that human user — same permissions and logging, no privilege escalation. Inference stays in HIPAA-eligible Bedrock; nothing leaves that boundary. Do not invent a platform service role for a product agent.
- **Retired org-type codes.** If the live catalog has dropped a type, do not reintroduce it. Do not add new dependencies on codes a parallel cleanup is retiring.

## Dual-purpose docs

Write complete sentences in the existing architecture and operations pages. Operators read the same files in `/admin/docs`. Agents read the same files when this contract tells them to. A second “agent-only” architecture is a defect: it will drift, and operators will not see it.

Pages copied into operator-docs **must not link** to files that are not in the operator-docs manifest (`AGENTS.md`, `docs/architecture/*`, `.cursor/*`, `.agents/*`, and other repo-only paths). `docs/architecture/` is repo-only and must not be added to the operator-docs manifest. Operators read `/admin/docs`; agents read `AGENTS.md` in the repo. Do not add `AGENTS.md` to the operator-docs manifest.

When you change a page that the operator-docs manifest lists, run `pnpm updocs` (alias for `pnpm --filter @quiver/api docs:sync`) so the in-product copy matches. Either name is fine. Do not invent a third docs pipeline.

## Training vs operator-docs

Staff, clinic, and end-user training belongs under `docs/training/` (or a similar training tree). That material is **not** the `/admin/docs` pipeline. Operator docs are the plan-versus-implementation checksum for platform users. Do not mix clinic training into operator-docs. Do not add `AGENTS.md` to the operator-docs manifest.

## What this file is not

This is a pointer layer and a done bar. It does not replace `docs/architecture/system-architecture.md`, `docs/identity-and-auth-architecture.md`, or `docs/dev/engineering-standards.md`. If a rule here and a page there disagree, open the page, then fix this file in the same change so the pointer stays true.

**Precedence, so no one has to guess.** This file and the pages in the pointer table are one contract, not competing ones. Where they touch the same subject: the **hard lines** here and identity architecture win on anything authz, PHI, tenancy, or session related; `.cursor/rules/aws-hipaa-cloud.mdc` wins on AWS region, encryption, and IAM; `docs/architecture/system-architecture.md` wins on stack choices. `docs/dev/engineering-standards.md` governs everything else about how code is written, and defers to those pages by name rather than restating them.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.

<!-- END:turborepo-agent-rules -->
