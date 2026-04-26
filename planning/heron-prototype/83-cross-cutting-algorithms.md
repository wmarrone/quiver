# Cross-cutting: Algorithms and Formulas

The prototype encodes several clinical and financial algorithms. This document records them as implemented, independent of the .NET hosting.

---

## 1. Equilibrium simulation

The core "Equilibrium" analysis wraps a closed-source package `EQEngine.Lib` (0.0.5, referenced by `Equilibrium.Services`). The service exposes two model call patterns plus a chart-data call.

### 1.1 Inputs

**`EqInputModel`** (extends `ClassParameters`):

- `AvailableNew` — available new-patient volume
- `NewHelpRate` — percentage (as fraction 0–1 after `GetInputData` divides by 100)
- `ExistingLossRate` — fraction 0–1
- `ExistingRepurchaseRate` — fraction 0–1
- `Price` — average revenue per purchase
- `TimeNewHelped` — per-visit hours
- `TimeNewNotHelped` — per-visit hours
- `TimeExisting` — per-visit hours
- `Capacity` — annual capacity
- `ExistingPopulation` — size of existing book
- `Type` — `PP` / `TPA` / anything else (treated as `Both`)

**`SimInputModel`** (for DB-driven simulation):

- `Type` — payment stream selector
- `ClinicIds` — comma-separated clinic ids

### 1.2 `GetSimulatedData(EqInputModel)`

Mixed single-input simulation:

