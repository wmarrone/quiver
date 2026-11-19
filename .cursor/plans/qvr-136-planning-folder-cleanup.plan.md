---
name: QVR-136 planning folder cleanup
overview: Plan only. Delete planning/, move the two live context docs to repo-only docs/architecture/, refresh them against master 2d05a401, and retarget live pointers. Least privilege and unused Passport packages stay on QVR-137 and QVR-138.
todos:
  - id: questions
    content: R1 closed the six questions; the build follows those decisions
    status: completed
  - id: delete-planning
    content: git mv the two live docs, then delete heron-prototype and problems-and-solutions so planning/ is gone
    status: pending
  - id: refresh-docs
    content: Rewrite the two moved docs to the section contract below, with Last reviewed and no control claims
    status: pending
  - id: retarget-pointers
    content: Update live pointers, drop the dockerignore planning line, and keep operator pages free of markdown links into docs/architecture
    status: pending
  - id: codeowners-exemption
    content: Remove the dead /planning/ exemption and add a case row that @mark-arrowaud owns docs/architecture/system-architecture.md
    status: pending
  - id: updocs-and-checks
    content: Run pnpm updocs from the repo root, commit the two generated copies, and run the named checks
    status: pending
isProject: false
---

# QVR-136: planning/ folder cleanup and context doc refresh

Plan only. This file is the first commit on the one draft pull request. Later build commits on that same branch implement this file and do not edit or delete it. This launch names no rollup branch. Only Mark merges to master.

Base: master `2d05a4011cb0854fef2ab044ebc10ea34f6523b9` (committed 2026-11-18, merge of PR 125). Card copy `updatedAt`: `2026-11-19T01:32:42.278Z`. Research brief: `docs/research/QVR-136.md` on master, locked at the brief's own read of `baaaeb884d41bb2f5245226113d098724eb4bc68`. Every current-tree citation below was re-read at `2d05a401`. Where a brief line moved, this plan cites the new line and says so.

