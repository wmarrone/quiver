# VCP Planner — data sources and location attribution

Audience: practice owners, operators, product, and investors who need to understand **where planner numbers come from** and **how they are assigned to a location**—not how the SQL is written.

For engineering latency, indexes, and the nightly precompute, see [VCP Planner performance](./vcp-planner-performance.md).

---

## Purpose and base unit

Every VCP Planner metric is measured at a **location, per calendar month**.

- An **operating unit** total is the sum of its member locations (for money and units) or a no-double-count rollup of its patients (for patient counts). **Leaf** units are a non-overlapping partition of one practice’s sites. **Group** units (practice-group Network only) are a cross-cut of member practices — they merge those practices’ member locations and do **not** sum to one practice total. Diagram and leaf-vs-group comparison: [IWMS operations §2a](./iwms-operations-and-portfolio-scoping.md#2a-within-practice-grouping-operating-units--tags).
- A **practice** total is its operating-unit totals, plus locations with no unit, plus the Unattributed bucket (for money and units). Unattributed is only activity with no location. The patient counts use the corresponding no-double-count rollup. Equivalently, practice = sum of all location slices including Unattributed.
- A **holding group** total is the sum of its practices.

**Location tags** (overlapping labels such as region or market) may scope a planner actuals read as a filter, but they are **not** a reconciling rung on this ladder: tag totals must never be presented as parts that sum to the practice. Tags are also **not** a plan-unit binding target (see [Operating units, tags, and plan bindings](#operating-units-tags-and-plan-bindings)).

The planner can show practice-, operating-unit-, location-, or tag-scoped actuals; underneath, the base unit of measurement remains location + month so those views compose without changing the math. Stored monthly history of those KPIs is [KPI history](./kpi-history-architecture.md). It uses the same viewer tree and does not replace this page.

---

## Where the data comes from

The hearing-aid sale window and the testing-appointment rule are SQL in the definitions package. The first qualifying test rank lives in `apps/api/src/services/metrics/firstQualifyingTest.ts`. Booked channel stays in `services/metrics`. Help text and the catalog still come from the definitions package.

Planner actuals are derived from the practice’s **EHR** data after it is synced into Quiver’s clinical data repository:

| Business source                                           | What we use it for                                                                                                    |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Billing** (invoices and line items)                     | Revenue, units sold, average transaction price (ATP), TPA fit / add-on fees                                           |
| **Scheduling / visits** (appointments and visit outcomes) | Hearing-test cohorts, patient opportunity, tested-not-sold, active database, decline, visit time, used provider hours |
| **Provider schedules / hours**                            | Hours available (provider capacity at each location)                                                                  |

Revenue, units, and average transaction price follow the same delivery rule as the financial dashboard's Delivered card. A device counts on its delivery date. A service or fee on a completed visit counts on the visit date. A line with no visit counts on the service date once that day has passed. Amounts are before tax and net of price concessions. A partial delivery is credited in the month it happens. A removed line does not count. Invoiced is the gross billed line total on the service date, including tax. Net delivered on the dashboard includes every adjustment posted in the month, as stored, not only price concessions.

Planner revenue, units, ATP, and TPA fee actuals are still computed on the invoice service date, gross, until the correction tracked for these definitions ships.

Source-of-truth and sync detail for operators: [Suno CDR patient sync](./suno-cdr-patient-sync.md) and [Clinical data repository operations](./clinical-data-repository-operations.md).

We do **not** invent planner numbers from spreadsheets or manual entry. If a visit or invoice never synced—or synced without a location—the planner can only reflect what is in the repository.

### Seeding hours, providers, and type maps from visits

After harvest, **Provider hours** includes **Suggest from appointments**. That wizard guesses from the last 12 complete local weeks of visits (first appointment of the day to last, not booked minutes). The operator confirms; nothing is written until Apply.

- **Who is a provider.** Suno does not send `is_provider`. Appointment staff in that window are the setup signal. Confirming a name calls the same override path as EHR-user admin (`is_provider_overridden`), so later harvest cannot flip them back. The wizard never un-marks an existing provider.
- **Location office hours, opened-on, and full-time vs part-time.** Same weekday envelope, rolled up per site. Harvest does not write `location_hours` or `time_zone`. A location with no stored zone is read as Central until the operator confirms one.
- **Appointment-type maps.** Guessed from the EHR type name only (word-boundary tokens). Unmatched stay unmapped. Planner new-patient / show-rate / TNS cohorts still need those keys after apply; refreshing cohorts is a separate button.
- **Assignment `effectiveStart`.** The month start of the location’s first observed visit, not the 12-week window start. That is a deliberate reach-back so a 12-month planner window is not mostly zeros. The wizard shows the date; the operator can shorten it.

**How times are read.** The nightly file’s 12-hour clock is the UTC time of the visit, the same clock as the EHR `start_time` string, stored as a UTC instant. Live EHR `start_moment` is that same instant with a zone offset. The wizard converts both through the location time zone. A site with no stored zone uses Central.

Planner hours available still come only from `rpt_provider_location_assignment` after apply. Used hours still come from visits.

### Which day a visit belongs to

Planner months and follow-up windows use the visit's **calendar date**, not its time of day. This page calls it the visit date.

- When the nightly file last set the appointment time, the visit belongs to the Suno appointment day (the calendar date on the file). The clinic time zone does not move that day.
- When the appointment time is an HTTP instant, the visit belongs to the clinic-local day. A site with no stored zone uses Central.
- A later write that does not replace the appointment time leaves that day in place. A file row with no appointment time does not clear it; a visit that has only an HTTP start instant stays on the clinic-local day of that instant.
- A hearing-aid sale on the **same calendar day** as the test counts toward close rate, channel close, repurchase close, opportunistic close, and visit-time helped. It does not count as tested-not-sold. The 90-day window is the test day through day 89.
- Tested-not-sold uses that same 90-day window. A patient with no hearing-aid sale from the test day through day 89 is tested-not-sold, and a sale on day 90 does not change that. No patient is both a close and tested-not-sold. Saved planner snapshots computed before this rule changed keep the older one-month figure until the nightly job rewrites them.
- Every figure that asks whether a patient bought a hearing aid within 90 days of a test counts a sale only through the day the figure is computed (Central time). That covers close rate, tested-not-sold, the private and TPA closes, repurchase, opportunistic closes, and visit time for helped patients. A patient tested last week with no sale yet is tested-not-sold today, and becomes a close when the sale lands inside the 90 days. Live reads use today. Saved snapshots use the night they were computed.
- Trailing windows close on the **Central** calendar month. A Pacific site can close about two hours before local midnight. That is intentional so every location in a rollup shares one month boundary.

### Booked and billed channel

The planner splits private pay and TPA two ways, and each figure says which one it uses.

- **Booked channel** is the payer channel on the patient's first testing appointment type. An unmapped type, or a test recorded only from an audiogram, counts as private. New-patient demand, new buyers, and the TPA fit rate use the booked channel.
- **Billed channel** is managed care on the sale: a sale is TPA when the invoice or one of its payments carries a managed-care plan. A payment that posts later with a managed-care plan moves the sale to TPA, so a closed month's channel split can change. Revenue, ATP, and HA units use the billed channel.
- The two can disagree for the same patient. The actuals panel shows those patients as "Booked private → sold TPA" and "Booked TPA → sold private".
- New-patient demand uses the booked-channel counts only. A window with no booked-channel count does not fall back to the billed hearing-aid unit mix. Zero is a measured count. A missing count stays unset.

**Repurchase rate** appears twice. The actuals figure is a window percent: the share of the window's repurchase opportunities that bought a hearing aid within 90 days, minus close reversals posted in the window. The planner lever is 100 times those reversal-adjusted closes, divided by the sum of the monthly active-database counts. It is null when that sum is zero.

A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month's cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either. Not yet reflected in reported numbers.

### Sale decision vs fulfillment

"Bought within 90 days" uses the invoice service date. Close rate, tested-not-sold, repurchase, the channel closes, and opportunistic closes measure the patient's decision to buy. Delivery can come later, and it does not move that decision.

Revenue, units, and average transaction price use delivery, because they measure fulfillment. A sale can close a test in one month and land its revenue and units in a later month.

A return of the hearing aids that made a patient a close is counted in the month of the return, the same way revenue and units take a return back, so a closed month does not change. The sale stays a close in the patient's test month. When the patient later returns every hearing-aid line from that window, a close reversal posts in the calendar month of the return date that completes it, at the same location as the close. For a new-patient close, the reversal subtracts one close and adds one tested-not-sold in that month. Over a window that holds both the test month and the return month, closes plus tested-not-sold still equal new patients. A repurchase reversal subtracts from the repurchase count and does not add to tested-not-sold. A partial return does not reverse the close while at least one of those lines is not returned. An exchange does not reverse the close when the replacement's service date is inside the 90-day window. An exchange after day 89 does.

### Tradeoffs of counting returns in the return month

These three follow from counting the reversal in the return month. They are accepted.

1. A single month does not tie to its own cohort. The return month carries reversals from earlier cohorts, so one month's close rate is not that month's new patients' close rate. The 3- and 12-month planner windows mostly smooth this out. A window that starts just after a run of sales picks up their reversals without the closes.
2. A short window can go below zero. One month's close count can be below zero, and its close rate below zero percent. The same goes for the channel closes, opportunistic closes, the TPA fit rate, and repurchase rate.
3. The sale check answers yes or no for a test month, so it cannot produce a reversal. The reversal is a separate count, keyed by the return month and the close's location. The sale check stays as it is, so test months keep their closes.

Not yet reflected in reported numbers.

### Open for SME review

- A price concession counts in revenue in the month it posts, and stays with its sale in average transaction price.
- Because of that timing, revenue and average transaction price tie only over longer windows. A closed month's average transaction price can change when a later concession posts. Net revenue can be negative in a month with little delivered and a large concession.
- A practice maps each adjustment type as a price concession, a write-off, or a negotiated rate. Unmapped and typeless adjustments stay in Other and still reduce the net figures.
- An adjustment that names no line is split across the invoice's active lines by pre-tax amount.
- The line total is treated as already after the line discount, and as including line tax. Both need confirmation before the formula changes.
- An exchange after day 89 posts a close reversal. Whether that replacement should still count as the same close is open.
- A return long after the trial period still posts a close reversal. Whether a time limit should apply is open.
- Visit time for helped and not-helped patients keeps the status from the test month. A later return does not move those minutes. Whether it should is open.

---

## How each metric is attributed to a location

| Metric                                          | Counted at the location where…                                                                                                                                                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Revenue**                                     | …the invoice is tagged (location on the invoice), in the month the lines were delivered.                                                                                                                                             |
| **Units / TPA unit mix**                        | …the invoice for the hearing-aid line is tagged, in the month each aid was delivered.                                                                                                                                                |
| **Average transaction price (ATP)**             | Same invoice location, in the delivery month, weighted by the share of aids delivered that month. Practice ATP is a **pooled** ratio, not an average of per-site averages.                                                           |
| **TPA fit fee / add-on revenue**                | …the fee invoice is tagged, in the month of the completed visit, or the service date when the fee has no visit.                                                                                                                      |
| **Hours available**                             | …the provider was scheduled / assigned for capacity. Day-0 setup can **seed** those assignment rows (and location office hours) from a first-to-last visit envelope; the planner still reads only saved assignment rows after apply. |
| **Used provider hours**                         | …the visit took place (location on the visit). Minutes are additive per visit.                                                                                                                                                       |
| **Visit time** (avg minutes spent)              | …the patient was **most recently seen** in the planner window (“last seen”). Practice averages are **pooled** (all minutes ÷ all patients in the bucket), not an average of per-site averages.                                       |
| **New patients**                                | …the patient had their **first qualifying hearing test that month**.                                                                                                                                                                 |
| **Repurchase opportunity**                      | …the patient had their **first qualifying hearing test that month** (and met repurchase rules).                                                                                                                                      |
| **Patient opportunity (scheduled / completed)** | …the patient’s **earliest qualifying hearing-test appointment that month** was scheduled.                                                                                                                                            |
| **Tested not sold (TNS)**                       | Same earliest-test attribution as the opportunity / cohort for that month.                                                                                                                                                           |
| **Close rate**                                  | …the patient had their **first qualifying hearing test** that defines the close-rate denominator (lifetime first test falling in the planner window). Practice rate is pooled closers ÷ pooled new patients.                         |
| **New-patient channel / TPA close rate**        | Same first-test location as close rate (booked channel on that appointment type).                                                                                                                                                    |
| **Repurchase rate**                             | …the repurchase cohort member’s earliest qualifying hearing test that month (`rpt_org_monthly_cohort_member.location_id`). Practice rate is pooled.                                                                                  |
| **Active database**                             | …the patient was **most recently seen** in the 18-month lookback (“last seen”).                                                                                                                                                      |
| **Active database decline**                     | …the patient was last seen in the **prior** lookback window (then fell out of the current window).                                                                                                                                   |
| **Show rate (patient opportunity)**             | …the patient's **earliest qualifying hearing-test appointment that month** was scheduled (same patient-level cohort as scheduled opportunities). Kept count and rate use the same attribution.                                       |
| **Appointment outcomes (test visits)**          | …the **visit took place** (`visit.location_id`). Counts **appointments**, not distinct patients — a patient with two test bookings counts twice. Will not tie out to patient-level show rate.                                        |
| **Opportunistic testing**                       | …the **completed patient opportunity** whose anchoring hearing-test was not on a mapped testing / test-and-fit appointment type (e.g. AUDG during a follow-up). Same cohort location as completed opportunities.                     |

---

## Show rate, appointment outcomes, and opportunistic testing

These metrics appear in the Archimedes Planner **Planning metrics** panel. They are informational — they do **not** feed the projection engine.

### Show rate (patient-level)

- **Scheduled opportunities / mo** — distinct patients with a mapped testing or test-and-fit visit scheduled in the month who would qualify for the new-patient or repurchase cohort at schedule time (includes no-shows).
- **Kept opportunities / mo** — those scheduled patients whose visit reached arrived, ready, or completed status. Stored as `patientOppScheduledCompletedCountActual`; this is the numerator companion to show rate.
- **Show rate** — kept ÷ scheduled for the **same patient cohort** over the trailing window (T3 / T12).

All three use **patient-level** attribution (earliest qualifying hearing-test event that month).

### Appointment outcomes (appointment-level)

- **Scheduled test appointments** — every mapped testing appointment in the window with a terminal or still-booked status (includes canceled).
- **Kept / no-show / canceled** — status breakdown for those appointments.

These count **appointments**, not patients. A patient who no-shows twice contributes two no-shows. Totals will **not** reconcile with the patient-level show-rate companions above — that is expected, not a bug.

### Opportunistic testing

- **Opportunistic tests / mo** — completed patient opportunities where the anchoring hearing test happened on a visit type that is **not** mapped as testing or test-and-fit (opportunistic AUDG).
- **Opportunistic closed / mo** — those opportunities with a hearing-aid sale within 90 days.
- **Opportunistic share** — opportunistic count ÷ all completed patient opportunities in the window.

Use these to see how much testing happens outside formal testing appointments.

### Residual `existingSeenRate` calibration

The projection needs to know how much provider time existing patients consume without assuming every active-database patient visits every year.

- **Time / existing patient** — measured average visit minutes for existing patients actually seen (last-seen attribution).
- **Existing patients seen** — distinct existing patients with qualifying visits in the window.

When hours data is available, the Planner **prefers a residual calibration**: it subtracts modelled new-patient and repurchase load from measured used hours, then solves for the share of the active database that must be seen to explain the remainder. That yields `existingSeenRate` (0–1 scale in the engine). The **Current Actuals** line then reconciles measured utilization instead of assuming 100% of the database is seen annually.

If residual inputs are missing or capacity-clipped, hydration falls back to `existing patients seen ÷ active database`. The Calculator (no synced actuals) defaults to 100% (`existingSeenRate = 1` — every active-database patient is seen once per year).

---

## One patient, many locations (no double counting)

A patient can visit more than one site in a month. For **patient-count** metrics (and visit-time averages) we still count that person **once per practice per month**, at a single attributed location:

- **Single-month events** (new patient, repurchase, opportunity, TNS): the location of the **earliest** qualifying hearing-test event that month.
- **Lookback / window metrics** (active database, decline, visit time): the location of the **most recent** qualifying visit in the window (“last seen”).

That way, location totals always add up to the practice total—no double counting when someone is seen at North Clinic and South Clinic in the same month.

In typical practice, patients stay at one home location for all services; multi-location patients are the exception. Sample data mirrors that (each patient has a single home site; providers may cover 1–3 sites). The **Unattributed** bucket is exercised by unit fixtures, not by the sample seed (every seeded visit/invoice has a location).

**Money and units** are different: each invoice or visit contributes to the location on that record. If a patient is billed at two sites, both invoices count—at their respective locations.

---

## Existing-patient time in the projection

The planner's projection needs to know how much provider time your **existing** database consumes each month so it can tell how much capacity is left for **new** patients.

Two measured numbers drive this:

- **Time / existing patient** — the average visit minutes for existing patients we **actually saw** in the window (last-seen attribution, pooled average).
- **Existing patients seen** — how many distinct existing patients were actually seen in the window.

The important nuance: your **active database** (distinct patients seen in the last 18 months) is much larger than the set of existing patients who come in for maintenance in any given year. It would overstate the workload to assume every database patient consumes maintenance time every year — that would make the practice look permanently full and hide the opportunity to grow.

So the projection scales existing-patient load by the **share of the database that is actually seen** for maintenance in a year:

> existing monthly load = active database × (share actually seen) × (time per existing patient ÷ 12)

- If only, say, 40% of the database is seen for maintenance in a year, existing patients consume ~40% of the "everyone is seen" figure.
- The share is measured from your own data. The Planner prefers a **residual** solve from measured used hours (see [Show rate, appointment outcomes, and opportunistic testing](#show-rate-appointment-outcomes-and-opportunistic-testing)); when that is unavailable it falls back to `existing patients seen ÷ active database`.
- The **Current** line reconciles with your **real used hours** instead of assuming full saturation.
- The load still grows as the database grows over the projection, and lowering **Time / existing patient** still frees capacity — it remains a live efficiency lever.

For practices modeled in the Calculator (no synced actuals), the share defaults to 100% (every database patient seen once/year), which matches the original model.

---

## Unattributed data

Sometimes a visit or invoice arrives from the EHR **without a location**. Those rows are still included in practice totals so nothing is dropped from the ledger. They are grouped under an **Unattributed** bucket (internally a sentinel location) rather than assigned to a real site.

If Unattributed is large, that usually means upstream location mapping in the EHR sync needs attention—not that the planner is discarding revenue or patients.

**Unit and tag rollups exclude Unattributed.** When the planner scope is an operating unit or a location tag, the Unattributed bucket is left out, so those group totals will **not** sum to the practice total whenever the bucket is non-empty. A **group unit** actuals read is the same rule across member practices: merge those practices’ member locations and leave Unattributed out — the result is a cross-cut, not a practice total. The actuals response carries scope metadata (kind, location count, unattributed exclusion) so the UI can disclose the delta rather than silently mislead.

Separately, a real location may have no operating unit (common for harvest-created sites). Those sites still contribute to practice and location-scoped views. They do not appear in an operating-unit rollup.

---

## Operating units, tags, and plan bindings

Operating units and location tags are authored in IWMS; the planner consumes them for actuals scope and (for units only) plan structure.

| Scope          | Actuals read                          | Reconciles to practice?                                                                                                                                                                | Plan-unit binding   |
| -------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Practice       | Yes                                   | — (the whole)                                                                                                                                                                          | Yes (`targetOrgId`) |
| Operating unit | Yes — merge of member location slices | Only together with locations that have no unit and Unattributed. Unit totals, plus locations with no unit, plus Unattributed (activity with no location only), add up to the practice. | Yes                 |
| Location       | Yes                                   | Part of the practice sum                                                                                                                                                               | Yes                 |
| Location tag   | Yes — merge of tagged location slices | **No** — tags may overlap; never treat as a reconciling rollup                                                                                                                         | **No**              |

**Why tags cannot bind a plan unit.** Plan baselines and top levers are additive across units. Because tags may share locations, two units bound to intersecting tags would double-count the shared site’s targets. A unique binding guard can catch a repeated scope key, but it cannot detect two distinct tags that overlap — the error would be silent. The non-overlapping operating unit is the sub-practice planning target.

**Workaround for a tag-shaped plan:** create one location-bound plan unit per member location under a `VcpPlanGroup`, and accept that membership is hand-maintained when the tag changes.

**Access.** Operating-unit grants narrow planner **actuals** (and Archimedes hydrate) to the granted location set. Unit-scoped callers cannot request a practice rollup or an out-of-scope unit/location; the default with no scope param is the merge of granted units. Plan **CRUD** is allowed only with an unrestricted nonclinical grant (practice-wide or Network / Support Service unrestricted). CDR clinical review and patient records stay practice-wide. Accepted residual: a unit manager with practice-wide chart access could reconstruct another unit’s activity record-by-record. See [IWMS §2a](./iwms-operations-and-portfolio-scoping.md).

Network and Support Service hats stay on the effective org (no `X-Org-Context` practice switch — that would collapse a multi-practice plan). The plan row is owned by that hat. A unit’s `targetOrgId` is **attribution** to a practice in directed operational scope (the same membership IWMS uses for location lists — [IWMS §3–5](./iwms-operations-and-portfolio-scoping.md)), not a session switch and not a transfer of row ownership. Bind does not call cross-organization access resolution.

---

## Freshness

- Trailing windows (**T3** / **T12**) cover **completed calendar months in Central time**. A visit counts in the month of its visit date: the Suno appointment day when the file last set the time, otherwise the clinic-local day of the HTTP instant.
- The **current in-progress month** is not the focus of those horizons; when it appears elsewhere, treat it as **partial** until the month closes and sync catches up.
- After a location-attribution change or a historical recompute, numbers for past months can shift once membership is rebuilt with location—practice totals should still reconcile.

---

## Planner hierarchy breakout (multi-location scope)

When the effective org context spans **more than one location** (including a non-empty **Unattributed** bucket), clinic actuals are organized as a **hierarchy tree** used to create and refresh planner-kind plans.

### Creating and refreshing plans

- **From clinic actuals** (Plans list) is shown only when `vcp.planner` is granted, the caller can persist plans (unrestricted nonclinical scope), and `GET /api/ops-scope/practices` reports `operationalScopeOrgCount > 0` for the effective org (the same header as plan CRUD). Empty Platform-hat scope hides the control; the API still 422s with _“No location or unattributed sites in scope…”_ if called anyway. The POST materializes **ops-scope** location and unattributed leaves (and the groups that parent them) into a persisted plan, seeds a **Max utilization** scenario per site, and opens **Plan Details** (`kind: 'planner'`). Practices **not** in directed operational scope (`resolveOpsScopeOrgIds` — the same membership as IWMS location lists) are omitted. Support-service clients stay in that IWMS scope. They are outside planner membership, so the breakout for a support-service org is empty and From clinic actuals returns the same 422 instead of writing them. Unattributed is still required for each **in-scope** practice whose breakout bucket has activity.
- **Empty plan** (`kind: 'calculator'`, no units) opens Plan Details with the zero-sites empty state; add structure in Breakout. Calculator **Save as plan** is hidden unless the caller can persist plans (VCP grant + unrestricted nonclinical).
- The Plans list **Type** column distinguishes origin: **From actuals** (`kind: 'planner'`, sites bound to clinic locations and Unattributed) versus **Virtual** (`kind: 'calculator'`, modeled sites that start unbound). Plan Details uses the same labels.
- **Refresh from actuals** (Plan Details, planner kind only) uses the same UI gate as From clinic actuals. It re-hydrates bound units’ baselines in place; it does not add or remove sites.
- **Remove group** (Plan Details breakout) removes that group and every group and site under it, after a confirmation that the whole subtree is leaving the plan.
- **Add site** on a From actuals plan names the row after the practice or location you bind. Binding a practice adds a group with that name and a site for each of its locations, so the practice total is the sum of those sites. Those sites start at a zero baseline. After they are saved, refresh-from-actuals runs once (the horizon last chosen on the toolbar, otherwise T12) and replaces each baseline that the breakout can hydrate. A location with no activity in that horizon stays at zero.

The standalone `/vcp/planner` destination is retired; redirects send users to the Plans list.

**Trailing actuals charts** on a from-actuals plan use the T12 monthly series from planner actuals. They appear when the session can create a plan from actuals (`vcp.planner`, unrestricted nonclinical scope, and a non-empty operational portfolio). Plan Details charts are the practice rollup from live actuals — the same planner practice set as the live tree, which can include practices that were never saved as sites and sites later removed from the plan. They are not the projection and not a completed-month freeze. The calculator chart, opened on a bound site from Plan Details at `/vcp/plans/:slug/units/:unitSlug` (or the same path under an organization in operator admin), is that site’s location, operating unit, or Unattributed bucket. That page is available with either `vcp.calculator` or `vcp.planner`. The blank calculator at `/vcp` remains `vcp.calculator` only. Empty plans and unbound sites do not show the charts. Revenue, active database, available hours, new patients, and decline open where the card is that same quantity. Repurchase opportunity counts stay on the calculator lever, next to the repurchase rate, and do not sit on the plan’s repurchase percent.

### Tree levels

| Level              | Meaning                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Total**          | Synthetic root. Named **Total**; omitted when exactly one top-level child would wrap it.                                                                                                                                                               |
| **Network**        | Portfolio / holding network org from directed containment (`resolveOpsScope`).                                                                                                                                                                         |
| **Practice**       | Practice org in the rollup membership set.                                                                                                                                                                                                             |
| **Operating unit** | **Leaf** operating unit only — group operating units are excluded (they would double-count member practices).                                                                                                                                          |
| **Location**       | One site slice. Location, leaf operating unit, practice, and network placement is the same org-scope tree KPI history uses. Membership still differs: the breakout follows operational containment, and KPI history follows the financial viewer tree. |
| **Unattributed**   | Per-practice bucket for activity with no location (`location_id = 0`), shown only when that slice has activity in the window (any non-zero additive metric — not used minutes alone).                                                                  |

**Not tree levels:** group operating units, location tags, or any overlapping cross-cut. Tags may still filter a flat read; they are not reconciling parents in the breakout.

### Membership vs arrangement

- **Membership** (which practices and locations count) uses `resolvePracticeOrgs`. The set is the caller's authorized financial tree: forward portfolio edges, forward holding edges, and stakeholder targets this caller sources, then those targets' portfolio and holding descendants. The walk fails closed on a deactivated org, has no numeric hop cap, and stops at a support-service organization. That organization is not included and is not walked through. A practice focus is only itself. The root row is that set.
- **Arrangement** (parent/child edges) uses the same directed portfolio and holding containment, and places a practice under the practice group on its authorized path. Support-service clients stay in IWMS operational scope and are outside this membership set, so they are not breakout leaves. A stakeholder edge this caller does not source stays out. From a child network, a sibling practice is not in the set. The holding parent's forward walk still includes each child region's practices. Every eligible financial role sees every aggregate category in its tree and can open that same tree. Stakeholder-reached practices have no patient demographic or clinical details. An investor home stays read-only. A network or holding admin keeps writes and patient routes on portfolio and holding paths.
- **Save** persists leaves whose owning practice is in directed operational scope. Support-service clients remain in that IWMS scope. They are outside planner membership, so the breakout for a support-service focus is empty and From clinic actuals returns 422 instead of writing them.

### Scoped access

Non-clinical operating-unit grants prune **location slices before** primitives are folded. Ancestor totals therefore exclude locations the caller cannot see. This matches hydrate/actuals scope pruning. The month-to-date financial dashboard uses the same prune on its money surface; see [Financial month-to-date — architecture](./financial-month-to-date-architecture.md). That page will not dollar-tie-out against planner actuals (live location-TZ in-progress month vs Central completed-month snapshot).

### Simulation on the tree

Each node carries its own hydrated Archimedes inputs. The breakout simulates current nodes with `throughputSource: 'demand'`. **Parent simulated revenue is not the sum of child rows** — each node runs the Archimedes model on its own folded primitives. **Saved plans sum child unit projections** in Plan Details groups instead. **Max utilization** is seeded as scenario id `max-utilization` on each site at create (not active until the user selects it).

### Unattributed on plans

Unattributed activity is persisted as a **site unit** with `unattributed: true` and `scopeKey = org:{practiceId}:unattributed`. It is never bound as `locationId: 0` (that sentinel is metrics-only).

### Audit posture

Breakout and hydrate are informational planner reads — no PHI audit event beyond normal access logging. Plan create from actuals and refresh-from-actuals follow standard plan CRUD audit (no PHI in `details`).

---

## Worked example

**Alex** is a patient of River Hearing (two sites: North and South).

1. On March 3, Alex completes a first hearing test at **North**.
2. On March 20, Alex returns for a follow-up visit at **South**.
3. On March 22, Alex is sold hearing aids on an invoice tagged to **South**.

For **March**:

- **New patient** (and related opportunity / TNS logic keyed off that first test) attributes Alex to **North**—the earliest qualifying hearing test that month.
- **Revenue / units** from the March 22 sale attribute to **South**—the invoice location—in the month the aids are delivered. They are March figures only when delivery is in March.
- **Active database** at month-end attributes Alex to **South**—the most recent visit in the lookback.
- **Visit time** (if Alex is in the trailing window) attributes Alex’s summed visit minutes to **South**—last seen in the window—and those minutes enter the practice average via pooled sum-minutes ÷ sum-patients.

River Hearing’s practice new-patient count still includes Alex once. North’s new-patient total includes Alex; South’s does not. South’s revenue and units include the sale in the month the aids are delivered, which is March only when delivery is in March. North’s do not.

---

## Plan months, completed actuals, and freeze

A Value Creation Plan is anchored to a **start calendar month**. The horizon (`12 / 24 / 36 / 60` months) derives the end date as the last day of the last included month. `?months=` on project is a **view window** only — it can shorten the displayed horizon, never lengthen it past the stored one.

**Completed months** close on the Central calendar (`America/Chicago`), the same boundary as trailing windows above. On a bound planner plan they are that month’s additive actuals — net delivered revenue, delivered HAID units, **new buyers** (first-test closers split by booked channel, not delivery-month units), and hours — not a T3/T12 snapshot and not a re-hydrated lever vector. Queries run once per `project()` call, and only while the plan is still pre-activate. After activate, completed months are read from the frozen revision.

**Unattributed** has no provider-hours history (`RptLocationMonthlyHours` is a location foreign key). Committed hours for that bucket stay **uncommitted (null), not zero**.

**Authoring grain.** Monthly drivers and committed outputs may be stored on a **location, Unattributed, or unbound (virtual / calculator)** unit, and only on a named scenario — never on Site Baseline, and never on an operating-unit or practice bind. Those parent binds can still **sum** member-location actuals for history and freeze.

**Activate** writes revision 1 from the series the author actually saw: completed months are actuals (including Site Baseline units), forward months are the engine plus any committed edits. That freeze is the scorecard. An amendment is a draft revision; publish cuts a new freeze from the current month forward. Completed months cannot be rewritten after activate.

**Closure.** A scenario `endMonth` is the last month that site operates. Plan Details totals drop months after close. The Calculator still runs a Site Baseline past close so an author can see the comparison — Archimedes projects **revenue, not margin**, so forgone revenue overstates the cost of closing.

**Two active plans** may cover the same clinic and overlapping months. There is no uniqueness rule.

---

## Refreshing the planner after a change

Hours refresh on the reporting screens still updates those tables in the request. Patient cohort refresh queues a background run and returns as soon as the run is accepted. The screen says “Recompute queued. It starts on the next background pass (about 45 minutes).” A second request while a run holds the practice lock is refused, including after the nightly job has taken that lock. The screen says “A recompute is already running for this org.” That refusal clears on its own once the lock is free and the next background pass finishes the older queued row. While the worker is in progress the screen says “Recompute running.” When the derived status is succeeded, the screen refreshes the cohort and planner figures. If the worker stops after a successful completion and before the work row is marked finished, the next background pass marks the run interrupted. The derived status is interrupted, the screen says “Patient cohort recompute failed.”, and the completion stays the one succeeded entry. A failed or interrupted run does not refresh the planner figures. The queued range has no month cap.

**Rebuild planner snapshot** and **Recompute visit dates** are on the platform operator screen **Background work**. A snapshot rebuild covers the selected practice and does not recompute visit dates. Visit dates can be queued for selected locations, or for the whole practice including visits with no location. Checking every location does not include visits that have no location. The log keeps open jobs even after newer finished jobs, and a finished visit-date row shows how many visit rows were updated. Work runs on the next background pass.

Saving a location time zone queues a visit-date recompute for that location only. The time zone and that queue row are saved together. If the queue insert fails, the time zone change is not kept. Creating a location, or saving a location whose time zone did not change, does not queue a job. The location form keeps a line from that save saying the visit dates for this location run on the next background pass.

The other scheduled jobs are listed in [Background processes](./background-processes.md).

## Related docs

- Calculator lever definitions and engine overview live in the help pane next to **Scenario inputs** (and the page title). This page remains attribution and measurement.
- [VCP Planner performance](./vcp-planner-performance.md) — engineering companion (latency, indexes, nightly precompute). Attribution is measured at location + month, but the precomputed snapshot is stored per trailing horizon, because window metrics classify a patient once over the whole window and so are not month-additive.
- [Suno CDR patient sync](./suno-cdr-patient-sync.md) — how patient / visit / billing data lands in Quiver.
- [Financial month-to-date — architecture](./financial-month-to-date-architecture.md) — live invoiced / delivered / collected for the in-progress month. Same location axis; different window and source.
- [Clinical data repository operations](./clinical-data-repository-operations.md) — operator runbook for the CDR.

<!-- definition-registry:start -->

## Registry entries

Every bucket date is a calendar date, not a time of day. The service, delivery, payment, adjustment, and return dates are the dates Suno records, read as UTC calendar dates. The visit date is the Suno appointment day when the nightly file set the appointment time, otherwise the clinic-local day of the appointment time from the live connection. A location with no time zone uses Central.

### Countable invoice (`rule.countable-invoice`)

<!-- definition: rule.countable-invoice -->

An invoice counts when it is not deactivated and its status is null or neither draft nor canceled. Draft and canceled invoices are omitted. A null status stays in.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: rule.countable-invoice -->

### Active invoice line (`rule.active-line`)

<!-- definition: rule.active-line -->

A line counts when it is not deactivated.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: rule.active-line -->

### Hearing-aid line (`rule.hearing-aid-line`)

<!-- definition: rule.hearing-aid-line -->

A hearing-aid line is a product whose catalog key is hearing_aid.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: rule.hearing-aid-line -->

### New-patient sale window (`rule.new-patient-sale-window`)

<!-- definition: rule.new-patient-sale-window -->

A hearing-aid sale counts toward a test when the invoice service date falls on the test day through day 89. That date is the day the patient decided to buy. Revenue, units, and average transaction price count on delivery instead.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: rule.new-patient-sale-window -->

### Testing appointment (`rule.testing-appointment`)

<!-- definition: rule.testing-appointment -->

A testing appointment has an appointment type mapped to testing or test_and_fit.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: rule.testing-appointment -->

### First-test tie-break (`rule.first-test-tie-break`)

<!-- definition: rule.first-test-tie-break -->

When two qualifying tests for one new patient share a timestamp, the visit with the lower visit id wins. A null appointment type does not win on that tie. The channel split, the cohort, and close rate use that same visit.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: visit.

<!-- /definition: rule.first-test-tie-break -->

### Tested not sold (`rule.tested-not-sold`)

<!-- definition: rule.tested-not-sold -->

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: rule.tested-not-sold -->

### Repurchase opportunity (`rule.repurchase-opportunity`)

<!-- definition: rule.repurchase-opportunity -->

A repurchase opportunity is a patient with a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: rule.repurchase-opportunity -->

### Kept visit statuses (`rule.kept-visit-statuses`)

<!-- definition: rule.kept-visit-statuses -->

A kept hearing-test visit has status completed, arrived, or ready. The active database uses that same status list.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: visit.

<!-- /definition: rule.kept-visit-statuses -->

### Price concession types (`rule.price-concession-types`)

<!-- definition: rule.price-concession-types -->

An adjustment is a price concession when its type is one the practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions.

Bucket date: none. Completion clock: none. Grain: adjustment.

<!-- /definition: rule.price-concession-types -->

### Unattributed location (`rule.unattributed-location`)

<!-- definition: rule.unattributed-location -->

A visit or invoice with no location is counted in the unattributed bucket, location 0.

Bucket date: none. Completion clock: none. Grain: none.

<!-- /definition: rule.unattributed-location -->

### Nonclinical unit grants (`rule.nonclinical-unit-grants`)

<!-- definition: rule.nonclinical-unit-grants -->

A membership with unit grants sees only the locations of those operating units. Unrestricted scope does not add a location predicate. Scope none sees no rows.

Bucket date: none. Completion clock: none. Grain: none.

<!-- /definition: rule.nonclinical-unit-grants -->

### TPA fee role mapping (`rule.tpa-fee-role`)

<!-- definition: rule.tpa-fee-role -->

A FEE line counts as a TPA fitting fee or TPA add-on service when its item code is mapped to that role for the practice.

Bucket date: none. Completion clock: none. Grain: line.

<!-- /definition: rule.tpa-fee-role -->

### EHR staff provider flag (`rule.ehr-staff-provider`)

<!-- definition: rule.ehr-staff-provider -->

An EHR staff record counts toward provider hours available and provider hours used when marked as a provider.

Bucket date: none. Completion clock: none. Grain: hour.

<!-- /definition: rule.ehr-staff-provider -->

### Qualifying hearing test (`datapoint.qualifying-hearing-test`)

<!-- definition: datapoint.qualifying-hearing-test -->

A qualifying hearing test is the earliest testing appointment, or an audiogram visit, for a patient in the window.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.qualifying-hearing-test -->

### New patient (`datapoint.new-patient`)

<!-- definition: datapoint.new-patient -->

A new patient is a person whose first qualifying hearing test at the practice falls in the window.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.new-patient -->

### Repurchase opportunity (`datapoint.repurchase-opportunity`)

<!-- definition: datapoint.repurchase-opportunity -->

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.repurchase-opportunity -->

### Scheduled testing appointment (`datapoint.testing-appointment-scheduled`)

<!-- definition: datapoint.testing-appointment-scheduled -->

Mapped testing appointments in the window (appointment grain). Includes canceled and still-booked visits. Counts appointments, not distinct patients.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: datapoint.testing-appointment-scheduled -->

### Kept testing appointment (`datapoint.testing-appointment-kept`)

<!-- definition: datapoint.testing-appointment-kept -->

Mapped testing appointments that reached arrived, ready, or completed status. Appointment grain.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: datapoint.testing-appointment-kept -->

### Hearing-aid sale (`datapoint.haid-sale`)

<!-- definition: datapoint.haid-sale -->

A hearing-aid sale is an active hearing-aid line on a countable invoice inside the new-patient sale window. The sale counts on the service date, the day the patient decided to buy, even when the aids are delivered later. Revenue, units, and average transaction price count on delivery instead. A sale stays a sale in its test month. A later return posts a close reversal in the month of the return.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.haid-sale -->

### Close reversal (`datapoint.close-reversal`)

<!-- definition: datapoint.close-reversal -->

A close reversal posts when a patient returns every hearing-aid line that made them a close. It counts one patient, in the calendar month of the return date that completes it, at the same location as the close. A partial return does not reverse the close while at least one hearing-aid line from the window is not returned. An exchange does not reverse the close when the replacement’s service date is inside the sale window. An exchange after day 89 does. For a new-patient close, the reversal subtracts one close and adds one tested-not-sold in that month. Over a window that holds both months, closes plus tested-not-sold still equal new patients. A repurchase reversal subtracts from the repurchase count in that month and does not add to tested-not-sold. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: return date (returned_at). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.close-reversal -->

### Invoiced revenue (`datapoint.revenue`)

<!-- definition: datapoint.revenue -->

Invoiced revenue is the sum of active line amounts on countable invoices, on the invoice service date. The amount is the billed line total before tax. Deactivated lines are omitted. Planner revenue uses delivered revenue instead.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.revenue -->

### Delivered revenue (`datapoint.delivered-revenue`)

<!-- definition: datapoint.delivered-revenue -->

Delivered revenue is the sum of active line amounts on countable invoices, on the day the patient received what was sold, before tax. A device line counts on its delivery date. A device with no delivery date does not count. A service or fee line on a completed visit counts on the visit date. A service or fee line on a visit that is not completed does not count. A service or fee line with no visit counts on the service date once that day has passed. Each line counts on its own day, so a delivery split across months is split across those months. Return dollars are not in this amount until an export check decides whether a return is stamped on the original line or posted as its own negative line. An exchange is a return of the original item plus a new delivery of the replacement. The amount is the line total less line tax.

Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.delivered-revenue -->

### Delivered hearing aid (`datapoint.haid-delivered`)

<!-- definition: datapoint.haid-delivered -->

A delivered hearing aid is an active hearing-aid line on a countable invoice. Its quantity counts on its delivery date. An undelivered aid is not a unit yet. A returned aid subtracts its quantity on the return date. An exchange counts as a return plus a new delivery.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: datapoint.haid-delivered -->

### Price concession (`datapoint.price-concession`)

<!-- definition: datapoint.price-concession -->

Price concessions are the adjustment types each practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions. In revenue a price concession counts in the month it posts. Average transaction price ties it to its sale. The concession belongs to the line named on the adjustment. When the adjustment names no line, it is split across the invoice's active lines in proportion to their pre-tax amounts.

Bucket date: adjustment date (adjusted_at). Completion clock: America/Chicago completed month. Grain: adjustment.

<!-- /definition: datapoint.price-concession -->

### Netted adjustment (`datapoint.netted-adjustment`)

<!-- definition: datapoint.netted-adjustment -->

A netted adjustment is a live adjustment on a countable invoice that still has an active line, counted at the invoice location. Deactivated adjustments, adjustments with no invoice, and adjustments on an invoice with no active line are not in this amount. Draft and canceled invoices are excluded.

Bucket date: adjustment date (adjusted_at). Completion clock: America/Chicago completed month. Grain: adjustment.

<!-- /definition: datapoint.netted-adjustment -->

### Booked channel (`datapoint.booked-channel`)

<!-- definition: datapoint.booked-channel -->

Booked channel is the payer channel on the patient’s first testing appointment type. An unmapped type, or a test recorded only from an audiogram, counts as private.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.booked-channel -->

### Billed channel (`datapoint.billed-channel`)

<!-- definition: datapoint.billed-channel -->

Billed channel is managed care on the sale. A sale is TPA when the invoice or one of its payments carries a managed-care plan. A payment that posts later with a managed-care plan moves the sale to TPA, so a closed month’s channel split can change.

Bucket date: service date (issued_at). Completion clock: America/Chicago completed month. Grain: invoice.

<!-- /definition: datapoint.billed-channel -->

### Active-database patient (`datapoint.active-database-patient`)

<!-- definition: datapoint.active-database-patient -->

Distinct patients with completed, arrived, or ready visits in the prior 18 months.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: datapoint.active-database-patient -->

### Provider hours available (`datapoint.provider-hours-available`)

<!-- definition: datapoint.provider-hours-available -->

Provider hours available for patient care each month.

Bucket date: none. Completion clock: America/Chicago completed month. Grain: hour.

<!-- /definition: datapoint.provider-hours-available -->

### Provider hours used (`datapoint.provider-hours-used`)

<!-- definition: datapoint.provider-hours-used -->

Provider hours currently used for patient care each month.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: hour.

<!-- /definition: datapoint.provider-hours-used -->

### Revenue (`vcp.revenue-cents`)

<!-- definition: vcp.revenue-cents -->

Sum of delivered revenue before tax on completed Central months. The same delivery rule as the Delivered card, not Invoiced. Draft, canceled, and deactivated invoices are excluded. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For revenue in cents, the four buckets sum to gross revenue minus net revenue, and that identity is checked in cents.

Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.revenue-cents -->

### Hearing-aid units (`vcp.ha-units`)

<!-- definition: vcp.ha-units -->

Sum of hearing-aid line quantities on the day each aid was delivered, less returned aids on their return date. Whole units. An undelivered aid is not a unit yet.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.ha-units -->

### TPA hearing-aid units (`vcp.tpa-units`)

<!-- definition: vcp.tpa-units -->

Delivered hearing-aid units on invoices or payments that carry a managed-care plan.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.tpa-units -->

### TPA share of units (`vcp.tpa-unit-percent`)

<!-- definition: vcp.tpa-unit-percent -->

TPA hearing-aid units as a percent of hearing-aid units, both counted on delivery. Null when the total is zero.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.tpa-unit-percent -->

### Average transaction price (all payers) (`vcp.atp`)

<!-- definition: vcp.atp -->

Pooled average of invoices with an active hearing-aid line whose net pre-tax price is above zero: the sum of each invoice's net pre-tax price times its delivered share, divided by the sum of delivered shares. Delivered share is the hearing-aid quantity delivered that month divided by the invoice's total hearing-aid quantity, counted line by line. A line with quantity 2 has one delivery date, so it counts in full or not at all. Net price is the active-line total before tax, less that invoice's live sale-attached adjustments. A returned aid takes back its delivered share and its dollars in the month of the return. A closed month's average can change when a later adjustment posts. A TPA fitting's $0 hearing-aid invoice does not qualify. A later adjustment can take an invoice out. Null when there are none. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.atp -->

### Average transaction price (private pay) (`vcp.private-atp`)

<!-- definition: vcp.private-atp -->

The same average as average transaction price, for private-pay hearing-aid invoices only. A private-pay invoice has no managed-care plan on the invoice or a payment. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

Bucket date: delivery date (delivered_at) of the hearing-aid line. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.private-atp -->

### TPA fitting fee (`vcp.tpa-fit-fee`)

<!-- definition: vcp.tpa-fit-fee -->

Fee the provider collects per TPA fitting, before tax and net of live sale-attached adjustments on those fee lines. The bulk of the transaction happens directly between the patient and the payer. Mapped fitting-fee lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA fitting fee when available. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.tpa-fit-fee -->

### TPA add-on services (`vcp.tpa-add-on`)

<!-- definition: vcp.tpa-add-on -->

Additional billable services per TPA patient after the fitting, before tax and net of live sale-attached adjustments on those fee lines, if your arrangement allows it. Mapped add-on lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA add-on when available. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.tpa-add-on -->

### Active database size (`vcp.active-database`)

<!-- definition: vcp.active-database -->

Distinct patients seen in the last 18 months.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.active-database -->

### Database decline (`vcp.decline-rate`)

<!-- definition: vcp.decline-rate -->

The monthly KPI is the pooled share of patients who left the 18-month active set: the sum of those who left, divided by the sum of the prior month's active database. The Planner lever is that monthly ratio annualized over twelve months.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.decline-rate -->

### Provider hours available (`vcp.hours-available`)

<!-- definition: vcp.hours-available -->

Provider hours available for patient care each month.

Bucket date: assignment month. Completion clock: America/Chicago completed month. Grain: hour.

<!-- /definition: vcp.hours-available -->

### Provider hours used (`vcp.used-provider-hours`)

<!-- definition: vcp.used-provider-hours -->

Provider hours currently used for patient care each month.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: hour.

<!-- /definition: vcp.used-provider-hours -->

### Utilization (`vcp.utilization`)

<!-- definition: vcp.utilization -->

Used provider hours divided by available hours. Null when available hours are zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: hour.

<!-- /definition: vcp.utilization -->

### Revenue / provider hour (`vcp.revenue-per-hour`)

<!-- definition: vcp.revenue-per-hour -->

Whole USD of net delivered revenue per available hour. Null when hours are zero or no practice orgs. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For revenue in cents, the four buckets sum to gross revenue minus net revenue, and that identity is checked in cents. Revenue per hour reuses the revenue-cents breakdown for the same scope.

Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit. Completion clock: America/Chicago completed month. Grain: line.

<!-- /definition: vcp.revenue-per-hour -->

### Scheduled patient opportunities (`vcp.patient-opp-scheduled`)

<!-- definition: vcp.patient-opp-scheduled -->

Distinct patients with a mapped testing or test-and-fit visit scheduled in each month who would qualify for the new-patient or repurchase cohort at schedule time (includes no-shows). Patient-level — earliest qualifying hearing-test event that month.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.patient-opp-scheduled -->

### Completed patient opportunities (`vcp.patient-opportunity`)

<!-- definition: vcp.patient-opportunity -->

Sum of completed patient opportunities (new patients plus repurchase opportunities). A hearing-aid line returned before the test day is not a prior purchase, so the repurchase part of this count can change.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.patient-opportunity -->

### Show rate (`vcp.show-rate`)

<!-- definition: vcp.show-rate -->

Kept patient opportunities divided by scheduled patient opportunities for the trailing window. Patient-level cohort; not comparable to appointment-grain test visit counts.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.show-rate -->

### Kept patient opportunities (`vcp.patient-opp-kept`)

<!-- definition: vcp.patient-opp-kept -->

Scheduled patient opportunities whose visit reached arrived, ready, or completed status. Numerator companion to show rate.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.patient-opp-kept -->

### Scheduled testing appointments (`vcp.test-appt-scheduled`)

<!-- definition: vcp.test-appt-scheduled -->

Mapped testing appointments in the window (appointment grain). Includes canceled and still-booked visits. Counts appointments, not distinct patients.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-scheduled -->

### Kept testing appointments (`vcp.test-appt-kept`)

<!-- definition: vcp.test-appt-kept -->

Mapped testing appointments that reached arrived, ready, or completed status. Appointment grain.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-kept -->

### No-show testing appointments (`vcp.test-appt-no-show`)

<!-- definition: vcp.test-appt-no-show -->

Mapped testing appointments with status no_show. Appointment grain.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-no-show -->

### Canceled testing appointments (`vcp.test-appt-canceled`)

<!-- definition: vcp.test-appt-canceled -->

Mapped testing appointments with status canceled. Appointment grain.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-canceled -->

### Testing no-show rate (`vcp.test-appt-no-show-rate`)

<!-- definition: vcp.test-appt-no-show-rate -->

No-show testing appointments divided by scheduled testing appointments. A lower rate is better. Null when none were scheduled.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-no-show-rate -->

### Testing cancel rate (`vcp.test-appt-cancel-rate`)

<!-- definition: vcp.test-appt-cancel-rate -->

Canceled testing appointments divided by scheduled testing appointments. A lower rate is better. Null when none were scheduled.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: appointment.

<!-- /definition: vcp.test-appt-cancel-rate -->

### Opportunistic opportunities (`vcp.opportunistic-opps`)

<!-- definition: vcp.opportunistic-opps -->

Completed patient opportunities whose anchoring hearing test was not on a mapped testing or test-and-fit appointment type.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.opportunistic-opps -->

### Opportunistic closes (`vcp.opportunistic-closed`)

<!-- definition: vcp.opportunistic-closed -->

Opportunistic opportunities with a hearing-aid sale within 90 days of the test, minus close reversals of those opportunities posted in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.opportunistic-closed -->

### Opportunistic close rate (`vcp.opportunistic-close-rate`)

<!-- definition: vcp.opportunistic-close-rate -->

Opportunistic closes after reversals, divided by opportunistic opportunities. Null when there are no opportunities. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.opportunistic-close-rate -->

### Opportunistic share of completed opportunities (`vcp.opportunistic-share`)

<!-- definition: vcp.opportunistic-share -->

Opportunistic opportunities as a percent of all completed patient opportunities in the window. The denominator includes repurchase opportunities, so a returned prior purchase changes it.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.opportunistic-share -->

### Close rate (`vcp.close-rate`)

<!-- definition: vcp.close-rate -->

Share of new opportunities that close to a sale: new patients with a hearing-aid sale within 90 days of their first test, minus close reversals posted in the window, divided by new patients in the window. A sale stays in its test month. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.close-rate -->

### New patient count (`vcp.new-patients`)

<!-- definition: vcp.new-patients -->

Count of patients whose first-ever hearing test at the practice falls in each month of the selected window. Close rate uses this same count as its denominator. The monthly series is the booked TPA and private split of that count. Unmapped and audiogram-only tests count as private.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.new-patients -->

### New TPA patients (`vcp.new-patient-tpa`)

<!-- definition: vcp.new-patient-tpa -->

New patients whose first hearing-test appointment type is mapped to TPA. Unmapped and audiogram-only tests count as private.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.new-patient-tpa -->

### New private-pay patients (`vcp.new-patient-private`)

<!-- definition: vcp.new-patient-private -->

New patients whose first hearing-test appointment type is private-pay or unmapped.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.new-patient-private -->

### Booked TPA, sold private (`vcp.booked-tpa-sold-private`)

<!-- definition: vcp.booked-tpa-sold-private -->

Closed new patients booked as TPA whose qualifying hearing-aid sale was private-pay, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.booked-tpa-sold-private -->

### Booked private, sold TPA (`vcp.booked-private-sold-tpa`)

<!-- definition: vcp.booked-private-sold-tpa -->

Closed new patients booked as private whose qualifying hearing-aid sale was TPA, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.booked-private-sold-tpa -->

### TPA fit rate (`vcp.tpa-fit-rate`)

<!-- definition: vcp.tpa-fit-rate -->

Share of booked-TPA new-patient opportunities that result in a fitting: any hearing-aid close within 90 days, minus close reversals posted in the window, divided by booked-TPA new patients. Measured from appointment-type payer-channel mapping. Unmapped appointment types count as private, so the TPA denominator depends on mapping completeness. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.tpa-fit-rate -->

### Repurchase opportunities (`vcp.repurchase-opportunity`)

<!-- definition: vcp.repurchase-opportunity -->

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.repurchase-opportunity -->

### Repurchase rate (`vcp.repurchase-rate`)

<!-- definition: vcp.repurchase-rate -->

Repurchase rate for the window: repurchase opportunities with a hearing-aid sale within 90 days of the test, minus close reversals posted in the window, divided by repurchase opportunities in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.repurchase-rate -->

### Database repurchase (`vcp.repurchase-rate-monthly`)

<!-- definition: vcp.repurchase-rate-monthly -->

Repurchases divided by the sum of the monthly active-database counts. The Planner lever is that value. This is not the repurchase close rate. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.repurchase-rate-monthly -->

### Tested not sold (`vcp.tested-not-sold-count`)

<!-- definition: vcp.tested-not-sold-count -->

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.tested-not-sold-count -->

### New private-pay opportunities (`vcp.avail-new`)

<!-- definition: vcp.avail-new -->

The KPI is the month's booked private-pay new-patient count. The Planner lever is that count divided by the number of months. Unmapped and audiogram-only tests count as private.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.avail-new -->

### New TPA opportunities (`vcp.tpa-new`)

<!-- definition: vcp.tpa-new -->

The KPI is the month's booked TPA new-patient count. The Planner lever is that count divided by the number of months. TPA patients still take provider time but earn a fitting fee instead of the full transaction price.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.tpa-new -->

### Time / existing patient (`vcp.minutes-existing`)

<!-- definition: vcp.minutes-existing -->

Annual maintenance minutes per existing patient.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.minutes-existing -->

### Existing patients seen (`vcp.existing-patients-seen`)

<!-- definition: vcp.existing-patients-seen -->

Distinct existing patients actually seen in the window. Much smaller than the 18-month active database. The Planner uses it to calibrate existing-visit load.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.existing-patients-seen -->

### Existing seen rate (`vcp.existing-seen-rate`)

<!-- definition: vcp.existing-seen-rate -->

Existing patients seen, annualized as times twelve divided by the number of months, divided by the active database. The Planner may instead solve a residual from measured hours, and it clamps the lever to 0–24. History uses only this count path and does not clamp it.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.existing-seen-rate -->

### Time / helped new patient (`vcp.minutes-new-helped`)

<!-- definition: vcp.minutes-new-helped -->

Total minutes (including follow-ups) spent in the first year with a new patient who was helped. A later return does not move these minutes.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.minutes-new-helped -->

### Time / not-helped new patient (`vcp.minutes-new-not-helped`)

<!-- definition: vcp.minutes-new-not-helped -->

Total minutes spent with a new patient who did not receive help. A later return does not move these minutes.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.minutes-new-not-helped -->

### Time / TPA fitting (`vcp.minutes-tpa-helped`)

<!-- definition: vcp.minutes-tpa-helped -->

Total provider minutes per TPA fitting. In the Planner, this is hydrated from visit time for helped new patients whose qualifying hearing-aid invoice is managed-care when available. A later return does not move these minutes.

Bucket date: visit date (visit_anchor_date). Completion clock: America/Chicago completed month. Grain: patient.

<!-- /definition: vcp.minutes-tpa-helped -->
<!-- definition-registry:end -->
