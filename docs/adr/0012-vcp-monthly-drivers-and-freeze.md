# ADR-0012 — Monthly drivers stay on the scenario; activate freezes the assembler’s resolved series

**Status:** Accepted (legacy null starts are filled on open; see Decision)
**Date:** 2026-08-28
**Deciders:** Product + platform (Slice A of the VCP plan-timeframes work)

## Context

VCP plans already persist a start/end date pair and a `projectionMonths` horizon, but create and from-breakout left those dates null, the Calculator never collected a start month, and `project()` simulated relative months `1…N` from a single goal-state vector. Activate only flipped `status`. Slice B scorecards therefore had nothing immutable to join.

`simulateArchimedes(inputs, months)` is the month physics (database, decline, repurchase). Making `ArchimedesInputs` month-aware would fork every caller (sensitivity, tornado, Calculator workspace). `project()` already owns calendar assembly.

Throughput is typed per scenario (`ArchimedesScenarioInput.throughputSource`) but `scenarioSchema` omitted it, and `project()` fed one unit-level source into both `baselineSim` and `sim`. A unit-level demand pin would move the Site Baseline line.

`POST /plans/:slug/project?months=` today extends a 36-month plan to 60 when asked. Once months are calendar-anchored, extending the view would invent committed months the author never saw. That is a contract narrowing: `vcpPlanService.createList.test.ts` previously asserted the 60-month override.

Money is stored as integer cents elsewhere and exposed as whole USD on VCP metrics. The engine emits whole-dollar floats, which are not a storage format.

## Decision

Plans are anchored to a required Central calendar month (`YYYY-MM-01`), the same completed-month boundary as planner trailing windows (`America/Chicago`). `endDate` is derived as the last day of the month `projectionMonths − 1` after start. `?months=` clamps to the stored horizon and can only shorten the view.

Create and from-breakout require that start month. A row left from before Slice A is normalized when the plan is opened (`getDetail`). A null start becomes the current Central month. A mid-month day stays in that month and is stored as the first. A last-of-month calendar string is the local formatting of a UTC midnight, so it moves to the next month’s first day. `endDate` is re-derived in the same write. `project()` uses that same canonical month for the series and does not write the row. Activate still requires a stored `YYYY-MM-01`, so a status change that never opened the plan fails. An active or closed plan with no draft is left as stored. Opening one while a draft revision is open applies the same correction. The filled month is the current Central month, never the row’s `createdAt`.

Monthly drivers and committed outputs live on the **named scenario**, not `model.base`. Site Baseline never carries a schedule. Authoring grain is location and Unattributed binds only. The demand pin is **scenario-scoped**: a scenario with any `monthly` map resolves as `'demand'` so `resolveThroughputInputs` does not rescale authored opportunity; `baselineSim` keeps the unit/base source.

`simulateArchimedes(inputs, months)` stays the flat engine. An optional per-month driver merge recomputes month-local constants and **never** reassigns starting database from a monthly override. History stitch and freeze live in `project()`, not in the engine.

Activate writes revision 1 freeze rows from the **assembler’s resolved series** over the stored horizon — completed months are that month’s additive actuals (including Site Baseline units); forward months are the drivers, engine series, and committed outputs the author saw. A `?months=` view never changes freeze width. Revisions are draft-then-publish; completed months are immutable from `active` onward.

Public money is whole USD. Persistence is integer cents, converted once next to the freeze writer/reader.

These rules sit under **R0**, **R0.4**, **R3**, and **R10**.

## Conditions this decision must meet

- A cheap JSON freeze payload may grow for Slice B without another migration, but freeze reads must still identify a departed site after `softDeleteUnit` nulls `scopeKey` (denormalized identity). **R0.4.**
- Window totals must sum **committed** values across completed and forward months. A total built from the forward engine series would drop a holiday-month commitment. **R0.4.**
- Unattributed hours stay `null`, not `0`. **R0.4.**
- `refresh-from-actuals` is refused from `active` onward, draft or not — it would move Baseline under a frozen plan.
- Sensitivity/tornado stays on the flat goal-state this slice. That is an accepted tradeoff (**R0.5**), not an oversight.

## Consequences

- Existing `?months=60` on a 36-month plan no longer returns 60 months. Callers that used the override to lengthen a view must change `projectionMonths` on the plan instead.
- Tornado `topLevers` on a scheduled scenario answers “which lever moves the goal-state most,” not “which lever moves this seasonal shape most.”
- Freeze JSON is not relationally queryable; Slice B joins by `(plan, revision, unit, year, month)`.
- Calculator plans skip history stitch (no clinic bind). Completed months are still labeled; Slice B cannot track them.

## Alternatives considered

- **Month-aware `ArchimedesInputs`.** Rejected: every sensitivity and Calculator caller would need a dummy schedule, and Site Baseline would pick up monthly shape by accident.
- **Dense month table for drafts.** Rejected under **R0** — working schedules stay in `vcp_plan_unit.model` JSON until activate freezes them.
- **Unit-level demand pin.** Rejected: `project()` would drag `baselineSim` with the scheduled scenario.
- **Created-at backfill.** Rejected. A missing start is the current Central month on open, not the row’s `createdAt`. Activate does not invent a month by itself.
- **Hours-led monthly mode.** Out of scope; authored opportunity must not be rescaled.

## Revisit triggers

- An author acts on a tornado ranking that disagrees with their own monthly schedule (sensitivity should then run on the stitched series).
- Freeze JSON payloads become large enough that revision GET latency is routine.
- Slice B needs to query freeze rows by measure rather than by unit-month.
- A second consumer needs `?months=` to lengthen an anchored plan — that would reopen the clamp.

## Amendment (QVR-160, 2026-11-10)

Migration `1745645100125` cannot be rolled back once any plan has been re-frozen: the previous unique key would reject a live row and a deactivated row for the same month. The nightly precompute job may re-hydrate every planner plan and re-freeze active and closed plans, as a system actor, at hydration versions 1 and 2 only. The code enforces that with `ONE_TIME_REHYDRATE_VERSIONS`. Those runs use a trailing-twelve-month window and the plan org's full scope, because a plan does not store the creator's horizon or granted locations. The original `publishedAt` stays on the revision. The re-freeze time is recorded on the audit row. This is justified because no activated plan holds real data. After versions 1 and 2, the freeze rule and the HTTP refresh refusal stand. A later hydration bump needs its own amendment and a change to that constant before the job will re-hydrate again.

A plan is read only when every practice org in its rollup finished precompute in that same run. A practice the job never started does not count as finished. A network plan org is not required to have its own precompute row. Unit writes, the draft snapshot, the re-freeze, and the hydration stamp are one transaction, and that transaction locks the plan row. The re-freeze deactivates the previous frozen months. It does not delete them, so the old published numbers stay on the row. The audit row counts units whose private price was not pulled and units whose existing-patient seen rate could not be solved. An omitted seen rate is the engine default when the simulator runs, not a measured value. The plan dashboard says "Unavailable from actuals" for that rate, and for a private price when every unit fell back to the entered default. A mix of measured and default prices is not shown as fully measured.
