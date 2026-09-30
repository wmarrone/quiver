# Quiver Engineering Standards

**Date:** 2026-08-20  
**Status:** Active charter  
**Audience:** Anyone writing or reviewing code in this repository

This is the code-quality rulebook. Rules are numbered so a reviewer can cite one — "this doesn't satisfy **R3.2**" — instead of relitigating the principle in every pull request. That is the entire point of the numbering: it makes a review comment short, impersonal, and checkable.

## This is not a second contract

[`AGENTS.md`](../../AGENTS.md) is the entry point for agents and for the humans who launch them, and its pointer table names this file as the live contract for code structure. That relationship is deliberate: **there is one contract with one entry point.** Two rulebooks means a reader follows whichever they opened first, which is worse than having none.

So this document does **not** restate what already has an owner. Where it touches a subject another page owns, it points there and stops:

| Subject                                                                  | Owner                                                                                                                                 | This charter's role                                                                                                          |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| The reasoning behind a specific accepted tradeoff or platform decision   | [`docs/adr/`](../adr/README.md)                                                                                                       | R0.5 says when an ADR is required; the register here is the index, and the ADR holds the argument.                           |
| Authz, guards, PHI, tenancy, session, org context, impersonation, audit  | [`docs/identity-and-auth-architecture.md`](../identity-and-auth-architecture.md) and the hard lines in [`AGENTS.md`](../../AGENTS.md) | Defers entirely. R3.3 and R7.2 exist only to say where structural code decisions make those rules easier or harder to honor. |
| AWS region, encryption, IAM, identity                                    | `.cursor/rules/aws-hipaa-cloud.mdc`                                                                                                   | R8 restates the constraints as review checkpoints and adds the exception register. The rule file wins on conflict.           |
| Stack and datastore choices                                              | [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) § Core stack                               | R1.6 points at it and adds only the negative case it leaves unstated.                                                        |
| Feature completeness (types → route → client → UI → docs → audit → test) | the done bar in [`AGENTS.md`](../../AGENTS.md) and `.cursor/skills/quiver-completeness/SKILL.md`                                      | Complementary. The done bar asks whether a feature is finished; this charter asks whether the code is well built.            |

**If this file and one of those disagrees, that page wins and this file is wrong** — fix it in the same change, per the same instruction `AGENTS.md` gives about itself.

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

## R0 — Cost, and choosing "good" over "best"

Read every rule below through this section. Quiver is a small team building a HIPAA product, and **cost is a first-class engineering constraint** — not an excuse invoked when a rule is inconvenient, but a real input with a real weight. A textbook-correct design that consumes a quarter of the team's capacity is often the wrong answer, and this charter is not an argument for adopting every best practice in it immediately.

**R0.1 — Prefer the cheapest option that satisfies the requirement and can be evolved.** When a "good" option costs dramatically less than the "better" one in money, operational burden, or human attention, **take the good one.** The bar is not "is this the best possible design" but "does this meet the requirement, and can we get to better later without a rewrite."  
_Tier:_ Reviewable

**R0.2 — Cost means total cost, including human overhead.** Infrastructure spend is usually the smallest term. Count the on-call surface, the new failure modes, the amount of the system a new engineer has to understand, and the ongoing maintenance. A queue is cheap to run and expensive to own.  
_Tier:_ Reviewable

**R0.3 — Do not adopt infrastructure ahead of the volume that justifies it.** Introducing a queue, a cache tier, a search cluster, or a new datastore for load the product does not yet have is a cost with no matching benefit. Build the simple thing, and instrument it so the threshold is observable when you cross it.  
_Tier:_ Reviewable

**R0.4 — "Good enough" MUST still be safe, and cheap MUST NOT mean silently lossy.** This is the boundary of R0.1 and the most important rule in this section. An accepted tradeoff may be less scalable, less elegant, or more manual than the ideal. It **MUST NOT** lose data quietly, skip an audit obligation, or fail without a signal. If the cheap option's failure mode is invisible, the cheap option is not acceptable — make the failure visible, which is almost always far cheaper than the "better" architecture it would otherwise force.  
_Tier:_ Reviewable, and it is the rule that separates a deliberate tradeoff from a defect.

**R0.5 — An accepted tradeoff MUST be recorded, with the condition that would reopen it.** Write it in the register below, or as an ADR in [`docs/adr/`](../adr/README.md), plus a comment at the code site. The register is the short form and the ADR is the long form; anything with real consequences deserves the long form. An unrecorded shortcut is indistinguishable from an oversight: the next reader — auditor, new hire, or agent — files it as a defect and someone spends a day rediscovering the reasoning. Naming the **revisit trigger** is what keeps "for now" from silently becoming "forever."  
_Tier:_ Reviewable

**R0.6 — Do not cite R0 to skip a correctness gate.** Type checking, validation, tests, audit logging, and the security rules are not the expensive tier — they are cheap, and they are what make the cheap architecture survivable. R0 justifies a simpler _design_; it never justifies an unverified one.  
_Tier:_ Reviewable

