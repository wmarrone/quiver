---
name: VCP plan timeframes
overview: "Make VCP plans real on a calendar: per-location monthly drivers that feed Archimedes, committed monthly output targets (including planned down-months), and a frozen expected projection at activation. Tracking and stakeholder export are drafted as follow-on plans, not built in this slice."
todos:
  - id: slice-a-timeframe
    content: "Slice A: start month required at create (backdating allowed) + derived end; named projection months; horizon selector becomes a view window; completed months come from their own actuals and the engine simulates forward only"
    status: completed
  - id: slice-a-monthly-drivers
    content: "Slice A: per-scenario monthly driver overrides in a modal; demand-led; activeDatabase measured not authored; DB carries forward; sparse storage; optional linear ramp wizard"
    status: completed
  - id: slice-a-output-targets
    content: "Slice A: committed monthly revenue / units / new buyers (private and TPA separate) and a single hours-available number, defaulting from engine and editable until activate"
    status: completed
  - id: slice-a-freeze
    content: "Slice A: activate writes immutable (plan, revision, unit, year, month) rows; amend via revision drafted then published, never rewriting completed months; closed plans cannot amend; overlap allowed"
    status: completed
  - id: slice-a-lifecycle
    content: "Slice A: scenario-scoped closure end month (not retroactive into completed history); baseline runs past close only in the single-site Calculator, excluded from every Plan Details rollup; reserve start month for deferred openings; departed sites keep frozen rows"
    status: completed
  - id: slice-a-adr-docs
    content: "Slice A: ADR-0012 for per-month engine drivers + freeze; update vcp-planner-data-and-attribution.md and run pnpm updocs; audit activate/close"
    status: completed
  - id: slice-b-draft
    content: "After A: Slice B tracking — completed-month actuals vs that plan's committed outputs; no merge of overlapping plans"
    status: pending
  - id: slice-c-draft
    content: "After B: Slice C export of one plan's committed series (and progress) for external stakeholders; no PHI"
    status: pending
isProject: false
---

# VCP plan timeframes, monthly goals, and follow-ons

This is a **product plan**. **Slice A is implemented.** Slice B (tracking) and Slice C (export) remain drafted follow-ons, not built. It is not an implementation design. Existing architecture to honor: [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md), [docs/adr/0006-vcp-planner-is-create-from-actuals.md](docs/adr/0006-vcp-planner-is-create-from-actuals.md), [docs/adr/0012-vcp-monthly-drivers-and-freeze.md](docs/adr/0012-vcp-monthly-drivers-and-freeze.md), personas in [docs/registry/personas.md](docs/registry/personas.md).

## What was already true before Slice A

The following was the pre-A baseline the slice landed on. Calendar fields, named months, freeze, and per-scenario monthly schedules are now live — see Slice A.

- `startDate` / `endDate` exist on the plan; **from-clinic-actuals currently writes them as null** ([vcpPlanService.ts](apps/api/src/services/vcp/vcpPlanService.ts)), and the UI does not treat them as the plan’s timeframe.
- `projectionMonths` (12 / 24 / 36 / 60) is a **relative** horizon. Archimedes emits `series[month]` with `month` = 1…N, not January 2027.
- `POST /plans/:slug/project` also takes a **`monthsOverride`**, so Plan Details can render 12 / 24 / 36 / 60 independent of the stored horizon. That selector has to acquire a calendar meaning in this slice.
- Status already goes `draft → in_review → approved → active → closed`. `approved` can still fall back to `draft`; **once `active`, the only next status is `closed`** — that is the natural freeze point.
- A unit is `model.base` (Site Baseline) plus named `scenarios` and an `activeScenarioId`. From-actuals seeds a `max-utilization` scenario that is **not** active until chosen. `baselineSim` (the Plan vs Baseline comparison) always simulates `model.base`.
- **Throughput has two modes.** `project()` uses `model.throughputSource ?? 'hours'`; in `'hours'` mode [resolveThroughput.ts](apps/api/src/services/archimedes/resolveThroughput.ts) **rescales demand** to hit `usedHours`. From-actuals writes `'demand'`. This matters the moment a month carries authored hours.
- Plan CRUD is gated by `requireAnyFeature(['vcp.calculator','vcp.planner'])`. Only `from-breakout` and `refresh-from-actuals` are planner-only ([routes/vcp.ts](apps/api/src/routes/vcp.ts)).
- Every planner metric is already **location + calendar month**. Completed months close on the **Central** calendar (`America/Chicago`), the same boundary as planner trailing windows. That is the grain actuals will later be compared on.
- Multiple plans can already cover the same locations. There is no uniqueness on location + timeframe. **Keep it that way.**

