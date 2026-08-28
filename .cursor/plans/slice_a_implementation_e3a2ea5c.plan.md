---
name: Slice A implementation
overview: Implement VCP Slice A by anchoring plans to a start calendar month, adding sparse per-scenario monthly drivers and committed outputs, running Archimedes forward-only with per-month inputs, and freezing an immutable revision on activate — with amendment as draft-then-publish.
todos:
  - id: types-timeframe
    content: Types + required start month, derived endDate, named calendar months on project(), create UI month picker, view-window monthsOverride
    status: completed
  - id: adr-engine
    content: ADR-0007 + simulateArchimedes per-month driver merge, DB carry-forward, demand-led pin when a schedule exists
    status: completed
  - id: drivers-modal
    content: Sparse monthly drivers on ArchimedesScenarioInput; Calculator lever modal; ramp wizard; Baseline has no schedule
    status: completed
  - id: history-stitch
    content: Completed-month additive actuals assembler; forward-only sim seeded by last completed DB; calculator plans skip stitch
    status: completed
  - id: outputs-freeze
    content: Committed private/TPA outputs; freeze tables; activate writes revision 1; post-active locks; mutate-after-activate test
    status: completed
  - id: revisions-closure
    content: Draft/publish/discard revisions; completed months immutable; structure only in revision; scenario endMonth rollup split
    status: completed
  - id: docs-audit-denials
    content: Attribution doc + pnpm updocs; R0.5 register; audit activate/publish/close; guard denials; no patient fields on freeze
    status: completed
isProject: false
---

# Slice A implementation: calendar plans, monthly goals, freeze

This is the **implementation** design for Slice A of [`.cursor/plans/vcp_plan_timeframes_ef57de28.plan.md`](.cursor/plans/vcp_plan_timeframes_ef57de28.plan.md). Product decisions there stay locked. This plan names types, tables, engine seams, routes, UI, tests, and docs.

