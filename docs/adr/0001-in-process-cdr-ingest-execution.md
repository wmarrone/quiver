# ADR-0001 — CDR ingest: attended in-process; unattended on a scheduled Fargate task

**Status:** Accepted (amended 2026-08-23 for scheduled incremental harvest; amended 2026-08-29 for queued unattended full harvest and heartbeat liveness)  
**Date:** 2026-08-20  
**Deciders:** mark.gidman@aa

## Context

Clinical Data Repository ingest is the work of pulling patient, visit, device, and billing data out of an EHR and projecting it into the `cdr_*` tables. It is long-running and it moves PHI.

**Attended triggers** (operator-gated `POST`s) still have the same shape: write a `cdr_ingestion_run` with `status = 'running'`, return `202` with the run slug, and continue work tracked by an in-process registry on the API Fargate task. The client polls for progress.

**Unattended harvest** is a separate process type: EventBridge Scheduler every 30 minutes starts a one-off Fargate task (`apps/api/src/jobs/cdr-harvest/run.ts`) that awaits harvest for opted-in orgs. It does **not** call an HTTP endpoint on the API. Incremental is the default. An operator may queue a **full** resync (`org_ehr_connection.pending_full_resync_at`); the scheduled task then runs `mode: full` with `source_ref = suno-scheduled-full`. Attended Full resync stays in-process on the API for small practices. Appointment backfill, clinical measures, and CSV imports remain attended-only.

Four facts still make the cheap attended answer defensible:

1. **Attended triggers are watched.** Operators start each run and can see the result.
2. **A run record already exists.** `cdr_ingestion_run` gives every execution an identity, a status, counts, and an error summary.
3. **The stop budget is 30 seconds.** `stopTimeout = 30` in [`infra/modules/ecs_service/main.tf`](../../infra/modules/ecs_service/main.tf), so between `SIGTERM` and `SIGKILL` there is half a minute — enough to record interruption, not enough to drain.
4. **The data is clinical.** A partially written patient record is not a degraded response; it is a record a clinician may read as complete.

## Decision

**Attended CDR ingest continues to run in the API process** with a tracked in-flight registry and shutdown that marks runs `interrupted` before destroying the database connection. We are not adopting SQS, a dedicated always-on worker service, or Step Functions for attended ingest.

**Unattended harvest runs on a scheduled one-off Fargate task** (same image as the API), the pattern already used for VCP Planner precompute. Per-org opt-in, sequential orgs, incremental by default. Unattended **full** harvest is allowed on that same task when `pending_full_resync_at` is set. It still must not be an HTTP call into the API. This is the ADR’s own “cheapest real migration” alternative, adopted when ingest went unattended — not an authenticated internal HTTP endpoint on the API (that sketch was incorrect contract text and has been removed from the ops docs).

This is an **R0.1** decision under [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md): prefer the cheapest option that satisfies the requirement and can be evolved. A queue plus a worker remains the textbook answer if volume or retry/DLQ semantics grow beyond a leased lock and next-tick retry.

## Conditions this decision must meet

**R0.4** is the boundary: a cheap design may be less scalable, less elegant, or more manual than the ideal, but it may not lose data quietly.

1. **In-flight work MUST be visible to the shutdown path** (**R7.3**). Met by [`ingestRunRegistry.ts`](../../apps/api/src/services/cdr/ingestRunRegistry.ts) at all seven attended launch sites and on the harvest job process.
2. **Every path MUST reach a terminal state, including interruption** (**R7.5**). Graceful shutdown marks `interrupted`. Hard kill / OOM is covered by a 6-hour **heartbeat-gap** sweeper (`updated_at`, not `started_at`) and lock takeover for leftover scheduled runs (incremental and full). A live long run keeps writing `updated_at` and renewing the scheduled lock lease, so a 6+ hour full walk is not flipped to `interrupted` while it is still working. That heartbeat is what satisfies this condition once runs outlast the old 6-hour age assumption.
3. **Shutdown MUST record in-flight runs before closing the database connection** (**R7.4**). Met in [`apps/api/src/index.ts`](../../apps/api/src/index.ts) and the harvest job entrypoint.
4. **Duration and concurrency SHOULD be bounded.** Per-org mutex (409 if busy); one scheduled job at a time via a leased global lock; sequential orgs inside the job.

## Consequences

**Shutdown cannot drain an ingest, and should not try.** Recording `interrupted` is the obligation.

**Attended ingest still competes with request serving** on the API task. Unattended incremental and queued full harvest do not — they run on the scheduled task. A queued full walk holds the global scheduled lock for its duration and starves other orgs' ticks; queue it, then trigger off-hours as a forced one-off rather than waiting for a random tick.

**Retry for scheduled runs is the next EventBridge tick** (due clock advances only on scheduled success/partial). Three consecutive scheduled failures pause auto-sync. Attended failed runs are still re-triggered by an operator.

**A partial ingest is not a corrupt one.** Capture hash dedupe and upserts make re-running the remedy.

## Alternatives considered

**SQS plus a dedicated worker service.** Declined on **R0.2** total cost for current volume. Revisit when unattended volume, DLQ, or independent scaling become requirements.

**Authenticated internal HTTP endpoint on the API.** Rejected. It would contend with request serving, inherit silent-truncation risk, and need an internal auth story. It must not appear in operator docs as a future design.

**Step Functions.** Unnecessary orchestration for a linear harvest sequence already expressed in code.

**Do nothing on shutdown hygiene.** Ruled out by **R0.4**.

## Revisit triggers

Reopen when any of these is observably true:

- **Ingest causes request-latency contention** on the API during attended harvests.
- **Interruption becomes routine** rather than occasional.
- **Retry / DLQ / parallel org harvest** become product requirements beyond next-tick + pause-after-3.
- **Ingest forces API task sizing** that request serving does not need (attended path only).

Until then: attended stays in-process; unattended incremental and queued full stay the scheduled Fargate job.