### Accepted tradeoff register

Deliberate "good for now" decisions. Each is a conscious choice with conditions attached — not a defect, and not a permanent commitment either.

| Decision                                                                                                      | Why "good" beats "best" here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Conditions it MUST meet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Revisit when                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Attended CDR ingest in-process; unattended incremental (and queued full) on a scheduled Fargate task**      | A queue is expensive to own; attended triggers keep the `202`+poll UX. Unattended uses the existing EventBridge→one-off task pattern (VCP precompute). Queued full is the same task, not an HTTP call into the API. Execution split: [ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md). Parallel per-practice scheduled ingest (Shape B, cluster caps, per-org leases): [ADR-0008](../adr/0008-per-practice-parallel-ingest-execution.md).                                                                                                        | Shutdown-safe and observable: interrupted runs recorded (**R7.4**); per-org lease renewed while work is in flight; heartbeat-based stale sweeper; pause-after-3; lost-lease abort; cluster caps.                                                                                                                                                                                                                                                                                                                                                       | ADR-0008 revisit (task OOM, overlapping-tick confusion, CSV isolation) or ADR-0001 attended-contention triggers                                                                                                                                                       |
| **Background work queue is an Aurora table drained by its own 30-minute task**                                | Admin side effects that are too long for the API process need one path. SQS and a second always-on worker stay declined ([ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md)). A new kind does not get its own schedule. Full reasoning: [ADR-0011](../adr/0011-background-work-queue.md).                                                                                                                                                                                                                                                          | One pending row per org and kind; interrupt recorded then a successor (**R7.5**); stale reclaim on heartbeat (**R7.4**); `background` lease shares the per-org mutex and does not count toward ADR-0008 Suno caps; cap is `workQueue.maxConcurrentHeavy`; no PHI in the row or in `last_error`.                                                                                                                                                                                                                                                        | Volume, a dead-letter queue, or independent scaling — see ADR-0011                                                                                                                                                                                                    |
| **Suno nightly SFTP feed is bulk ingest**; two precedence regimes; full/unwatermarked API walk is break-glass | HTTP full history does not fit the operating window at 200k patients. Watermarked incremental of the dual-written three stays on the tick. UI-report CSVs stay break-glass. Billing moves to the feed without a coverage ledger; a **per-kind missing-type warning after grace** (omit disproved; a later omit is a false-alarm residual) plus Sage header-only receipt when configured, vendor auto-backfill, re-export on request, and human observation are the compensating controls. Full reasoning: [ADR-0007](../adr/0007-suno-ingest-channels.md). | Per-kind missing-type warning after a named grace window; header-only `ok` is present; `noDrop` only when no feed kind arrived; Sage header-only receipt when allowlist non-empty and slices are empty; empty allowlist Puts nothing; three-count integrity may alarm; counts and observed bounds never raise a density alarm; warning and counts prove delivery, not coverage (**R0.4** residual accepted); **timestamp merge is live** (Phase 4) before the first feed row; CSV ids equal API ids and `*_updated_at` is the record stamp (confirmed) | ADR-0007 revisit — identity equality or record-stamp provenance later disproven, a gap found by a human before the system, billing reconciliation traced to a missing file, practice count outgrowing human noticing, or bake disagreement that is not rendering skew |
| **Cognito email OTP on Lambda** rather than on Fargate                                                        | Cognito custom-auth triggers are Lambda-only, and a dedicated SES role keeps login mail off the API task role. Full reasoning: [ADR-0002](../adr/0002-cognito-email-otp-lambda.md).                                                                                                                                                                                                                                                                                                                                                                        | HIPAA region; SES identity same region as the pool; least-privilege OTP IAM (**R8.3**); session stays in `auth_otp_attempt`; SMS stays off                                                                                                                                                                                                                                                                                                                                                                                                             | Any revisit trigger in ADR-0002 — a non-Lambda Cognito hook, mail-plane consolidation that does not widen the task role, or CUSTOM_AUTH retired                                                                                                                       |
| **Guest as its own auth plane** and CloudFront apps                                                           | Care/Apex users are customers of practice users, not staff principals; a second cookie, router, and origin is the isolation. Full reasoning: [ADR-0003](../adr/0003-guest-auth-plane.md).                                                                                                                                                                                                                                                                                                                                                                  | Separate cookie and `/guest` mount; no staff principal; host-only cookie; CORS limited to Care/Apex origins (**R1.4** covers source dup, not this)                                                                                                                                                                                                                                                                                                                                                                                                     | Any revisit trigger in ADR-0003 — a shared staff/guest identity, or Care/Apex converging to one domain                                                                                                                                                                |
| **Feature catalog as authorization**; org type is not a permission                                            | Capabilities are grant-checklist keys in `@quiver/types`. Org type seeds templates and shells. Full reasoning: [ADR-0004](../adr/0004-feature-catalog-authorization.md).                                                                                                                                                                                                                                                                                                                                                                                   | Catalog stays SSOT (**R1.2**); guards read `granted` only; no feature-axis operator bypass; `requireOrgType` stays unmounted as route authz                                                                                                                                                                                                                                                                                                                                                                                                            | Any revisit trigger in ADR-0004 — a capability that cannot be expressed as a grant without lying                                                                                                                                                                      |
| **Org-scoped secrets in KMS-encrypted DB columns** rather than per-record Secrets Manager                     | Secrets Manager recovery and IAM are excellent for platform secrets; per-org portal passwords, EHR tokens, and IdP client secrets have unbounded cardinality and need human reveal or row-scoped lifecycle. Full reasoning: [ADR-0005](../adr/0005-application-field-encryption.md).                                                                                                                                                                                                                                                                       | Decrypt failure is loud (**R0.4**); ciphertext never in list/get; prod app-fields key has no developer/auditor principal; plaintext capped under the KMS 4 KB limit                                                                                                                                                                                                                                                                                                                                                                                    | Any revisit trigger in ADR-0005 — field over 4 KB, routine KMS pressure on harvest, compliance requiring SM recovery, or a re-key requirement                                                                                                                         |
| **Monorepo** with multiple deploy targets                                                                     | Shared types and one client are the whole reason a feature stays consistent across the API and four frontends. Splitting repositories would add coordination cost and buy nothing.                                                                                                                                                                                                                                                                                                                                                                         | Layer boundaries stay legible (**R1.1**–**R1.3**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Never, as far as anyone can currently foresee. This is a settled architectural choice, not a tradeoff.                                                                                                                                                                |
| **One Express application** rather than services                                                              | Independent scaling is not yet needed anywhere, and per-service deploys, contracts, and tracing would cost far more than the coupling does.                                                                                                                                                                                                                                                                                                                                                                                                                | Internal layering is honored so a service could be extracted later if the need ever appears (**R3**)                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A component develops a genuinely independent scaling or isolation requirement                                                                                                                                                                                         |
| **Client-side pagination** on admin lists                                                                     | Server-side pagination is better and will be needed eventually. Admin lists are small, bounded, and used by a handful of operators.                                                                                                                                                                                                                                                                                                                                                                                                                        | Operational and PHI-bearing lists still need server-side limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Any list routinely exceeds a few hundred rows, or an operational list is affected                                                                                                                                                                                     |
| **OFFSET + COUNT** on Clinical Review / CDR PHI lists                                                         | A real page count (`N rows · Page X of Y`) and first/last-page jumps need a total. Keyset paging is cheaper at huge offsets but cannot state the page count honestly. Sort is index-backed so MySQL is not filesorting the org then discarding.                                                                                                                                                                                                                                                                                                            | Default page 25, max 100; unknown `sort` is 400; one QueryBuilder cloned for `COUNT(*)`; min search length 2 before sending `q`; no PHI in audit `details`                                                                                                                                                                                                                                                                                                                                                                                             | A filtered set routinely exceeds tens of thousands of rows — then keyset + estimated totals                                                                                                                                                                           |
| **VCP Planner as create-from-actuals on Plan Details** (no standalone `/vcp/planner` tree page)               | Plan Details already has Projection + mutable breakout; a second tree-only page duplicated product and lacked the dashboard. Full reasoning: [ADR-0006](../adr/0006-vcp-planner-is-create-from-actuals.md).                                                                                                                                                                                                                                                                                                                                                | From-breakout includes Unattributed units **for practices in directed ops scope**; refresh overwrites baselines in place without dropping **already-bound** sites (**R0.4**); practices **not in directed ops scope** are omitted and Plan Details states that (hanging under Total is not the skip rule); `vcp.planner` gates actuals-backed create                                                                                                                                                                                                   | Org-wide lever modeling on a flat total; read-only actuals for unit-scoped nonclinical users; breakout membership moves onto ops scope — see ADR-0006 revisit triggers                                                                                                |
| **VCP monthly drivers on the scenario; JSON freeze; tornado on flat goal-state; `?months=` clamp**            | Month-aware engine inputs would fork every caller; a dense draft month table is expensive; lengthening `?months=` would invent committed months. Full reasoning: [ADR-0012](../adr/0012-vcp-monthly-drivers-and-freeze.md).                                                                                                                                                                                                                                                                                                                                | Activate freezes the assembler’s resolved series over the stored horizon (**R0.4**); departed-site identity is denormalized on freeze rows; Unattributed hours stay null; window totals sum committed values                                                                                                                                                                                                                                                                                                                                           | An author acts on a tornado ranking that disagrees with their schedule; freeze GET latency is routine; a caller needs `?months=` to lengthen an anchored plan                                                                                                         |
| **NOAH measure `data` fill is top-level keys only**                                                           | Nested audiogram / REM merge would invent a third dialect of the blob and is easy to get silently wrong. Rank still prevents a lower source from replacing a populated key or the whole blob. Higher rank full-applies.                                                                                                                                                                                                                                                                                                                                    | Lower rank never overwrites a top-level key that already has a value; unknown `noah_source` fails loud (**R0.4**); same-source replay is capture-hash, not `observedAt`                                                                                                                                                                                                                                                                                                                                                                                | A lower-rank source systematically carries a **nested** sibling a higher-rank blob omitted (for example a tone point Suno has and KB does not)                                                                                                                        |
| **NOAH ES capture omits any string over 256 KB**                                                              | Photo and nested fitting blobs can exceed a practical row size. HIMSA still holds the full body, and the omission is counted by path.                                                                                                                                                                                                                                                                                                                                                                                                                      | The stored document is what is hashed, so a repeat increments `seen_count`; the measure is projected from that stored document; the count records key paths only, never values; a counted omission is not a quiet loss (**R0.4**)                                                                                                                                                                                                                                                                                                                      | A granted field we need is larger than 256 KB                                                                                                                                                                                                                         |
| **One cluster-wide Suno splitter lock + 15-minute catch-up**                                                  | Seven files land at once; one inbound folder. EventBridge tasks that start inside the 90s stability window no-op. Catch-up is the reliable drain. Extra tasks that cannot take the lease exit 0. The Object Created rule stays (cheap relative to a queue + CMK) and has a 2-attempt / 600s retry; it is not the reliable drain.                                                                                                                                                                                                                           | Dedicated task role (no inbound Get on the API or harvest role); lease renewed while the job runs; SIGTERM does not release the lease; incomplete files write a retryable `failed` row and escalate past grace                                                                                                                                                                                                                                                                                                                                         | Task OOM, catch-up starvation, or overlapping splitters writing the same version                                                                                                                                                                                      |
| **Head current inbound version rather than ListObjectVersions**                                               | ListObjectsV2 has no VersionId; one Head per current key is enough to fingerprint and Get that version. Intermediate overwrite versions are not processed. After Live archive, a good night leaves failed/parked/incomplete plus tonight’s files in inbound — not 90-day history.                                                                                                                                                                                                                                                                          | Re-upload of the same key is a new version and a new split; missing VersionId skips the object                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Live inbox Head count becomes a problem (recorded 2026-09-12). Do not switch to ListObjectVersions until that trigger fires                                                                                                                                           |
| **API role Lists inbound for `/admin/suno-inbound`; harvest is a dedicated role**                             | Live list beats a 15-minute splitter snapshot. Prefix-conditioned `ListBucket` + `GetBucketLocation` only on the **API** task role — no GetObject, no KMS, no split/archive/outbound. Harvest (`quiver-<env>-cdr-harvest-task`) Holds split/archive Get plus app-fields KMS and does **not** inherit inbox List. S3 List has no VersionId, so prod `inInbox` is key-only (same-key re-upload marks the old drop in-inbox). App asserts bind split Get to the claimed practice path segment.                                                                | Inbox route never Heads or Gets; response is keys/sizes/timestamps only; ops still “Must **not** gain inbound Get”; harvest JSON has no inbound List/Get                                                                                                                                                                                                                                                                                                                                                                                               | Operators need download, or harvest must List inbound                                                                                                                                                                                                                 |
| **SFTPGo task role is prefix-scoped to partner homes**                                                        | Partner isolation is still SFTP `key_prefix` (Suno inbound vs Sage outbound). IAM excludes `cdr/suno/split/` and `cdr/suno/archive/` so a compromised SFTPGo process cannot Get live PHI prefixes.                                                                                                                                                                                                                                                                                                                                                         | Live loaddata homes stay inbound vs outbound only; Sage SFTP user must not see split or archive; object resources are `partners/suno/inbound/*` and `partners/sage/outbound/*` only                                                                                                                                                                                                                                                                                                                                                                    | A new partner home outside those two prefixes, or evidence SFTPGo Lists split or archive                                                                                                                                                                              |
| **Filename-authoritative Suno kind with a header cross-check**                                                | Real vendor headers carry foreign keys, so “exactly one required-subset match” returns unknown for six of seven bulk files. The filename already names the report.                                                                                                                                                                                                                                                                                                                                                                                         | Headers must still contain that kind’s required subset; bulk implied key must match; `kind_disagreement` is terminal and loud                                                                                                                                                                                                                                                                                                                                                                                                                          | Suno adds a key column of another kind to a file we already handle                                                                                                                                                                                                    |
| **LRU cap of 512 open practice slices**                                                                       | One `WriteStream` per practice for a 200k-row file will hit the Fargate fd limit. Close the least-recently-used slice and reopen with append.                                                                                                                                                                                                                                                                                                                                                                                                              | Header written once; every row lands; hard ceiling 4096 practices fails the drop (`too_many_practices`)                                                                                                                                                                                                                                                                                                                                                                                                                                                | A night routinely exceeds a few hundred practices in one file                                                                                                                                                                                                         |
| **Byte-length + newline recount instead of a three-count ledger**                                             | Counters incremented in the same pass cannot detect a lost row. `GetObject` `ContentLength` vs bytes consumed, and newlines counted during `PutObject` vs `rowCount + 1`, can.                                                                                                                                                                                                                                                                                                                                                                             | Mismatch is retryable `byte_mismatch` / `count_mismatch` and matches the CloudWatch filter                                                                                                                                                                                                                                                                                                                                                                                                                                                             | First real nightly files; if they lack a terminator, accept a final balanced record at EOF                                                                                                                                                                            |
| **Hearing-aid windows never age from the night key**                                                          | Sep 4 backfill sat with `import_status` null; the first persist writes `importing`. Aging from `2026-09-04` would `gap` leftover unique columns on the next tick (or after 14 days). That was a consume blocker. Argument lives on [suno-file-feed-architecture.md](../suno-file-feed-architecture.md) §4 / Phase 5b.                                                                                                                                                                                                                                      | A stuck `importing` file (unresolvable sale/line FKs) stays visible on the pipeline card (`importing` + deferred count), not silent (**R0.4**). Overlay on later nights still applies. Consume and the post-stamp full lease wait for the older file.                                                                                                                                                                                                                                                                                                  | An HA file blocks later consume past the next remap window, or aging can start from first persist (not the night key)                                                                                                                                                 |
| **NOAH ES approval is the operator or the practice, in the Noah portal**                                      | HIMSA gives this service app no redirect URI, and the App Connection response has no tenant name. A Quiver approval link was not what Increment-001 shipped. Full reasoning: [ADR-0014](../adr/0014-noah-es-operator-approval.md).                                                                                                                                                                                                                                                                                                                         | The operator confirms the tenant ID with the practice before submitting; a post is not "connected" until Refresh grant; the portal URL is allowlisted; a wrong-target secret never calls HIMSA (**R0.4**). Quiver does not store the Noah password.                                                                                                                                                                                                                                                                                                    | Care signup ships, HIMSA returns a tenant or company name, a practice is bound to the wrong tenant, or a practice Noah password is handled outside the Noah portal                                                                                                    |

Adding a row is a normal, encouraged act. Adding a row **instead of** meeting an R0.4 condition is not.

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

**R1.6 — Stay on the house stack: Node, TypeScript, and MySQL.** The canonical table is [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) § Core stack and it is the source of truth — TypeScript everywhere, Node plus Express for the API, TypeORM, and Aurora (MySQL-compatible) as the primary datastore. This rule adds only the negative case that table leaves unstated:

- **A second language runtime requires an ADR** in [`docs/adr/`](../adr/README.md). Python, Go, or anything else **MUST NOT** enter the build, the runtime, or CI unless it is the only or clearly best way to accomplish the task. "It is the language I know for this" is not a reason. A second runtime doubles the toolchain, the container surface, the dependency-audit surface, and the set of things a reviewer must understand — a large and permanent cost against a one-time convenience.
- **A different relational database requires an ADR.** PostgreSQL is a fine database and is not our database. Divergence would fork migrations, the ORM configuration, and operational knowledge for no product benefit.
- **SQLite and DuckDB are explicitly welcome** for the targeted cases the canonical table names: local and dev ergonomics, embedded analytics, and OLAP-shaped work. Per that table each use needs a one-line rationale in the feature plan or an ADR, and if the store can hold sensitive data you **MUST** document sync boundaries, PHI handling, and organization scope.
- **Adopting a managed AWS service is a stack decision too,** and R0.3 applies: do not add a service ahead of the load that justifies it.

Note the asymmetry, because it is the point of the rule: an auxiliary embedded store for analytics is a small, contained, reversible decision, while a second runtime or a second RDBMS is neither.  
_Tier:_ Reviewable — the codebase currently complies. There is no Python in the build (the single `.py` file lives in the gitignored `_sandbox/`, which R9.9 already bars from tests and production code along with `_localdata/`) and no PostgreSQL anywhere.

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

**R6.7 — Secrets are never committed to the repository; platform secrets load from Secrets Manager, and org-scoped field secrets load from KMS-encrypted database columns.** No credentials, keys, or tokens in code, in `.env.example`, or in Terraform variables files. Placeholders in committed files **MUST** be obviously fake. "Secrets come from Secrets Manager" means platform/boot secrets (`db-credentials`, `session-secret`, `cognito-app-client`) — it does **not** mean every sensitive value lives in Secrets Manager. Org-scoped values use `EncryptedFieldService` and `APP_FIELDS_KMS_KEY_ARN` per [ADR-0005](../adr/0005-application-field-encryption.md) and [`docs/secrets-and-encryption.md`](../secrets-and-encryption.md).  
_Tier:_ Automated (secret scanning) plus Reviewable

---

## R7 — Observability and process discipline

**R7.1 — Use the structured logger; `console.*` is prohibited in `apps/api/src`.** Every log line carries a level, a request correlation id, and structured fields.  
_Tier:_ Aspirational — 77 `console.*` calls remain and there is no logger yet. See **CRAFT-025**. Add `no-console` for `apps/api/src` once the logger exists.

**R7.2 — PHI MUST NOT be logged.** This includes EHR patient identifiers, names, dates of birth, contact details, and clinical values — and it includes response body snippets, which can contain any of them. Log internal ids and counts, which is what debugging an ingest actually needs.  
_Tier:_ Reviewable, and the highest-consequence rule in this section. Known violations at [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) lines 1439–1441 and [`scripts/smoke.ts`](../../scripts/smoke.ts) line 31. See **CRAFT-025**. Once R7.1 lands, configure redaction so protection is the default rather than per-call-site.

**R7.3 — Background work on a request-serving process is an accepted tradeoff, and it MUST be tracked and drainable.** Running long work in the API process — rather than standing up a queue and a worker service — is a deliberate R0.1 decision recorded in the accepted tradeoff register and argued in full in [ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md). It is not a violation and does not need to be argued each time.

What the tradeoff buys you is simplicity, and what it costs is that the process can be killed mid-flight. So the conditions are not optional:

- The work **MUST** be registered somewhere the shutdown path can see it, so R7.4 can do its job. A bare `void someAsyncWork()` with no handle is what this rule actually prohibits — not the in-process choice, but the untracked one.
- It **MUST** have a terminal state on every path, including interruption (R7.5).
- It **SHOULD** be bounded in duration and concurrency, so an interruption stays occasional rather than routine.

Choose a separate process type when the work outgrows those conditions — the pattern already exists in [`infra/modules/ecs_scheduled_precompute`](../../infra/modules/ecs_scheduled_precompute), so the incremental cost is smaller than it looks once the trigger is hit. Until then, in-process is the house answer.  
_Tier:_ Reviewable — CDR ingest is the accepted case, across all seven launch sites ADR-0001 enumerates. Tracking uses the in-flight ingest registry; unattended incremental harvest is the scheduled Fargate job (not a queue).

**R7.4 — Processes MUST shut down cleanly, and shutdown MUST account for in-flight work.** On `SIGTERM`: stop accepting new work, record in-flight work as interrupted **before** closing the database connection, then exit. Closing a connection out from under a running job converts a recoverable interruption into a silent partial write. We do **not** drain past the ECS `stopTimeout` (30s); `interrupted` is the terminal record. Hard kill / OOM is covered by a 6-hour **heartbeat-gap** sweeper (`updated_at`, not run age) so a live long harvest is not flipped to `interrupted` while it is still writing.

This is the R0.4 line for R7.3's tradeoff, and it is where the cheap option earns the right to stay cheap. Note how much cheaper this is than the alternative: making shutdown harvest-aware is a contained change, while moving to a queue and worker is a new deployable, new failure modes, and a permanent operational surface. Doing the cheap thing **and** meeting this condition gets almost all of the safety for a small fraction of the cost — which is the whole argument of R0.  
_Tier:_ Reviewable — API and `jobs/cdr-harvest` stop accepting, mark registered runs `interrupted`, then destroy the data source.

**R7.5 — A failed or interrupted background job MUST leave a record.** A run that neither completes nor fails is invisible, and an invisible failure in clinical data ingest is the worst outcome in this system — a patient record that is quietly incomplete, indistinguishable from a successful one. Terminal states only, and "interrupted by shutdown" is a terminal state that MUST be written.  
_Tier:_ Reviewable, and per R0.4 this is not negotiable on cost grounds. Losing data quietly is the one thing a cheap design may never do.

**R7.6 — Assume every action is audited.** All infrastructure and data access is logged to the `AA-Org-Trail`. Write code on the assumption that any action is attributable and reviewable after the fact.  
_Tier:_ Reviewable (organizational control)

---

## R8 — Infrastructure

Per `.cursor/rules/aws-hipaa-cloud.mdc`. These are compliance rules, not preferences.

**R8.1 — HIPAA workloads MUST be in `us-east-2` or `us-west-2`.** `us-east-1` **MUST NOT** be used for the `AA-HIPAA-Production` account. The one exception is services that are global-only and require `us-east-1` by design — CloudFront certificates via ACM — which **MUST** be recorded in the exception register (R8.7).  
_Tier:_ Reviewable

**R8.2 — Sensitive data MUST be encrypted with a customer-managed key; SSE-S3 (`AES-256`) MUST NOT be used.** Quiver uses two CMKs with different purposes:

- **Central CMK** — S3, Aurora, Secrets Manager, Logs, SNS, SQS, ECR. Take the ARN from `central_cmk_arn` in the environment composition — [`infra/envs/prod/main.tf`](../../infra/envs/prod/main.tf), [`infra/envs/test/main.tf`](../../infra/envs/test/main.tf), [`infra/envs/dev/main.tf`](../../infra/envs/dev/main.tf) — and pass it down to the module that needs it, as [`infra/modules/documents_bucket`](../../infra/modules/documents_bucket) does. Its key policy requires `kms:ViaService` for workload Encrypt. Application code does not read the central CMK ARN for field encryption; org-scoped fields use the app-fields key below.
- **App-fields CMK (per environment)** — direct `kms:Encrypt` / `kms:Decrypt` for org-scoped database field encryption via `EncryptedFieldService`. Provisioned in [`infra/security-audit`](../../infra/security-audit). Application code reads `APP_FIELDS_KMS_KEY_ARN` through `config/env.ts` (R6). See [ADR-0005](../adr/0005-application-field-encryption.md).

A key ARN pasted into a rulebook is a copy that cannot be rotated: it goes stale the moment the key is replaced, and by then it has been copied into a dozen files by people who trusted it. The Terraform variable is the single definition; everything else references it.  
_Tier:_ Reviewable. The authoritative statement of the central-CMK requirement is `.cursor/rules/aws-hipaa-cloud.mdc`, which does name the current central key — that rule wins on conflict for S3/RDS/SM workloads, and it is the right place for that value because it is loaded as machine context rather than read as documentation.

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

| Exception                                                             | Scope                                                           | Justification                                                                                                                                                                                                                                                   | Compensating control                                                                                                                                                                   |
| --------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ecr:GetAuthorizationToken` on `Resource: "*"`                        | Deploy roles                                                    | The API does not support resource-level permissions for this action                                                                                                                                                                                             | Action is read-only and grants only a short-lived registry token                                                                                                                       |
| CloudFront and ACM operations in `us-east-1`                          | Web distribution certificates                                   | CloudFront requires certificates in `us-east-1`; global service                                                                                                                                                                                                 | No PHI in scope; certificate metadata only                                                                                                                                             |
| `AdministratorAccess` on both GitHub deploy roles                     | `infra/envs/{test,prod}/iam_github.tf`                          | **Temporary**, acknowledged in-code, pending least-privilege derivation                                                                                                                                                                                         | OIDC with environment-scoped `sub` claims; required reviewers on prod. Tracked as **CRAFT-024** — this entry is a remediation commitment, not a permanent grant.                       |
| `us-east-2` as a code default                                         | `config/env.ts` line 6                                          | Encodes the R8.1 region lock rather than an environment fact                                                                                                                                                                                                    | Wrong value would be immediately visible; narrow exception to R6.3                                                                                                                     |
| Second CMK (app-fields) without ViaService for direct Encrypt/Decrypt | `infra/security-audit` app-fields keys; `EncryptedFieldService` | Central CMK ViaService gate correctly blocks direct Encrypt from the API task; punching ViaService open would also decrypt Aurora/S3. Dedicated per-env keys isolate org-field crypto. Full reasoning: [ADR-0005](../adr/0005-application-field-encryption.md). | Key policy requires encryption context keys (`env`, `purpose`, `subject`); prod principal is the API task role only; CloudTrail records Encrypt/Decrypt; `prevent_destroy` on the keys |

---

## R9 — CI gates and pull requests

**R9.1 — Typecheck, lint, and tests MUST pass before merge.**  
_Tier:_ Automated

**R9.2 — `format:check` MUST be a CI gate.** Fast, deterministic, no false positives.  
_Tier:_ Aspirational — the script exists and runs nowhere. See **CRAFT-004**.

**R9.3 — Coverage MUST be measured, gated, and only ratchet upward.** The target is **90%** and the floor never moves down. See **R10** for what those tests have to actually do — a coverage number on its own is a metric a determined engineer can satisfy without testing anything.  
_Tier:_ Aspirational — no coverage configuration exists. See **CRAFT-003** and **R10.3**.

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

**R9.9 — `_sandbox/` and `_localdata/` MUST NOT be referenced from tests or production code.** Both are gitignored, may contain PHI-bearing captures, and do not exist in CI. `_sandbox/` is Hub/Suno API exploration; `_localdata/` is the local file-relay bucket root. Use inline synthetic fixtures, or committed minimal JSON under `__tests__/` with fake identifiers. Never copy a production Hub or Suno response into a test without redacting PHI.  
_Tier:_ Automated in effect (CI has neither directory, so a reference fails the build)

**R9.10 — Database changes are migrations only.** `synchronize` stays `false`. Migrations live in [`apps/api/src/migrations/`](../../apps/api/src/migrations).  
_Tier:_ Reviewable

**R9.11 — A pull request SHOULD state which rules it is exercising or excepting.** If you are knowingly leaving an Aspirational violation in place, say so — it is a much shorter conversation than the reviewer finding it.  
_Tier:_ Reviewable

---

## R10 — Testing

**Tests are the cheap tier.** They cost hours and they buy the freedom to change things, which is why R0.6 explicitly bars citing cost to skip them. A 90% coverage bar is not ambitious for a codebase of this shape — it is what makes every other rule in this charter safe to act on, because a refactor you cannot verify is a refactor nobody will attempt.

But coverage is a proxy, and a weak one on its own. This section exists because R9.3 alone would green-bar a suite that asserts nothing.

**R10.1 — Every behavior change MUST ship with a test that would have failed without it.** This is the load-bearing rule of the section, and it is a blocker. Before you open the pull request, satisfy yourself that the test actually fails against the old behavior — revert your change locally, or write the test first and watch it go red. A test authored after the fact, against code that already works, demonstrates nothing except that the code does what it does.

This generalizes done-bar item 7 in [`AGENTS.md`](../../AGENTS.md) beyond authz: there, the test must fail if the guard, client, or UI call were missing. Here, the same standard applies to every behavior change, including a bug fix — a fix without a test that reproduces the bug is an invitation to fix it again in six months.  
_Tier:_ Reviewable, and the single most important thing a reviewer can ask for. "Would this test have failed before?" is a one-line review comment that catches most weak tests.

**R10.2 — Test the requirement, not the implementation.** Assert the behavior the business asked for, expressed in the vocabulary of the requirement. Do not assert the shape of the code you happened to write.

The failure this prevents is specific and common: a test written by reading the implementation will encode whatever the implementation does, **including its bugs**, and then pass. You end up with a green suite over a requirement that is not met — the worst of all states, because it is indistinguishable from correctness and it actively resists the fix. Concretely:

- Assert on **outcomes** — the response a client receives, the row that ends up in the database, the state the user can observe. Not on how many times an internal collaborator was called.
- Name the test after the **rule**, not the function. `rejects an appointment outside the practice's booking window` survives a refactor; `calls validateWindow with the right args` does not, and it never tested the rule in the first place.
- Derive expected values from the **requirement**, not by running the code and pasting the output. A snapshot updated until it goes green is a record of current behavior, not a check on intended behavior.
- Mock at **system boundaries** (the EHR API, the clock, S3), not at internal seams. Heavy internal mocking is usually the test telling you the code is hard to reach — fix the code, per R3.4.

_Tier:_ Reviewable

**R10.3 — Coverage target is 90%, measured per package, and the threshold never moves down.** Set the initial threshold at the **currently measured value** so the gate can be adopted today, then ratchet toward 90%. Weight it where the risk is: `src/services/` and `src/cdr/` own the domain rules and should sit above the line, and untested code paths in a PHI-bearing flow are the ones to chase first.

Adopting a threshold below where you already are is the only way to land this without a flag day; setting it at 90% on day one just means someone disables it.  
_Tier:_ Aspirational — no coverage configuration exists at all. See **CRAFT-003**.

**R10.4 — A test that cannot fail MUST NOT count as coverage.** Prohibited: a test with no assertion, a test whose only assertion is that a call did not throw when throwing was never possible, a snapshot regenerated to match current output, and a test with its expectation copied from a failing run. These raise the coverage number while lowering the signal, which is worse than leaving the line uncovered — an uncovered line is honestly labeled.

If you are pushing coverage up to satisfy R10.3 and find yourself writing one of these, stop. The number is not the goal.  
_Tier:_ Reviewable

**R10.5 — Test the negative case, not just the happy path.** A rule is not tested until you have shown it **rejects** what it should reject. For authorization that means a denial case, and [`AGENTS.md`](../../AGENTS.md) makes it a done-bar requirement — missing feature, wrong org, `canAccessPhi = false`, retired type rejected. The same applies to validation (bad input is refused), scoping (another org's row is not returned), and state machines (an illegal transition fails).

Most security regressions pass the happy-path test. That is exactly why they ship.  
_Tier:_ Reviewable

**R10.6 — Testability is a design constraint, not a test-time problem.** If a rule can only be exercised by mounting an Express app, a React tree, and a database, the rule is in the wrong place — extract it (R3.4, CRAFT-016). Do not respond to hard-to-test code by writing an elaborate test harness; that locks in the structure that made testing hard.  
_Tier:_ Reviewable

**R10.7 — Tests MUST be deterministic and self-contained.** No dependence on wall-clock time, execution order, network access, or a developer's local state. Fixtures are inline or committed under `__tests__/` with fake identifiers — never read from `_sandbox/` or `_localdata/`, per R9.9, and never a real patient payload.

A flaky test is worse than a missing one: it trains the team to re-run CI instead of reading failures, and once that habit forms the whole suite stops being believed.  
_Tier:_ Reviewable, with the `_sandbox/` / `_localdata/` half Automated in effect (CI has neither directory).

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
7. Coverage thresholds at the measured baseline, ratcheting toward 90% — enforces **R9.3** and **R10.3**

Each is a small change that removes a class of review comment permanently, which is a better use of reviewer attention than catching the same violation repeatedly.

**What automation cannot do.** R10.1, R10.2, and R10.4 — did this test exist before the change, does it test the requirement, could it ever fail — are not mechanizable, and they are the rules that decide whether the coverage number means anything. They stay Reviewable permanently, which makes them worth asking about explicitly rather than assuming. "Would this test have failed before your change?" is the highest-yield question in a Quiver code review.

**Keeping this document honest.** When a CRAFT finding is closed, promote its rule from Aspirational to Automated or Reviewable and delete the cross-reference — the same delete-when-fixed convention the audits use. A charter that accumulates stale Aspirational rules stops being a description of the codebase and becomes a wish list, and the moment reviewers notice that, they stop citing it.