Today the engine holds **one lever vector for the whole horizon**. Capacity, decline, and database still evolve month to month, but close rate, hours, new-patient opportunity, etc. are the goal-state from month 1. That is the behavior this slice changes — and [simulate.ts](apps/api/src/services/archimedes/simulate.ts) says in as many words not to change the algorithm without intentional product review, so this slice owes an ADR.

```mermaid
flowchart LR
  subgraph today [Today]
    levers[Goal levers]
    sim[Engine month 1 to N]
    levers --> sim
  end
  subgraph next [This slice]
    start[Start calendar month]
    scenario[Active scenario per unit]
    monthly[Monthly drivers on that scenario]
    engine[Engine using that month's drivers]
    outputs[Committed monthly output targets]
    freeze["Frozen rows: plan, revision, unit, year, month"]
    start --> scenario
    scenario --> monthly
    monthly --> engine
    engine --> outputs
    outputs --> freeze
  end
```

Working state lives on the scenario and stays editable. **Activate copies the active scenario's schedule into immutable per-month rows**; tracking later joins actuals to those rows, never to a live re-run.

### Vocabulary

Three different things in this plan would otherwise all be called "closed." Use these words and only these:

- **Completed month** — a Central calendar month that has finished (`America/Chicago`, the same boundary as planner trailing windows). Never "closed month."
- **Closed plan** — the terminal plan status, after `active`.
- **Retired site** — a location a plan schedules to stop operating partway through the window. "Closure" refers only to this.

## Users

- **Authors:** `p:Exec` (portfolio / multi-practice plans) and `p:Manager` where they already have unrestricted plan-persist access. Same gate as today’s plan CRUD — `requireAnyFeature(['vcp.calculator','vcp.planner'])` plus unrestricted nonclinical scope. Only creating or refreshing **from clinic actuals** additionally requires `vcp.planner`.
- **Readers of the committed plan:** `p:Finance`, `p:Investor` (view-only; they already get `vcp.*` by default).
- **Later tracking / dashboards:** `p:Manager` (their locations), `p:Exec` (portfolio). Unit-scoped managers still only see granted locations — that rule does not change.
- System configuration stays `p:SysAdmin`. Not in this slice.

## Slice A — calendar plan + monthly goals + freeze

**Status: done.** The six Slice A todos above are implemented. Slice B and Slice C remain drafts only.

### Goals

1. A plan is anchored to a **specific start calendar month** and a horizon. Projection months are **named months** (Mar 2027, Apr 2027, …), not “month 1.”
2. Authors set **realistic monthly numbers per location, Unattributed, or unbound (virtual) unit**, including months that are **below the growth trend on purpose** (holidays, maternity leave, known closures). Not “% of target.”
3. **Drivers** for those months feed Archimedes, so financial projections change when a month is planned down (or up).
4. **Output targets** (revenue, units, new buyers, hours — see A3) are the **committed scorecard**. They default from the engine for that month and can be edited.
5. Activating a plan **remembers** that expected series. Later lever edits, refresh-from-actuals, or engine tweaks do not silently rewrite the committed forecast.

### Non-goals (this slice)

- Actual vs plan tracking UI or variance math (Slice B — drafted below).
- Role dashboards for progress (called out originally; not in this build; tracking will be the data source).
- Stakeholder export document (Slice C — drafted below).
- Combining overlapping plans into one “true” location goal.
- Independent monthly goals on parent nodes (practice / OU / network). Parents **rollup** from location, Unattributed, and (when present) unbound child months only.
- Tag-bound plan units (already forbidden in attribution docs).
- Changing who may persist plans, or opening plan CRUD to unit-scoped callers.
- **Planned new-location openings.** A plan cannot yet add a site that does not exist yet; only closures of existing sites are modeled (A5 reserves the field so this stays cheap later).

### Functional requirements

**A1. Timeframe**

