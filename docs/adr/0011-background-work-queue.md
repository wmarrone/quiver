# ADR-0011 — Background work queue

**Status:** Accepted  
**Date:** 2026-09-22  
**Deciders:** mark.gidman@aa

## Context

Some admin saves have a side effect that is too long to run in the API process. The first cases are a planner metric-snapshot rebuild and a visit-date recompute after a location time-zone change. Hours and cohort refresh stay in the request. They do not rewrite the snapshot.

ADR-0001 declined SQS and an always-on worker. Harvest, nightly precompute, the Suno split, and Sage publish already have their own EventBridge tasks. Folding this work into harvest would mix writer load, failure, and cadence. `ecs:RunTask` from the API is the shape ADR-0008 declined for harvest.

`precomputeAllOrgs` and `backfillVisitAnchorDates` have no interruption hook. A handler that is still writing when ECS stops the task cannot be drained inside the 30-second stop window.

## Decision

Long admin side effects enqueue a row in `scheduled_work_item` and return. A **separate** Fargate task (`rate(30 minutes)`, America/Chicago) claims due rows and runs a fixed handler. The HTTP body cannot name a command. Harvest, nightly precompute, the Suno split, and Sage publish stay their own tasks. This queue does not call them and they do not drain it.

One pending row per org and kind. Enqueue is `INSERT … ON DUPLICATE KEY UPDATE`. A `running` row and a `pending` row for the same kind can coexist, so a second save during a run queues behind work that has already read its rows. Visit-date coalesce: org scope wins; otherwise the location slug lists union. A location time-zone change enqueues that location only.

Heavy kinds take a `background` lease on `cdr_org_ingest_lease`. That class is not in the Suno scheduled cap set, so ADR-0008’s harvest caps stay as they are. The org primary key still means one holder per org, so background blocks incremental, full, and attended, and those classes block it. The cluster cap is the platform setting `workQueue.maxConcurrentHeavy` (default 1). A failed acquire leaves the row `pending` and does not increment `attempt`. Nightly precompute acquires the same lease per org before it writes, so the 02:00 wake cannot write `rpt_*` beside a queued run. The light kind `rpt.patient_cohorts_recompute` skips harvest serialization because it does not take `cdr_org_ingest_lease`. Its interrupt is terminal: the runner does not upsert a successor row.

Handlers are interrupt-unaware and re-runnable. On `SIGTERM` the runner records `interrupted`, then upserts a successor pending row. The third interruption writes `failed` with `attempt_limit`. A thrown handler is `failed` with `handler_failed` on that attempt and does not retry. Stale reclaim keys on `heartbeat_at` (six hours), not on claim age. `last_error` is a sanitized code. The status route does not return it.

A new kind uses this queue. It does not get its own schedule.

## Consequences

- The API role does not gain `ecs:RunTask`.
- A deferred heavy job waits for the next pass. The UI says that, and does not promise a 30-minute bound.
- A location-scoped visit-date run that resolves no slugs finishes `skipped_no_locations` and does not widen to the practice.
- The follow-on planner precompute null-fills visit dates and does not rewrite dates that are already set.
- Partial writes from an interrupted handler are redone by the successor.

## Revisit when

- Queue volume no longer fits one 30-minute task.
- A dead-letter queue becomes cheaper than the attempt cap and the failure alarm.
- A kind needs to scale independently of the others.
