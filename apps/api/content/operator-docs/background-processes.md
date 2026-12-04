# Background processes

Platform operators use this page to see which work runs outside a request, how often it runs, and who can start it. Hours refresh and cohort refresh on the reporting screens finish in the request. They are not listed here.

## Work queue

EventBridge runs the work queue on `rate(30 minutes)`, America/Chicago. It drains `scheduled_work_item`. It does not run harvest, the nightly planner precompute, the Suno split, or Sage publish, and those jobs do not drain this table.

A location time-zone save queues visit dates for that location. On **Background work**, an operator can recompute selected locations, or the whole practice including visits with no location. **Rebuild planner snapshot** is a separate action for the selected practice. It does not recompute visit dates. Open jobs stay on the log. A finished visit-date row shows how many visit rows were updated.

See [VCP Planner — data sources and attribution](./vcp-planner-data-and-attribution.md).

## Nightly planner precompute

EventBridge runs this job on `cron(0 2 * * ? *)`, America/Chicago. It walks every eligible practice and null-fills visit dates, hours, cohorts, and the metric snapshot. It is the backstop when nobody queued a snapshot or a visit-date job. It takes the same per-practice lock as the work queue, so the two do not write beside each other.

## CDR harvest

EventBridge runs harvest on `rate(30 minutes)`, `America/Chicago` (`cdr_harvest`). It applies the Suno API harvest and the nightly file feed (every ~30-minute wake for gated practices during weekday `06:00–21:00` Chicago; per-org interval overnight, weekends, and ungated). **Import pending files now** on File pipeline is the operator way to drain files without waiting for the next wake.

See [Suno file feed — architecture](./suno-file-feed-architecture.md) and [CDR — operations](./clinical-data-repository-operations.md).

## CDR visit-window refresh

EventBridge runs visit-window refresh on `rate(5 minutes)`, `America/Chicago` (`cdr_visit_window`), invoking the `cdr-harvest` task definition with `--visit-window`. It runs two independent lanes in parallel (`Promise.allSettled`): Lane A checks the Quiver database for opted-in practices with an open Tier 2 visit window (`±2 h` around a counting visit at any hour/weekend) or weekday `06:00–06:10` Chicago catch-up (open Tier 1/Tier 2 when no run has started since `06:00 CT`) and pulls incremental Suno updates (excluding `intake_submission`) under the shared harvest caps; Lane B pulls Suno patient intake submissions for practices with an active intake form assignment and an open visit window using a dedicated per-org lease (`cdr_intake_visit_day_lease`, 90 s TTL), bounded concurrency (max 2), and a 60-second tick budget so slow intake calls never delay Lane A. Operators can pause it from **Platform settings → Suno integration → Visit-window refresh** (which pauses both Lane A and Lane B; the 30-minute harvest keeps running); resetting all platform settings turns it back on.

See [CDR — operations](./clinical-data-repository-operations.md).

## Suno split

In production, EventBridge runs the split on `rate(15 minutes)` (`suno_split`). It divides the inbound drop by practice. It does not apply clinical facts. Harvest does that.

See [SFTP file relay — operations](./sftp-relay-operations.md).

## Sage publish

In production, EventBridge runs Sage publish on `rate(15 minutes)` (`sage_publish`). It republishes allowlisted practices for Sage. A file it writes does not re-enter the splitter.

## Platform status job heartbeats

Platform status (`/admin/status` and `get_platform_status`) tracks **8** scheduled background jobs in `PLATFORM_JOB_CATALOG`:

1. `document_reaper` — Document reaper (60 min)
2. `vcp_precompute` — VCP precompute (nightly, 1440 min)
3. `cdr_harvest` — CDR harvest (30 min)
4. `cdr_visit_window` — CDR visit-window refresh (5 min)
5. `work_queue` — Background work queue (30 min)
6. `suno_split` — Suno file feed split (15 min)
7. `sage_publish` — Sage nightly publish (15 min)
8. `marketing_grant_purge` — Marketing grant purge (1440 min)