- Author sets a **start month** (first day of a Central calendar month, stored as `YYYY-MM-01`). Horizon remains 12 / 24 / 36 / 60 months unless we later allow a free end month.
- `endDate` is **derived** from start + horizon and is not independently editable. Today `PATCH /plans/:slug` accepts `startDate` and `endDate` separately; that must stop being a way to create a window that disagrees with `projectionMonths`.
- **Start month is required at create**, for both from-actuals and empty plans. There is no feature flag and no invented backfill: a legacy null-dated or non-first-of-month row is **prompted** to set a real start month (`needsStartMonth`) and cannot be activated until it has one. That prompt is not a second product path — it is the same create-time rule applied to leftover rows.
- **Backdating is allowed and expected.** A plan may start in a completed month (formalizing a year in progress). The UI shows which months are already complete, and tracking scores them as soon as Slice B ships. No block.
- **Completed months are history, not simulation.** For a backdated plan, every month before the current one takes its numbers from **that month's own measured activity**, not from a trailing T3/T12 window ending today. Otherwise a plan backdated to January would be judged against a baseline partly composed of months inside its own window.
- **The engine runs forward only**, starting at the current month, seeded by the state as of the last completed month — in particular the **measured active database at that point**, not as of the plan's start month. Simulating months whose outcome is already known would be both wasteful and less accurate than the record.
- **Completed months' committed targets default to those months' actuals.** They stay editable while the plan is `draft` / `in_review` / `approved`. **From `active` onward they are immutable**, including inside a draft revision (A4). A backdated plan therefore starts truthful — past months score neutral unless the author deliberately commits a goal they know was missed **before** activate.
- The existing 12 / 24 / 36 / 60 selector (`monthsOverride` on `POST /plans/:slug/project`) becomes a **view window over a fixed anchor**, not a second timeframe. It may shorten what is displayed; it never moves the start month and never creates or drops committed months outside `plan.projectionMonths`.

**A2. Monthly drivers (inputs to the engine)**

- Grain: **each location unit, each Unattributed unit, and each unbound (virtual / calculator) unit**. Groups, operating-unit binds, and practice/org-only binds do **not** have their own schedules. Those parent binds may still **sum** member-location actuals for completed-month history and freeze; they never store a monthly map. (Virtual plans are the same product as A8 — A2 does not refuse unbound authoring.)
- **A schedule belongs to a scenario.** Each named scenario on a unit carries its own monthly shape, so a conservative and an aggressive scenario can differ in both ambition and seasonality; switching scenarios switches the whole schedule. `model.base` (Site Baseline) **never carries an authored schedule** — it remains the "nothing changes" comparison line, so Plan vs Baseline lift keeps its meaning. (For a backdated plan, base still varies across completed months because those months are measured history, per A1. Unauthored is not the same as flat.)
- For each calendar month in the window, a scenario may override the drivers below. Unset months **inherit that scenario's constant goal-state** (today's behavior).
- **`activeDatabase` is a starting condition, not a driver at all.** It seeds the engine's carried state (`let DB = p.activeDatabase`, then DB evolves), so a mid-window override would silently reset the database and contradict carry-forward. On plans hydrated from actuals it is **measured, never authored** — [hydrateFromPlannerActuals.ts](apps/api/src/services/archimedes/hydrateFromPlannerActuals.ts) already puts it in `pulledKeys`, which renders it read-only on the base line. It is a user-entered number **only** in the Calculator and in empty plans with no location binding. It is never a monthly value anywhere. The same reasoning excludes any other starting condition that is not a monthly rate.
- **Throughput rule:** monthly authoring is **demand-led**. The author states opportunity counts and available hours for the month; the engine clips throughput to what those hours support. Scenarios carrying a monthly schedule pin `throughputSource: 'demand'` so `resolveThroughputInputs` does not quietly rescale the authored opportunity counts to hit a `usedHours` figure. If we ever want an hours-led month, that is a separate, explicit control.
- Default fill: **full goal from month 1 with no monthly overrides stored at all**, matching current engine behavior, so an author who does nothing still gets a projection and the plan stays cheap to store. They then **pull specific months down (or up)** for seasonality and known capacity gaps.
- **Optional ramp wizard.** Rather than hand-typing a glide path, an author can ask for a linear move from today's level to the target over X months. The wizard **materializes real monthly numbers** that are then editable like any other month — it is a fill tool, not a stored ramp rule the engine interprets later.
- **Editing surface:** the monthly grid does not live inline in Plan Details. Per-lever monthly editing happens in a **modal** opened from that lever, so a 60-month multi-site plan never has to render as a wall of inputs.
- The monthly simulation still **carries database / decline / repurchase across months**. A maternity-leave hours cut in June must not reset the practice; it only changes that month's capacity (and thus what the engine can convert).
- Capacity and demand constraints in the engine still apply on top of the authored drivers (a month can still be clipped if hours cannot support the planned opportunity).
- **Store months sparsely** — only the months an author actually edited, not a dense 60-month × lever grid per scenario per unit (§ R0: cheapest design that meets the requirement). Sparse storage must not lose an intentional edit: a month deliberately set equal to the inherited value is still an edit and must survive a round trip.

