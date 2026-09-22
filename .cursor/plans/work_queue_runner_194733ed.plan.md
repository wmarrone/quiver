---
name: Work queue runner
overview: Add a general Aurora work queue drained by its own 30-minute Fargate task, separate from harvest and nightly precompute. Heavy kinds take a new per-org background lease with its own cap. The first jobs are planner precompute and visit-date recompute. A location time-zone change enqueues a location-scoped backfill, not an org-wide rewrite.
todos:
  - id: table
    content: Add scheduled_work_item (pending-only open slot, heartbeat, sanitized error), register entity and migration in data-source.ts, and upsert via INSERT ON DUPLICATE KEY UPDATE
    status: completed
  - id: lease
    content: Add lease class background (excluded from Suno caps), platform setting workQueue.maxConcurrentHeavy, and acquire it from the queue and from nightly precompute
    status: completed
  - id: runner
    content: Add the work-queue task with interrupt-unaware re-runnable handlers, heartbeat renew, interruption record then successor, and same-tick follow-on claim
    status: completed
  - id: first-kinds
    content: Add a locationIds filter to backfillVisitAnchorDates; register vcp.precompute and location-scoped vcp.recompute_visit_dates; enqueue only the changed location when its time zone value changes
    status: completed
  - id: api-ui
    content: Add org-admin status and enqueue routes, api-client, planner card, and LocationForm queued state from the save response only
    status: completed
  - id: schedule
    content: Add the 30-minute task, log group, failure alarm, defer metric, and dedicated scheduler group in test and prod
    status: completed
  - id: docs-tests
    content: Write ADR-0011, update the synced planner page and the performance page, and test upsert, timezone compare, lease defer, interruption, and ineligible outcome
    status: completed
isProject: false
---

# Background work queue

A standard path for admin changes whose side effect is too long to run in the API process. The request writes the change and upserts a work row. A **separate** EventBridge task (`rate(30 minutes)`, America/Chicago) claims due rows and runs a fixed handler. Harvest, nightly precompute, the Suno split, and Sage publish stay their own tasks. This queue does not call them and they do not drain it. Nightly precompute still walks every practice; it takes the same per-org lease so the 02:00 wake cannot write `rpt_*` beside it.

`precomputeAllOrgs` and `backfillVisitAnchorDates` have no interruption hook. Handlers are interrupt-unaware and re-runnable. On `SIGTERM` the runner does not drain them. ECS `stopTimeout` stays 30 seconds ([`ecs_scheduled_precompute`](infra/modules/ecs_scheduled_precompute/variables.tf)). The runner records the interruption, releases the lease, and exits.

```mermaid
sequenceDiagram
  participant UI
  participant API
  participant Aurora
  participant Runner as WorkQueueTask
  UI->>API: save location time zone
  API->>Aurora: persist location
  API->>Aurora: upsert pending visit-date row
  API-->>UI: 200 plus queued work
  Note over Runner: own task every 30 min
  Runner->>Aurora: claim pending rows
  Runner->>Aurora: acquire background lease
  alt lease busy
    Runner->>Aurora: leave pending and count a defer
  else acquired
    Runner->>Runner: handler renews heartbeat
    Runner->>Aurora: interrupted or succeeded or failed
  end
```

## Queue

New table `scheduled_work_item` (next migration after `1745645100098`). Register the entity and the migration in the explicit arrays in [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) (entities around line 219, migrations around line 298). An unregistered file does not run.

- Public `slug` via `generateSlug()`. Kind is an opaque slug in `@quiver/types`.
- `org_id`, `kind`, `payload_json` (no PHI; shape is per kind).
- `status`: `pending` | `running` | `succeeded` | `failed` | `interrupted`.
- `available_at`, `claimed_at`, `heartbeat_at`, `holder`, `attempt`, `finished_at`, `requested_by_user_id`, `outcome`.
- `last_error` is a sanitized, truncated code (max 200 characters). Never store `err.message` or a driver packet. Those can echo a row value (R7.2).
- `open_slot` is the kind only while `pending`. `running`, `succeeded`, `failed`, and `interrupted` store null. Unique key on `(org_id, open_slot)`. MySQL allows many nulls, so one `running` row and one `pending` row for the same kind can coexist. A second time-zone change during a run queues behind the run instead of merging into work that has already read the rows.

