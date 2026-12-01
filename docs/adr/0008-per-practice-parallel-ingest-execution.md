# ADR-0008 — Per-practice parallel CDR ingest execution

**Status:** Accepted  
**Date:** 2026-08-30  
**Deciders:** mark.gidman@aa  
**Supersedes:** ADR-0001 clauses “sequential orgs” and “CSV imports remain attended-only” / attended ingest stays in-process for practice-sized file imports. ADR-0001 otherwise remains in force.

## Context

Scheduled Suno harvest runs on a one-off Fargate task every 30 minutes. ADR-0001 ran due orgs **sequentially** under a single-row global lock (`cdr_scheduled_harvest_lock` id=1). A 6-hour full walk for one practice held that lock for the whole tick; the next EventBridge fire exited empty. Other practices’ incrementals waited hours.

Two execution shapes both remove that lock. They must be compared against **Aurora writer CPU and IO** (one `db.r6g.large` writer shared with live traffic), not against the lock they both delete. Connections are not scarce (mysql2 default 10 per task vs ~1000 ceiling). Suno’s rate limit is **per API key** and each practice has its own token, so cross-practice parallelism does not contend on Suno. Within-practice request concurrency (that token’s bucket) is a deliberate non-goal; revisit if the HIMSA September track slips materially or break-glass full API harvests stop being exceptional.

This decision assumes one API key per practice. A shared key would couple practices on Suno’s bucket; we are not building a per-token limiter here.

The scheduled tick survives after the nightly feed lands: insurance policies, devices, and NOAH have no CSV file, and the frequent cadence is the **deferral retry loop**, not a freshness requirement. How “due” is decided stays time-only (`isOrgDueForScheduledHarvest`); files can wait up to one interval. **Import pending files now** is built as a due-now flag (sibling of `pending_full_resync_at`), not `ecs:RunTask` from the API.

## Decision

**Shape B.** EventBridge still launches **one Fargate task per fire**. That task harvests due orgs concurrently up to a **cluster-wide** cap. Overlapping ticks are allowed: tick 2 may harvest practice B while tick 1 is still walking A. Shape B is one task *per fire*, not one task in the cluster.

Shape A (dispatcher `RunTask` per due practice) is declined. The harvest task role has no `ecs:RunTask`; cost would scale with tick frequency (three practices × 48 ticks/day of Fargate 1-minute minima) for work that is often short. Revisit toward Shape A if a single 1024 CPU / 2048 MB task OOMs under concurrent work, overlapping ticks become operationally confusing, or CSV first-nights need process isolation the heavy cap cannot give.

**Two governors, two caps.**

- Cross-practice concurrency is governed by writer headroom. Platform settings: `suno.scheduledHarvestMaxConcurrent` (default 2) and `suno.scheduledHarvestMaxConcurrentHeavy` (default 1). Caps apply to scheduled (and later Fargate CSV) leases only. A heavy lease **counts toward** the steady-state cap. Acquire counts unexpired `full` leases against `maxConcurrentHeavy` (not a hardcoded 1). **A live full walk does not block incrementals.** Example at the defaults: A full + B incremental is allowed (2 of 2); a second full skips `heavy-cap`; a third incremental skips `concurrency-cap`.
- Heavy today = queued `mode: full` HTTP walks; later = first-night `patient.csv` backfills. Caps must cover those CSV import tasks when they exist. Lowering a cap does not kill in-flight work.
- Incrementals **acquire before** fulls (two waves) so a queued full cannot take both cap slots ahead of everyone else’s short sync.
- Forced `--org` / `CDR_HARVEST_ORG` still ignores the due clock and **honors the caps**.
- VCP precompute (`cron(0 2 * * ? *)` America/Chicago) is a later-phase placement note: do not land a second heavy writer on that hour. This decision does not change schedules.

**Per-org lease, not a reused singleton.** `cdr_scheduled_harvest_lock` (tinyint PK, always 1) cannot hold per-org rows. New table `cdr_org_ingest_lease` (`org_id` PK, `class` `incremental` | `full` | `attended`). A one-row `cdr_ingest_acquire_latch` is held only for the milliseconds of count-and-insert. `assertNoRunningIngestForOrg` stays as defense in depth; the `org_id` PK is the mutex.

**Every ingest that creates a `running` row acquires a lease.** Attended / in-process paths use `class = attended` and do **not** count toward either cap (409-if-busy UX unchanged). Scheduled uses `incremental` or `full`. Acquire exactly once per run.

**Lost lease aborts that harvest.** Heartbeat renew affecting 0 rows means another holder took over; continuing would dual-write. Mark the run `interrupted` with reason `lost_lease`; do not increment `scheduledFailureStreak`. Distinct from a transient DB error on the run-row flush, which still must not fail the harvest.

**Stale takeover is per-org.** Do not interrupt every scheduled `running` row when one lease expires.

**Superseded ADR-0001 clauses (not an amendment of 0001’s body):**

1. Sequential orgs.
2. “CSV imports remain attended-only” and attended ingest stays in-process **for practice-sized file imports**. `DataFileImportPanel` UI-report uploads and Hydrate metadata stay in-process (operator-sized). Practice-sized file imports will be unattended Fargate even when an operator clicked the button. This change does not move CSV; in-process paths **do** take a lease.

## Consequences

- One practice’s long run no longer starves the others.
- Skip reasons `already-running`, `concurrency-cap`, and `heavy-cap` are not failures (due clock and pause-after-3 unchanged).
- Heavy cap counts unexpired `full` leases against `suno.scheduledHarvestMaxConcurrentHeavy` (not a hardcoded 1).
- Operator docs must not describe a global lock or “force off-hours so others can sync.”
- Weekday gated due (every EventBridge wake Monday–Friday 06:00–21:00 Chicago when the patient CSV gate is open) is a due-predicate change on the architecture page, not a rewrite of this Decision. Shape B and the two caps stay.
- The 5-minute visit-window refresh (`node dist/jobs/cdr-harvest/run.js --visit-window`) shares the same `cdr_org_ingest_lease` (`class = incremental`, `countTowardCap = true`) with a short 90-second per-org lease TTL (renewed every 30 s for fast crash takeover), a separate single-tick lock (`cdr_visit_window_tick_lease id = 1`, 5-minute TTL, renewal capped at 270 s with a 285 s hard-exit watchdog), a 240-second tick budget, and a scheduled-priority gate on `cdr_ingest_acquire_latch` (`scheduled_priority_holder`, `scheduled_priority_expires_at`) so the 30-minute harvest waits up to 270 s for in-flight visit-window runs to release slots instead of starving (zero reserved slots, zero pre-emption).
- The API process must release **its own** attended leases on SIGTERM, or a deploy 409s clicks until lease expiry. The holder is unique per process (`api-<pid>-<uuid>`), because every Fargate API task is typically PID 1.
- Attended paths renew the per-org lease on the same ~30s cadence as harvest. Takeover of an expired lease must not interrupt a run whose `updated_at` heartbeat is still fresh.

## Related

- [ADR-0001](./0001-in-process-cdr-ingest-execution.md) — attended in-process; unattended Fargate (remaining clauses)
- [ADR-0007](./0007-suno-ingest-channels.md) — nightly feed is bulk; two precedence regimes; full walk is break-glass
- [Engineering standards](../dev/engineering-standards.md) R0.1 / R0.5