**A3. Monthly output targets (the remembered scorecard)**

Alongside the drivers, each scenario-month carries committed outputs:

- **Revenue**
- **Units sold** (HAID)
- **New buyers** (new patients closed)
- **Hours available** — staffing is a commitment a manager actually makes, so it is scored in its own right, not merely used to explain a revenue miss. Hours is **one number** for the month (`null` on Unattributed, never forced to `0`). It is **not** split private vs TPA.

**Private and TPA are entered separately** for **revenue, HAID units, and new buyers** wherever the unit has TPA enabled — the planner types a number for each, rather than one blended figure the system splits. Hours stays the single staffing figure above. Utilization stays **derived** (it is a ratio, so it pools rather than sums up the tree) and is never a committed number.

These committed measures are all **month-additive**, which is why they work as the scorecard: they roll up to a practice or network by summing, and Slice B can compare them to a completed month without the window-cohort complications that rates and active-database figures carry. It is also what makes reconstructing a backdated plan's history cheap (see "Where this pushes on existing code").

They default from the engine's series for that calendar month after drivers are applied — except in completed months of a backdated plan, which default to that month's actuals (A1). The author may then edit the numbers so the **goal is realistic** even if it disagrees with a naïve engine run (e.g. they believe close rate will hold but still want a lower revenue goal because of mix). After `active`, that edit is only allowed on the current month and later, and only inside a draft revision (A4). Tracking (Slice B) compares **actuals to these committed outputs**, not to a live re-run.

Show both when they diverge: engine projection for the month vs committed target.

**A4. Activate = freeze, amend = revision**

- `active` requires a start month — guaranteed by A1, which collects it at create, so this is a backstop rather than a second prompt.
- Transition to `active` writes **immutable rows addressable by (plan, revision, unit, calendar year, month)**: the drivers used, the engine series, the committed output targets, and the horizon. Slice B joins actuals to these rows, so the addressing matters more than the storage shape.
- A unit still sitting on Site Baseline (no active scenario) freezes a **flat** series from `model.base` — "hold steady" is a legitimate plan and must not block activation. Authoring monthly numbers, however, requires being on a scenario (A2).
- After `active`: refresh-from-actuals is refused, Calculator edits cannot rewrite the frozen rows, and structure cannot drift underneath the committed series.
- **A closed plan is terminal.** It cannot start a new revision (no Amend). Close, then create a new plan if the initiative needs another scorecard.
- **Amendment is a revision, not a clone.** Reality moves — a site opens late, a provider leaves, the board resets expectations — and forcing a close-and-recreate would scatter one initiative across several plans and break the continuity tracking depends on. Instead an active plan accepts a **new numbered revision**: it stays the same plan, keeps its slug and its history, and the newest published revision becomes the live scorecard. Superseded revisions are retained, never overwritten.
- **A revision is drafted, then published.** Re-cutting the numbers a business is being measured against deserves the same deliberateness as approving the plan in the first place, and an author needs room to work through a re-forecast without the scorecard shifting under everyone mid-edit. So a revision is authored as a **draft**: the plan stays `active` throughout, the **currently published revision keeps scoring** while the draft is being built, and only **publish** swaps in the new committed numbers. A draft revision can be discarded with no trace on the scorecard. Publishing is the audited event (A4 audit note), not saving.
- **A revision may not rewrite completed months.** Those months keep the numbers committed at the time. Otherwise a plan could be made to hit its targets retroactively, which would quietly destroy the record tracking exists to keep. A revision takes effect from the current month forward.
- Structural change (adding, rebinding, or removing units and groups) is allowed **only as part of a revision**, so the frozen series never develops holes or orphans mid-flight.
- Drafts / in review / approved stay live: change levers or monthly numbers, recompute, overwrite the working series. Note that `approved` can still return to `draft`, so freeze is at `active` only.

**A5. Location lifecycle inside a plan**

