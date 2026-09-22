# Background processes

Platform operators use this page to see which work runs outside a request, how often it runs, and who can start it. Hours refresh and cohort refresh on the reporting screens finish in the request. They are not listed here.

## Work queue

EventBridge runs the work queue on `rate(30 minutes)`, America/Chicago. It drains `scheduled_work_item`. It does not run harvest, the nightly planner precompute, the Suno split, or Sage publish, and those jobs do not drain this table.

A location time-zone save queues visit dates for that location. On **Background work**, an operator can recompute selected locations, or the whole practice including visits with no location. **Rebuild planner snapshot** is a separate action for the selected practice. It does not recompute visit dates. Open jobs stay on the log. A finished visit-date row shows how many visit rows were updated.

See [VCP Planner — data sources and attribution](./vcp-planner-data-and-attribution.md).

## Nightly planner precompute

EventBridge runs this job on `cron(0 2 * * ? *)`, America/Chicago. It walks every eligible practice and null-fills visit dates, hours, cohorts, and the metric snapshot. It is the backstop when nobody queued a snapshot or a visit-date job. It takes the same per-practice lock as the work queue, so the two do not write beside each other.

## CDR harvest

EventBridge runs harvest on `rate(30 minutes)`. It applies the Suno API harvest and the nightly file feed. **Import pending files now** on File pipeline is the operator way to drain files without waiting for the next wake.

See [Suno file feed — architecture](./suno-file-feed-architecture.md) and [CDR — operations](./clinical-data-repository-operations.md).

## Suno split

In production, EventBridge runs the split on `rate(15 minutes)`. It divides the inbound drop by practice. It does not apply clinical facts. Harvest does that.

See [SFTP file relay — operations](./sftp-relay-operations.md).

## Sage publish

In production, EventBridge runs Sage publish on `rate(15 minutes)`. It republishes allowlisted practices for Sage. A file it writes does not re-enter the splitter.
