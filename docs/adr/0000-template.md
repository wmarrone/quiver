# ADR-NNNN — Short statement of the decision, not the problem

**Status:** Proposed | Accepted | Superseded by ADR-NNNN  
**Date:** YYYY-MM-DD  
**Deciders:** who agreed to this (email list, can abbreviate @arrowaudiology.com with @aa)

## Context

What is true today that forces a choice. Include the specific constraints — team size, volume, compliance obligations, what already exists — and cite files and line numbers so the next reader can check whether the context still holds. This section is where an ADR earns its keep: the decision usually looks obvious once you know what was true when it was made, and wrong once you do not.

State the problem, not the solution. If this section reads like an argument for the decision below, it is doing the wrong job.

## Decision

What we are doing, in the present tense and in one or two sentences before any elaboration. Name the rule numbers in [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md) that apply, so the decision and the charter stay attached.

## Conditions this decision must meet

What has to be true for this to remain acceptable. For a cost-driven tradeoff these come from **R0.4** — a cheap design may be less scalable or more manual, but it may not lose data quietly, skip an audit obligation, or fail without a signal.

If a condition is **not met today**, say so here and link the finding that tracks it. An ADR that overstates compliance is worse than one that admits a gap, because the gap is what the next reader needs to know about.

## Consequences

What this costs, stated as plainly as what it buys. Include the failure modes a reader would otherwise have to discover in production, and be specific about limits — a timeout value, a row count, a concurrency ceiling — because "it might not scale" is not information.

## Alternatives considered

Each option, why it was not chosen, and what would make it the right answer instead. An ADR with one alternative dismissed in a clause is a decision that was not really made.

## Revisit triggers

The observable conditions that reopen this. Name signals someone could actually notice — a latency threshold, a failure becoming routine, a new requirement — not "when we have time." This section is what keeps "for now" from silently becoming "forever," and it is the most commonly skipped and most valuable part of the document.