- A plan designer can **plan a location to close** partway through the window, by giving it an effective **end month**. That end month is a property of the **scenario**, not the unit — so "close in September" and "keep it open" are competing scenarios for the same site, consistent with monthly schedules living on scenarios (A2).
- **The last operating month cannot be moved into already-completed history.** After `active`, a draft `endMonth` may not sit earlier than the current month. That is A4 (no retroactive rewrite) applied to closure: a revision cannot delete completed freeze months by backdating retirement.
- **In the Calculator (a single site), the baseline keeps running past the closure month.** That is the whole point of the comparison on that screen: the author is weighing a closure scenario against carrying on, and needs to see what the site would have produced.
- **In Plan Details rollups, a closed site contributes nothing after its end month.** If the chosen scenario closes the clinic, those months are absent from **plan totals, group subtotals, and the Baseline total alike**. The counterfactual belongs to the single-site comparison that created it; the moment it reaches an organization-level number it would overstate what the organization will actually operate.
- Correspondingly, those months **commit nothing and score nothing** — no targets, no frozen rows, no tracking variance — so a shuttered site can never read as perpetually behind.
- A test should assert that choosing a closure scenario **lowers** the plan's cumulative revenue and leaves no residue in any rollup, including baseline.
- **Known limitation to state on the Calculator comparison:** Archimedes projects revenue, not margin. The forgone revenue shown there overstates the true cost of closing, because the costs a closure saves are not modeled. It is one side of the tradeoff, not the net effect of the decision.
- Model the symmetric **start month** on the scenario at the same time (same place as the end month), even though **planned new-location openings are deferred** to a later slice. Reserving the field now keeps that story cheap; building its UI now is not in scope.
- Distinguish a *planned* retirement from a location that leaves unexpectedly (sold, soft-deleted from the org graph). Frozen rows for a departed site must survive — org graph rows are soft-deleted, and dropping committed history would lose data quietly — but the UI must mark those months as no longer trackable instead of scoring them.

**A6. Rollups of monthly rows**

- Parents (operating unit, practice, network, Total) are **rollups only**. Money, units, and buyer counts **sum** across child location, Unattributed, and unbound months.
- Rates and averages (close rate, ATP) are **pooled** — sum numerators ÷ sum denominators — never an average of per-site rates. This is the existing rule in [VCP Planner data and attribution](docs/vcp-planner-data-and-attribution.md) and monthly rows do not get to break it.
- Unattributed keeps its own row and is never folded into a real site.

**A7. Overlap**

- Several `active` plans may include the same locations and months. No blocking uniqueness. Each plan is its own scorecard. Do not allocate or split actuals across plans when we get to tracking.

**A8. Virtual (calculator) plans**

- Same calendar + monthly drivers + freeze, and the same `requireAnyFeature(['vcp.calculator','vcp.planner'])` gate as other plan CRUD — a calculator-only author can anchor and activate a plan. Unbound units **author** those monthly drivers (A2); they are not a second, thinner calendar.
- These are the plans where **`activeDatabase` is user-entered**, since there are no actuals to measure it from (A2).
- No location bind means Slice B cannot compare clinic actuals; that is expected and should be stated in the UI.

### Security and compliance (mandatory)

- **PHI:** No. Plan artifacts are operational/financial (location-month revenue, units, hours, rates). Do not copy patient identifiers, visit notes, or audiometric data into the snapshot or UI.
- **PII:** Location and org names, author identity as already used on plans. No new patient PII.
- **Systems of record:** Clinic actuals remain `s:Suno` → CDR → planner snapshots. The **committed plan is a Quiver-native artifact** — no registry system entry, and not a rewrite of the ledger. Freezing a plan never writes back to the EHR.
- **Controls:** Same feature gates as plan CRUD. Unit-scoped callers still cannot persist plans. Audit activate, revision publish, and close (resource = plan slug + revision, action, org, timestamp). **No PHI in `details`.** Frozen rows and later exports stay minimum-necessary location-month totals.
- **No separate approval right.** Publishing a revision is deliberate, but it is not a new permission — anyone who can persist the plan can publish it. If review needs to be enforced rather than conventional, that is a future change to the status model, not something to smuggle in as an undocumented guard.
- **Stale cache:** Org switch / logout already reset React Query; any new plan-series reads must use that same reset path.

### Acceptance (Slice A)