Enqueue is `INSERT … ON DUPLICATE KEY UPDATE` on that unique key, inside one statement. Read-then-insert races two API tasks into a duplicate-key error. The update coalesces through the kind’s function and does not touch a `running` row.

`enqueueScheduledWork` is the only way in. Feature code calls it after the save commits. There is no public endpoint that accepts an arbitrary kind. Enqueue does not run the handler and does not `ecs:RunTask`.

## Lease

New lease class `background` on `cdr_org_ingest_lease` (`varchar(16)` already fits). It is **not** added to `SCHEDULED_LEASE_CLASSES` in [`orgIngestLease.ts`](apps/api/src/services/cdr/orgIngestLease.ts), so ADR-0008’s Suno caps stay as they are. The org primary key is still one holder per org, so a `background` lease blocks `incremental`, `full`, and `attended`, and those classes block it. That covers an attended import or remap, which the Suno heavy cap deliberately ignores.

Cluster cap is a new platform setting `workQueue.maxConcurrentHeavy` (default 1), counted inside the existing acquire latch when the requested class is `background`. Do not read `suno.scheduledHarvestMaxConcurrentHeavy`.

Heavy handlers call `acquireOrgIngestLease` and renew with `renewOrgIngestLease` on the same ~30s timer that bumps `heartbeat_at`. The timer lives in the runner, not inside `precomputeAllOrgs`. Release in `finally`. A failed acquire (`already-running` or the new cap) leaves the work row `pending`, logs `[work-queue] status=deferred`, and does not increment `attempt`. Light kinds take no lease.

Nightly [`precomputeAllOrgs`](apps/api/src/services/vcp/precomputeVcpPlanner.ts) acquires the same `background` lease per org before it writes, renews on that timer, and releases in `finally`. A failed acquire skips that org for this night and continues. The 02:00 queue wake then cannot double-write that practice.

## Runner

[`apps/api/src/jobs/work-queue/run.ts`](apps/api/src/jobs/work-queue/run.ts), script `work-queue:run`, same process shape as [`apps/api/src/jobs/cdr-harvest/run.ts`](apps/api/src/jobs/cdr-harvest/run.ts): init DB, stop accepting on `SIGTERM`, claim with `FOR UPDATE SKIP LOCKED`.

Each kind declares a Zod payload, a coalesce function, a weight (`light` or `heavy`), and a handler. The HTTP body cannot name a command.

- A handler may enqueue a follow-on. After the claimed set finishes, the wake claims again so the follow-on runs in the same task when the lease is free.
- A thrown handler marks that row `failed` immediately, sets `outcome` to `handler_failed`, and releases the lease. No retry. It does not pause Suno auto-sync and does not fail sibling kinds.
- `SIGTERM`: do not wait for the handler. Write `status=interrupted`, `outcome=shutdown`, sanitized `last_error`, `finished_at`, and `attempt + 1` on the running row (R7.5). Then upsert a successor `pending` row carrying that attempt, unless attempt has reached 3, in which case the successor is `failed` with `outcome=attempt_limit`. The successor upsert uses the kind’s coalesce, so a pending row queued during the run keeps its location list. Release the lease and exit inside the 30s stop window. The handler may have committed partial writes; the successor re-runs the whole handler.
- Stale reclaim keys on `heartbeat_at`, not `claimed_at` (R7.4). A row still `running` whose heartbeat is older than 6 hours takes the same interruption path. A live handler renewing `heartbeat_at` is not reclaimed, however long it has been claimed. Three interruptions can therefore take up to about 18 hours only when each attempt dies and sits for the full gap. A thrown handler does not wait.
- Each handler run calls `appendAuditEvent` ([`AuditLogWriter`](apps/api/src/services/audit/AuditLogWriter.ts)), the same path harvest uses. Details are kind, org id, outcome, and counts. No PHI. Actor is `requested_by_user_id` when set, otherwise the system audit org.

