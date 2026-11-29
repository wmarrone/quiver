# Architecture decision records

A record of decisions that shaped this system, written while the decision was live. Each one states what was decided, what it cost, and what would make us change our minds.

**Why this directory exists.** Several places in this repository require an ADR and, until now, none of them said where to put it: [`docs/architecture/system-architecture.md`](../architecture/system-architecture.md) requires one for an auxiliary datastore, a non-Fargate compute model, and a parallel styling stack; [`.cursor/rules/quiver-infra.mdc`](../../.cursor/rules/quiver-infra.mdc) requires one for raw EC2 on a core workload; and the charter's **R0.5** and **R1.6** in [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md) require one for an accepted tradeoff and for a stack addition. This is that place, and the pointer table in [`AGENTS.md`](../../AGENTS.md) names it.

## Index

| ADR                                                    | Decision                                                                                                            | Status                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [0001](0001-in-process-cdr-ingest-execution.md)        | CDR ingest runs in the API process rather than a queue + worker                                                     | Accepted (sequential orgs and attended-CSV-in-process superseded by 0008)                                                               |
| [0007](0007-suno-ingest-channels.md)                   | Nightly SFTP feed is bulk; two precedence regimes; full walk is break-glass                                         | Accepted (feed, merge helper, full-walk demotion / watermark-init, HA overlay met; billing gap accepted as warning + delivery evidence) |
| [0008](0008-per-practice-parallel-ingest-execution.md) | Per-practice parallel scheduled ingest (Shape B)                                                                    | Accepted                                                                                                                                |
| [0009](0009-prelaunch-billing-purge-and-replay-gap.md) | Pre-launch billing purge is a named hard-delete; in-place replay stays unbuilt                                      | Accepted (purge and re-drive done for the two practices that had billing content; further purges closed; replay guard still unbuilt)    |
| [0002](0002-cognito-email-otp-lambda.md)               | Cognito email OTP runs on Lambda, not Fargate                                                                       | Accepted                                                                                                                                |
| [0003](0003-guest-auth-plane.md)                       | Guest is its own auth plane and product surface                                                                     | Accepted                                                                                                                                |
| [0004](0004-feature-catalog-authorization.md)          | Feature catalog is authorization; org type is not                                                                   | Accepted                                                                                                                                |
| [0005](0005-application-field-encryption.md)           | Org-scoped secrets live in KMS-encrypted database columns                                                           | Accepted                                                                                                                                |
| [0006](0006-vcp-planner-is-create-from-actuals.md)     | VCP Planner workflow is create-from-actuals on Plan Details                                                         | Accepted                                                                                                                                |
| [0010](0010-vcp-calendar-date-axis.md)                 | VCP planner uses one calendar-date time axis                                                                        | Accepted                                                                                                                                |
| [0011](0011-background-work-queue.md)                  | Long admin side effects enqueue in Aurora and drain on their own 30-minute task                                     | Accepted                                                                                                                                |
| [0012](0012-vcp-monthly-drivers-and-freeze.md)         | Monthly drivers on the scenario; activate freezes the resolved series                                               | Accepted                                                                                                                                |
| [0013](0013-marketing-support-list-partner-handoff.md) | Support-list webhook and one-time CSV link are operator-driven, not the work queue or the guest plane               | Accepted                                                                                                                                |
| [0014](0014-noah-es-operator-approval.md)              | Operator submits the NOAH ES tenant; approval is in the Noah portal, by the operator or the practice                | Accepted                                                                                                                                |
| [0015](0015-noah-es-webhook-event-receiver.md)         | NOAH ES webhook events are recorded before the 200 and fetched in the API process                                   | Accepted                                                                                                                                |
| [0016](0016-noah-es-primary-clinical-source.md)        | NOAH ES is the primary clinical source, captured whole and projected incrementally                                  | Proposed                                                                                                                                |
| [0017](0017-noah-es-ehr-safe-patient-write.md)         | Noah patient writes stay inside a confirmed chart and never overwrite a practice-owned demographic                  | Accepted                                                                                                                                |
| [0018](0018-assistant-oauth-broker.md)                 | Quiver brokers Cognito so Disconnect can revoke a refresh the connector does not hold                               | Accepted                                                                                                                                |
| [0019](0019-sanitize-pipeline-simplification.md)       | The sanitize pipeline uses the central key, ECS for one-live-run, and CloudWatch Logs for audit                     | Accepted                                                                                                                                |
| [0020](0020-care-presenter-wall-window.md)             | The patient display is a separate Care-origin window fed by messages from the provider                              | Accepted                                                                                                                                |
| [0021](0021-network-per-person-feature-assignment.md)  | Business features on regular Networks can require per-person, per-practice assignments within the role ceiling      | Accepted                                                                                                                                |
| [0022](0022-operator-agents.md)                        | Platform operator agents over MCP with sticky PHI refusal, `platform_protected` isolation, and access-path findings | Accepted                                                                                                                                |

## When an ADR is required

- **An accepted tradeoff** — a deliberate "good for now" choice over the better or more scalable option (**R0.5**). The tradeoff register in the charter is the short form; an ADR is the long form, and anything with real consequences deserves the long form.
- **A stack addition** — a second language runtime, a different relational database, or an auxiliary datastore (**R1.6** and the core stack table in `docs/architecture/system-architecture.md`).
- **A compute or platform deviation** — anything other than ECS on Fargate for a core workload, a parallel styling stack, DB-enforced row rules, or a third-party APM that would process PHI-adjacent data.

Below that bar, a comment at the code site and a row in the charter's register is enough. An ADR is for a decision whose _reasoning_ is expensive to reconstruct, not for every choice.

## Conventions

**Numbering** is four digits, assigned in order, and never reused. The file name is `NNNN-short-kebab-title.md`.

**Status** is one of:

| Status               | Meaning                                                                            |
| -------------------- | ---------------------------------------------------------------------------------- |
| `Proposed`           | Written, under discussion, not yet acted on                                        |
| `Accepted`           | In force. This is the decision the code reflects, or is being changed to reflect   |
| `Superseded by NNNN` | A later ADR replaced it. The file stays, unedited, so the reasoning trail survives |

An accepted ADR **is not edited into a different decision.** Fix a typo, add a link, correct a line number — but if the decision itself changes, write a new ADR that supersedes it and set this one's status. The value of the directory is the trail, and rewriting history erases exactly the thing that made it worth keeping.

An ADR **may** record that one of its own conditions is currently unmet, with a link to the finding that tracks it. That is more honest than either overstating compliance or holding the ADR back until the code catches up.

## On backfilling

CRAFT-032 in [`craftsmanship-audit.md`](../dev/craftsmanship-audit.md) says not to backfill ADRs, and ADR-0001 is about a decision that already shipped. Those are not in conflict, because "backfilling" means something narrower than "writing about the past."

What is discouraged is **archaeology**: reconstructing the reasoning behind a decision nobody remembers making, from the code that resulted. The output is a plausible story rather than a record, and a plausible story is worse than no story, because the next reader cannot tell which it is.

What is worthwhile is **transcription**: writing down a decision that is still live — one being actively argued, cited, or worked around today. ADR-0001 qualifies on all three counts. So the test is not "has this shipped yet" but "is the reasoning still in someone's head." If it is, write it down now. If it is not, do not invent it.