- Given a planner plan with start = Mar 2027 and horizon 12, the projection labels months Mar 2027–Feb 2028, not “month 1–12.”
- Given a location with goal-state hours 160 and June hours 80 (leave), June’s engine projection uses 80 hours and later months return to inherited hours; database still carries through June (July’s starting DB reflects June’s reduced buyers, it does not reset).
- Given a holiday month where the author lowers new-patient opportunity and also lowers committed revenue below the engine’s June figure, the plan stores both numbers; activate freezes them.
- Given a scenario with a monthly schedule, switching the unit to a different scenario shows that scenario’s own schedule, and switching back restores the first — neither is lost. Site Baseline shows no schedule and `baselineSim` stays flat.
- Given a month with authored hours, the engine does **not** rescale the authored opportunity count to hit a `usedHours` figure (demand-led, per A2).
- Given a plan created from actuals, `activeDatabase` is measured and cannot be typed; given an empty/calculator plan, it can.
- Given the ramp wizard run over 6 months, real monthly numbers are written and each one is independently editable afterward.
- Given a backdated plan (start = Jan of the current year) activated in August, each completed month takes its numbers from that month's own actuals — not the trailing window — its targets default to those actuals and were editable until activate, and the UI marks those months complete. The engine simulates only August forward, seeded by the measured active database as of July.
- Given activate: refresh-from-actuals is refused, changing a lever on the working model does not change the frozen rows, and adding or removing a unit outside a revision is refused.
- Given a revision of an active plan, the plan keeps its slug and the prior revision is retained; **an attempt to change a completed month is rejected**.
- Given a **closed** plan, Amend / start a new revision is **rejected**.
- Given a draft revision that sets `endMonth` to a month already completed, the change is **rejected**.
- Given a revision still in draft, the previously published revision continues to score, and discarding the draft leaves the scorecard untouched. Publishing swaps in the new numbers and is audited.
- Given an unbound (virtual) unit on a named scenario, that unit may author monthly drivers and committed outputs; an operating-unit or org-only bind may not.
- Given a scenario that closes a site in September, the Calculator still shows that site's baseline running past September (the closure comparison), while Plan Details totals, group subtotals, and the Baseline total all **exclude** those months. Choosing the closure scenario lowers plan cumulative revenue rather than raising any rollup.
- Given that same closure, months after September commit nothing and are not scored as misses.
- Given two active plans that both include North Clinic in 2027, both may be active; neither is rejected.
- Parent rows remain sums (money, units, buyers) and pooled rates over child location, Unattributed, and unbound months — no separate practice-level monthly goal editor.
- **Denial cases:** a caller with neither `vcp.calculator` nor `vcp.planner` cannot read, create, or activate; a unit-scoped nonclinical caller still cannot persist a plan; `refresh-from-actuals` still requires `vcp.planner` specifically. `canAccessPhi=false` is unaffected because no PHI enters this surface — a test should assert the frozen rows and any export carry no patient-level fields.
- A test must fail if the freeze is skipped: mutate the working scenario after activate and assert the committed series is unchanged.

### Where this pushes on existing code

Two of the decisions above land on machinery that was not built for them. Neither is a blocker, but both should be confronted early rather than discovered mid-build.

**1. Per-month history versus a trailing-window precompute.** Hydration today is trailing-window shaped: `rpt_org_planner_metric_snapshot` is stored **per trailing horizon (T3 / T12), not per month**, precisely because window metrics classify a patient once across the whole window and so are not month-additive ([VCP Planner performance](docs/vcp-planner-performance.md)). A backdated plan asking for twelve individual months of history cannot read that snapshot. Naively it becomes N months × N locations of live metric queries at create time — the exact latency the precompute exists to avoid.

This is why A1 says completed months are **history, not simulation**. Only the committed measures need to be reconstructed per month — revenue, units, new buyers, hours — and those are the **additive** ones that the location + month grain already supports directly. Do **not** attempt to re-derive a full lever vector (close rate, decline, active database) per historical month: those are window-classified, would be noisy at one-month samples, and are not needed, because nothing is being simulated for a month whose outcome is known.

**2. Baseline is currently one flat vector.** `model.base` is a single `ArchimedesInputs` feeding both the projection and the Plan vs Baseline comparison, and `project()` simulates it wholesale. Making the historical portion of a backdated plan come from measured months means the baseline line is partly record and partly projection. Expect this to be the first place the implementation argues with the design — likely resolved by keeping `model.base` as the forward-looking vector and carrying completed months as their own series rather than by making `ArchimedesInputs` month-aware.

### Done bar and stack wiring

Per [AGENTS.md](AGENTS.md), the order is types → route + guard → api-client → UI → docs → audit → denial test. Concretely:

- **Types:** [packages/types/src/api/vcpPlan.ts](packages/types/src/api/vcpPlan.ts) — monthly schedule, committed targets, and the retirement end month on `ArchimedesScenarioInput` / `VcpPlanUnitModel`, plus the frozen-series and revision response shapes. Public handles stay opaque slugs; months are addressed by calendar year + month and revisions by number, never by row id.
- **Engine:** [apps/api/src/services/archimedes/simulate.ts](apps/api/src/services/archimedes/simulate.ts) grows per-month inputs while keeping DB carry-forward. That file explicitly asks for product review before algorithm changes → **write ADR-0012** (next free number) covering per-month drivers, the demand-led rule, and activate-as-freeze.
- **Persistence:** [apps/api/src/entities/VcpPlan.ts](apps/api/src/entities/VcpPlan.ts) plus a new migration for the frozen rows and revisions; `startDate` becomes required at create and `endDate` derived.
- **Service + route:** [vcpPlanService.ts](apps/api/src/services/vcp/vcpPlanService.ts), [routes/vcp.ts](apps/api/src/routes/vcp.ts) — reuse `requireAnyFeature(['vcp.calculator','vcp.planner'])`; do not invent a third guard.
- **Client + UI:** [packages/api-client/src/vcp.ts](packages/api-client/src/vcp.ts) and [VcpPlanDetailView.tsx](apps/web/src/components/vcp/VcpPlanDetailView.tsx) / [VcpPlansListView.tsx](apps/web/src/components/vcp/VcpPlansListView.tsx), with loading, empty, and error states for the monthly grid.
- **Docs:** [docs/vcp-planner-data-and-attribution.md](docs/vcp-planner-data-and-attribution.md) is in the operator-docs manifest ([manifest.ts](apps/api/src/operatorDocs/manifest.ts)), so changes there need **`pnpm updocs`**. Operator-facing pages must not link to `AGENTS.md` or `planning/*`.
- **Audit:** activate, **publish a revision**, and close each emit `req.audit.log` (actor, effective org, plan slug, revision number, action, timestamp). Saving a revision draft does not. No PHI in `details` — there is none to leak here, and that should stay true.

### Rollout

- **No new feature flag.** There is no meaningful population of existing plans to protect, so the calendar becomes part of the plan model rather than an opt-in path guarded during rollout.
- First audience: `p:Exec` on a Network/practice hat that already uses from-clinic-actuals.
- Validate: a real multi-location plan can be activated with at least one planned-down month and the frozen series still matches what the author saw at activate.

---

## Slice B — draft only: track actuals vs committed plan

Build **after** Slice A. This slice exists so A stores the right frozen series.

### Problem

Once a plan is on a calendar with remembered targets, operations need to see whether each location is delivering **that plan’s** month, without inventing a second set of goals and without merging overlapping plans.

### Intent

- For each **completed** calendar month in an `active` (or `closed`) plan, compare that location’s **planner actuals** (same attribution as today: invoice location for money/units, existing new-patient / close-rate rules) to the **committed output targets** for that plan-unit-month: revenue, units, and new buyers split private vs TPA where the unit has TPA on, plus the single committed hours-available number.
- Score against the plan's **currently published revision**, while keeping completed months at the numbers committed when they finished (A4). A superseded revision stays readable so the shift in expectations is visible rather than silent.
- Other drivers remain context; the **goal line is the committed outputs**.
- **Revenue decides whether a month reads as on plan.** Units, new buyers, and hours are shown next to it as the explanation for where revenue landed — staffed short, saw fewer people, sold at a lower price. A clinic that hits revenue having missed its hours is still on plan for the month; the hours variance is how you learn it got there differently than expected.
- Overlap: North Clinic’s March actuals appear on **every** active plan that includes North Clinic in March, each vs **that plan’s** targets. No splitting.
- In-progress month stays **partial**, as the planner already discloses.
- Unattributed: compare the Unattributed bucket to the Unattributed unit’s targets; do not dump it into a real site.
- Virtual plans: no tracking row (no bind).
- Unit-scoped `p:Manager`: only their granted locations’ variance.
- **Do not** treat tracking as a new permission; same VCP + persist/read gates, plus existing location grants.

### Out of scope for B

- Dashboards as a separate product surface (a later consumer of this comparison). A plan-details “actual vs plan” table is enough for B.
- Re-forecasting remaining months from YTD actuals (nice later; would be a new snapshot, not a silent edit of the freeze).
- Allocating one actual dollar to multiple plans.

### Acceptance sketch

- Given committed March revenue $100k and actuals $90k at North, that plan shows March behind for North.
- Given a month that hits committed revenue but staffs 120 of 160 committed hours, the month still reads as on plan, with the hours shortfall shown as the explanation rather than as a second verdict.
- Given a second active plan with North March target $80k, that plan shows March ahead; the first plan is unchanged.
- Given April is the current in-progress month, it is labeled partial and not scored as a completed month.

