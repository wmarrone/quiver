# Valuation localStorage (legacy reference)

Quiver’s valuation UI has **never** shipped to production with the keys below. This document exists only as a **reference** for anyone comparing against the older Acquisitions-style app or local dev data.

Current keys (use these in code and browsers):

- `valuation_overrides_{small|large|multi}` — JSON `Overrides` (string-coded `assumptions`, `rates`, `fixed`, `roles`)
- `valuation_pnl_{small|large|multi}` — JSON `PnlSummaryState` (`improvement`, `proForma`)
- `valuation_epa_multipliers` — JSON array of numbers

There is no version sentinel or automatic migration of older keys; dev-only legacy shapes are documented below for reference.

## Legacy `parameter_*` numeric id → typed overrides

Legacy blobs used stringified numeric keys (e.g. `"40"`) in JSON. The new shape maps them as follows.

| Legacy id | New path                              |
| --------- | ------------------------------------- |
| 2         | `rates.battery_sales`                 |
| 3         | `rates.accessory_sales`               |
| 4         | `rates.earmold_sales`                 |
| 5         | `rates.repair_sales`                  |
| 8         | `rates.battery_cogs`                  |
| 9         | `rates.accessory_cogs`                |
| 10        | `rates.earmold_cogs`                  |
| 11        | `rates.repair_cogs`                   |
| 12        | `rates.shipping_cogs`                 |
| 14        | `rates.payroll_taxes`                 |
| 16        | `rates.health_insurance`              |
| 17        | `fixed.digital_marketing`             |
| 18        | `fixed.newspaper_marketing`           |
| 19        | `fixed.seminars_marketing`            |
| 20        | `fixed.google_reviews_marketing`      |
| 21        | `fixed.rent_cam`                      |
| 22        | `fixed.utilities`                     |
| 23        | `fixed.telephone_internet`            |
| 24        | `fixed.accounting`                    |
| 25        | `fixed.legal`                         |
| 26        | `fixed.bad_debt`                      |
| 27        | `fixed.bank_fee`                      |
| 28        | `fixed.charities_contributions`       |
| 29        | `fixed.computer_web_services`         |
| 30        | `fixed.credit_card_fees`              |
| 31        | `fixed.dues_subscription`             |
| 32        | `fixed.entertainment_meals`           |
| 33        | `fixed.insurance_liability`           |
| 34        | `fixed.insurance_workers_comp`        |
| 35        | `fixed.travel_lodging`                |
| 36        | `fixed.office_expense`                |
| 37        | `fixed.postage_shipping`              |
| 38        | `fixed.repairs_maintenance`           |
| 39        | `fixed.taxes_licenses`                |
| 40        | `assumptions.patients_per_month`      |
| 41        | `assumptions.binaural_rate_pct`       |
| 42        | `assumptions.ha_asp`                  |
| 43        | `assumptions.ha_cogs_per_unit`        |
| 46        | `assumptions.tpa_patients_per_month`  |
| 47        | `assumptions.tpa_binaural_rate_pct`   |
| 48        | `assumptions.tpa_dispense_fee`        |
| 49        | `assumptions.revenue_improvement_pct` |
| 50        | `assumptions.cogs_improvement_pct`    |
| 51        | `roles.provider.annualSalary`         |
| 52        | `roles.provider.commissionPct`        |
| 53        | `roles.tech.annualSalary`             |
| 54        | `roles.tech.commissionPct`            |
| 55        | `roles.office_manager.annualSalary`   |
| 56        | `roles.office_manager.commissionPct`  |

## Legacy `pnlsummary_*` row keys → `PnlSummaryState`

| Legacy key | Field                               |
| ---------- | ----------------------------------- |
| 1          | `improvement.revenueDelta`          |
| 2          | `proForma.cogs`                     |
| 4          | `improvement.payrollSavings`        |
| 5          | `improvement.marketingSavings`      |
| 6          | `improvement.rentSavings`           |
| 7          | `improvement.otherOpexSavings`      |
| 10         | `improvement.revenueImprovementPct` |
| 12         | `proForma.cogsPct`                  |

## Legacy EPA key

- Old: `epaMultipliers`
- New: `valuation_epa_multipliers`