## First kinds

Both are heavy. Visit-date scope lives in the payload, because one open row per org and kind has to merge two locations without widening to the whole practice.

`backfillVisitAnchorDates` gains `locationIds`. When it is set, `backfillForced` adds `location_id IN (?)` to the page query in [`backfillVisitAnchorDates.ts`](apps/api/src/services/vcp/backfillVisitAnchorDates.ts), and the null-fill `UPDATE` gains the same predicate. Visits with a null `location_id` are not part of a location-scoped run. An empty `locationIds` list updates nothing. Omitting `locationIds` keeps today’s org-wide behavior for the explicit button and the nightly null-fill.

Payload for `vcp.recompute_visit_dates`:

- `{ scope: 'org' }` rewrites active visits for the practice.
- `{ scope: 'locations', locationSlugs: string[] }` rewrites only those locations. Slugs are the public handle. The handler resolves them to ids inside the org and ignores slugs that are not in that org.

Coalesce on the pending unique key: if either payload is `scope: 'org'`, the merged row is org scope. Otherwise union the slug lists. A location-scoped row must never be widened to the org because a second location was saved. The successor upsert on interrupt uses this same function.

- `vcp.recompute_visit_dates` calls `backfillVisitAnchorDates` with `force: true` and the resolved ids (or no `locationIds` when scope is org), then enqueues `vcp.precompute`. If scope is `locations` and no slug resolves, finish `succeeded` with `outcome=skipped_no_locations` and do not fall through to an org-wide update or enqueue precompute.
- `vcp.precompute` calls `precomputeAllOrgs` for that org with `recomputeVisitDates: false`. That follow-on still calls `backfillVisitAnchorDates`, but only the null-fill `UPDATE` for the org, which does not rewrite dates that are already set. Record that as intended. If [`listPrecomputeEligibleOrgs`](apps/api/src/services/vcp/precomputeVcpPlanner.ts) returns nothing (not an active practice), finish `succeeded` with `outcome=skipped_ineligible`, not a bare success.

Nightly precompute still walks every eligible practice and is the backstop when nobody enqueued. Its null-fill stays org-wide and still does not take `force`.

Location time zone is the first automatic side effect. In [`locationController`](apps/api/src/controllers/locationController.ts) `update`, capture the previous `timeZone` before `applyPatchFields`. That helper pushes `'timeZone'` whenever the key is present, including a no-op save. When the stored value changes, enqueue `{ scope: 'locations', locationSlugs: [saved.slug] }` for the owner practice after the transaction commits. Create and bulk import of a new location do not enqueue. The confirmed **Recompute visit dates** button enqueues `{ scope: 'org' }`.

Hours and cohort refresh buttons stay in-process. They still do not rewrite the snapshot.

## API and UI

`PATCH /api/locations/:slug` allows `org-admin.locations.manage` or `operational.facilities.manage` ([`locations.ts`](apps/api/src/routes/locations.ts)). The rpt router allows only the first. Status and explicit enqueue stay on the rpt guard. A facilities-only user never calls `GET /api/rpt/background-work`. [`LocationForm.tsx`](apps/web/src/components/locations/LocationForm.tsx) renders the queued line from the save response alone.

- `GET /api/rpt/background-work` — open `pending` or `running` row, else the latest terminal row, per kind. Returns slug, kind, status, outcome, attempt, timestamps. It does not return `last_error`.
- `POST /api/rpt/background-work/vcp-precompute` and `POST /api/rpt/background-work/vcp-recompute-visit-dates` — enqueue that kind, 202 `{ slug, kind, status }`.
- Location update response adds `backgroundWork` when a time-zone change queued a row.
- Audit each enqueue: actor, org id, kind. No PHI in `details`.
- Client methods on [`packages/api-client`](packages/api-client/src/rpt.ts) and the location update type.