---

## Slice C — draft only: export plan (and later progress) for stakeholders

Build **after** B (progress columns need B). A must already freeze a complete, shareable series so C is not a second source of truth.

### Problem

`p:Investor` and other external stakeholders often should not have to live in Plan Details. `p:Exec` needs a **document** of the committed plan, and later of progress against it.

### Intent

- Export **one plan** (not a merge of overlapping plans).
- Contents: name, owner org, timeframe, status, per-location monthly **committed** drivers summary + output targets; after B, actuals and variance for completed months.
- No PHI, no patient lists, no chart-level data. Location names and monthly totals only.
- Audience is external: treat as something that can leave the app. Prefer boring artifacts over a new in-app CMS.
- Deliver a **package containing both** a spreadsheet (the monthly numbers, so a stakeholder can work with them) and a PDF (the readable narrative version).
- Access: same people who can read the plan; exporting an active/closed plan is an audited read of the snapshot, not a new PHI path.

### Out of scope for C

- Investor-facing live dashboard (related to the original dashboard thought; separate from this file export).
- Emailing the file from Quiver, watermarking, or board-pack branding beyond a simple header.

---

## Decisions locked in this conversation

- Monthly goals are **absolute numbers**, including planned regressions, not % of target.
- Authors set **both** monthly **drivers** (engine inputs) **and** monthly **output targets** (scorecard).
- Authoring grain is **location, Unattributed, or unbound (virtual)**; parents roll up and have no monthly editor.
- Overlapping active plans are allowed.
- **Monthly schedules live per scenario.** Each scenario carries its own seasonality; `model.base` stays flat as the Baseline comparison.
- **Backdated start months are allowed** without a block; a plan may be formalized mid-year, its completed months come from their own actuals, and the engine simulates only from the current month forward.
- **`activeDatabase` is measured on from-actuals plans** and user-entered only in the Calculator / empty plans. Never monthly.
- **Committed targets are revenue, units, new buyers, and hours available.** Revenue, units, and buyers are entered separately for private and TPA. Hours is one staffing number. Utilization is derived.
- **Amendment is a revision**, drafted then published, and it cannot rewrite completed months.
- **No feature flag**, and the start month is required at create.
- **Build A now.** Draft B (tracking) and C (export) here. Dashboards wait until B exists.

## Resolved in review

| #   | Decision                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Hours available **is** a committed target (staffing is a real commitment). Utilization stays derived, never committed.                                 |
| 2   | Private and TPA are entered as **separate numbers** for revenue, units, and new buyers. **Hours is one number**, not split by channel.                 |
| 3   | Default is full goal from month 1 with **no stored overrides**; an optional wizard materializes a linear ramp over X months, editable afterward.       |
| 4   | **No feature flag**; no existing plans need protecting, so a start month is required at create.                                                        |
| 5   | Amendment uses the **revision** approach — same plan, numbered revisions, completed months immutable. A **closed** plan cannot amend.                  |
| 6   | Completed months come from **their own months' actuals**, not a trailing window; their targets default to those actuals and stay editable **until activate**, then they are immutable. |
| 7   | Planned **site retirement** is in scope (scenario end month); after activate that end month **cannot be moved into completed history**. Planned **openings** are deferred but the field is reserved. |
| 8   | Monthly per-lever editing happens in a **modal**, not an inline 60-month grid.                                                                         |
| 9   | Slice C exports a **package with both** a spreadsheet and a PDF.                                                                                       |
| 10  | Not written to the Requirements library by an agent; this plan is the working draft and gets copied there manually if wanted.                          |
| 11  | A revision is **drafted then published**; the published revision keeps scoring until publish, and a draft can be discarded.                            |
| 12  | A planned closure is **scenario-scoped**. Baseline keeps running in the single-site Calculator (that is the closure comparison); every Plan Details rollup, baseline included, excludes the site after its end month. |
| 13  | **Revenue decides** whether a month is on plan; units, buyers, and hours explain how it got there.                                                     |
| 14  | Authoring grain is **location, Unattributed, or unbound (virtual)**. OU / org-only binds may sum member-location actuals for history and freeze; they never store a monthly map. |

## Open questions

None outstanding. The next decisions belong to Slice B (how variance is presented once real months exist) and Slice C (what a stakeholder package should say), and are best made against a working Slice A rather than in the abstract.