Folded here: Bob requirements verdict `506514f4` (OK with fold-ins, four punch-list items) and Blackhat requirements verdict `7b57a776` (r2 OK; BH136-1 through BH136-7 folded as 6b, 6f–6i and AC 8a–8e). Plan R1 cleared this file at `3a0d5522` (Radar, Bob, and Blackhat, with the fold-ins in "R1 fold"). QVR-137 and QVR-138 stay out of scope. No LeBron decision in the card copy is marked WORK. The 2026-11-01 destination decision is adopted as decided product scope (Radar's sign-off, named in this launch).

No PHI, account ids, ARNs, hostnames, or credential values in this file. The moved docs must meet the same bar (AC 8e).

## R1 fold

Reviewed head `3a0d5522`. Each item is a decision. The build follows it.

| Item | Ruling | Where it landed |
| --- | --- | --- |
| Q-AC2 | Mark. `docs/research/**` is an allowed AC 2 leftover, with `.cursor/plans/**`. | Questions closed 1. AC QVR-136-AC2. |
| Q-CODEOWNERS | Mark. Remove the dead unowned `/planning/` exemption, and the tests, case rows, and sentences that require it, in this same pull request. | CODEOWNERS exemption, including Ownership effect. AC QVR-136-AC12. |
| Q2 / BH136P-1 | Radar. Add the impersonation sentence under Public identifiers. No route change. No follow-up card. | Public identifiers. AC QVR-136-AC8c. |
| Q-AUDITDATA | Radar. Substrates names the `EHR_SYSTEMS` catalog and does not name Auditdata. | substrates EHR bullets. |
| Q-ADR-QUEUE | Radar. Settled queue bullets come off the page. The OIDC-versus-SAML preference and the observability retention items stay out of the doc. | ADR queue. |
| Q-SQLITE | Mark's call, kept at the default. The auxiliary-datastore row stays a permission with no current package dependency and no control claim. R1.6 stays untouched. A later drop is a separate instruction, not this build. | Core stack auxiliary row. |
| Bob, Low | Last reviewed is the build's re-verify day in America/Chicago, not a fixed UTC date. | Both moved docs. AC QVR-136-AC8. |
| BH136P-2 | Do not call the AdministratorAccess grant temporary. It is an open gap tracked by QVR-137. Scoping to the OIDC subject is not least privilege. | HIPAA least-privilege bullet. |
| BH136P-3 | The five-word search covers both moved docs. The one intentional hit is listed. | Organizations. AC QVR-136-AC8a. |

## Questions closed

R1 closed these. None stay open.

1. **Q-AC2.** Card AC 2 says a repo search for `planning/` finds hits only in `.cursor/plans/` and in git history. At `2d05a401` the locked brief `docs/research/QVR-136.md` is full of those strings, and the card forbids editing `.cursor/plans/`. Mark ruled that the allowed leftovers are `.cursor/plans/**` and `docs/research/**`. The build does not edit research briefs. `docs/research/QVR-136.md` is the only research file with `planning/` at this SHA.
2. **Q-CODEOWNERS.** The brief (read at `baaaeb88`) said `.github/` had no `planning/` hit. QVR-108 later added an explicit unowned `/planning/` line. Mark ruled that this pull request removes that dead exemption and the tests, case rows, and sentences that require it. Ownership effect is under "CODEOWNERS exemption". Both changes tighten ownership.
3. **Q-SQLITE.** Blackhat recommends dropping SQLite and DuckDB from the doc. `docs/dev/engineering-standards.md:126-129` still says both are welcome and points at the canonical table. Mark's call keeps the auxiliary-datastore row, worded as a permission with no current package dependency and no control claim, so this card does not fork R1.6. R1.6 is not edited. If Mark later says drop, that is a separate instruction. This build does not drop the row.
4. **Q2 / BH136P-1.** `POST /api/me/impersonate` accepts `{ userId: number }` (`apps/api/src/controllers/impersonationController.ts:13`). `start` returns 403 unless `isOperator` (`impersonationController.ts:87-89`). Mounted at `apps/api/src/app.ts:388` through `apps/api/src/routes/me.ts:15`. Blackhat said this is a doc note, not a vulnerability (BH136-3). Radar decided the build adds this sentence under Public identifiers: "`POST /api/me/impersonate` accepts a numeric user id in the body today. The handler is limited to operators. This card does not change that route." The route is not changed. No follow-up card is filed.
5. **Q-AUDITDATA.** Scope 6c names the `EHR_SYSTEMS` catalog. Org-binding keys are Suno, CounselEAR, Blueprint, and Sycle (`packages/types/src/ehrSystems.ts:9-33`). `noah_es` is in that catalog and is not an organization EHR binding (`ehrSystems.ts:34-38`). Auditdata is registry-comparable (`docs/registry/systems.md:16`) and is not in `EHR_SYSTEMS`. Radar ruled that substrates names the catalog, including the non-binding `noah_es` line, and does not name Auditdata. The operator sentence keeps its existing vendor examples and stops claiming that substrates discusses them.
6. **Q-ADR-QUEUE.** Radar ruled that settled queue bullets come off the page because the refresh states the facts (one pool and two clients, the SPA email step plus Managed Login, domain mapping, compute exceptions that already have ADRs). Left out of the doc: a production preference between OIDC and SAML, and observability retention, dashboards, alarms, and non-AWS vendors. The doc says no production OIDC-versus-SAML preference is recorded (`docs/identity-and-auth-architecture.md:296` lists `oidc_generic`, `google_workspace`, `microsoft_entra`, and `saml_generic`). It states no retention number and no dashboard claim.

## Decisions already made

- Destination is `docs/architecture/system-architecture.md` and `docs/architecture/substrates.md`. Repo-only. No operator-docs publish. No markdown link into `docs/architecture/` from an operator-doc page. Radar's sign-off and LeBron's 2026-11-01 decision. The brief's suggested `docs/` root is not used.
- `planning/heron-prototype/` (13 files, 169,615 bytes at this SHA) is deleted. Nothing outside `planning/` contains `heron-prototype`.
- `planning/context/problems-and-solutions.md` is deleted. Nothing in it is folded in. Its external chat URL is not copied. Care Report is not described as shipped.
- Beanstalk, X-Ray as a chosen tool, and the Chrome extension are dropped (card Q1, resolved 2026-11-01). There is no Beanstalk resource and no `xray` string in `infra/**/*.tf` or `.github/workflows/` at this SHA. `infra/modules/observability/README.md:46` still names X-Ray as a day-2 omission. The moved docs do not cite that line as a choice of tool. The observability sentence is the 6h sentence below.
- Feature-catalog pointer (scope 6d, brief Must 6): change `.cursor/rules/quiver-types.mdc` so it names `packages/types/src/featureCatalog.ts` and ADR-0004. Do not add a feature-catalog section for that rule to point at. The card allowed either. The brief picks this one. One source of truth.
- Docs sync command is `pnpm updocs` from the repo root (`package.json:28`), which is `pnpm --filter @quiver/api docs:sync` (`apps/api/package.json:34`). Bob fold 3. Not `pnpm docs:sync` from the root.
- `.cursor/plans/` is not edited by the build. This plan file is the exception, and it already exists when the build starts.
- QVR-137 (AdministratorAccess on the deploy roles) and QVR-138 (unused `passport-openidconnect` and `passport-custom`) are out of scope. The doc may state the AdministratorAccess gap. It does not change IAM or dependencies.
- No new link checker. No manifest or `syncOperatorDocs.ts` edit. `apps/api/scripts/syncOperatorDocs.ts:26-27` already throws when `sourceFile` contains a slash, and `apps/api/src/operatorDocs/__tests__/manifest.test.ts:15` asserts root-level source files. `docs/architecture/` cannot be published without changing that contract, which this card does not change. `apps/api/src/operatorDocs/manifest.ts:8` lists `dev/`, `iam/`, and `registry/` as never listed and does not name `architecture/`. That comment stays. `AGENTS.md` carries the prohibition (Bob fold 4).

## Where this plan departs from the brief

The brief recommends. These are the places this plan does otherwise, and why. Line numbers in the brief are `baaaeb88`. Lines below are `2d05a401`.

- **Destination.** Brief §5 Must 4 suggests `docs/system-architecture.md` so the sync can publish it. The card Decision and this launch put the files in `docs/architecture/` and do not publish them. From `docs/architecture/`, `../adr/README.md` resolves to `docs/adr/README.md`. The old `../../docs/adr/README.md` also resolves (two levels up is the repo root). The refresh uses `../adr/README.md`.
- **New `planning/` hits the brief said were absent.** `infra/envs/prod/README.md:196`, `docs/dev/engineering-standards.md:319` and `:337`, `docs/dev/craftsmanship-audit.md:457`, `.github/CODEOWNERS:28`, `.github/scripts/codeowners-unowned.txt:8`, `.github/scripts/codeowners-cases.tsv:30`, `packages/definitions/src/__tests__/codeowners.test.ts:164` and `:179`, `infra/ops/sanitize/src/determination.test.ts:117`, and `.github/scripts/ingest-guard.test.sh:1083` (the "six folders" wording). They are in scope for AC 2. See Q-CODEOWNERS.
- **`.dockerignore`.** The `planning` line is `:23`, not the card's `:22`. `docs` is `:24` and `*.md` is `:26`. Removing `:23` leaves the moved files excluded. Bob fold 1.
- **R1.6** is `docs/dev/engineering-standards.md:122`, not `:119`. The stack link in the charter table is still `:20`. ADR README's prose mention is `:34`, not `:33`. `passport.initialize` / `passport.session` are `apps/api/src/app.ts:277-278`, not `:263-264`. `type: 'mysql'` is `apps/api/src/db/data-source.ts:277`. The RFC 7807 comment is `apps/api/src/middleware/problemJson.ts:31`. The metric-definitions drift assertion is `packages/definitions/src/__tests__/docsDrift.test.ts:44`. `.github/CODEOWNERS` `/docs/` is `:8`, not `:16`.
- **SQLite row kept.** Mark's R1 call keeps the permission because R1.6 still grants it. The brief's Must 6 listed it among drifted facts to refresh. The permission is unused (no `sqlite`, `duckdb`, `sql.js`, or `better-sqlite` string in any `package.json`). It is not a false statement. This build does not drop it and does not edit R1.6.
- **Operator hrefs become plain text**, not links to a manifest page. `docs/identity-and-auth-architecture.md:91` describes an org `slug` column. It does not state the opaque-slug rule. Pointing the org-lifecycle sentence at that page would cite the wrong rule. Plain text is the Decision's other allowed form.
- **Brief Could items not taken.** No FARGATE_SPOT sentence. `infra/modules/ecs_service/main.tf:79` lists `FARGATE` and `FARGATE_SPOT`; the default strategy is `FARGATE` (`:82`). The doc says the API default is ECS on Fargate, which remains true, and does not say Fargate is the only capacity provider. No separate integrations essay. The duplicate feature-planning checklist (`planning/context/system-architecture.md:231-244`) is deleted because it still tells agents to document OpenAPI, a Chrome extension, and SQLite. Substrates spelling is fixed because the page is rewritten. No new ADR.
- **ADR queue.** Settled bullets are removed (Q-ADR-QUEUE). The brief listed closing them as Could. Leaving them as open would keep known drift.

## Verdicts

Bob `506514f4`, each item:

1. **`.dockerignore` `planning` line.** In scope. Removed. AC QVR-136-AC2. The line is `.dockerignore:23` at this SHA.
2. **AC 3 testable without a link checker.** The implementation PR lists every relative link in the moved docs and in every edited file, with the target path. The reviewer spot-checks that each target exists at the PR head. The intended inventory is under "Link inventory".
3. **One docs command.** `pnpm updocs` from the repo root. AC QVR-136-AC4.
4. **`AGENTS.md` operator-docs note.** The replacement sentence says `docs/architecture/` is repo-only and must not be added to the operator-docs manifest. AC QVR-136-AC2.

Blackhat `7b57a776`. The r2 verdict is OK with nothing further. The round-1 items inside that comment are the folded requirements:

1. **BH136-1 / 6f / AC 8a.** The HIPAA section is labeled engineering expectations for plans. It does not say enforced, verified, in place, compliant, or certified. HITRUST is "an expected target" (the word "certification" is omitted so a search for `certified` does not hit it). Each expectation links an evidence page.
2. **BH136-2 / 6g / AC 8b.** Where the refresh touches them: AdministratorAccess on the deploy roles, MFA `OPTIONAL` in test and prod, PHI audit schema without a full-coverage claim, and no PHI in client logs as an expectation.
3. **BH136-3 / 6b / AC 8c.** "Staff identity", one pool, two clients, guest plane linked to ADR-0003, MFA optional. Radar's BH136P-1 adds the numeric `userId` sentence under Public identifiers.
4. **BH136-4 / 6h / AC 8d.** No Beanstalk, no X-Ray as a chosen tool, no Chrome extension. Observability sentence is the 6h sentence.
5. **BH136-5.** Out of scope. QVR-137. The doc names the gap and does not change `infra/envs/test/iam_github.tf:35` or `infra/envs/prod/iam_github.tf:41`.
6. **BH136-6.** Out of scope. QVR-138. The doc says Passport holds the session. It does not claim the unused packages are gone.
7. **BH136-7 / 6i / AC 8e.** No account ids, ARNs, hostnames, or domains in the moved docs. Terraform is linked by repo path. No `https://` URL. The trust-policy comments in the IAM files are not copied.

## What the build changes

### Delete and move

1. Create `docs/architecture/` by `git mv planning/context/system-architecture.md` and `git mv planning/context/substrates.md` into it, then rewrite both files in place.
2. `git rm` `planning/context/problems-and-solutions.md` and every file under `planning/heron-prototype/` (13 files). Do not copy text from either tree into `docs/`.
3. After that, `git ls-files planning` is empty. Git does not keep an empty directory.

### `docs/architecture/system-architecture.md`

Label every section **Rule** or **Background**. Stay at or under 500 lines. Target under 320 by linking instead of restating. Last reviewed is the calendar date in America/Chicago of the day the build re-verifies these citations, then the full master SHA verified that day. It is not a fixed UTC date, and it is not a date copied from this plan. If that re-verify is a later SHA than `2d05a4011cb0854fef2ab044ebc10ea34f6523b9`, the implementation PR says so. The line shape is `Last reviewed: YYYY-MM-DD (America/Chicago) against master <sha>.`

Opening, **Rule**. This page is the stack authority (`AGENTS.md:115`, R1.6 at `engineering-standards.md:122`). It is repo-only and is not an operator doc. It is not the authority on authz, PHI, tenancy, session, AWS region, encryption, or IAM. Those winning pages are linked, not restated. Delete the current opening that tells feature specs to defer here (`planning/context/system-architecture.md:3`), the `Software/` non-goal (`:13`, no such directory), and both mermaid diagrams (`:143-166` and `:170-180`).

**Core stack, Rule.** Replace the table at `:19-30` and the layout bullets at `:42-43`.

| Row | What the doc says | Evidence at `2d05a401` |
| --- | --- | --- |
| Language | TypeScript | `package.json` scripts are Node. R1.6. |
| Runtime and packages | Node 24, pnpm | `package.json:5-8` |
| Monorepo | Turborepo | `package.json:10` |
| Apps | `@quiver/api`, `@quiver/web`, `@quiver/care`, `@quiver/apex`, `@quiver/ztheme` | each `apps/*/package.json` name field; `package.json:11` |
| Styling | Tailwind 4. No `tailwind.config`. No Tailwind-preset package. No parallel CSS-in-JS unless an ADR | `apps/web/package.json:44` and `:33` (`tailwindcss` and `@tailwindcss/vite` `^4.2.4`). `apps/web/components.json:7` sets `tailwind.config` to empty. No `tailwind.config.*` in the tree. Packages are the eight under `packages/*/package.json`, and none is a Tailwind preset |
| Components | React, Vite, shadcn on the `radix-ui` package, plus the Base UI combobox. No per-feature component library | `apps/web/package.json:23` and `:46`. `packages/core-ui/package.json:48`. `packages/core-ui/src/components/ui/button.tsx:3`. `packages/core-ui/src/components/ui/combobox.tsx:4` imports `@base-ui/react` (`package.json:31`) |
| API | Node and Express | `apps/api/package.json:57` |
| ORM and datastore | TypeORM, Aurora MySQL | `apps/api/package.json:63` and `:68`. `apps/api/src/db/data-source.ts:277`. `infra/modules/aurora/main.tf:4` |
| Auxiliary stores | Keep the SQLite or DuckDB permission. Mark's R1 call. Each use needs a one-line rationale or an ADR. No tracked package manifest depends on either today. A permission, not a control: do not say it is in use, and do not use the words enforced or verified | R1.6 at `engineering-standards.md:126-129`, which this build does not edit. Package-manifest search at this SHA |
| Cloud | AWS. Link `.cursor/rules/aws-hipaa-cloud.mdc` for region and encryption. Do not copy regions into a control claim and do not copy key ids | the rule file |
| AI | Bedrock when AI is in scope. Not current e1 scope. Link the AGENTS.md hard line. Do not say a Bedrock client exists | `AGENTS.md:96` |

Do not link `tailwindcss.com` or `ui.shadcn.com`. Those are domains (AC 8e).

**API contract, Rule.** REST and JSON. RFC 7807 problem documents are the error rule. Link `docs/dev/engineering-standards.md` R4.1 (`:184`) and `apps/api/src/middleware/problemJson.ts:31`. There is no OpenAPI file. Delete "prefer OpenAPI" (`:52`) and the extension client (`:52`, `:187`, `:244`).

**Public identifiers, Rule.** Keep the opaque lowercase alphanumeric slug rule. Generation is 24 characters from `crypto.getRandomValues` (`packages/types/src/slug.ts:1-16`). Unique slug columns include `Org.ts:20-21`, `User.ts:24-25`, `Location.ts:23-24`. Do not accept a numeric primary key as the only locator. Under that rule, add exactly this sentence: "`POST /api/me/impersonate` accepts a numeric user id in the body today. The handler is limited to operators. This card does not change that route." Delete the OpenAPI sentence at `:67`.

**Organizations, Background, with the catalog as Rule.** Org type is the fixed catalog, not an open product example. Keys: `platform`, `investor`, `network`, `support_service`, `aud_practice`, `ent_practice` (`packages/types/src/orgTypes.ts:10-52`). Retired and not to be reused: `buying_group`, `franchisor` (`orgTypes.ts:8`). Org type is not authorization. Link ADR-0004 and `docs/org-multi-capacity-and-lifecycle.md`. Many-to-many links are `org_relationship` rows (`apps/api/src/entities/OrgRelationship.ts:15-24`). Keep this sentence, and no other use of the five search words, in either moved doc: "Do not assume Postgres-style row-level security. If DB-enforced row rules are introduced later for MySQL/Aurora, capture them in an ADR." That `DB-enforced` is the one intentional hit of `enforced` (BH136P-3). It is not a claim that a control is in place. Delete the "practice, affiliated entity, parent org" example (`:74`) and the feature-checklist sentence that treats org type as authz (`:235`).

**Identity, Background, with the 6b lines as Rule.** One short section, then link `docs/identity-and-auth-architecture.md` as the contract (`:35`, `:59`, `:430`, `:548`). Required lines, and no others that restate IdP setup:

- Staff identity is one Cognito user pool (`infra/modules/cognito/main.tf:7`) and two app clients on it: staff `app` (`:122-123`) and `assistant` (`:190-191`).
- Login is a hand-rolled Cognito Managed Login code exchange. The SPA starts on email (`apps/web/src/routes/auth/AuthInitiatePage.tsx:27` and `:213`). Optional email OTP is ADR-0002. `POST /auth/initiate` is `apps/api/src/routes/auth.ts:100-105`. Domain lookup is `apps/api/src/services/auth/AuthDomainResolver.ts:28` and `:40-48`.
- Passport only holds the session (`identity-and-auth-architecture.md:430`). `passport.initialize` and `passport.session` run at `apps/api/src/app.ts:277-278`. Do not say Passport validates tokens, and do not say the unused Passport packages are removed.
- Guest access is a separate, non-Cognito plane. Link ADR-0003 (`docs/adr/0003-guest-auth-plane.md:17-20`).
- MFA is `OPTIONAL` in test and prod (`infra/envs/test/cognito.tf:15`, `infra/envs/prod/cognito.tf:16`).

Delete the Hosted-UI-first preference (`:114`), the Passport-and-OIDC plan (`:130`), and the open bullets that those lines settle (`:252`, `:254`, `:255`).

**Front ends, Rule.** Vite, React, Tailwind 4, shadcn, shared `packages/core-ui`. Delete the `tailwind.config` sentence (`:186`) and the entire Chrome extension bullet (`:187`).

**HIPAA and security, expectations for plans.** Not implemented controls. Heading text includes "expectations for plans". Required shape:

- HIPAA-eligible AWS services where PHI is involved, and a BAA where required. Link `.cursor/rules/aws-hipaa-cloud.mdc`.
- HITRUST is an expected target. Do not use the words certified, certification, compliant, enforced, verified, or "in place".
- Encryption and secrets: link `docs/secrets-and-encryption.md` and ADR-0005. Do not restate key classes or paste a key id.
- Least privilege is the expectation. The test and prod GitHub deploy roles attach AdministratorAccess today. That attachment is an open gap tracked by QVR-137. Do not call the grant temporary. Assumption is limited to the OIDC subject for the test environment on master and the production environment on `v*` tags (`infra/envs/test/iam_github.tf:28-35`, `infra/envs/prod/iam_github.tf:35-41`). Scoping to that OIDC subject is not least privilege. Do not paste the policy ARN, the issuer host, the subject string, or an account id.
- PHI audit logging: the schema and request binding exist (`apps/api/src/entities/AuditLog.ts:14-20`, `apps/api/src/middleware/auditContext.ts:20-25`). Call-site coverage is not confirmed here. No full-coverage claim. Link identity architecture for the audit contract.
- No PHI in client logs is an expectation. It is not verified. Do not use the word verified. Say "not confirmed".
- Bedrock and raw PHI: an expectation for a future feature plan. AI is not current e1 scope. Link the AGENTS.md hard line.

**AWS deployment, Rule for the defaults that match the tree.**

- API compute default: a long-lived Express service on ECS on Fargate (`infra/modules/ecs_service/main.tf:93` and `:115`). Another compute model needs an ADR (`docs/adr/README.md:35`). The accepted Lambda exception is ADR-0002. This is the sentence ADR-0002's line citation must point at after the rewrite.
- Delete Beanstalk (`planning/context/system-architecture.md:208`).
- Observability, exact sentence: "CloudWatch today; tracing (e.g. X-Ray) and any third-party APM need an ADR." X-Ray appears only inside that sentence, as an example of tracing that needs an ADR, not as a chosen tool.
- Release defaults that still match: trunk `master`, non-prod from master, production from `v*` tags, rolling ECS, expand-then-contract migrations. Link `docs/dev/engineering-standards.md` rather than restating the tag rules. Do not name a workflow host.
- Keep a short cost expectation for bulk data movement (the current `:209` paragraph), labeled an expectation. It does not use the banned words.

**Where the rest lives, Background.** A link list, not a second rule set. Include feature catalog (`packages/types/src/featureCatalog.ts:7` and ADR-0004), guest plane (ADR-0003 and `docs/guest-workflow-platform.md`), CDR and the Suno and NOAH pages named in `AGENTS.md:48-52`, Sage as the active GL (`docs/registry/systems.md:18`), and Care Report as planned (`docs/persona-capabilities.md:125`). That Care Report clause is 6e. Do not describe Care Report, VCP, Bullseye, or intake as something this page specifies.

**ADR queue, Background.** One sentence: no production preference between OIDC and SAML is recorded. Delete the other queue bullets (`:252-258`). Do not state retention, dashboard, alarm, or vendor choices.

The words Heron, Auth0, Beanstalk, Chrome extension, and Elastic Beanstalk do not appear. Equilibrium does not appear.

### `docs/architecture/substrates.md`

**Background.** Not a stack contract. Same Last reviewed line. Rewrite the page. Do not patch the old sentences in place. Fix spelling by replacement. Stay under 200 lines. No job titles, no region entity, no HearForm, no TIMS, no QuickBooks-as-usual, no "legal entity" practice, no "most organizations have moved to NOAH ES", no claim that the EHR holds all patient data.

- Practice orgs are `aud_practice` and `ent_practice`, each one EHR practice instance (`orgTypes.ts:39-51`). A business can be more than one org. Link `docs/identity-and-auth-operations.md` for that operations sentence.
- Locations are `physical` or `virtual` (`packages/types/src/locationType.ts:1`). There is no region entity. Operating units are the non-overlapping partition (`apps/api/src/entities/OperatingUnit.ts:15-18`). Location tags are overlapping labels (`apps/api/src/entities/LocationTag.ts:15-18`). Link `docs/vcp-planner-data-and-attribution.md:13-17` for how planner reads use them.
- Role keys, listed as literals: `platform_admin`, `platform_user`, `practice_manager`, `practice_provider`, `practice_pcc`, `org_admin`, `org_user` (`packages/types/src/userRoles.ts:4-12`). Titles such as controller or billing analyst are not keys.
- Alignment is `portfolio` and `support_service` (`packages/types/src/relationshipContexts.ts:24-49`). A support-service org granted clinical access must be a HIPAA BA (`packages/types/src/schemas/orgs.ts:198-203`). Do not say aligned orgs do not deliver clinical roles.
- Org-binding EHR keys: Suno, CounselEAR, Blueprint, Sycle. `noah_es` is in `EHR_SYSTEMS` and is not an organization EHR binding. Suno is the active practice-management EHR (`docs/registry/systems.md:12`). ADR-0016, which would make NOAH ES the primary clinical source, is status Proposed. Say that status. Do not name Auditdata.
- Active GL is Sage (`docs/registry/systems.md:18`). QuickBooks is registry-comparable (`:19`), not the active GL. One clause, so the old "usually QuickBooks" claim is not what a reader takes away.
- Identity products: link the identity architecture for Google Workspace and Microsoft Entra. Do not claim their documents or chat are integrated.
- Partner portals: link `docs/external-credentials.md` as the IWMS surface. Do not claim they rarely integrate.
- Manufacturer fitting data: do not copy the market sentence. Omit it.

### Live pointers

| File | Line at `2d05a401` | Change |
| --- | --- | --- |
| `AGENTS.md` | 37 | Pointer target becomes `docs/architecture/system-architecture.md`. Keep the backtick style of that table |
| `AGENTS.md` | 103 | Replace the parenthetical so it reads: pages copied into operator-docs must not link to files that are not in the operator-docs manifest (`AGENTS.md`, `docs/architecture/*`, `.cursor/*`, and other repo-only paths). `docs/architecture/` is repo-only and must not be added to the operator-docs manifest. Keep the existing sentences that operators read `/admin/docs` and that `AGENTS.md` is not added to the manifest |
| `AGENTS.md` | 113 and 115 | Path becomes `docs/architecture/system-architecture.md` |
| `docs/dev/engineering-standards.md` | 20 and 122 | Markdown target becomes `../architecture/system-architecture.md`. Leave the R1.6 SQLite welcome (`:126-129`) as it is |
| `docs/adr/README.md` | 5 | Markdown target becomes `../architecture/system-architecture.md` |
| `docs/adr/README.md` | 34 | Prose path becomes `docs/architecture/system-architecture.md` |
| `docs/adr/0002-cognito-email-otp-lambda.md` | 9 | Path becomes `../architecture/system-architecture.md`. Replace "line 207" with the line, in the new file, of the API-compute-default sentence. Change no other ADR-0002 words |
| `docs/adr/0015-noah-es-webhook-event-receiver.md` | 319 | Replace the `planning/context/...` path with `docs/architecture/system-architecture.md`. Change no other words in that paragraph |
| `docs/org-multi-capacity-and-lifecycle.md` | 405 | Remove the markdown link. End the bullet with: slug public IDs, as stated in the Public identifiers section of the repo-only page docs/architecture/system-architecture.md. No `](`. |
| `docs/identity-and-auth-operations.md` | 59 | Remove the markdown link. Keep the vendor examples Suno, Sycle, Blueprint, and Auditdata. Replace "are discussed in" plus the link with a sentence that does not claim substrates discusses those names: org-binding catalog background is the repo-only page docs/architecture/substrates.md. No `](`. |
| `.cursor/rules/quiver-types.mdc` | 10 | Point Public identifiers at `../../docs/architecture/system-architecture.md`. Point the catalog at `../../packages/types/src/featureCatalog.ts` and `../../docs/adr/0004-feature-catalog-authorization.md`. Delete the phrase "feature catalog notes in" the architecture page. Keep the AGENTS.md pointer |
| `.dockerignore` | 23 | Delete the `planning` line. Leave `docs` and `*.md` |

Generated copies `apps/api/content/operator-docs/identity-and-auth-operations.md` and `apps/api/content/operator-docs/org-multi-capacity-and-lifecycle.md` are not edited by hand. `pnpm updocs` rewrites them. The manifest and `syncOperatorDocs.ts` are not edited.

`packages/definitions/src/__tests__/docsDrift.test.ts:44` still rejects `planning/` inside `docs/metric-definitions.md`. That file is not edited. The test stays as it is.

### CODEOWNERS exemption

Mark ruled this. Do it in the same build.

**Ownership effect.** The two moved docs are unowned today because `/planning/` (`.github/CODEOWNERS:28`) is a later line with no owner, and the last match wins. After the move, `/docs/` (`.github/CODEOWNERS:8`, `@mark-arrowaud`) matches `docs/architecture/`. Nothing later in that file overrides `docs/architecture`. Removing `/planning/` also means a recreated `planning/` path matches `*` (`.github/CODEOWNERS:3`, `@mark-arrowaud`). Both changes tighten ownership. No other existing file changes owner.

- Delete `/planning/` from `.github/CODEOWNERS:28`. Leave `* @mark-arrowaud` and the other unowned lines.
- Delete `/planning/` from `.github/scripts/codeowners-unowned.txt:8`.
- Replace the `planning/context/system-architecture.md` row in `.github/scripts/codeowners-cases.tsv:30` (owner `-`) with a row for `docs/architecture/system-architecture.md` owned by `@mark-arrowaud`. That is the only case row that covers the stack doc. Do not drop it. The columns stay tab-separated, path then owner, the same shape as the other rows.
- In `packages/definitions/src/__tests__/codeowners.test.ts`, drop `'/planning/'` from the expected array (`:159-166`) and drop `'planning'` from the folder loop (`:179`). Rename the test at `:170` from "six folders" to "five folders".
- In `infra/ops/sanitize/src/determination.test.ts:112-119`, drop `'/planning/'` from the expected array.
- In `.github/scripts/ingest-guard.test.sh`, change the three "six folders" strings (`:1083`, `:1100`, `:1130`) to "five folders". The script's owner check reads the unowned file. It does not hardcode `/planning/`.
- In `docs/dev/engineering-standards.md:319` and `:337`, `infra/envs/prod/README.md:196`, and `docs/dev/craftsmanship-audit.md:457`, delete only the `` `planning/`, `` token from the unowned-path list. Do not rewrite the rest of those sentences. The findings-log sentence stays a mitigation statement. It stops naming a folder this card deletes.

Afterward, `git grep -n 'planning/'` matches only `.cursor/plans/**` and `docs/research/**` (Q-AC2). A search for a path entry that is the bare word `planning` or the pattern `/planning/` matches nothing outside those trees.

### What the build does not change

- Any file under `.cursor/plans/`, including this one.
- `docs/research/**`.
- `apps/api/src/operatorDocs/manifest.ts` and `apps/api/scripts/syncOperatorDocs.ts`.
- `POST /api/me/impersonate` and `impersonationController.ts`.
- IAM, Terraform resources, dependencies, and ADRs beyond the path and line citation named above.
- `docs/identity-and-auth-architecture.md` body.
- A markdown link checker, a new CI job, or a new test whose only job is to parse markdown links.

## Link inventory

The implementation PR copies this table and adds the line number of each link in the PR head. The reviewer spot-checks that the target exists. Operator source pages contribute no row whose href contains `docs/architecture` or `architecture/`.

Moved `system-architecture.md`, hrefs from `docs/architecture/`:

| href | Target |
| --- | --- |
| `./substrates.md` | `docs/architecture/substrates.md` |
| `../adr/README.md` | `docs/adr/README.md` |
| `../adr/0002-cognito-email-otp-lambda.md` | that ADR |
| `../adr/0003-guest-auth-plane.md` | that ADR |
| `../adr/0004-feature-catalog-authorization.md` | that ADR |
| `../adr/0005-application-field-encryption.md` | that ADR |
| `../adr/0016-noah-es-primary-clinical-source.md` | that ADR, only if the NOAH sentence lives on this page rather than substrates |
| `../identity-and-auth-architecture.md` | that page |
| `../dev/engineering-standards.md` | that page |
| `../secrets-and-encryption.md` | that page |
| `../org-multi-capacity-and-lifecycle.md` | that page |
| `../guest-workflow-platform.md` | that page |
| `../persona-capabilities.md` | that page |
| `../registry/systems.md` | that page |
| `../../.cursor/rules/aws-hipaa-cloud.mdc` | that rule |
| `../../AGENTS.md` | that file |
| `../../packages/types/src/featureCatalog.ts` | that file |
| `../../packages/types/src/slug.ts` | that file |
| `../../packages/types/src/orgTypes.ts` | that file |
| `../../infra/modules/aurora/main.tf` | that file |
| `../../infra/modules/ecs_service/main.tf` | that file |
| `../../infra/modules/cognito/main.tf` | that file |
| `../../infra/envs/test/cognito.tf` | that file |
| `../../infra/envs/prod/cognito.tf` | that file |
| `../../infra/envs/test/iam_github.tf` | that file |
| `../../infra/envs/prod/iam_github.tf` | that file |
| `../../apps/api/src/middleware/problemJson.ts` | that file |
| `../../apps/api/src/entities/AuditLog.ts` | that file |
| `../../apps/api/src/middleware/auditContext.ts` | that file |

Moved `substrates.md`, hrefs from `docs/architecture/`:

| href | Target |
| --- | --- |
| `./system-architecture.md` | `docs/architecture/system-architecture.md` |
| `../identity-and-auth-operations.md` | that page |
| `../identity-and-auth-architecture.md` | that page |
| `../org-multi-capacity-and-lifecycle.md` | that page |
| `../vcp-planner-data-and-attribution.md` | that page |
| `../registry/systems.md` | that page |
| `../external-credentials.md` | that page |
| `../adr/0016-noah-es-primary-clinical-source.md` | that ADR |
| `../../packages/types/src/orgTypes.ts` | that file |
| `../../packages/types/src/locationType.ts` | that file |
| `../../packages/types/src/userRoles.ts` | that file |
| `../../packages/types/src/ehrSystems.ts` | that file |
| `../../packages/types/src/relationshipContexts.ts` | that file |
| `../../packages/types/src/schemas/orgs.ts` | that file |
| `../../apps/api/src/entities/OperatingUnit.ts` | that file |
| `../../apps/api/src/entities/LocationTag.ts` | that file |

Edited files outside the moved pair use the targets in the pointer table above. `docs/identity-and-auth-operations.md` and `docs/org-multi-capacity-and-lifecycle.md` have zero markdown links into `docs/architecture/`. Their plain-text paths are listed in the PR as not-links.

No href in the moved docs uses `http`, `https`, or a domain.

## Acceptance checks

Each row names the entry point and the change that makes it fail. There is no new markdown-link CI job.

| Id | Entry point | Pass | What turns it red |
| --- | --- | --- | --- |
| QVR-136-AC1 | `git ls-files planning` | empty | any remaining path under `planning/` |
| QVR-136-AC2 | `git grep -n 'planning/'` | only `.cursor/plans/**` and `docs/research/**` | a live pointer, or a research edit that this plan forbids |
| QVR-136-AC2b | `git grep -n -e '^planning$' -- .dockerignore` and a search for `/planning/` | no path entry | the dockerignore line left in place, or the CODEOWNERS exemption left in place |
| QVR-136-AC2c | read `AGENTS.md` operator-docs paragraph | says `docs/architecture/` is repo-only and must not be added to the manifest | the `planning/*` mention dropped with no replacement |
| QVR-136-AC3 | implementation PR link inventory | every relative link listed with a target that exists at the PR head; operator sources have no markdown link into `docs/architecture/` | a missing row, a dangling target, or a `](` link from either operator source |
| QVR-136-AC4 | `pnpm updocs` at the repo root, then `git diff --exit-code`; Vitest `apps/api/src/operatorDocs/__tests__/manifest.test.ts` | no diff; test passes; manifest and sync script unchanged from `2d05a401` | source edited and the generated copy not committed, or a slashed `sourceFile` added |
| QVR-136-AC5 | `ci-pr` on the build push | green | a failing job. This plan commit only adds `.cursor/plans/*.md`, so `classify-pr-paths.sh:12` marks it `plan_only` and the heavy jobs skip (`ci-pr.yml:88`). The build push is not `plan_only` |
| QVR-136-AC6 | `git diff --name-only <this plan commit> -- .cursor/plans` on the build | empty | the build edits or deletes this file |
| QVR-136-AC7 | implementation PR body | each substantive doc change cites the file:line in this plan, re-checked if master moved, and does not reopen a question R1 closed | a doc claim with no citation, or a closed question answered a second way |
| QVR-136-AC8 | read both moved docs | Last reviewed is the America/Chicago calendar date of the re-verify plus that master SHA; no Heron, Auth0, or Equilibrium | those strings, a missing Last reviewed line, or a UTC date copied from this plan |
| QVR-136-AC8a | search both moved docs for `enforced`, `verified`, `in place`, `compliant`, and `certified` | the only hit is `enforced` inside `DB-enforced` in the Organizations sentence named above | any other hit, including `certified` inside "certification", or that sentence missing |
| QVR-136-AC8b | read the HIPAA section | states AdministratorAccess on the deploy roles as an open gap tracked by QVR-137, says OIDC-subject scoping is not least privilege, states MFA `OPTIONAL` in test and prod, and states audit-logging coverage unconfirmed. Does not call the grant temporary | a least-privilege, MFA, or audit sentence that omits the gap, calls the grant temporary, or upgrades it to a confirmed control |
| QVR-136-AC8c | read the identity section and Public identifiers | says staff identity, names the guest plane and ADR-0003, says MFA is optional, and includes the exact impersonation sentence from Public identifiers | a missing line, or a different impersonation sentence |
| QVR-136-AC8d | search the moved docs | no Beanstalk, no Chrome extension, and X-Ray only inside the 6h observability sentence | any other hit |
| QVR-136-AC8e | search the moved docs for `arn:`, `https://`, `http://`, and account-id-shaped digit runs | no hits | a pasted identifier, host, or URL |
| QVR-136-AC9 | review of 6a–6e | stack table, staff identity, substrates catalogs, feature-catalog pointer, Care Report planned | a row that disagrees with the evidence table |
| QVR-136-AC10 | `docs/adr/README.md` prose path and ADR-0002's line number | path is `docs/architecture/system-architecture.md`; the line number is the API-compute-default sentence | the old `planning/` path, or a line number that is not that sentence |
| QVR-136-AC11 | `packages/definitions` codeowners test, `infra/ops/sanitize` determination test, and `bash .github/scripts/ingest-guard.test.sh` | pass | `/planning/` removed from CODEOWNERS while a test still expects it, or the reverse |
| QVR-136-AC12 | the same codeowners tests, reading `.github/scripts/codeowners-cases.tsv` | a row for `docs/architecture/system-architecture.md` whose owner is `@mark-arrowaud` | that row missing, still pointing at `planning/context/system-architecture.md`, or owned by anyone else |

QVR-136-AC4's manifest test is the test that fails if the operator source changes and `pnpm updocs` is not committed. QVR-136-AC11 is the test that fails if the dead exemption is half-removed. QVR-136-AC12 is the test that fails if the stack doc has no `@mark-arrowaud` case row. AC1, AC2, AC8a, AC8d, and AC8e are grep checks because a link checker is out of scope. Reverting the delete, the dockerignore edit, or an unlisted banned word turns the named check red.

## Deploy

Docs, a dockerignore line, and a CODEOWNERS exemption for a deleted path. No migration, no feature flag, no API field added or removed, no backfill.

The two operator pages change copy that `/admin/docs` serves from the synced files. Source and generated copies commit together. If the build stops after the source edit and before `pnpm updocs`, `manifest.test.ts` fails and the pull request does not merge. There is no halfway production state from this card. Mark merges. No tag is created here.

Web and API shapes are unchanged. The deployed web does not read a field this card removes.

## Left to a human

No card step is marked `Human step:`. R1 closed the questions. Mark reviews and merges. The build does not file a follow-up card for the impersonation route. A later instruction from Mark to drop the SQLite permission is not this build.

## Test and done bar

This card adds no route, no `@quiver/types` slug, and no `packages/api-client` method. The UI change is the two operator-doc sentences, synced by `pnpm updocs`, including the absence of a markdown link. No PHI is read or written, so there is no new `req.audit.log` call. The denial case for the docs publish path is the existing manifest test: a `sourceFile` containing `architecture/` fails `manifest.test.ts:15` and `syncOperatorDocs.ts:26-27`. That pair is left unchanged on purpose.

No official clinical reference data is involved. No synthetic stand-in for a standard, a norm, or a calibration table is introduced.

## Build notes

Verified against master `8b8c0b2bb1b7589e14308a450ffb68597ac9bc60` on 2026-11-18 (America/Chicago). Last reviewed on both moved docs uses that date and SHA.

Citations that did not match the plan's `2d05a401` lines:

- The catch-all `* @mark-arrowaud` is `.github/CODEOWNERS` line 4. Line 3 is blank. The Ownership effect above cites line 3. `/docs/` is still line 8. `/planning/` was line 28 before this build removed it.
- ADR-0003's staff-identity sentence is line 16. The guest decision sentence is line 20. The plan cited lines 17–20. The moved doc links the ADR file and does not cite that range.
- The API-compute-default sentence is `docs/architecture/system-architecture.md` line 76. ADR-0002 cites line 76.

No other cited line the build used had moved. R1.6's SQLite welcome is unchanged aside from the canonical-table link. Prettier realigned the exception-register table in `docs/dev/engineering-standards.md` after the `` `planning/` `` token was removed. Cell text other than that token is unchanged.
