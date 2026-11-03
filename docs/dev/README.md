# Engineering docs

Audit, standards, and vendor-integration documents for people writing code in this repository. Architecture and operations documentation lives one level up in [`docs/`](..), and the decisions behind it are recorded in [`docs/adr/`](../adr/README.md).

**Last consolidated:** 2026-08-20

## Start here

The entry point for the whole repository is [`AGENTS.md`](../../AGENTS.md), not this folder. Its pointer table names the live contract for each area — identity and authz, the org graph, shells, infra — and one of the pages it names is the charter below. **There is one contract with one entry point;** these files are the code-quality half of it, plus the findings logs that motivated it.

| Document                                             | What it is                                                                                     | Read it when                                                              |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [engineering-standards.md](engineering-standards.md) | The code-quality contract `AGENTS.md` points at — numbered rules a reviewer can cite by number | Writing or reviewing any code, after `AGENTS.md`                          |
| [craftsmanship-audit.md](craftsmanship-audit.md)     | 32 `CRAFT-NNN` findings on SOLID, DRY, interface design, and Twelve-Factor                     | Planning structural work, or deciding whether a refactor is already known |

The two are companions. The audit says what is wrong and why it matters; the charter says what to do instead and how it is enforced. Every charter rule cross-references the finding that motivated it, and every finding names the rule that closes it.

**Contract versus findings log.** The charter is a contract — implement from it. The audits are findings logs: what is still open, not how the system works. The integration gap notes below are a third thing again — a comparison of a vendor's files against their API, written to be shared with that vendor. Do not implement new behavior from an audit or from a gap note. For identity, session, guards, and audit the contract is [`docs/identity-and-auth-architecture.md`](../identity-and-auth-architecture.md).

**Cost is part of the standard.** The charter's § R0 says to prefer the cheapest option that meets the requirement and can be evolved, and it carries a register of accepted tradeoffs — deliberate "good for now" choices, each with the condition that would reopen it. A decision in that register is **not** a defect and the audits do not file it as one. The single boundary: a cheap design may not lose data quietly.

The register is the short form. The long form — context, alternatives, consequences, and what would reopen the decision — is an ADR in [`docs/adr/`](../adr/README.md), starting with [ADR-0001](../adr/0001-in-process-cdr-ingest-execution.md) on running CDR ingest in the API process.

## Audits by domain

| Document                                           | Scope                                                                      | Finding IDs           |
| -------------------------------------------------- | -------------------------------------------------------------------------- | --------------------- |
| [audit.md](audit.md)                               | Security posture — auth, sessions, PHI access, injection surfaces          | `AUDIT-NNN`           |
| [audit-ui.md](audit-ui.md)                         | UI and accessibility — tokens, focus, ARIA wiring, contrast                | `UI-NNN`              |
| [access-control-audit.md](access-control-audit.md) | Authorization mechanics — gate inventory, grant pipeline, route-guard maps | `C1`–`C10`, `D1`–`D5` |
| [craftsmanship-audit.md](craftsmanship-audit.md)   | Structure and design                                                       | `CRAFT-NNN`           |

Finding IDs are globally unique across these documents, so `CRAFT-009` or `AUDIT-021` is unambiguous in a commit message, a PR comment, or a ticket.

The four audits are scoped not to overlap. Where one finding has causes or consequences in another's domain, it cross-references rather than re-analyzing — for example, `CRAFT-018` (no query-key factory) notes that it is the structural risk behind the `AUDIT-004` and `AUDIT-020` remediations, and `CRAFT-023` overlaps `AUDIT-018` on response validation.

## Integration gap notes

A third category, neither charter nor findings log. These compare what a vendor's file exports give
Quiver against what their API returns, so an engineer can tell a vendor limitation apart from one of
our own. They are written to be **shared with the vendor as-is**.

| Document                                                       | Compares                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| [suno-billing-csv-vs-api.md](suno-billing-csv-vs-api.md)       | Suno Line Items and Payments CSV imports against Partner v1    |
| [noah-kb-export-vs-suno-api.md](noah-kb-export-vs-suno-api.md) | NOAH ES Knowledge Base XML export against Suno `noah-sessions` |

They are **not contracts and carry no finding IDs.** Behavior lives in the architecture pages one
level up — [suno-cdr-patient-sync.md](../suno-cdr-patient-sync.md),
[clinical-data-repository-architecture.md](../clinical-data-repository-architecture.md),
[noah-kb-export-import.md](../noah-kb-export-import.md), and
[noah-clinical-measures.md](../noah-clinical-measures.md) — and a behavior change belongs there,
not here. [noah-suno-data-fidelity.md](noah-suno-data-fidelity.md) is the internal research record
behind the NOAH source rank; it is engineering history, not a contract, and is not shared with a
vendor as a whole. Because they leave the building, they carry no PHI, no patient or organization
identifiers, and no values copied from a capture.

Two cautions apply when editing them. Measurements taken from a single practice's export describe
**that practice**, not the customer base, and must be labeled as such — a field that is empty for one
clinic may be routine for the next, so a low fill rate is never a reason to drop something from a
vendor ask. And a field absent from our own projection is a Quiver gap, not a vendor gap; the two
must stay visibly separate or the ask loses credibility.

## Local tooling

| Document                                                         | What it covers                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [assistant-mcp-local-testing.md](assistant-mcp-local-testing.md) | Running a local assistant MCP server and calling its tools from PowerShell |

## Conventions

**These are live open-findings documents.** A finding verified as remediated is **deleted**, not struck through. The historical record lives in git:

```bash
git log --follow -p docs/dev/audit.md
```

**IDs are never reused.** If a deleted finding's problem reappears, it is filed under a new ID. This keeps every external reference to an ID — in a commit, a PR, or a ticket — permanently unambiguous.

**Severity means risk, not brokenness.** It reflects the likelihood that something causes a future bug, outage, or security regression, not that the system is currently failing.

**Confidence is stated per finding.** `Confirmed` means the cited code was read directly during the audit. `Needs Verification` means the pattern was identified but not exhaustively enumerated. Treat the second as a lead rather than a fact.

## Contributing to these docs

- Re-verify before deleting. A finding marked fixed is a claim to check against current code, not evidence.
- A finding that fails re-verification is the most valuable output of a pass — it means a fix was marked done but regressed or never landed. Keep it, with a corrected status and severity.
- When you close a CRAFT finding, promote its charter rule out of the Aspirational tier and delete the cross-reference. A charter full of stale Aspirational rules stops being a description of the codebase.
- Cite file paths and line numbers, and prefer measured counts over estimates so the next reader can reproduce them.
