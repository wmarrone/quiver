# ADR-0001 — CDR ingest runs in the API process, not a queue and worker

**Status:** Accepted, with one condition unmet — see [Conditions](#conditions-this-decision-must-meet)  
**Date:** 2026-08-20  
**Deciders:** Quiver platform engineering

## Context

Clinical Data Repository ingest is the work of pulling patient, visit, device, and billing data out of an EHR and projecting it into the `cdr_*` tables. It is long-running, it moves PHI, and there are seven places that start it. All seven have the same shape:

| Trigger endpoint — every one a `POST`, every one operator-gated            | Launch site                                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/api/orgs/:slug/ehr-connection/sync`                                      | [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) line 295                      |
| `/api/orgs/:slug/ehr-connection/sync-appointments`                         | [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) line 333                      |
| `/api/orgs/:slug/ehr-connection/sync-clinical-measures`                    | [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) line 372                      |
| `/api/cdr/patients/:slug/sync-clinical-measures` (also `requirePhiAccess`) | [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) line 560                      |
| `/api/orgs/:slug/ehr-connection/import-billing-csv`                        | [`CdrBillingCsvImportService.ts`](../../apps/api/src/services/cdr/CdrBillingCsvImportService.ts) line 78     |
| `/api/orgs/:slug/ehr-connection/import-payments-csv`                       | [`CdrPaymentsCsvImportService.ts`](../../apps/api/src/services/cdr/CdrPaymentsCsvImportService.ts) line 76   |
| `/api/orgs/:slug/ehr-connection/import-noah-kb-xml`                        | [`CdrNoahKbExportImportService.ts`](../../apps/api/src/services/cdr/CdrNoahKbExportImportService.ts) line 74 |

Each one writes a `cdr_ingestion_run` row with `status = 'running'`, returns `202` with the run's slug, and then continues in a bare `void someAsyncWork().catch(…)` on the same Fargate task that is serving HTTP requests. The client polls the run for progress. There is no queue, no worker deployable, and no scheduled trigger — a nightly EventBridge harvest is explicitly deferred in [`clinical-data-repository-architecture.md`](../clinical-data-repository-architecture.md).

Four facts about the situation matter more than they first appear, because they are what make the cheap answer defensible:

1. **Every trigger is attended.** All seven routes are operator-gated, so a human starts each run and can see the result. Nothing runs unwatched at 3 a.m.
2. **A run record already exists.** `cdr_ingestion_run` gives every execution an identity, a status, counts, and an error summary — most of what a queue would be adopted to provide.
3. **The stop budget is 30 seconds.** `stopTimeout = 30` in [`infra/modules/ecs_service/main.tf`](../../infra/modules/ecs_service/main.tf) line 46, so between `SIGTERM` and `SIGKILL` there is half a minute.
4. **The data is clinical.** A partially written patient record is not a degraded response; it is a record a clinician may read as complete.

## Decision

**CDR ingest continues to run in the API process.** We are not adopting SQS, a dedicated worker service, Step Functions, or a scheduled trigger for it until one of the revisit triggers below fires.

This is an **R0.1** decision under [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md): prefer the cheapest option that satisfies the requirement and can be evolved. A queue plus a worker is the textbook answer and is roughly the right long-term shape, but the cost that decides it is not the infrastructure bill — it is **R0.2** total cost. A queue is cheap to run and expensive to own: dead-letter handling, retry and idempotency semantics, a second deployable in both environments, its own alarms, and one more system every engineer has to understand before they can debug an ingest. Against that, the coupling we accept today is understood by everyone on the team.

**R0.3** points the same way. Ingest volume today is a handful of operator-initiated runs; adopting queue infrastructure now would be buying for load the product does not have.

The charter's accepted tradeoff register carries the one-line version of this decision and links here for the reasoning.

## Conditions this decision must meet

**R0.4** is the boundary: a cheap design may be less scalable, less elegant, or more manual than the ideal, but it may not lose data quietly. These conditions are what make in-process execution acceptable rather than merely convenient.

1. **In-flight work MUST be visible to the shutdown path** (**R7.3**). The prohibited thing is not the in-process choice, it is the _untracked_ one. A bare `void` with no handle means nothing can answer "is an ingest running right now."
   **Status: not met.** All seven launch sites are untracked.

2. **Every path MUST reach a terminal state, including interruption** (**R7.5**), and that state MUST be noticeable. An exception already lands the run in `failed`; being killed mid-flight does not, which leaves the run stuck in `running` forever with no distinction from progress.
   **Status: not met for interruption.** Its visibility is weak for a second reason too — with no structured logger and no correlation ids (**CRAFT-025**), even a correctly recorded interruption is unlikely to be noticed without someone looking at the run list.

3. **Shutdown MUST record in-flight runs before closing the database connection** (**R7.4**).
   **Status: not met.** [`apps/api/src/index.ts`](../../apps/api/src/index.ts) lines 12–33 closes the HTTP server and calls `AppDataSource.destroy()` with no knowledge of ingest.

4. **Duration and concurrency SHOULD be bounded**, so interruption stays occasional rather than routine (**R7.3**). Attended triggers do most of this work today, but nothing enforces it.

Conditions 1 through 3 are one defect with one fix, tracked as **CRAFT-026** in [`craftsmanship-audit.md`](../dev/craftsmanship-audit.md). **Until it is closed, this ADR describes a decision that has not yet earned its safety argument.** That is stated plainly here rather than in a footnote, because an ADR that implies compliance it does not have is worse than no ADR.

## Consequences

**Shutdown cannot drain an ingest, and should not try.** Thirty seconds is nowhere near a harvest's runtime, so "wait for it to finish" is not on the table at any price. The obligation is much smaller: on `SIGTERM`, stop accepting new ingest, mark in-flight runs interrupted, _then_ close the connection. That is the whole of what R7.4 asks for here — a run registry, a handle at each of the seven launch sites, and the shutdown path. No new infrastructure.

**Today the failure is silent, which is the part that is not acceptable.** Because shutdown destroys the database connection while a harvest may be mid-write, an ECS deployment during an ingest does not merely stop it — it pulls the connection out from under it. The run stays `running`, no error is recorded, nothing retries, and no alert fires. The operator sees a run that looks in progress forever. Deploys are routine and harvests are long, so the overlap is a question of when, not if.

**The remaining work is cheaper than it sounds, because the run table already models degraded outcomes.** Run status is `running` / `succeeded` / `partial` / `failed`, with `partial` assigned at [`CdrHarvestService.ts`](../../apps/api/src/services/cdr/CdrHarvestService.ts) lines 472, 683, and 776 when some kinds wrote and others failed. (The `ok` / `failed` pair at lines 1110, 1123, 1196, and 1205 is the **per-kind** vocabulary in `CdrlnKindError`, not the run's — worth stating because the two are easy to conflate.) The column is a `varchar(16)` with no database enum, and the field is typed `status: string` in [`packages/types/src/api/cdrIngestionRuns.ts`](../../packages/types/src/api/cdrIngestionRuns.ts). So adding an interrupted state is a new label and a display case, not a migration and not a breaking type change.

**Ingest competes with request serving.** CPU and memory used by a harvest are unavailable to HTTP handlers on the same task, and autoscaling cannot see that load — it sees request metrics. Two consequences follow: a large harvest can degrade API latency for that org's users, and a scale-in event can terminate a task mid-ingest for exactly the same reason a deploy can.

**There is no automatic retry.** A failed or interrupted run must be re-triggered by an operator. This is acceptable only because every trigger is attended; it stops being acceptable the moment ingest runs on a schedule, which is why that appears below as a revisit trigger rather than as a small feature.

**A partial ingest is not a corrupt one.** Worth stating, because it bounds the blast radius. Ingest is idempotent per record — `cdr_source_capture` dedupes by payload hash, and re-running upserts rather than duplicating — so the remedy for an interrupted run is to run it again. The damage is the interval during which a record is silently incomplete, not permanent corruption. That is precisely why _recording_ the interruption is most of the fix.

## Alternatives considered

**SQS plus a dedicated worker service.** The textbook answer, and the eventual one if volume grows. Declined on **R0.2** total cost: a second deployable, dead-letter and redrive policy, visibility-timeout tuning against a job whose duration we do not bound today, message-level idempotency on top of the record-level idempotency we already have, and a second set of alarms and dashboards. It would make ingest independently scalable, which nothing currently needs. It becomes the right answer when ingest must run unattended at volume, or when retry and dead-letter semantics become a product requirement rather than an operator clicking a button again.

**A one-off ECS task per run, or a scheduled task.** This is the cheapest real migration and deserves emphasis, because **the pattern already exists in production.** [`infra/modules/ecs_scheduled_precompute`](../../infra/modules/ecs_scheduled_precompute) runs the VCP planner nightly precompute as an EventBridge-Scheduler-triggered one-off Fargate task, using the same container image as the API and the entrypoint shape in [`apps/api/src/jobs/precompute/run.ts`](../../apps/api/src/jobs/precompute/run.ts) — initialize the data source, do the work, destroy it. **R1.5** is explicit that a second process type from the same codebase is not a microservice and needs no justification on those grounds. So the migration cost has largely been paid once already.

Not chosen now for two reasons. The smaller one is fit: the operator UX is an immediate `202` plus progress polling, and per-run task startup plus a cold connection pool sits awkwardly with that. The decisive one is that **it would not close the gap.** A task can be stopped mid-flight exactly like the API task can, so run-state hygiene — conditions 1 through 3 — is required either way. Extracting the process first would be doing the expensive half of the work and leaving the cheap half undone.

**Step Functions.** Orchestration for a workflow that does not need orchestrating: harvest is a linear sequence of kinds (`clinic` → `ehr_user` → `appointment_type` → `patient` → `patient_policy` → `visit` → `device` → `line_item`) already expressed in code. It would add a state machine to keep in sync with that code and a second place to look when an ingest misbehaves.

**A nightly EventBridge schedule.** Already deferred in the CDR architecture page, and this ADR keeps it deferred, but for a sharper reason than "not yet." Unattended runs remove the attended-trigger assumption that conditions 1 through 4 lean on. Adopting a schedule before the shutdown work lands would convert a rare, observed failure into a frequent, unobserved one.

**Do nothing.** Accepting silent truncation as the cost of a cheap design is the one option **R0.4** rules out by name. Cheap may not mean silently lossy, and clinical data is where that rule was written for.

## Revisit triggers

Reopen this decision when any of these is observably true:

- **Ingest causes request-latency contention** — API p95 degrading during harvests for the affected org.
- **Interruption becomes routine rather than occasional** — interrupted runs showing up in normal deploy weeks rather than rarely.
- **Ingest goes unattended** — adopting a nightly schedule, or any trigger without a human watching the result. This one should be treated as reopening the decision by default, not as a small feature.
- **Retry, backoff, or dead-letter semantics become a requirement** rather than an operator re-clicking a button.
- **Ingest forces task sizing that request serving does not need** — paying for memory or CPU on every request-serving task to accommodate a job that runs a few times a day is the point where separation gets cheaper than sharing.

Until then, in-process is the house answer, and the work that matters is closing **CRAFT-026** rather than changing the architecture.