UI copy says the work runs on the next background pass. It does not promise 30 minutes. A deferred heavy kind stays `pending`, and the card shows that status.

- Planner card on cohort-cache and reporting hours ([`cohort-cache.tsx`](apps/web/src/routes/admin/orgs/[slug]/cohort-cache.tsx), [`ReportingHoursAdmin.tsx`](apps/web/src/components/reporting/ReportingHoursAdmin.tsx)): **Rebuild planner snapshot** and a confirmed **Recompute visit dates**. Loading, idle, and error. Do not toast success as if the snapshot is already fresh. Do not invalidate planner queries on the 202.

## Schedule

New log group `/aws/ecs/${prefix}/work-queue` in [`infra/modules/observability/main.tf`](infra/modules/observability/main.tf), plus a failure metric filter and an alarm on the on-call topic, matching `sage_publish_failed` and the `cdr_harvest_*` filters. A defer filter on `[work-queue] status=deferred`, modeled on `cdr_harvest_skip_heavy_cap`. A `failed` row on one admin card is not the only signal.

Wire `module "work_queue"` from [`infra/modules/ecs_scheduled_precompute`](infra/modules/ecs_scheduled_precompute) in test and prod, same image and DB secrets as [`vcp_precompute.tf`](infra/envs/prod/vcp_precompute.tf). `dev` has no job composition; do not add one.

- Command `node dist/jobs/work-queue/run.js`.
- `rate(30 minutes)`, America/Chicago, enabled.
- Dedicated scheduler group (handlers read PHI-derived rows).
- 1024 CPU / 2048 MB, API task role (database only). Leave `stop_timeout` at 30.
- Prod `depends_on` the image-digest pin, matching harvest.

No `ecs:RunTask` on the API role.

## Docs and tests

- ADR-0011 (next free number). This queue is the standard for long admin side effects: Aurora table, one 30-minute Fargate drain, SQS still declined per ADR-0001. The `background` lease shares the per-org mutex and does not count toward ADR-0008’s Suno caps; the cap is `workQueue.maxConcurrentHeavy`. Revisit when volume, a dead-letter queue, or independent scaling shows up. A new kind does not get its own schedule. Add a charter register row that points at the ADR.
- Operator-facing behavior (the two buttons, the queued line after a time-zone save, “next background pass”, and that a time-zone save recomputes that location only) goes in [`docs/vcp-planner-data-and-attribution.md`](docs/vcp-planner-data-and-attribution.md), which is the synced planner page in [`manifest.ts`](apps/api/src/operatorDocs/manifest.ts). Then `pnpm updocs`. Mechanism stays in [`docs/vcp-planner-performance.md`](docs/vcp-planner-performance.md). That file is not in the manifest; editing it alone does not update `/admin/docs`.

Tests that fail if the registry, upsert, timezone compare, lease, interruption, or outcome were missing:

- A second pending upsert coalesces; a pending insert is allowed while the same kind is `running`. Two location-scoped payloads union slugs. An org-scoped payload wins over a location list. An interrupt successor does not drop slugs already pending.
- Location update enqueues `{ scope: 'locations', locationSlugs: [that slug] }` only when the previous `timeZone` differs, and the request does not call the backfill. An unchanged zone does not enqueue.
- `backfillForced` with `locationIds` does not update visits for other locations, and an empty resolved slug list does not run the org-wide update.
- Heavy acquire failure leaves `pending`, logs `status=deferred`, and does not bump `attempt`. An `attended` lease on that org is enough.
- Visit-date handler enqueues `vcp.precompute`. An ineligible org finishes `skipped_ineligible`. A location-scoped run that resolves no slugs finishes `skipped_no_locations`.
- A thrown handler is `failed` on that attempt. `SIGTERM` writes `interrupted` and a successor `pending`. The third interruption writes `failed` / `attempt_limit`.
- Explicit routes 403 without `org-admin.locations.manage`.
