# Specs-main — Product Feature Specs

**Repo path:** `Software/GitHub Code/Specs-main`

The `Specs-main` tree is a set of short markdown feature notes. It is **not** exhaustive — large parts of the implemented prototype (Hear Number, Equilibrium, Care Report, Bullseye, Acquisitions, Admin, Clinics, Auth) are **not** covered. What it does describe are the dashboard, database (patient book), mapping, and smart scheduler surfaces — mostly at a high level with axis definitions.

This document consolidates them into a single reference.

---

## 1. Users and roles (`users.md`)

Defines six roles. These names also appear in the prototype's `role` / `role_permission` data model:

- **Admin** — edit sensitive system config and user permissions
- **Config** — edit specific configurations or internally-kept data
- **Provider** — audiologist, located in a clinic
- **In Clinic** — anyone in a clinic (includes **Patient Care Coordinators / PCC**)
- **Manager** — responsible for multiple clinics; typically not on-site. Scale ranges from regional to executive.
- **Power User** — small group (dev-adjacent); exposed to complex functionality and beta instances

Notes:

- Providers and In-Clinic both see patients in-clinic.
- Config users are more likely Manager or Power User.
- Manager spans Regional → Brand → executive.

This directly informs the **`role`** table + **`ui_section.access_level`** gating in the code.

## 2. Module catalog

### Clinic Dashboard (`dashboard-clinic/`)

**Intent:** Single-clinic, in-clinic view of today vs monthly target.

#### `feature-metrics-dotplot.md` — Metrics Dotplot

- Decomposes **revenue per scheduled appointment** into subcomponents.
- **Show Rate**, **Treatable Rate** (may be omitted in v1), **Close / Help Rate**, **Price**, **Revenue per Appointment**.
- **New vs Existing** patient toggle (default New); future **TPA / non-TPA** toggle.
- **X-axis:** shared scale for percentages, separated scales for different units.
- **Revenue per appointment** row at the bottom.
- **Grey dots** = past months; **colored dot** = current month.

#### `feature-price-histogram.md` — Price Histogram

- Distribution of current-month **sale prices**.
- Historical price + target price (from parameter-level goals / improvement planning) shown as vertical marks.
- Pure histogram on the x-axis.

#### `feature-revenue-time-series.md` — Revenue Time Series

- **X-axis:** **business days left in month**, counting down from ~22 to 0.
- **Y-axis:** cumulative monthly revenue.
- **Grey lines** = prior months; current month highlighted.
- **Horizontal dashed grey line** = monthly target.

### Managerial Dashboard (`dashboard-managerial/`)

**Intent:** Multi-clinic / company-level analogue.

#### `feature-revenue-time-series.md`

- "Like the clinic version", aggregated across clinics in the current dashboard filter.

#### `feature-target-size-scatterplot.md` — Target vs Size Scatter

- Compare clinic scale to forecast vs target.
- **X-axis:** clinic **size** — definition TBD; suggested start: **trailing-twelve-month monthly average revenue**. User may eventually toggle.
- **Y-axis:** `(current-month-predicted) / target`.
- **Horizontal grey dotted line** at `y = 1.0`.
- This **maps directly** to `EQApp-dev`'s `targetSizeScatterplot` component (which currently reads a static CSV — see `40-eqapp.md`).

### Database (patient book) (`database/`)

**Intent:** Existing-patient population views for Clinics and Managers.

#### `feature-summary.md`

- **Standard of Care** panel: total patients, **Effective Patients** (Σ probability-not-lost, ≤ total patients; naming not finalized), **six-month bins** by time since last seen (placeholder until SoC finalized).
- **Fit-to-Target** panel: **Within / Outside Target Range** based on **real-ear measurements vs real-ear targets**.

#### `feature-time-series.md`

- Effective Patients over time.
- **X-axis:** date. **Y-axis:** Effective Patients in the DB.

### Mapping (`mapping/`)

**Intent:** Interactive US map with overlays.

#### `feature-census-data.md`

- Low-level **census data** at **census-tract** granularity, with **age categories** (`55+`, `55–65`, `65+` — whatever the data supports) and **gender breakdown** ("gener" in the file is a typo).

#### `feature-competitors.md`

- **Get Competitor Locations** button only visible when the map is zoomed in enough to search comprehensively.
- **Google Maps API** search for competitors.
- **Human-curated mapping table** from raw search terms to canonical competitor names (e.g. "Miracle Ear", "Miracle E." → **Miracle Ear**).
- **Costco** etc. as first-class chains.
- **Other** bucket for audiology businesses not in the table.
- Future: Google Business IDs / enrichment.

This maps to `EQApp-dev`'s `CompetitorsMap.tsx`, which currently uses `public/competitors.json` (Google Places–shaped JSON) as a fixture.

### Smart Scheduler (`smart-scheduler/`)

**Intent:** **Revenue management** for scheduling — preserve calendar capacity for new patients, intelligently place lower-revenue appointments (existing patients, TPA).

- Focus: **in-clinic, day-to-day**.
- Other scheduling analyses (longitudinal, cross-clinic) live elsewhere.
- No formal algorithm specified.

### Smart Scheduler Model View (`smart-scheduler-model-view/`)

**Intent:** Expose the scheduler's **internal estimated quantities and functions** for inspection.

- Audience: **Power Users** / **developers**.
- Purpose: debugging, refinement, transparency.
- No screens or acceptance criteria.

## 3. Synthesis

### Module → EQApp surface mapping

| Spec module                | EQApp route                  | Match quality                                                                                                             |
| -------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Clinic Dashboard           | `/`                          | Strong (matrixDotPlot, trajectoryPlot, priceHistogram; target-size scatter lives here despite being a managerial concept) |
| Managerial Dashboard       | `/` (same page, aggregated)  | Partial — the target-size scatter is present; the managerial revenue time series is not a separate chart                  |
| Database                   | none                         | **Not implemented** in EQApp                                                                                              |
| Mapping — Census           | none                         | **Not implemented**                                                                                                       |
| Mapping — Competitors      | `/clinics` → Competitors tab | Present; no curated mapping table, no Google Places search, fixture-driven                                                |
| Smart Scheduler            | `/scheduler`                 | Stub only — empty events array                                                                                            |
| Smart Scheduler Model View | none                         | **Not implemented**                                                                                                       |

### Product surfaces the specs do **not** cover

These exist in the prototype code and must be specified in the new planning set:

- **Hear Number** — the audiogram / hear-score / Care Report / Bullseye / PDF feature cluster
- **Equilibrium** — the 12-period simulation workflow (inputs, parameters, charts, scenarios)
- **Acquisitions** — the P&L / valuation tool
- **Admin** — user management, role assignment, daily-data generator
- **Clinics workspace** — clinic + staff + staff-clinic + eqData2 editing
- **Identity** — email-first sign-in and domain-routed SSO (already covered in `system-architecture.md`)
- **Care Report** / **VCP** / **Bullseye** / **Intake form** — mentioned in `planning/context/problems-and-solutions.md` but not in Specs-main

### Unfinished elements in the specs themselves

- Metrics dotplot: Treatable Rate may drop in v1; TPA toggle deferred.
- Target-vs-size scatter: x-axis definition is explicitly TBD.
- Database summary: **Effective Patients** is a placeholder name; six-month bins are placeholder buckets.
- Mapping census: depends on external tract-level data source (not selected).
- Competitors: zoom threshold is described qualitatively only.
- Smart Scheduler Model View: one paragraph total; no screens, metrics, or acceptance criteria.
- Dashboard pages do not discuss empty / error / loading states.