Honor [AGENTS.md](AGENTS.md): types → route + guard → api-client → UI → docs/`pnpm updocs` → audit → denial test. Identity, session, and audit come from [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §6.1 / §8 — not operations. Code quality: [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) (**R0**, **R3**, **R10**). Write [docs/adr/0007-vcp-monthly-drivers-and-freeze.md](docs/adr/0007-vcp-monthly-drivers-and-freeze.md) before changing [`simulate.ts`](apps/api/src/services/archimedes/simulate.ts).

No new feature flag. No new guard. Plan CRUD stays `requireAnyFeature(['vcp.calculator','vcp.planner'])`; from-breakout and refresh stay `requireFeature('vcp.planner')`. Unit-scoped callers still cannot persist.

Attended handoff: leave the change in the working tree. Do not branch, commit, or open a PR unless asked.

## What exists today

- [`VcpPlan`](apps/api/src/entities/VcpPlan.ts) already has nullable `start_date` / `end_date` and `projection_months`. From-breakout **writes both dates null** ([`vcpPlanService.ts`](apps/api/src/services/vcp/vcpPlanService.ts) ~1108). Empty create leaves them null. UI never collects a start month.
- [`ArchimedesScenarioInput`](packages/types/src/archimedes/types.ts) is a single `vals` vector. `model.base` is the Site Baseline. `project()` simulates both for relative months `1…N`.
- `POST /plans/:slug/project?months=` is already a display-length override. Activate is `POST /plans/:slug/status` `{ status: 'active' }` and **only flips status** — no snapshot.
- Throughput: from-actuals pins `'demand'` at the **unit** level; empty calculator plans default `'hours'`. Monthly authoring must pin `'demand'` so `resolveThroughputInputs` does not rescale authored opportunity.
- **Per-scenario throughput is typed but unusable on plans today.** `ArchimedesScenarioInput.throughputSource` exists, [`runSimulate.ts`](apps/api/src/services/archimedes/runSimulate.ts) honors it (`s.throughputSource ?? throughputSource`), but `scenarioSchema` in [`vcpPlanController.ts`](apps/api/src/controllers/vcpPlanController.ts) omits it so it cannot be persisted, and `project()` uses **one unit-level source for both `baselineSim` and `sim`**. Slice A has to fix both (see Engine seam).
- Month numbering is inconsistent in existing code: [`eachMonthInWindow`](apps/api/src/services/vcp/vcpTrailingWindow.ts) returns **0-based** UTC months while SQL `MONTH()` returns **1–12**. Pick 1–12 for every stored and public shape and convert only at the query boundary.
- Money is stored in **integer cents** across the repo (`OperationalMoneyToCents`, `revenueCents`) but exposed as **whole USD** by VCP metrics (`revenueActual`) and by `project()`; the engine emits whole-dollar floats.

## Architecture

```mermaid
flowchart TD
  create[Create with start month]
  working[Working unit.model JSON]
  project[project assembler]
  hist[Completed months: additive actuals]
  fwd[Forward months: simulateArchimedes]
  freeze[Activate: revision 1 freeze rows]
  draftRev[Draft revision unlocks working model]
  publish[Publish: freeze from current month forward]

  create --> working
  working --> project
  project --> hist
  project --> fwd
  hist --> freeze
  fwd --> freeze
  freeze --> draftRev
  draftRev --> working
  draftRev --> publish
```

**Assembler vs engine (locked).** Do not make `ArchimedesInputs` month-aware. Keep `model.base` as one forward-looking vector. [`simulateArchimedes`](apps/api/src/services/archimedes/simulate.ts) stays the month physics (DB / decline / repurchase carry-forward). [`vcpPlanService.project`](apps/api/src/services/vcp/vcpPlanService.ts) becomes the calendar assembler: stitch history + forward, name months, apply closure to Plan Details rollups, slice `?months=` as a view window.

**Calculator vs planner history (locked).** Bound planner units: completed months are record, not simulation; engine runs from the current month seeded by measured active database at last completed month. Unbound / calculator plans: no actuals to stitch — simulate the full named horizon; UI still marks completed months and states Slice B cannot track them (A8).

## Locked design

### Calendar

- Start month is required at create for empty, from-breakout, and Calculator “save as plan”. Store as UTC first-of-month ISO date (`YYYY-MM-01`) on existing `start_date`.
- `endDate` is the **last day** of the month `projectionMonths − 1` after start (both columns are `date`), derived with the existing [`utcMonthPeriodDates`](apps/api/src/services/vcp/vcpTrailingWindow.ts) rather than new date math. Remove independent `endDate` from create/patch Zod. Changing `startDate` or `projectionMonths` in draft / in_review / approved re-derives `endDate`. After `active`, both are frozen except via revision.
- Legacy null-dated rows: refuse activate until a start month is patched. No feature flag, and **no created-at backfill** — inventing a start month for an existing row is a lenient path A1 deliberately rejected, and it would be a new product decision rather than an implementation detail.
- **Editing start or horizon while still in draft** can move months in two ways, and both need an answer or authored work disappears. Shortening the horizon or moving the start can leave authored months **outside** the window: keep those keys (never destroy authored numbers on a date edit), ignore them when projecting and freezing, and surface the count in the modal so the loss of effect is visible rather than silent (**R0.4**). Moving the start backward can flip a future month to **completed**: its drivers stop being simulated, and its committed outputs re-default to that month's actuals **only if the author never edited them** — an authored number always survives.
- `?months=` never moves start and never creates committed months outside stored `projectionMonths`, so on an anchored plan it **clamps** to `projectionMonths` — it can only shorten the view.
- **This narrows an existing contract.** `vcpPlanService.createList.test.ts:328` ("projects with an explicit months override independent of plan.projectionMonths") asserts today that `?months=60` on a 36-month plan returns 60 months. That test encodes the pre-calendar rule; update it deliberately to assert clamping, and say so in the ADR. Do not quietly delete it.

### Sparse schedule on the scenario (not base)

Extend [`ArchimedesScenarioInput`](packages/types/src/archimedes/types.ts):

**One canonical month shape.** Define `VcpPlanMonth = { year: number; month: number }` with `month` **1–12** in `@quiver/types`, and use it for every typed shape: `endMonth`, `startMonth`, freeze addressing, and the calendar fields on projection points (the freeze table's `year` / `month` columns are this pair). A JSON object needs string keys, so the sparse map is keyed by that type's `YYYY-MM` **serialization** and nothing else — one `monthKey(m)` / `parseMonthKey(k)` pair, no second convention.

- `monthly?: Record<'YYYY-MM', { drivers?: Partial<...>; outputs?: Partial<VcpCommittedOutputs> }>` — only authored months. A month set equal to the inherited goal-state is still stored (intentional edit).
- Authorable driver keys: existing goal-state levers **except** starting conditions `activeDatabase` and `existingSeenRate`. Never monthly.
- `endMonth?: VcpPlanMonth | null` — planned retirement (inclusive last operating month).
- `startMonth?: VcpPlanMonth | null` — reserved for openings; persist, **no UI** this slice.
- Site Baseline (`model.base`, no `activeScenarioId`) never carries `monthly`. Authoring months requires a named scenario.

**Authoring grain is location and Unattributed binds only (A2).** `createUnit` / `patchUnit` already accept `operatingUnitId`, so "on a named scenario" alone would let an operating-unit or org-bound unit carry `monthly` — a parent-level monthly goal by the back door, which A2 lists as a non-goal. Refuse `monthly` (and committed outputs) in the schema and the service on any bind that is not a location or Unattributed, and do not open the modal for those units; they inherit the flat goal-state. Summing member locations for **history and freeze** is still correct and stays — reading an OU's actuals is not the same as giving it a schedule. OU binds are pre-existing debt from before this grain rule; Slice A neither expands them nor removes them.

Add a shared merge helper beside [`effectiveUnitInputs`](packages/types/src/api/vcpPlan.ts) — `effectiveUnitInputsForMonth(model, year, month)` — so the API assembler and the UI modal cannot disagree about what a month resolves to.

**The demand pin is scenario-scoped, never unit-scoped.** A scenario carrying any `monthly` resolves as `'demand'`. Do not raise the pin to `model.throughputSource`: `project()` feeds that one value to `baselineSim` as well, so a unit-level pin would silently change the Site Baseline line and with it every Plan vs Baseline lift number.

### Committed outputs

Per scenario-month, private and TPA separate when TPA is on:

- revenue, HAID units, new buyers (each × private/TPA)
- hours available — **a single number, deliberately.** A3 says the committed measures are entered separately for private and TPA; capacity is not a channel, so splitting staffing would invent a distinction the schedule does not have. Recording this as a product clarification so it is not "fixed" back into a channel split later.
- Utilization stays derived, never stored as a target

**Money unit (locked, one rule).** Every **public** money field — committed targets, projection series, rollup totals, and the freeze GET — is **whole USD**, matching today's `ArchimedesSimResult` / `VcpPlanMoneyTotal` and the "whole USD per VCP metric" convention that `revenueActual` already follows. **Persistence** is integer cents, matching `OperationalMoneyToCents` / `revenueCents`. The engine's whole-dollar floats are not a storage format: round once on the way in.

Convert in exactly one place per direction, next to the freeze writer and reader, and never mid-pipeline. Sum in the stored unit and convert the total — not the other way round — so a rollup cannot drift from its own rows.

Defaults: forward months ← engine series after drivers; completed months on bound units ← that month’s additive actuals. Unset defaults recompute on every `project()` until the author edits (sparse store then wins). At activate, freeze the resolved numbers.

Show engine vs committed when they diverge.

**Window totals (decide once, here).** `VcpPlanMoneyTotal` currently reads `sim.cumRev`, which no longer covers the plan window once the engine starts at the current month. The assembler owns the total instead, and **it sums committed values across the whole window** — completed months and forward months alike. Committed defaults to the engine until an author edits it, so this is identical to summing the engine series on an untouched plan, and correct on an edited one. Summing the engine forward would make the holiday-month case (June opportunity lowered *and* June revenue committed below the engine) vanish from plan and group totals while sitting in the month payload — the plan would quietly report a number nobody committed to.

Baseline totals are the counterpart: **actuals** over completed months plus the forward `baselineSim`. Site Baseline carries no committed outputs, so there is nothing else it could sum. Unedited, completed months are equal on both lines, so lift comes only from forward months — the intended reading, not a rounding artifact.

Engine vs committed stays a **per-month display** wherever they diverge. It is never a second total.

`monthlyNow` means the **current** calendar month, not the plan's first month.

**The stitched result is not a sim object.** Once history and forward are joined, `series[].month`, `cumRev`, `monthlyNow`, `finalMonthly`, and `finalDB` no longer describe "month 1…N of one `simulateArchimedes` call." The assembler must **rebuild** those rollup fields over the calendar window rather than passing the forward-only `ArchimedesSimResult` through and hoping the labels still mean something.

### Freeze and revisions

New tables (public handles = plan slug + revision number + unit slug + `year` + `month`; never row ids):

- `vcp_plan_revision`: `plan_id`, `revision_number`, `status` (`draft` | `published` | `discarded`), timestamps. Unique `(plan_id, revision_number)`. **MySQL has no partial unique index**, so "one draft at a time" is enforced in the service inside the same transaction that allocates the next number. Reuse the existing `lockPlanRow(em, plan.id)` helper that `createUnit` and `patchUnit` already use; do not invent a second locking mechanism.
- `vcp_plan_frozen_month`: unique `(plan_id, revision_number, unit_id, year, month)` — the `year` / `month` columns are `VcpPlanMonth` — with JSON payload `{ drivers, engine, outputs }` plus horizon copy. Soft-delete aligned with the plan. JSON payload is the R0 choice — addressing is typed; the scorecard shape can grow for Slice B without another migration.
- **Denormalize unit identity onto the frozen row** (`unit_slug`, `label`, `scope_key`, `location_id`). `softDeleteUnit` sets `unit.scopeKey = null` and `getDetail` filters deactivated units, so a freeze that resolves its site by joining live units goes unreadable the moment a location departs — exactly the case A5 says must survive (**R0.4**). Freeze reads must never join on active units.

`vcp_plan.published_revision_number` (nullable until first activate).

**Activate freezes the assembler's resolved series — not `model.base`, and not a fresh engine run.** This is the single highest-risk misreading of this plan: Slice B joins actuals to these rows, so whatever activate writes *is* the scorecard. For `approved → active`: require a start month, then for every operating month inside the stored `projectionMonths` window of every unit, write the resolved month — completed months carry that month's actuals, forward months carry the drivers, engine series, and committed outputs the author actually saw, **including edits that disagree with the engine**. A unit still on Site Baseline resolves the same way: measured history for completed months, flat `model.base` only from the current month forward. "Baseline freezes flat" is true forward of today and wrong behind it.

Freeze the **stored** horizon window. A `?months=` view override must never change which months get committed.

Audit `VCP_PLAN_STATUS_CHANGED` with `revisionNumber: 1`.

After `active` with no draft, frozen rows are never updated in place and **every** working-state writer is refused. Enumerate them from [`routes/vcp.ts`](apps/api/src/routes/vcp.ts) rather than guessing — it is easy to lock `patchUnit` and leave a group route open:

- `PATCH /plans/:slug` — refuse `startDate`, `projectionMonths`, and `defaultModel`; `name` and `notes` stay editable, since neither is part of the committed series
- `POST /plans/:slug/groups`, `PATCH /plans/:slug/groups/:groupSlug`, `DELETE /plans/:slug/groups/:groupSlug`
- `POST /plans/:slug/units`, `PATCH /plans/:slug/units/:unitSlug`, `DELETE /plans/:slug/units/:unitSlug`

`DELETE /plans/:slug` (soft delete) and `POST /plans/:slug/status` (`→ closed`) stay available. The Calculator's "save to unit" path goes through `patchUnit`, so it is covered by the same lock — but the Calculator must also **refuse the save in the UI** on an active plan with no draft, rather than firing a request that 409s.

**`refresh-from-actuals` is refused from `active` onward, draft or no draft.** It is not part of amendment: it re-hydrates `model.base` from today's trailing T3/T12 window, which would move the Baseline line underneath an already-frozen plan. A revision re-cuts levers, months, and structure deliberately; refresh would do it as a side effect. Refused for the rest of the plan's life.

Start draft revision: unlocks the working model **and structure** (copy from the published freeze if working has drifted), so a unit can be added, rebound, or removed on the draft the same way a lever can. Published freeze keeps scoring throughout. Discard restores the working model from the published freeze; scorecard untouched; **not** audited.

Publish: completed months copy the prior published freeze — reject any draft that altered them; current month forward writes new freeze rows from the working model, including its structural changes; swap `published_revision_number`; audit `VCP_PLAN_REVISION_PUBLISHED` (plan slug, revision number, org, timestamp). **No PHI in `details`.** Publish is the moment the new freeze is written, not the only moment structure may change. Close stays `active → closed` and is audited; no new revision.

Action names go in a new `apps/api/src/audit/vcpAuditActions.ts`, following [`workflowAuditActions.ts`](apps/api/src/audit/workflowAuditActions.ts) and `cdrAuditActions.ts`. The inline `'VCP_PLAN_STATUS_CHANGED'` literal in the controller is the outlier; move it as part of this work.

No uniqueness on location + timeframe (A7).

### Which months are editable, by status

Two product rules meet here and will be conflated if left implicit:

- **`draft` / `in_review` / `approved`** — completed-month **committed outputs** are editable (they default to that month's actuals and the author may deliberately commit a goal they know was missed). Completed-month **drivers** are not: nothing is simulated for a month whose outcome is known.
- **`active` (including inside a draft revision)** — completed months are **immutable**, outputs included. A revision takes effect from the current month forward. Otherwise a plan could be made to hit its targets retroactively.

### Which series each screen reads

Today `VcpPlanDetailView` always calls `project()`. Left alone, an open draft would silently become the scorecard — the exact inversion A4 forbids. Name the source per surface:

- **`active` / `closed`** — header, chart, rollups, and any progress read the **published revision** (`GET /plans/:slug/revisions/:n`), never live `project()`.
- **Pre-`active`** — `project()`, as today.
- **Draft revision open** — the draft editor and Calculator read `project()` (that is the working model being re-cut); the scorecard surfaces keep reading the published revision until publish.

**Both read paths return the same rollup shape, from the same assembler.** `GET /plans/:slug/revisions/:n` responds with `VcpPlanProjectResponse` (or a named subset of it), so `VcpPlanDetailView` renders header, chart, group subtotals, and baseline identically whichever source it is reading. Closure and rollup logic lives in **one** assembler that both callers use — given a set of unit-months from either live models or frozen rows, it produces the same totals.

The reason this matters: freeze deliberately writes **no rows** after a scenario's `endMonth`. Absence means *exclude* (A5) — never "pad this month from the engine." If the dashboard had to re-roll frozen rows client-side, the A5 exclusion and the A6 pooling rules would exist in two places and drift apart, and the client copy is the one nobody tests.

### Closure (A5)

Scenario `endMonth` is the last month the site operates in that scenario. Calculator (single-site workspace) still runs `baselineSim` past close. Plan Details `project()` zeros both `sim` and `baselineSim` after `endMonth` for plan totals, group subtotals, and plan baseline. Those months write no freeze rows and commit nothing.

Departed / soft-deleted locations: keep freeze rows; UI marks untrackable (no drop — **R0.4**).

Calculator comparison copy: Archimedes projects revenue, not margin; forgone revenue overstates the cost of closing.

### Rollups (A6)

[`accumulateGroupSubtotals`](apps/api/src/services/vcp/vcpPlanService.ts) sums money only today. Committed monthly outputs roll up the same way — money, units, and buyers **sum** across child location and Unattributed months; any rate or average shown beside them is **pooled** (sum numerators ÷ sum denominators), never an average of per-site rates. No parent-level monthly editor: parents have no schedule of their own.

### Completed-month actuals (do not use T3/T12 snapshot)

Add a small assembler, e.g. `completedMonthOutputs.ts`, that takes a custom UTC window (plan start → last completed month) and runs **one grouped query per additive measure**, reusing existing location-month grain:

- Revenue private/TPA: extend [`queryRevenueByLocationMonthly`](apps/api/src/services/vcp/vcpPlannerRevenueActuals.ts) with the same `managedCareInvoiceCondition` already used for units
- HAID units: extend [`queryUnitActualsByLocation`](apps/api/src/services/vcp/vcpPlannerUnitActuals.ts) with `YEAR`/`MONTH`
- New buyers: monthly closers by channel (same attribution as close-rate / new-patient channel — not a window-classified rate)
- Hours: existing location-month hours ([`vcpPlannerHoursAvailableActuals.ts`](apps/api/src/services/vcp/vcpPlannerHoursAvailableActuals.ts) / `RptLocationMonthlyHours`)
- Active database seed: last point of [`queryActiveDatabaseMonthlySeries`](apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals.ts) as of last completed month — not plan-start DB and not T12 average

Do **not** re-hydrate a full lever vector per historical month.

**A unit is not always one location.** Units bind to a location, an operating unit, the Unattributed bucket, or an org. From-breakout only creates location and Unattributed units, but `createUnit` / `patchUnit` accept `operatingUnitId`, so the assembler must resolve each unit to a **set** of location ids and sum member locations — reusing the scope resolution the breakout path already performs (`breakoutNodeIdForUnit` and `resolveBinding` in [`vcpPlanService.ts`](apps/api/src/services/vcp/vcpPlanService.ts)), not a fresh location lookup. Unit and tag rollups exclude Unattributed; that existing attribution rule is unchanged and monthly rows do not get to break it.

**Unattributed units resolve on the bind, not on a location id, and they have no hours history.** An Unattributed unit has `locationId = null` and `scopeKey = org:{id}:unattributed`; the revenue and unit queries reach it through the sentinel `attributedLocationSql(...)` → `UNATTRIBUTED_LOCATION_ID = 0`. Provider hours do not: `RptLocationMonthlyHours.locationId` is a non-null FK to `location`, so **no sentinel row can exist** and hours are structurally absent for that bucket. Dispatch on the unit's bind rather than passing `locationId ?? 0` into every query, and leave Unattributed's committed hours **uncommitted (null), not 0** — a zero would read as a real staffing commitment and score as a permanent miss the moment Slice B lands (**R0.4**). Disclose it in the modal rather than rendering a silent blank.

**Cost, and why this stays bounded (R0).** These are grouped queries over one bounded plan window, run **once per `project()` call**, not per unit-month. And they only run while the plan is pre-activate: once activated, completed months are read from frozen rows, so an active plan's history costs no actuals query at all. That is the property that keeps a backdated 60-month multi-site plan from reintroducing the latency the T3/T12 precompute exists to avoid.

## Engine seam (ADR-0007)

Keep `simulateArchimedes(inputs, months)` for the flat case (existing tests stay valid). Add an optional per-month merge used only when a schedule exists:

- Each iteration recomputes month-local constants (`minutesAvail`, close, blends, opportunity) from `base ⊕ scenario.vals ⊕ that month’s drivers`
- **Never** reassign `DB` from a monthly override
- Capacity clipping still applies on top of authored drivers
- `resolveThroughputInputs` is not called once for the whole horizon in hours mode when a monthly schedule exists — demand-led skip

**Split the throughput source in `project()` first.** Today, in [`vcpPlanService.ts`](apps/api/src/services/vcp/vcpPlanService.ts) lines 729–733:

```ts
const throughput = u.model.throughputSource ?? 'hours'
const baselineResolved = resolveThroughputInputs({ ...u.model.base }, months, throughput)
const activeResolved = resolveThroughputInputs(activeInputs, months, throughput)
```

The active line must resolve with `scenario.throughputSource ?? u.model.throughputSource ?? 'hours'` (the pattern `runSimulate.ts` already uses) while the baseline keeps the unit/base source. Without this, a scheduled scenario cannot be demand-led without dragging `baselineSim` with it. Add `throughputSource` to `scenarioSchema` in the same change or the pin cannot round-trip.

Callers: `project()` (and Calculator when the workspace is a plan unit with a start month).

**Sensitivity/tornado stays on the flat goal-state this slice**, so `topLevers` on a scheduled scenario answers "which lever moves the goal-state most," not "which lever moves this seasonal shape most." That is a defensible simplification, not an oversight — but it is an accepted tradeoff, so record it in the ADR and the **R0.5** register with a revisit trigger (an author acting on a lever ranking that disagrees with their own schedule).

## API (same router, same guards)

[`routes/vcp.ts`](apps/api/src/routes/vcp.ts) / [`vcpPlanController.ts`](apps/api/src/controllers/vcpPlanController.ts):

- Require `startDate` on `CreateVcpPlanRequest` and `CreateVcpPlanFromBreakoutRequest`; drop free `endDate`
- `scenarioSchema` is `.strict()` and omits `throughputSource` — extend it for `monthly`, `endMonth`, `startMonth`, **and** `throughputSource`
- New routes, same `plansGuard` + `assertUnrestrictedNonclinical`:
  - `POST /plans/:slug/revisions` — start draft
  - `DELETE /plans/:slug/revisions/draft` — discard
  - `POST /plans/:slug/revisions/publish` — publish
  - `GET /plans/:slug/revisions` and `GET /plans/:slug/revisions/:n` — list / frozen series, the latter returning `VcpPlanProjectResponse` (or a named subset) so the dashboard renders it unchanged. `:n` is a per-plan **version ordinal** under an opaque plan slug, not a row id, so it does not violate the opaque-handle rule
- `project` response: calendar fields on each point (`year`, `monthOfYear`, `completed`), optional `committed` + `engine` when they diverge, `publishedRevisionNumber`, view-window `projectionMonths` as today
- Do not invent `requireFeatureOrOperator`. Do not use `requireOrgType`.

[`packages/api-client/src/vcp.ts`](packages/api-client/src/vcp.ts) + [`useVcpPlans.ts`](apps/web/src/hooks/useVcpPlans.ts): methods the UI actually imports. New series reads use the existing React Query reset path on org switch / logout.

**Cache trap:** `vcpPlanProjectQueryKey` embeds `plan.updatedAt`, so the projection only refetches when the plan row's timestamp moves. A revision mutation that writes revision rows and unit models without touching `vcp_plan` would leave Plan Details showing the pre-amendment projection. Every revision write (start draft, discard, publish) must bump `plan.updatedAt` — or the mutation must invalidate the projection key explicitly. Pick one and apply it to all three.

## UI

**[`VcpPlanDetailView.tsx`](apps/web/src/components/vcp/VcpPlanDetailView.tsx) carries the whole lifecycle** and is the screen the done bar names. Status buttons, the refresh dialog, and the projection card already live there, so this is where activate confirm, the post-activate lock copy, the Amend / Publish / Discard controls, the draft banner, and hiding refresh from `active` onward all belong. Do not let the lifecycle land only in the list view and the dashboard.

- **Create:** [`VcpPlansListView.tsx`](apps/web/src/components/vcp/VcpPlansListView.tsx) and Calculator save dialog — month picker (backdating allowed). Show derived end. Loading / empty / error on create.
- **Named months:** [`VcpPlanProjectionDashboard.tsx`](apps/web/src/components/vcp/VcpPlanProjectionDashboard.tsx) / [`ArchimedesProjectionChart.tsx`](apps/web/src/components/vcp/ArchimedesProjectionChart.tsx) — `Mar 2027` not `M1`; mark completed months; horizon toggle remains a view window.
- **Monthly modal:** not an inline 60-month grid. Open from the Calculator lever (`ArchimedesLeverRow.action` / compare matrix) when the unit is on a named scenario **and its bind can carry a schedule** (see the grain rule below). Grid of named months for that one lever. Completed months follow the status table — drivers always read-only, outputs editable **only before `active`** and read-only from `active` onward, revision or not. Wave 3 builds this modal first, so take the gating from that table rather than the weaker "outputs are editable" shorthand. Optional linear ramp wizard materializes real numbers, then each month is a normal edit. Site Baseline: no schedule control.
- **Outputs:** same modal or a sibling “committed targets” tab — private/TPA fields, engine vs committed.
- **Activate:** confirm copy that freeze is the scorecard; after active, show the published revision number and lock editing until “Amend”. Scorecard surfaces switch to the published revision read.
- **Amend:** draft banner stating the published revision is still what scores; Publish / Discard. Completed months are read-only in a revision — disable them with a reason rather than accepting the edit and rejecting it server-side.
- **Calculator on an active plan:** refuse "save to unit" with no open draft, and say why. The server refuses it too; the UI should not offer it.
- **Closure:** end-month control on the scenario dock. Plan Details rollups drop post-close months; Calculator keeps baseline with a short limitation note.
- **Virtual plans:** disclose that there is no clinic bind for later tracking.
- **Departed site:** badge on frozen months, not a delete.

## Persistence / registration

- Entities: [`VcpPlanRevision.ts`](apps/api/src/entities/VcpPlanRevision.ts), [`VcpPlanFrozenMonth.ts`](apps/api/src/entities/VcpPlanFrozenMonth.ts)
- Migration after `1745645100077` (next free timestamp)
- Register in [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) and [`apps/api/src/entities/index.ts`](apps/api/src/entities/index.ts)
- Working schedules stay in `vcp_plan_unit.model` JSON — no dense month table for drafts (**R0**)

## Docs

- **ADR-0007** (template: [`docs/adr/0000-template.md`](docs/adr/0000-template.md)): per-month drivers, demand-led rule, history-not-simulation, activate-as-freeze, revision publish, JSON freeze payload, `model.base` stays flat. Register the tradeoff in engineering-standards **R0.5**.
- Update [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) (operator-docs manifest — run **`pnpm updocs`**). No links to `AGENTS.md` or `planning/*`.
- Touch [docs/vcp-planner-performance.md](docs/vcp-planner-performance.md) only to state that completed-month reconstruction uses additive location-month queries, not `rpt_org_planner_metric_snapshot`.
- Calculator limitation (revenue ≠ margin on closure) belongs in the operator-facing VCP page.

## Tests (requirement, not mirror — **R10**)

Engine / service (would fail if the behavior were missing):

- Named months: start Mar 2027 + horizon 12 → Mar 2027–Feb 2028, not month 1–12
- June hours 80 vs goal 160 → June uses 80; later months inherit; July starting DB reflects June buyers (carry-forward, no reset)
- Demand-led: authored opportunity is not rescaled to `usedHours`
- Scenario A/B schedules both survive a switch; Site Baseline has no schedule; `baselineSim` stays flat forward
- From-actuals: `activeDatabase` in `pulledKeys` / not authorable; empty plan: authorable
- Ramp wizard writes independent monthly numbers
- Holiday month: author lowers June new-patient opportunity **and** commits June revenue below the engine's June figure; both numbers persist, both are visible as engine-vs-committed, and activate freezes both
- Plan and group totals reflect that lowered committed June — a total built from the forward engine series instead of committed values fails here
- Backdated Jan→August: completed months from **that month’s** actuals; targets default to those actuals; engine starts in August seeded by July DB
- Backdated plan totals cover the whole window by summing **committed** across it (completed and forward alike), and completed months contribute equally to plan and baseline until a target is edited — a total that silently starts in August fails
- Scheduled scenario resolves demand-led **without** changing `baselineSim` (regression guard for the shared-throughput bug)
- Activate then mutate working scenario → frozen series unchanged
- Activate on a backdated plan freezes **actuals** for completed months, on a Site Baseline unit too — a flat `model.base` written into January–July fails
- Activate freezes the stored `projectionMonths` window regardless of the `?months=` view override in play
- Frozen months for a soft-deleted unit still read back with their site identity after `softDeleteUnit` nulls `scopeKey`
- Unattributed unit: revenue and units reconstruct from the sentinel; committed hours come back **null, not 0**
- `refresh-from-actuals` is refused on an `active` plan **with a draft open**, not only without one
- Structure can be added and removed on a draft revision, and is refused on an active plan with no draft
- After `active`, scorecard reads come from the published revision — with a draft open that changes the working projection, the scorecard is unchanged until publish
- Revision cannot change completed months; draft does not score; discard leaves published freeze; publish swaps and is audited
- Closure in September: Calculator baseline continues; Plan Details totals/group/baseline exclude post-close; cumulative plan revenue falls
- Two active plans may share North Clinic 2027
- Parents sum money/units/buyers and pool rates — no parent monthly editor
- `?months=` longer than `projectionMonths` clamps instead of extending (the rewritten `createList.test.ts:328` case)
- Money crosses the boundary once: a committed target authored in dollars persists as cents and reads back as the same dollar figure, and a rollup equals the sum of its own rows
- An operating-unit-bound unit's completed months sum its member locations, not a single location row — and that same unit is **refused** a `monthly` schedule, so summing actuals never becomes a parent-level goal editor
- `GET /revisions/:n` and `project()` return the same rollup shape, and a closed site's months are absent from both rather than padded from the engine
- After activate, every working-state writer is refused: all three group routes, all three unit routes, plan patch, and refresh — one case per route, since a single spot check would pass with the others left open

Denial / guard (fail if the wire-up is missing):

- Neither `vcp.calculator` nor `vcp.planner` → cannot read/create/activate
- Unit-scoped nonclinical → still cannot persist
- `refresh-from-actuals` still requires `vcp.planner`, and is refused from `active` onward — the case that matters is **with a draft revision open**, since that is the one a naive lock would let through
- Frozen payload and revision GET have no patient-level fields (`canAccessPhi` is unaffected because this surface is not PHI — assert the negative)

UI smoke: start month required on create; horizon relabels calendar months; monthly modal loading/empty/error.

Extend [`vcpPlanService.createList.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlanService.createList.test.ts), [`fromBreakout.test.ts`](apps/api/src/services/vcp/__tests__/vcpPlanService.fromBreakout.test.ts), [`simulate.test.ts`](apps/api/src/services/archimedes/__tests__/simulate.test.ts), and the web suites under `apps/web/src/__tests__/vcp/` — [`planDetail.smoke.test.tsx`](apps/web/src/__tests__/vcp/planDetail.smoke.test.tsx), [`plans.smoke.test.tsx`](apps/web/src/__tests__/vcp/plans.smoke.test.tsx) — plus [`vcpPlanAccess.test.ts`](apps/web/src/lib/vcpPlanAccess.test.ts) for the gate. Add freeze/revision/closure tests rather than only helper unit tests.

## Implementation order

Do this in order so each wave is reviewable and later waves have a place to land. Do not call Slice A done until the last wave’s done-bar items are true.

1. **Types + timeframe** — `VcpPlanMonth` and calendar helpers, required start, derived end, named months on `project()`, create UI month picker, and **implement** the `?months=` clamp (a behavior change that rewrites `createList.test.ts:328`, not a documentation note).
2. **ADR-0007 + engine** — split the baseline/active throughput source in `project()` and persist `scenario.throughputSource` first, then per-month merge, demand-led pin, carry-forward tests.
3. **Sparse drivers + modal + ramp** — persist on scenario; Calculator modal; Baseline has no schedule.
4. **History stitch** — completed-month additive actuals; forward-only seed; window totals over history + forward; calculator plans skip stitch.
5. **Outputs + freeze** — committed targets; totals sum committed across the window; freeze tables with denormalized unit identity; activate freezes the **resolved** series; post-active locks; scorecard reads switch to the published revision; mutate-after-activate test.
6. **Revisions + closure** — draft/publish/discard with structure unlocked on the draft; completed months immutable from `active`; scenario `endMonth`; Calculator vs Plan Details rollup split; departed-site rows kept.
7. **Docs, updocs, audit, denials** — attribution + ADR register; activate / publish / close audit; guard denials; no PHI in freeze JSON.

## Out of scope (do not build)

Slice B tracking UI/variance, Slice C export, overlapping-plan merge, parent-level monthly goals, planned openings UI, new permissions, feature flag, hours-led monthly mode.