1. If `Type == "PP"` or `"TPA"`: that stream receives the full parameters; the other stream is zeroed (effectively).
2. Otherwise: split the single input into **PP = 0.94 ×** each rate / price / time field and **TPA = 0.06 ×**. A hard-coded **94% private-pay mix** assumption.
3. Build `Model2.Parameters(PPClass, TPAClass, Capacity, ppPercent = 94f)` — note the `ppPercent` argument is **hard-coded 94**, independent of the split above.
4. `Model2.simulate(parameters, 12)` → `metricsArray` of length 12 (monthly periods) + a `stateArray` (unused in C#).
5. Result shape: `SimResponseModel` with `privatePay.metricsArray[*].new/existing = { seen, sold, revenue, time }`.
6. Collapse: if `Type` is `TPA` or `PP`, return only that side; otherwise **sum** `new` and `existing` metrics (seen / sold / revenue / time) across both sides per period.

### 1.3 `GetSimulatedData2(type, clinicIds, ctx)` — DB-driven

1. Load `EqData2Model` rows for the tenant (optional clinic filter).
2. If `type` is `PP` **or** `Both`: compute averaged inputs from `EqData.GetEqParameters("PP", ctx)`.
3. If `type` is `TPA` **or** `Both`: same for TPA. **(!)** Sequential `if`s mean `Both` **overwrites** the earlier averaged state with the later one (an implementation bug).
4. Capacity: `eqData2.FirstOrDefault()?.annual_capacity ?? 0`.
5. `ppPercent` from the averaged params.
6. `Model2.Parameters(PP, TPA, capacity, ppPercent)` → `Model2.simulate(..., 12)`.

### 1.4 `GetChartData(EqInputModel)`

Uses `Model1.Parameters` + `Model1.simulate(params, 12)` (single-parameter model). For each of 12 periods, builds `[totalSeen, totalRevenue, totalSold] = new + existing`. Passes through `Plots.createScatterplot(dataArrays, lastPeriodArray, dimX=0, dimY=1)` to produce Plotly-ready JSON.

### 1.5 Derived inputs from `eq_data_2`

`EqData.GetEqParameters(type, ctx)` builds `EqLocationInputModel[]` from `EqData2Model` rows mapped to `EqDataModel` by type. Formulas:

```
eplr = ((existing - remaining) - lost) / (existing - remaining)     if denom > 0 and lost > 0

ExistingLossRate  = (1 - max(eplr, 1e-10) ^ 0.2) * 100               if same conditions, else 0

NewHelpRate        = (new_patient_purchase_count / new_patient_appt_count) * 100
ExistingRepurchaseRate = (existing_patient_purchase_count / existing_patient_count) * 100
Price              = total_purchase_amount / total_purchase_count
TimeNewHelped      = new_patient_help_hours / (new_patient_appt_count) … (hours per visit)
TimeNewNotHelped   = new_patient_no_help_hours / …
TimeExisting       = existing_patient_hours / …

Capacity           = annual_capacity
ExistingPopulation = existing_patient_count
PPPercent          = pp_percent (from clinic join)
```

All rate fields are **divided by 100** before being passed to `Model2.Parameters` (`GetInputData`).

### 1.6 `AverageEqParams`

Aggregates a list of `EqLocationInputModel` into one "average" input: sums for `AvailableNew`, `Capacity`, `ExistingPopulation`, `Target`, `ActualRevenueT12M`, `PastYearNetRevenue`; averages `NewHelpRate`, `ExistingLossRate`, `ExistingRepurchaseRate`, `PPPercent`, `Price`, and the three time fields (with null guards).

### 1.7 Reference client-side simulator (`EQApp-dev/context/equilibrium.js`)

Used when the backend is not called. Approximate behavior:

- **Monthly churn from annual rate**: `1 - (1 - annual)^(1/12)`.
- **Capacity split search**: `newCapacityRatio` scans `[0, 1]` step `0.05`.
- Each month: cap new/existing visits from capacity hours ÷ time-per-visit; new sales, repurchase cohort `base / 36`, coverage-driven **extra churn** `baseChurn * (1 - coverage) * churnPenalty`.
- **Objective**: `revenuePriority * targetAch + retentionPriority * avgCoverage + targetPriority * targetAch`. Final score scaled 0–100.
- `EQ_WEIGHTS` constant holds the weights.

This is the only in-repo reference for the simulation shape, since `EQEngine.Lib` itself is a binary dependency.

---

## 2. Hear Score (Hearscore.cs)

Weighted-PTA audiometric score computed per ear and combined.

### 2.1 Configuration

```
HearScoreConfig = [
  { frequency:  250, upper, lower, weight:  3 },
  { frequency:  500, upper, lower, weight:  4 },
  { frequency: 1000, upper, lower, weight:  8 },
  { frequency: 2000, upper, lower, weight: 11 },
  { frequency: 4000, upper, lower, weight:  7 },
  { frequency: 8000, upper, lower, weight:  6 },
]
```

`upper` / `lower` are dB thresholds (full bounds are in the source). Weights give 1–2 kHz the highest sensitivity.

### 2.2 Per point

`CalculateIntersection(intensity, frequency)`:

```
if intensity <= upper: intersection = 1
if intensity >= lower: intersection = 0
otherwise:             intersection = (lower - intensity) / (lower - upper)   // in [0, 1]
```

### 2.3 Per ear

For each frequency in `HearScoreConfig`:

- Look up the measured intersection for that frequency on that ear.
- Add `intersection * weight` to the running numerator.
- Add `weight` to the running denominator **once per config frequency** (not per duplicate point).

Then:

```
rawScore = numerator / denominator           // in [0, 1]
earScore = floor(rawScore * 10, min=1)        // in [1, 10]
```

### 2.4 Overall score

```
if both earScores > 0: overallScore = ceil((leftEarScore + rightEarScore) / 2)
else:                  overallScore = whichever ear has a score
```

### 2.5 Output

```
HearscoreResponseModel {
  status: 200 | 500,
  StatusMessage: string,
  Data: { Left, Right, Overall }
}
```

### 2.6 Discrepancy with EQApp client-side hear score

`EQApp-dev/ui/components/hearNumber/hearingScoreUtils.ts` implements a **different** algorithm:

- Uses **PTA4** at **500, 1000, 2000, 4000 Hz** only (no 250, 8000).
- Per ear: `100 - (avgPTA / 120) * 100`, clamped 0–100, rounded.
- Overall: `(better * 5 + worse * 1) / 6`, rounded.
- Different scale (0–100 vs 1–10), different weighting, different inputs.

The two algorithms are not equivalent: different frequency sets, different scale, different weighting.

---

## 3. Audiogram generator

`EqAnalysis.GetAudiogram(int age)` uses `EQEngine.Lib.Audiology`:

1. Randomize `severity ∈ [0, 1)` and `noiseDamage ∈ [0, 1)`.
2. `Audiology.simulateAudiogram(age, severity, noiseDamage)` for left and right ears.
3. `Audiology.calculateSII(audiogram) * 100` for per-ear SII.
4. `Audiology.calculateRealEarTargets(audiogram)` for targets.
5. Overall SII = `ceil((leftSII + rightSII) / 2)`.
6. Return `{ audiogram: { left, right }, sii: { left, right, overall }, target: { left, right } }`.

Demo-only. No real clinical data source is wired behind it.

---

## 4. Acquisitions — P&L and valuation

All logic is client-side in `Acquisitions-dev/src/hooks/useParameterCalculation.ts`. Parameter metadata comes from `GET /Parameter/GetParametersWithSchema`; overrides live in `localStorage` keyed by `parameter_${locationSize}`.

### 4.1 Resolution

`getValue(parameter_id, isPercent?)`:

1. Find the parameter row in the loaded set.
2. Default: `param.small` or `param.large` depending on selected `locationSize` (for `multi`, see step 4).
3. Override: `parameterValues[id]` (Amount branch uses numeric key; Percentage branch uses string key — **(!)** consolidate).
4. When `locationSize == "multi"`:
   - If `isPercent === true`: never multiply.
   - If `parameter_id ∈ {42, 43, 48}`: never multiply.
   - If user has edited the value (`isUserEdited`): treat as already-totaled — do not multiply.
   - Otherwise: multiply `base * locationCount`.
5. Percentage vs Amount: `type === "Percentage"` uses the override as percentage points; `Amount` uses the override as the monthly value.

Salaries (`parameter_id ∈ {51, 53, 55}`) are stored as annual. `getSalaryMonthlyValue = annual / 12`.

### 4.2 Revenue components

```
patient      = getValue(40)
asp          = getValue(42, true)
binauralRate = getValue(41, true) / 100
HASales      = patient * asp * binauralRate * 2

batterySales = HASales * getValue(2,  true) / 100
accessories  = HASales * getValue(3,  true) / 100
earmolds     = HASales * getValue(4,  true) / 100
repairs      = HASales * getValue(5,  true) / 100

tpaPatient   = getValue(46)
dispenseFee  = getValue(48, true)
brTPA        = getValue(47, true) / 100
serviceCost  = tpaPatient * dispenseFee * brTPA * 2

getTotalRevenue() = HASales + serviceCost + batterySales + accessories + earmolds + repairs
```

### 4.3 COGS components

```
haCogs   = getValue(43, true)                       // percentage
HARevnue = haCogs * patient * binauralRate * 2       // (!) spelling "HARevnue" in code

shipping      = HARevnue * getValue(12, true) / 100
batteryCOGS   = batterySales * getValue( 8) / 100
accessoryCOGS = accessories  * getValue( 9) / 100
earmoldCOGS   = earmolds     * getValue(10) / 100
repairCOGS    = repairs      * getValue(11) / 100

getTotalCogs() = HARevnue + batteryCOGS + accessoryCOGS + earmoldCOGS + repairCOGS + shipping
```

### 4.4 Payroll

```
providerSalary = getSalaryMonthlyValue(51)
techSalary     = getSalaryMonthlyValue(53)
officeSalary   = getSalaryMonthlyValue(55)
baseSalary     = providerSalary + techSalary + officeSalary

providerCommision = totalRevenue * getValue(52) / 100   // (!) "Commision" in code
techCommision     = totalRevenue * getValue(54) / 100
officeCommision   = totalRevenue * getValue(56) / 100

payrollTaxes = baseSalary * getValue(14) / 100
insurance    = baseSalary * getValue(16) / 100

getTotalPayroll() = baseSalary + payrollTaxes + insurance
                  + providerCommision + techCommision + officeCommision
```

### 4.5 Other buckets

```
getTotalMarketing() = getValue(17) + getValue(18) + getValue(19) + getValue(20)
getTotalRent()      = getValue(21) + getValue(22) + getValue(23)
getOtherExpenses()  = sum(getValue(i) for i in 24..39)
```

### 4.6 `calculateMonthlyValue(parameter_id)` — specific-id mapping

Selected cases (see `useParameterCalculation.ts` for full):

| `parameter_id` | Expression                                             |
| -------------- | ------------------------------------------------------ |
| 1              | `HASales`                                              |
| 2–5            | `HASales * getValue(id, true) / 100`                   |
| 6              | `serviceCost`                                          |
| 7              | `HARevnue`                                             |
| 8–11           | component COGS as fraction of corresponding sales      |
| 12             | `shipping`                                             |
| 13             | `providerSalary + officeSalary`                        |
| 14             | `(providerSalary + officeSalary) * getValue(14) / 100` |
| 15             | sum of three commissions                               |
| 16             | `(providerSalary + officeSalary) * getValue(16) / 100` |
| 41, 47         | return the percentage value directly (display use)     |
| 44             | `(asp - haCogs) / asp * 100` (margin-like)             |
| 45             | `grossProfit / totalRevenue * 100`                     |
| 51–56          | individual salary or commission line                   |
| default        | `0`                                                    |

### 4.7 Valuation

Client-side on `acquisitionSummary.tsx`:

```
EPA multiples (default [5,6,7,8,9,10])
Purchase price at multiple m  = m * preAcquisitionEBITDA
Implied RPA (revenue multiple pre-acq) = purchasePrice / preAcquisitionRevenue
Implied RPF (revenue multiple pro forma) = purchasePrice / proFormaRevenue
```

Multiples list persists to `localStorage` key `epaMultipliers`.

---

## 5. Clinic Data Generator

`Equilibrium.Services.ClinicDataGenerator` creates synthetic per-day rows for `clinic_daily_data`.

### 5.1 Entry points

- `CreateClinicData(year, clinicId, ctx)` — iterate months Jan → `endMonth` (`endMonth = 12` if past year, else current month). For each month call `GenerateMonthData`.
- `CreateClinicDataByDateRange(req, ctx)` — iterate inclusive dates in `req.from_Date..req.to_Date`, skipping weekends.

### 5.2 Per-business-day

1. `remaining_business_days` — count Mon–Fri from tomorrow to month-end (year mode) or to `req.to_Date` (range mode).
2. `scheduled`:
   - year mode: `Random.Next(0, 9)` → 0–8 uniform.
   - range mode: uniform `[req.scheduled.min, req.scheduled.max]`.
3. `completed` = `PercentageOf(scheduled, min%, max%)`:
   - year mode: min 20, max 90.
   - range mode: uses `req.completed.min` / `.max` as **percent bounds** (note: `RangeModel` is reused for percentages, not counts).
4. `hear_loss` = `PercentageOf(completed, ...)`. Year mode 30–80; range uses `req.hear_loss` as percent bounds.
5. `purchased` = `PercentageOf(hear_loss, ...)`. Year mode 50–85; range uses `req.purchased` as percent bounds.
6. `avgPrice` = uniform `[1500, 2200]`, 2 dp.
7. `revenue` = `purchased * 2 * avgPrice`.
8. `device_count` = `purchased * 2`.
9. `monthly_target` = set only in range mode from `req.monthly_target` (rounded 2 dp).

### 5.3 Persistence

`ClinicDailyDataRepository.InsertClinicDailyDataBulkJson` calls PostgreSQL function `fn_insert_clinic_daily_data_bulk(jsonb)` or stored procedure `sp_insert_clinic_daily_data(jsonb, ...)`.

`Random` is **not seeded** — runs are not reproducible.

---

## 6. Completeness observations

How close each algorithm is to a specified, self-contained implementation in the prototype (description only — independent of whether any of this is carried forward).

| Algorithm                                             | Location                                                               | State in the prototype                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Equilibrium simulation core                           | `EQEngine.Lib` 0.0.5 (closed-source NuGet)                             | **Not self-contained.** The math lives inside a binary dependency; no source in this repo. `EQApp-dev/context/equilibrium.js` is a structurally similar client-side reference.                                                                                                                                                                  |
| Derived inputs (`GetEqParameters`, `AverageEqParams`) | `EQService-dev/Services/EqData.cs`                                     | Self-contained aggregation formulas over `eq_data_2`. See §1.5 / §1.6. Affected by the `type == "Both"` overwrite bug in `GetSimulatedData2` (see `90-migration-notes.md` §2).                                                                                                                                                                  |
| Hear Score                                            | `EQService-dev/Services/Hearscore.cs`                                  | **Self-contained and specified.** Weighted-PTA algorithm with full configuration (`HearScoreConfig`, per-point formula, per-ear formula, overall formula). Not currently reachable over HTTP in the prototype (see `90-migration-notes.md` §2). A second, different PTA4-based algorithm exists in the SPA (`hearingScoreUtils.ts`).            |
| Audiogram generator                                   | `EQService-dev/Services/EqAnalysis.GetAudiogram`                       | Wraps `EQEngine.Lib.Audiology`. Demo-only; randomized inputs; not self-contained.                                                                                                                                                                                                                                                               |
| Acquisitions `useParameterCalculation`                | `Acquisitions-dev/src/hooks/useParameterCalculation.ts`                | **Self-contained.** All revenue, COGS, payroll, marketing, rent, other, and per-parameter formulas are in one hook. Uses `parameter` + `parameter_schema` as the metadata source and `localStorage` for overrides. Known identifier typos (`HARevnue`, `Commision`) and mixed key types for `parameterValues` (see `90-migration-notes.md` §2). |
| Acquisitions valuation                                | `Acquisitions-dev/src/pages/acquisitionSummary.tsx`                    | **Self-contained.** EPA multiple × pre-acquisition EBITDA → purchase price; implied revenue multiples. Multiples persist to `localStorage` under `epaMultipliers`.                                                                                                                                                                              |
| Clinic Data Generator                                 | `Equilibrium.Services/ClinicDataGenerator` + `clinic_daily_data` table | Self-contained. Randomized business-day generator with uniform bounds on scheduled / completed / hear-loss / purchased. Non-reproducible (`Random` not seeded). Writes via Postgres bulk function / stored procedure.                                                                                                                           |

Items flagged in the question prompt as "appear complete and functional" from the prototype inspection: `eq_parameter`, `eq_data_2`, `clinic_daily_data` (schemas), Hear Score (`Hearscore.cs`), Acquisitions calculation engine (`useParameterCalculation.ts`), and `parameter` / `parameter_schema` (Acquisitions). The descriptive content above reflects that assessment.
