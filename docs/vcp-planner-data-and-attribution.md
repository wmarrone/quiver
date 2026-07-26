# VCP Planner — data sources and location attribution

Audience: practice owners, operators, product, and investors who need to understand **where planner numbers come from** and **how they are assigned to a location**—not how the SQL is written.

For engineering latency, indexes, and the nightly precompute, see [VCP Planner performance](./vcp-planner-performance.md).

---

## Purpose and base unit

Every VCP Planner metric is measured at a **location, per calendar month**.

- A **practice** total is the sum of its locations (for money and units) or a no-double-count rollup of its patients (for patient counts).
- A **holding group** total is the sum of its practices.

The planner UI may still show practice-level cards today; underneath, the base unit of measurement is location + month so site-level views can be added later without changing the math.

---

## Where the data comes from

Planner actuals are derived from the practice’s **EHR** data after it is synced into Quiver’s clinical data repository:

| Business source                                           | What we use it for                                                                                                    |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Billing** (invoices and line items)                     | Revenue, units sold, average transaction price (ATP), TPA fit / add-on fees                                           |
| **Scheduling / visits** (appointments and visit outcomes) | Hearing-test cohorts, patient opportunity, tested-not-sold, active database, decline, visit time, used provider hours |
| **Provider schedules / hours**                            | Hours available (provider capacity at each location)                                                                  |

Source-of-truth and sync detail for operators: [Suno CDR patient sync](./suno-cdr-patient-sync.md) and [Clinical data repository operations](./clinical-data-repository-operations.md).

We do **not** invent planner numbers from spreadsheets or manual entry. If a visit or invoice never synced—or synced without a location—the planner can only reflect what is in the repository.

---

## How each metric is attributed to a location

| Metric                                          | Counted at the location where…                                                                                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Revenue**                                     | …the invoice was issued (location on the invoice).                                                                                                                                                           |
| **Units / TPA unit mix**                        | …the invoice for the hearing-aid line was issued.                                                                                                                                                            |
| **Average transaction price (ATP)**             | Same invoice location. Practice ATP is a **pooled** average (all dollars ÷ all qualifying invoices), not an average of per-site averages.                                                                    |
| **TPA fit fee / add-on revenue**                | …the fee invoice was issued.                                                                                                                                                                                 |
| **Hours available**                             | …the provider was scheduled / assigned for capacity.                                                                                                                                                         |
| **Used provider hours**                         | …the visit took place (location on the visit). Minutes are additive per visit.                                                                                                                               |
| **Visit time** (avg minutes spent)              | …the patient was **most recently seen** in the planner window (“last seen”). Practice averages are **pooled** (all minutes ÷ all patients in the bucket), not an average of per-site averages.               |
| **New patients**                                | …the patient had their **first qualifying hearing test that month**.                                                                                                                                         |
| **Repurchase opportunity**                      | …the patient had their **first qualifying hearing test that month** (and met repurchase rules).                                                                                                              |
| **Patient opportunity (scheduled / completed)** | …the patient’s **earliest qualifying hearing-test appointment that month** was scheduled.                                                                                                                    |
| **Tested not sold (TNS)**                       | Same earliest-test attribution as the opportunity / cohort for that month.                                                                                                                                   |
| **Close rate**                                  | …the patient had their **first qualifying hearing test** that defines the close-rate denominator (lifetime first test falling in the planner window). Practice rate is pooled closers ÷ pooled new patients. |
| **New-patient channel / TPA close rate**        | Same first-test location as close rate (booked channel on that appointment type).                                                                                                                            |
| **Repurchase rate**                             | …the repurchase cohort member’s earliest qualifying hearing test that month (`rpt_org_monthly_cohort_member.location_id`). Practice rate is pooled.                                                          |
| **Active database**                             | …the patient was **most recently seen** in the 18-month lookback (“last seen”).                                                                                                                              |
| **Active database decline**                     | …the patient was last seen in the **prior** lookback window (then fell out of the current window).                                                                                                           |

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
- The share is measured from your own data (existing patients seen ÷ active database), so the projection's **Current** line reconciles with your **real used hours** instead of assuming full saturation.
- The load still grows as the database grows over the projection, and lowering **Time / existing patient** still frees capacity — it remains a live efficiency lever.

For practices modeled in the Calculator (no synced actuals), the share defaults to 100% (every database patient seen once/year), which matches the original model.

---

## Unattributed data

Sometimes a visit or invoice arrives from the EHR **without a location**. Those rows are still included in practice totals so nothing is dropped from the ledger. They are grouped under an **Unattributed** bucket (internally a sentinel location) rather than assigned to a real site.

If Unattributed is large, that usually means upstream location mapping in the EHR sync needs attention—not that the planner is discarding revenue or patients.

---

## Freshness

- Trailing windows (**T3** / **T12**) cover **completed calendar months** in UTC.
- The **current in-progress month** is not the focus of those horizons; when it appears elsewhere, treat it as **partial** until the month closes and sync catches up.
- After a location-attribution change or a historical recompute, numbers for past months can shift once membership is rebuilt with location—practice totals should still reconcile.

---

## Worked example

**Alex** is a patient of River Hearing (two sites: North and South).

1. On March 3, Alex completes a first hearing test at **North**.
2. On March 20, Alex returns for a follow-up visit at **South**.
3. On March 22, Alex is sold hearing aids on an invoice tagged to **South**.

For **March**:

- **New patient** (and related opportunity / TNS logic keyed off that first test) attributes Alex to **North**—the earliest qualifying hearing test that month.
- **Revenue / units** from the March 22 sale attribute to **South**—the invoice location.
- **Active database** at month-end attributes Alex to **South**—the most recent visit in the lookback.
- **Visit time** (if Alex is in the trailing window) attributes Alex’s summed visit minutes to **South**—last seen in the window—and those minutes enter the practice average via pooled sum-minutes ÷ sum-patients.

River Hearing’s practice new-patient count still includes Alex once. North’s new-patient total includes Alex; South’s does not. South’s revenue includes the sale; North’s does not.

---

## Related docs

- [VCP Planner performance](./vcp-planner-performance.md) — engineering companion (latency, indexes, nightly precompute). Attribution is measured at location + month, but the precomputed snapshot is stored per trailing horizon, because window metrics classify a patient once over the whole window and so are not month-additive.
- [Suno CDR patient sync](./suno-cdr-patient-sync.md) — how patient / visit / billing data lands in Quiver.
- [Clinical data repository operations](./clinical-data-repository-operations.md) — operator runbook for the CDR.
