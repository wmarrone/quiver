# QVR-79 research brief

Research only. This page recommends. It does not choose Mark's open questions, and it does not change application code.

The card asks for three process guardrails: numbered acceptance criteria before a card can enter planning, a feedback path when implemented code diverges from the plan, and one definition registry that VCP plan-tracking metrics and the financial Practice and Portfolio dashboards (`/financial/practice`, `/financial/portfolio`) both use. The example term is "new patient."

This file is a research note. It is outside the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts` lines 5–6 require a deliberate entry). It is a live contract for neither product.

## 1. What exists today

### Plan files

Nine plans sit under `.cursor/plans/`. Eight open with a filled `name`, `overview`, and `todos`. `.cursor/plans/staff_and_employment_module_a2d533fd.plan.md:2` sets `name: ""` in a first frontmatter block; a second block at line 8 carries the real name. There is no shared acceptance-criteria schema, no rulings table required by a template, and no machine-readable `files:` or `criteria:` list.

| Plan | Title |
| --- | --- |
| `.cursor/plans/feat_24_inc_002_bullseye_default_chart.plan.md:17` | FEAT-24 Increment-002 |
| `.cursor/plans/feat_51_inc_001_agent_mcp.plan.md:23` | FEAT-51 Increment-001 |
| `.cursor/plans/portfolio_work_surface_d564f9c3.plan.md:23` | Portfolio work surface |
| `.cursor/plans/noah_es_harvest_8cff1f19.plan.md:29` | FEAT-50 Increment-002 |
| `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:29` | QVR-69 audiogram parser |
| `.cursor/plans/feat_50_cert_followup.plan.md:32` | FEAT-50 cert follow-up |
| `.cursor/plans/vcp_plan_timeframes_ef57de28.plan.md:32` | VCP plan timeframes |
| `.cursor/plans/noah_es_webhooks_7386c0a5.plan.md:35` | Increment-003 NOAH ES webhooks |
| `.cursor/plans/staff_and_employment_module_a2d533fd.plan.md:54` | Staff and employment |

Exit language, where it exists, uses different headings:

- `.cursor/plans/vcp_plan_timeframes_ef57de28.plan.md:208` is `### Acceptance (Slice A)`; line 288 is `### Acceptance sketch`.
- `.cursor/plans/noah_es_webhooks_7386c0a5.plan.md:202` is `## Tests that would fail if this were missing`.
- `.cursor/plans/portfolio_work_surface_d564f9c3.plan.md:178` is `## 4. Tests (requirement, not implementation)`.
- `.cursor/plans/feat_24_inc_002_bullseye_default_chart.plan.md:502` is `## Implementation done bar (for the later run)`.
- `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:382` is `## Done when`.

QVR-69 is the worked example of a human divergence check, and it is still prose. `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:55–61` records a comparison of a tag and a pull request against the parser files. Lines 376–384 tell the implementation PR what it must state and list named tests. Nothing in CI reads that file (section 3).

A requirement skill already sketches acceptance criteria as Given / When / Then. `.claude/skills/quiver-requirement/reference/requirement_template.md:62–66` is `## 7. Acceptance criteria`. Lines 56–58 ask for compliance-driven criteria mirrored into that section. `.claude/skills/quiver-requirement/SKILL.md:66–72` walks the template, and acceptance criteria are step 2 of that interview. The skill adds no rule of its own. `AGENTS.md` points the normative rules at `docs/dev/engineering-standards.md`.

### Pull requests, agent rules, and review

There is no pull request template. `.github/` contains `CODEOWNERS` and three workflows (`ci-pr.yml`, `deploy-test.yml`, `release-prod.yml`). A repo search finds no `pull_request_template` file and no `CONTRIBUTING` file.

`AGENTS.md:54–64` is the implementation done bar. `.cursor/skills/quiver-completeness/SKILL.md:16–22` is the numbered walk of that list. `.cursor/rules/quiver-contract.mdc` points agents at `AGENTS.md` and at `docs/dev/engineering-standards.md`.

`docs/dev/engineering-standards.md:341` (R9.1) requires typecheck, lint, and tests before merge. Line 371 (R9.11) says a pull request should state which engineering rules it is exercising or excepting. That section is a different one from "Deviations from plan." CI does not check the PR body. The last numbered rules today are R9.11 and R10.7 (lines 371 and 416).

`.github/CODEOWNERS:5` is the default `* @mark-arrowaud`. Lines 1–3 are comments. Lines 7–15 repeat that owner for `/.github/`, `/.cursor/`, `/apps/`, `/infra/`, `/packages/`, `/scripts/`, `/.claude/`, and `/docs/`. The file names an owner. It does not, by itself, block a merge. `infra/envs/prod/README.md:196` says the `master-review` ruleset requires code-owner review, and that `mark-arrowaud` can bypass that ruleset on pull requests. `master-baseline` has no bypass (line 195). The security review adds a condition this tree cannot see: an approval posted as `mark-arrowaud` does not prove a human owner reviewed it while agents can approve under that login. Until review actors are separate from that login, CODEOWNERS plus the ruleset is an incomplete control (section 5).

Names used in plans (Ford, Bob, Blackhat, Craft) are review notes inside those plans. There is no central runbook in `AGENTS.md` that defines those roles or a required "Deviations from plan" heading.

### CI

`.github/workflows/ci-pr.yml` runs on `pull_request` to `master` (lines 3–4). A search of `.github/workflows` finds no `pull_request_target` and no `workflow_run`. Jobs:

- `validate` (lines 12–29): `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`.
- `integration` (lines 31–86): MySQL 8.4 (line 37), `pnpm test:integration`, then a 90% branch floor for the assistant modules (lines 80–81).
- `migration-lint` (lines 88–100): `pnpm migration:lint`.
- `terraform-check` (lines 102–120): `terraform fmt`, `init -backend=false`, `validate` for test and prod.

`apps/api/package.json:12` runs `vitest run --config vitest.integration.config.ts`. That config includes `tests/integration/**/*.test.ts` (`apps/api/vitest.integration.config.ts:49–51`). No job diffs the change against a plan file, and no job matches test names to criterion ids.

### Test names

`docs/dev/engineering-standards.md:387–392` (R10.2) says to test the requirement and to name the test after the rule. Lines 416–417 (R10.7) require inline or committed fixtures with fake identifiers, and forbid `_sandbox/` and `_localdata/`. A search of `apps/**/*.{test,spec}.ts*` finds no `QVR-` or `AC` id in test names or bodies. Filename habits that do exist (`*.denial.test.ts`, `*.smoke.test.tsx`) are examples, and the standards page does not require those suffixes.

### VCP already repeats its own rules

This is the strongest evidence for a later registry card, and it is inside VCP. The financial dashboards do not compute "new patient." A shared module across the two products comes after VCP stops copying these three rules.

**Excluded invoice statuses.** `EXCLUDED_INVOICE_STATUSES` is `['draft', 'canceled']` at `apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts:4`, applied on the QueryBuilder path at lines 32–33. Financial month-to-date, ledgers, opportunity visits, and worklists import that constant (for example `apps/api/src/services/financial/financialMonthToDateService.ts:29` and `:78`). Ten raw-SQL sites in seven VCP files type the same pair again:

- `vcpHearingTestEvents.ts:373`
- `vcpPlannerCloseRateActuals.ts:97`
- `vcpPlannerTnsActuals.ts:59`
- `vcpPlannerRepurchaseRateActuals.ts:76`
- `vcpPlannerNewPatientChannelActuals.ts:198`, `:323`, and `:456`
- `vcpPlannerOpportunisticTestingActuals.ts:128`
- `vcpPlannerVisitTimeActuals.ts:166` and `:181`

**Hearing-aid type code.** Seven service files hard-code `line.type_code = 'HAID'`:

- `vcpPlannerCloseRateActuals.ts:101`
- `vcpPlannerNewPatientChannelActuals.ts:202`, `:327`, and `:460`
- `vcpPlannerOpportunisticTestingActuals.ts:132`
- `vcpPlannerRepurchaseRateActuals.ts:80`
- `vcpPlannerTnsActuals.ts:63`
- `vcpPlannerVisitTimeActuals.ts:170` and `:186`
- `vcpHearingTestEvents.ts:367`

`vcpPlannerUnitActuals.ts:11` and `vcpPlannerAverageTransactionPriceActuals.ts:12` derive the same code from `PRODUCT_TYPE_BY_KEY.get('hearing_aid')`. The eighth hard-coded file is `apps/api/src/services/marketing/evaluateMatch.ts:96`, which compares `d.typeCode === 'HAID'` in TypeScript inside `liveHaidDevices` (a marketing candidate-device filter, lines 94–97). The integration fixture assigns `line.typeCode = 'HAID'` at `tests/integration/vcp/planner-civil-date.test.ts:480` as a synthetic row. That fixture is not the eighth definition. The proposed `haidSaleWithinWindow` helper covers the seven VCP SQL files and leaves `evaluateMatch.ts` out on purpose: that function does not decide a planner sale window. It should still read the code from `PRODUCT_TYPE_BY_KEY`, the same constant units and ATP already use, so the string is not a second definition.

**Sale within N of the test.** The HAID join with `DATE_ADD(..., INTERVAL ? DAY|MONTH)` is copied nine times: close rate (`vcpPlannerCloseRateActuals.ts:96`), channel (`vcpPlannerNewPatientChannelActuals.ts:197`, `:322`, `:455`), opportunistic (`vcpPlannerOpportunisticTestingActuals.ts:127`), repurchase (`vcpPlannerRepurchaseRateActuals.ts:75`), tested-not-sold (`vcpPlannerTnsActuals.ts:58`, `MONTH`), and visit time (`vcpPlannerVisitTimeActuals.ts:165` and `:180`). Eight of those joins bind `NEW_PATIENT_TIME_ON_DAYS` (90, `vcpVisitDuration.ts:3`). Tested-not-sold binds `TNS_SALE_FOLLOW_UP_MONTHS` (1, `vcpVisitDuration.ts:6`). Visit time also applies that 90-day span when it classifies a visit as inside the new-patient window (`vcpPlannerVisitTimeActuals.ts:148`), and that file binds the constant three times (`:252–254`).

`VCP_FACT_DEFINITIONS` (`packages/types/src/vcp/facts.ts:11–25`) is two prose rows. Barrels re-export it (`packages/types/src/vcp/index.ts:3`, `packages/types/src/index.ts:1402`). The registry test only checks the two field names and the length (`packages/types/src/vcp/__tests__/facts.test.ts:6–7`). No service imports it.

What the two products do share, besides the status constant on the QueryBuilder path, is narrower:

- Unattributed location id `0` (`apps/api/src/services/vcp/vcpAttributedLocation.ts:5`), imported by the financial services.
- Hearing-test appointment keys `testing` and `test_and_fit` (`packages/types/src/quiverAppointmentTypes.ts:36–37`).
- `VcpOrgRollupService` (`financialMonthToDateService.ts:30`).

#### VCP terms (MySQL)

Both products read MySQL through TypeORM. A search of application TypeScript finds no `duckdb` import. `docs/dev/engineering-standards.md:51` (R0.3) says not to add a datastore ahead of the volume that needs it. `planning/context/system-architecture.md:28` allows DuckDB only for a named case. That case is unused here.

Qualifying hearing test for cohorts and close rate is the union in `apps/api/src/services/vcp/vcpHearingTestEvents.ts:31–63`: an AUDG measure or a mapped `testing` / `test_and_fit` appointment, status in `completed`, `arrived`, or `ready` (`vcpPlannerActiveDatabaseActuals.ts:12`, aliased at `vcpHearingTestEvents.ts:7`). The filter requires `visit_anchor_at` (`:45` and `:61`). The select also projects `visit_anchor_date` (`:36` and `:52`). It does not require that date in the WHERE. Prose attribution is `docs/vcp-planner-data-and-attribution.md:64–84`.

| Term | Where the meaning is written | Where it is computed |
| --- | --- | --- |
| New patients (monthly cohort) | `packages/types/src/vcp/facts.ts:16–17`: first-ever hearing test at the practice falls in that month. Attribution: `docs/vcp-planner-data-and-attribution.md:73`. | `vcpPatientCohortQueries.ts:46–52` keeps events with no prior test (`patientIdsWithPriorHearingTest`, `vcpHearingTestEvents.ts:307–329`). Earliest event that month partitions by `patient_id` and orders `test_at`, then `visit_id` (`vcpHearingTestEvents.ts:156–159`). Stored as `cohort_type = 'new_patient'` (`RptOrgMonthlyCohortMember.ts:13–15`). |
| Available new patients (`availNew`) | `packages/types/src/archimedes/levers.ts:85–93`: "New private-pay opportunities" per month. | `hydrateFromPlannerActuals.ts:103–125` takes the cohort total and a TPA share from the channel query's lifetime-first counts, then sets `availNew` to the private share per month. |
| Close rate | `packages/types/src/api/vcpPlanner.ts:187–188`: HAID sale within 90 days of first test. Attribution: `docs/vcp-planner-data-and-attribution.md:77`. | `vcpPlannerCloseRateActuals.ts:63–101`: lifetime first test, partition `org_id, patient_id`, order `test_at`, `visit_id` (`:70–72`), window on `first_test_date` (`:76–86`), 90-day HAID join bound at `:114`. |
| New-patient channel / TPA close | `vcpPlanner.ts:189–202`: booked channel; unmapped and AUDG-only count as private. The same type counts the booked-versus-invoice crossover. | `vcpPlannerNewPatientChannelActuals.ts:109–137`: order `test_at`, `appointment_type_id`, `visit_id` (`:117–119`), then `payer_channel = 'tpa'` else private (`:134–137`). |
| ATP | `docs/vcp-planner-data-and-attribution.md:68`. Lever help: `levers.ts:118–126`. | `vcpPlannerAverageTransactionPriceActuals.ts:43–74`: HAID line and a positive total. Private ATP excludes managed care (`vcpManagedCare.ts:8–18`). Hydration prefers the private figure (`hydrateFromPlannerActuals.ts:143–148`). |
| Revenue | `docs/vcp-planner-data-and-attribution.md:66`. | `vcpPlannerRevenueActuals.ts:63–66`: `YEAR`/`MONTH` of `issued_at`, sum of invoice header `total_amount_cents`. The header sum does not read lines, so a deactivated line stays in the total. Modeled projection revenue is `simulate.ts:135–136`. |
| HA units | `docs/vcp-planner-data-and-attribution.md:67`. | `vcpPlannerUnitActuals.ts:38–57`: sum of HAID quantity, type code from `PRODUCT_TYPE_BY_KEY`. TPA units use the managed-care predicate. |
| Show rate | `docs/vcp-planner-data-and-attribution.md:92–96`. | Scheduled: mapped types, statuses include `no_show` (`vcpHearingTestEvents.ts:9–16` and `:245–293`). Kept: `completed`, `arrived`, `ready` (`:183–231`). The comments at `:183` and `:245` say "UTC month." The filters use `visit_anchor_date` (`:223–224` and `:285–286`). Rate helper: `vcpPlannerPatientOpportunityActuals.ts:26–33`. |
| Appointment outcomes | `docs/vcp-planner-data-and-attribution.md:100–105`: appointment grain. The page says these totals will not reconcile with show rate. | Same lines. That split is written down as expected. |
| Tested-not-sold | `vcpPlanner.ts:215–216`: no HAID sale within one calendar month. | `vcpPlannerTnsActuals.ts:50–63`, bound to `TNS_SALE_FOLLOW_UP_MONTHS`. |
| Repurchase | `facts.ts:22–24` and `REPURCHASE_LOOKBACK_YEARS` at `vcpHearingTestEvents.ts:346`. Rate: `vcpPlanner.ts:213`. | 90-day HAID window (`vcpPlannerRepurchaseRateActuals.ts:75` and `:93`). Hydration divides that window percent by the month count (`hydrateFromPlannerActuals.ts:162–165`). |
| Opportunistic close | `vcpPlanner.ts:175–186` and `docs/vcp-planner-data-and-attribution.md:107–111`. | 90-day constant `NEW_PATIENT_TIME_ON_DAYS` (`vcpVisitDuration.ts:3`), join at `vcpPlannerOpportunisticTestingActuals.ts:127`. |
| Active database and decline | `docs/vcp-planner-data-and-attribution.md:80–81`. | Statuses at `vcpPlannerActiveDatabaseActuals.ts:12`. |
| Planner month | `packages/types/src/timeZones.ts:35` is `America/Chicago`. `packages/types/src/vcp/planMonths.ts:81–88` says that zone is the completion boundary. | `vcpTrailingWindow.ts:44–65` closes the trailing window on the previous completed month in that zone. `docs/adr/0010-vcp-civil-date-axis.md:24–25` records the same boundary. |

`issued_at` is a civil date stored at UTC midnight (`docs/adr/0010-vcp-civil-date-axis.md:13` and `docs/financial-month-to-date-architecture.md:27`). `YEAR`/`MONTH(issued_at)` therefore buckets a sale into that civil month. Central time decides which of those months count as complete (`vcpTrailingWindow.ts:44–56`). Those are two fields: a bucket date and a completion clock.

Follow-up windows compare `issued_at` to the civil test date. `docs/adr/0010-vcp-civil-date-axis.md:29–30` says a sale on the civil day of the test counts, day 89 of a 90-day window counts, and day 90 does not. `docs/vcp-planner-data-and-attribution.md:57` says a same-day sale counts toward close rate, channel close, repurchase close, opportunistic close, and visit-time helped, and does not count as tested-not-sold. The next sentence calls "the 90-day window" the test day through day 89. It does not state a tested-not-sold length of its own.

#### Financial Practice and Portfolio terms (MySQL)

The contract is `docs/financial-month-to-date-architecture.md`. Operations prose is `docs/financial-month-to-date-operations.md`. A search of `apps/api/src/services/financial` finds no new-patient, close-rate, ATP, show-rate, or tested-not-sold computation. `docs/financial-month-to-date-architecture.md:11` says the dashboards are money-only. `packages/types/src/featureCatalog.ts:238–248` describes the feature keys as month-to-date invoiced, delivered, and collected. UI help for the three headline cards is `apps/web/src/components/financial/FinancialKpiHelp.tsx`. Windows are per location time zone, with `America/Chicago` when the zone is null (`docs/financial-month-to-date-architecture.md:27`).

| Term | Contract | Computation cited here |
| --- | --- | --- |
| Invoiced | Architecture lines 33–35: sum of line `total_amount_cents` on the parent invoice's `issued_at`, civil through as-of. | `financialMonthToDateService.ts:386–399`: active lines only (`line.deactivatedAt IS NULL` at `:398`). |
| Delivered | Architecture lines 48–61. Device codes `HAID`, `ACC`, `SUP`, `COIM`: `packages/types/src/api/financialDashboard.ts:17–18`. | The architecture page is the contract. This brief did not re-walk every branch of the SQL. |
| Collected, draft-sale payments, refunds, adjustments | Architecture lines 36–39. | Adjustments use `adjusted_at` (`financialMonthToDateService.ts:416–418`). |
| Net delivered | Architecture lines 133–135: `deliveredCents + adjustmentCents`, derived in the UI. | Same lines. |
| Remaining opportunity visits | Architecture line 69. | `financialForecastOpportunity.ts:4–47`. |
| Upcoming invoiced | Architecture line 70. | Same line. |
| Billing queue | Architecture line 71. Status list: `financialDashboard.ts:24`. | Same lines. |
| Stuck appointments | Architecture line 86. Status list: `financialDashboard.ts:25–30`. | Same lines. |

`docs/financial-month-to-date-architecture.md:137–138` says the planner aggregates completed months in Central time and this view aggregates an in-progress month in each location's zone. `docs/financial-month-to-date-operations.md:49` says the planner looks at finished months in UTC from a nightly snapshot. "Finished months" matches the completion clock. "In UTC" matches the civil `issued_at` bucket, and it does not match the Central completion boundary in `planMonths.ts:83–88`.

### Duplicate or conflicting definitions

1. **Tested-not-sold and close rate use different sale windows on overlapping patients.** Tested-not-sold is one calendar month in code and in the type (`vcpVisitDuration.ts:6`, `vcpPlannerTnsActuals.ts:58`, `vcpPlanner.ts:215–216`). Close rate, repurchase, and opportunistic close are 90 days (`vcpVisitDuration.ts:3`, `vcpPlannerCloseRateActuals.ts:96`). A patient with a HAID sale after one calendar month and inside 90 days is a closer and tested-not-sold. `docs/vcp-planner-data-and-attribution.md:57` says a same-day sale does not count as tested-not-sold, then defines "the 90-day window" for the metrics that sentence lists. `docs/adr/0010-vcp-civil-date-axis.md:11` describes the old same-day bug, including tested-not-sold running high. Line 30 states the 90-day civil rule for the decision and does not name tested-not-sold. The docs are ambiguous. They do not give tested-not-sold its own 90-day length. The conflict Mark would be choosing is the two code rules.

2. **New-patient membership is one set, with three attribution paths.** For a trailing window, the monthly cohort (`vcpPatientCohortQueries.ts:46–52` plus `patientIdsWithPriorHearingTest` at `vcpHearingTestEvents.ts:307–329`) and the close-rate denominator (`vcpPlannerCloseRateActuals.ts:76–86`) both select patients whose first test falls in the window and who have no earlier test. What differs is the tie-break and therefore the location (`ORDER BY` at `vcpHearingTestEvents.ts:156–159` versus `vcpPlannerCloseRateActuals.ts:70–72` versus `vcpPlannerNewPatientChannelActuals.ts:117–119`), the partition (`patient_id` at `vcpHearingTestEvents.ts:157` versus `org_id, patient_id` at `vcpPlannerCloseRateActuals.ts:71`), and a live read versus the materialized cohort table. MySQL sorts NULL before other values in ascending order. On a same-timestamp tie, the channel query's `appointment_type_id ASC` (`vcpPlannerNewPatientChannelActuals.ts:117–119`) lets an AUDG-only visit with a null appointment type win, and the CASE at `:134–137` counts that winner as private. The mix that changes the number people see is `hydrateFromPlannerActuals.ts:107–125`: `availNew` is the cohort total times a TPA share taken from the channel query's lifetime-first counts. A golden assertion is: cohort `newPatientCount` equals close-rate `newPatientCount` for the same window, and the test fails if either membership drifts. The financial dashboards do not compute this term.

3. **Revenue versus invoiced has a bucket date, a completion clock, and a dollar-sum gap.** VCP revenue buckets by `YEAR`/`MONTH(issued_at)` (`vcpPlannerRevenueActuals.ts:63–66`) and sums the invoice header. That civil month is the same month a financial invoice's `issued_at` falls in (`docs/financial-month-to-date-architecture.md:33–35`). Central time only decides which month is complete (`vcpTrailingWindow.ts:44–56`). Financial invoiced sums active line cents through as-of (`financialMonthToDateService.ts:396–399`). A deactivated line drops out of invoiced and stays inside the VCP header total. The operations sentence (`docs/financial-month-to-date-operations.md:49`) is half-right: finished months are the completion clock; "UTC" names the bucket of a UTC-midnight civil stamp, and it misses the Central completion boundary.

4. **"Opportunity" and show rate versus the financial visit list.** VCP show rate is distinct patients with a mapped testing appointment (`vcpHearingTestEvents.ts:245–293`), including `no_show` (`:9–16`). That query does not use the AUDG branch of the hearing-test union (`:31–47`). Kept status is `completed`, `arrived`, `ready`. Financial remaining opportunity visits are visit rows, include future appointments, and match `is_opportunity = true` or a mapped testing type, while dropping `canceled` and `rescheduled` (`financialForecastOpportunity.ts:24–34`; architecture line 69). Appointment-level VCP outcomes are a third grain (`docs/vcp-planner-data-and-attribution.md:100–105`). Stuck appointments use another status list (`financialDashboard.ts:25–30`). The TypeScript predicate and the query helper are two copies of one rule (`financialForecastOpportunity.ts:29–47`). The test that claims they stay together reads the service source (`financialForecastOpportunity.test.ts:92–99`).

5. **Booked channel versus invoice managed care is already measured. The projection mixes the two axes.** `bookedTpaSoldPrivateCountActual` and `bookedPrivateSoldTpaCountActual` (`vcpPlanner.ts:199–202`) count closers whose booked `payer_channel` and whose invoice managed-care flag disagree. Unmapped and AUDG-only tests count as private (`vcpPlannerNewPatientChannelActuals.ts:100–102` and `:134–137`). Managed care is `managed_care_plan` on the invoice or a payment (`vcpManagedCare.ts:8–18`). The open problem is hydration: `availNew` and `tpaNew` split on booked channel (`hydrateFromPlannerActuals.ts:103–125`), while ATP uses the private managed-care figure (`:143–148`). HA units are HAID quantity (`vcpPlannerUnitActuals.ts:57`). Financial delivered device dollars include `HAID`, `ACC`, `SUP`, and `COIM` (`financialDashboard.ts:17–18`).

A further split: repurchase rate in the type is a window percent (`vcpPlanner.ts:213`), and hydration stores that percent divided by the month count (`hydrateFromPlannerActuals.ts:162–165`). Show-rate comments say "UTC month" while the SQL filters `visit_anchor_date` (`vcpHearingTestEvents.ts:183` and `:245`).

## 2. Endpoints, DB tables, permissions

### VCP and Archimedes

Mounted at `apps/api/src/app.ts:395` and `:397`.

| Method and path | Guard |
| --- | --- |
| `GET /api/vcp/planner/actuals` | `vcp.planner` (`apps/api/src/routes/vcp.ts:9–11`) |
| Plan list, create, read, patch, delete, groups, units, project, revisions | `vcp.calculator` or `vcp.planner` (`vcp.ts:13–35`) |
| `POST /api/vcp/plans/from-breakout`, `POST /api/vcp/plans/:slug/refresh-from-actuals` | `vcp.planner` (`vcp.ts:17` and `:30`) |
| `GET /api/archimedes/meta`, `POST /api/archimedes/simulate` | `vcp.calculator` or `vcp.planner` (`apps/api/src/routes/archimedes.ts:10–11`) |
| `GET /api/archimedes/planner/hydrate`, `GET /api/archimedes/planner/breakout`, `POST /api/archimedes/planner/simulate` | `vcp.planner` (`archimedes.ts:12–14`) |

Feature keys: `packages/types/src/featureCatalog.ts:211–222`. Web routes `/vcp/planner` and `/vcp/plans` use the same keys (`apps/web/src/App.tsx:140–148`).

Planner actuals use the same nonclinical-scope gate as the financial controller (`assertNonclinicalAccess` at `financialDashboardController.ts:59`; architecture line 99). Membership `none` is 403 even when the feature key is granted.

Tables: `cdr_visit`, `cdr_patient_measure`, `cdr_appointment_type`, `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_fee_mapping`, `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized` (cohort enum in `apps/api/src/migrations/1745645100029-RptOrgMonthlyPatientCohorts.ts:28`). Cohort rows store `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`).

### Financial Practice and Portfolio

Mounted at `apps/api/src/app.ts:396`. Router: `apps/api/src/routes/financialDashboard.ts:22–36`.

| Surface | Web | API | Guards |
| --- | --- | --- | --- |
| Practice money and forecast | `/financial/practice` (`App.tsx:149–150`) | `GET /api/financial/practice/month-to-date`, `GET .../forecast` | `financial.dashboard.practice` |
| Portfolio money and forecast | `/financial/portfolio` (`App.tsx:162–166`) | `GET /api/financial/portfolio/month-to-date`, `GET .../forecast` | `financial.dashboard.portfolio` |
| Ledgers | `/financial/{practice\|portfolio}/:metric` behind `RequirePhiAccess` (`App.tsx:151–160` and `:167–176`) | `GET /api/financial/{view}/ledger` | feature key and `requirePhiAccess()` (`financialDashboard.ts:24`, `:29`, and `:35`) |
| Opportunity visit list | `/financial/{view}/opportunity-visits` | `GET /api/financial/{view}/opportunity-visits` | feature key and `requirePhiAccess()` (`financialDashboard.ts:30` and `:36`) |
| Triage worklists | `/operational/triage-worklists` (architecture lines 79–81) | `GET /api/financial/{view}/worklist` | feature key and `requirePhiAccess()` (`financialDashboard.ts:28` and `:34`) |

Every financial handler calls `assertNonclinicalAccess` (`financialDashboardController.ts:57–60`). Scope query params are `locationId`, `operatingUnitSlug`, `tagSlug`, and `practiceSlug` (`packages/types/src/api/financialDashboard.ts:32–38`). Architecture lines 93–99: unit grants prune location dollars before the fold; unattributed location `0` is included on an unrestricted read.

Ledger kinds: `invoiced`, `delivered`, `collected`, `draft-payments`, `refunds`, `billing-queue`, `upcoming-invoiced` (architecture lines 119–125). PHI reads audit as `financial_dashboard.ledger.read`, `financial_dashboard.opportunity_visits.read`, and `financial_dashboard.worklist.read` (architecture lines 69, 81, and 129).

Tables named by the metric contract: `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_adjustment`, `cdr_visit`, and `cdr_appointment_type` (architecture lines 33–40, 48–61, and 69). Freshness reads `org_ehr_connection.last_sync_at` and the latest consumed sale / line-item inbound file (architecture lines 141–143).

The money responses are aggregates. The ledger, opportunity-visit list, and worklists return patient-linked rows and require `requirePhiAccess()`. Changing an inclusion predicate changes which of those rows a caller can open.

## 3. Related tests and gaps

The definition pin that runs on real MySQL is `tests/integration/vcp/planner-civil-date.test.ts`. CI's `integration` job runs `pnpm test:integration` (`.github/workflows/ci-pr.yml:31–79`) against MySQL 8.4 (line 37). `apps/api/vitest.integration.config.ts:49–51` includes `tests/integration/**/*.test.ts`. The case at `planner-civil-date.test.ts:81–210` calls close rate, channel, repurchase, opportunistic testing, visit time, and tested-not-sold on that database. Close rate is pinned at the 90-day boundary: same-day and day-89 sales count, and the test name at line 81 says so. Tested-not-sold is asserted only for the Chicago location, and only that a same-day sale yields 0 (`:176–180`). That assertion matches both a one-month window and a 90-day window. Neither boundary is pinned for tested-not-sold.

`apps/api/src/services/vcp/__tests__/vcpPlannerTnsActuals.test.ts:33–56` mocks `dataSource.query`, expects the returned count the mock was given, and asserts the SQL contains `INTERVAL ? MONTH` and that the last bind equals `TNS_SALE_FOLLOW_UP_MONTHS` (`:51–56`). That is an implementation lock of the kind R10.2 warns about (`engineering-standards.md:387–392`). It does not execute the window.

`apps/api/src/services/financial/__tests__/financialForecastOpportunity.test.ts:92–99` reads `financialMonthToDateService.ts` as text and expects the string `applyFinancialForecastOpportunityWhere`. It does not run the TypeScript predicate and the SQL against the same rows.

Financial denial and guard tests exist at `apps/api/src/__tests__/routes/financialDashboard.denial.test.ts` and `financialDashboard.guards.test.ts`. Service tests under `apps/api/src/services/financial/__tests__/` cover windows, rollup, forecast opportunity, and scoped access. They do not compare a total to a VCP total. Web smoke tests under `apps/web/src/__tests__/vcp/` and `apps/web/src/__tests__/financial/` render labels and routes.

Gaps:

- `planner-civil-date.test.ts` is the VCP half of a golden fixture. It has no financial leg, and it does not assert cohort `newPatientCount` equals close-rate `newPatientCount`.
- There is no TypeScript-versus-SQL parity test that executes both copies of a rule. The forecast check greps source. The tested-not-sold unit test greps SQL text from a mock.
- CI cannot compare touched files to a plan. Plans have no `files:` list, and `ci-pr.yml` never reads `.cursor/plans/`.
- Criterion ids are absent, so CI cannot check that each criterion has a test (`engineering-standards.md:391–392`).

Coverage, which floor applies:

- R10.3 (`engineering-standards.md:398`) says 90% measured per package, and marks the adoption path as starting from the current measured value. R9.3 (line 348) says no coverage configuration exists and marks the gate aspirational.
- `apps/api/vitest.integration.config.ts:32–33` builds a per-file 90% branch threshold for each NOAH ES certification file. Lines 61–62 turn `perFile` on and spread that map when the assistant coverage run is enabled. The comment at line 31 says assistant files stay on the coverage script.
- `.github/workflows/ci-pr.yml:80–81` runs that assistant script. It is a second gate, not the only one.

The floor this brief recommends is measurable: 90% branch coverage per file on every file the pull request adds or changes, measured on the combined unit and MySQL integration runs, never lowered. Untouched files keep the measured ratchet. R10.3's heading says "per package" (`engineering-standards.md:398`). A test does not name the files it covers, so the floor is the files the pull request adds or changes. Section 5 recommends changing that heading to per file and updating R9.3's status line to the same rule.

## 4. Risks

**Definitions that control access or filtering.** The financial opportunity predicate decides which visits appear on a PHI list (`financialForecastOpportunity.ts:29–34`, route at `financialDashboard.ts:30`). Stuck-appointment statuses decide the worklist (`financialDashboard.ts:25–30`, architecture line 86). Hearing-test keys and visit statuses decide who enters a cohort (`vcpHearingTestEvents.ts:7–16` and `:31–63`). Nonclinical scope and unit grants decide which locations' dollars are summed (`financialDashboardController.ts:59`, architecture lines 93–99). Unattributed location `0` is included on an unrestricted read (`vcpAttributedLocation.ts:5`, architecture lines 93–95). A registry may describe these predicates. If an entry also drives them at runtime, it is code: same review, same tests, and no runtime config or database path that changes them outside a pull request. Hiding a link is not the control (architecture lines 69 and 89).

Recommended controls from the security review:

1. A behavior-preserving dedupe of the status lists and the `'HAID'` literals still gets security review in the same pull request. It needs a parity test (same rows before and after) and a cohort-entry scope test that fails if a status is added or dropped. That pull request does not change the list contents. `evaluateMatch.ts:96` is the constant swap described in section 1, not a member of the sale-window helper.
2. The financial leg of the MySQL golden test uses only synthetic fixtures on the throwaway CI MySQL (`ci-pr.yml:36–47`, R10.7 at `engineering-standards.md:416–417`). The fixture is security-reviewed. The test asserts that PHI-gated queries still refuse callers without PHI access.
3. A plan-versus-diff check triggers on `pull_request` only, never `pull_request_target` or `workflow_run`. Permissions are `contents: read` and `pull-requests: read`. It has no secrets, no AWS role, and no write token. It reports only through the check result. Pull request body and plan text are untrusted: pass them through environment variables or files, and do not interpolate them into a shell command. Read the frozen plan from the base branch. Pin actions by commit SHA.
4. Moving location-`0` inclusion and nonclinical pruning into a neutral module is access-affecting. It needs a parity test, a scope test, and security review in that pull request.
5. The TypeScript-versus-SQL parity test for the forecast opportunity rule is paired with a scope test: no rows outside the caller's org and locations, and callers without PHI access are refused (`financialDashboard.ts:30` and `:36`).

**PHI in entries and fixtures.** Cohort membership stores `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`). Entries and golden fixtures carry no PHI, no example patient data, and no real practice or clinic identifiers. Fixtures use synthetic ids and amounts (R10.7, `engineering-standards.md:416–417`; QVR-69's plan states the same limit at `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:35`). They also carry no account ids, hosts, key ARNs, or secrets. This brief follows that limit.

**Recomputing history is a production write.** ADR-0010 bumps `computation_version` so a pre-change planner slice misses (`docs/adr/0010-vcp-civil-date-axis.md:26`). Financial month-to-date reads live rows (architecture lines 137–138). Recomputing `rpt_org_monthly_cohort_member` after a definition change rewrites a table that stores `patient_id`. The security review treats that write like the existing backfill pattern: dry run first, a real operator, an audited summary with no patient data, and an explicit go-ahead before the write. Choosing pin versus recompute is still open (section 6).

**Registry text is data.** Agents treat an entry as term, formula, owner, date, clock, and grain. The same treatment applies to card text, plan prose from other agents, and vendor payloads. Build orders come from the card and the plan the spec owner approved. An entry written as imperative instructions fails review.

**A wrong month boundary moves PHI rows.** Each entry names a bucket date and a completion clock (section 1, conflict 3). A wrong boundary changes which rows land on a ledger or worklist. When the entry gates a PHI list, the access-review rule above applies.

## 5. Recommended scope

Recommended. Mark still decides.

**Must, on this card (parts 1 and 2).** Process only. The normative text lands as numbered entries in `docs/dev/engineering-standards.md`, which `AGENTS.md` already points to. The requirement template, a pull request template, and the skills cite those numbers and add no rules of their own. No agent-only doc.

- New **R9.12**: a card has numbered, testable acceptance criteria before planning. Shape: Given / When / Then, as the requirement template already sketches (`requirement_template.md:62–66`), including the compliance lines at lines 56–58. The spec owner writes them. A builder may propose one. It counts when the spec owner accepts it. Cards that touch auth, PHI, tenancy, infra, or external input include security criteria before planning: who may act (role, org scope, impersonation), which PHI is touched and where it may appear (response, log, audit, fixture), the audit action, and the fail-closed denial. Each of those uses the R10.8 mapping. The named change is removing the guard. Security criteria are signed off before planning.
- New **R9.13**: every implementation pull request has a "Deviations from plan" section listing each divergence, or the word none. An undeclared divergence is a send-back. A divergence that touches auth, PHI, IAM, migrations, or audit goes back to the spec owner and to security review before merge. The narrow list (a criterion with no test, a behavior with no criterion, a file the plan did not list, a reversed decision, a schema, API, or deploy-order change) still leaves internal renames inside a listed file off the list, except those five areas: any change there is declared. An implementation pull request that edits `.cursor/plans/*` declares that edit. The merged plan stays frozen, so a later path check cannot be satisfied by rewriting the plan to match the diff.
- New **R10.8**: every acceptance criterion maps to three things: the test, the entry point that test exercises, and the named code change that would make that test fail. R10.2's rule-named test (`engineering-standards.md:391–392`) can carry the criterion id. This mapping applies to every criterion. Security criteria use it too. Their named change is removing the guard. A mapping that only security criteria must fill leaves the other criteria unchecked. The id check is empty until ids exist.
- Amend **R10.3** (line 398). Change the heading from "per package" to per file. The rule text: 90% branch coverage per file on every file the pull request adds or changes, measured on the combined unit and MySQL integration runs, never lowered. Untouched files keep the measured ratchet. Update **R9.3**'s status line (line 348), which now says no coverage configuration exists, so it states that same per-file rule. The NOAH certification files already have a per-file 90% branch map (`vitest.integration.config.ts:32–33` and `:61–62`). The assistant script (`ci-pr.yml:80–81`) stays the path-scoped extra floor it already is.

**Could, after the plan shape is stable.**

- Add `files:` and `criteria:` to the YAML frontmatter plans already use. Eight of nine plans have a real `name`; the staff plan's first block is empty (`staff_and_employment_module_a2d533fd.plan.md:2` and `:8`). A path check reads `files:` and compares it to the pull request. It follows the constraints in section 4: `pull_request` only, read permissions, no secrets, untrusted body and plan text passed via env or files, frozen plan read from the base branch, actions pinned by SHA. Scraping today's prose will false-fail, so the check waits for `files:`.
- QVR-69 remains the human example of a divergence note (`qvr_69_audiogram_parser_66a.plan.md:55–61` and `:376–384`). A template under `.github/` only repeats R9.13. It does not invent a second rule.

**Out of this card. Recommended as its own card (part 3).**

- The registry. First step inside that card: de-duplicate VCP. One status constant used by the raw SQL, and one `haidSaleWithinWindow` helper for the nine joins. That helper leaves `evaluateMatch.ts:96` out on purpose (section 1): marketing's live-device filter is not a planner sale window. That file still replaces its `'HAID'` literal with `PRODUCT_TYPE_BY_KEY`. The pull request is behavior-preserving and follows section 4 item 1 (security review, parity test, cohort-entry scope test, list contents unchanged). A cross-product module waits until those copies are gone and the conflicts in section 1 have an owner. The financial dashboards do not compute "new patient," close rate, ATP, show rate, tested-not-sold, or HA units.
- Tests for that card: extend `planner-civil-date.test.ts` with a financial leg on synthetic rows in CI MySQL (section 4 item 2), assert cohort `newPatientCount` equals close-rate `newPatientCount` for the same window, and add a TypeScript-versus-SQL parity test wherever a rule exists twice. The forecast pair is `isFinancialForecastOpportunity` and `applyFinancialForecastOpportunityWhere` (`financialForecastOpportunity.ts:29–47`), with the scope test in section 4 item 5. The current grep at `financialForecastOpportunity.test.ts:92–99` does not satisfy that.
- Moving location `0` or nonclinical pruning into a shared module is access-affecting (section 4 item 4). It is not a free extract.
- DuckDB adapters stay out. No application import exists, and R0.3 (`engineering-standards.md:51`) applies. The replacement is the MySQL golden fixture and the TypeScript-versus-SQL parity tests above.
- Recomputing history stays a separate, gated production write (section 4).
- This research page stays out of operator-docs. Chosen definitions belong in `docs/vcp-planner-data-and-attribution.md` and `docs/financial-month-to-date-architecture.md`.

Each registry entry, when that card exists, has an owner, an effective date, dependents (routes, docs, tests), a bucket date, a completion clock, and a grain. Meaning can be proposed by a domain owner. Entries that control access or filtering still get security review and the owner's merge. CODEOWNERS (`CODEOWNERS:5`) names that owner. It counts as the control only when `master-review` code-owner review stays required (`infra/envs/prod/README.md:196`) and agents cannot approve as `mark-arrowaud`. The security review recommends a separate bot identity with write access and without admin or merge rights before that sentence is treated as true. This tree shows the ruleset text and the bypass. It does not show who posts reviews.

Starter terms for that card: the five conflicts in section 1, after the VCP de-duplication. Generated prose replaces the sentences that disagree. The golden test states the chosen rule.

## 6. Open questions

The code does not answer these.

1. Split the registry into its own card, and keep acceptance criteria and divergence on QVR-79? This brief recommends yes (section 5). Mark decides.
2. When a definition changes, do stored planner months stay as reported until someone recomputes, or do they move? ADR-0010 versions snapshots and then expects precompute (`docs/adr/0010-vcp-civil-date-axis.md:26` and `:40`). Financial month-to-date has no snapshot to pin (architecture lines 137–138). A recompute of cohort rows is a production write over a `patient_id` table (section 4). The card does not say which policy is wanted.
3. Who approves a change in meaning? The security review's recommendation is: a domain owner may approve meaning, and any entry that controls access or filtering still needs security review plus the code owner's merge. The repo names one owner for every path (`.github/CODEOWNERS:5`) and does not name a finance or clinical owner. Whether an approval by `mark-arrowaud` is that person is a process gap (section 1), not something this tree can prove.
4. For tested-not-sold, which code rule is the intended one: one calendar month (`vcpVisitDuration.ts:6`, `vcpPlanner.ts:215–216`) or the 90 days used by close rate (`vcpVisitDuration.ts:3`)? A sale inside 90 days and outside one month is both a closer and tested-not-sold. The attribution page and ADR-0010 are ambiguous (section 1). They do not state a third length. The MySQL test pins same-day tested-not-sold at 0 and does not pin either boundary (`planner-civil-date.test.ts:176–180`).
5. New-patient membership for a window is one set (section 1, conflict 2). The open mix is `availNew`: the cohort total times a TPA share taken from the channel query (`hydrateFromPlannerActuals.ts:107–125`). Should the golden test lock cohort count equal to close-rate count, and should the channel tie-break (NULL appointment type wins and counts private) stay? The financial screens do not show the phrase. The shared registry can still start from terms both screens already display (invoiced versus revenue, opportunity, device dollars versus HA units) after VCP's own copies are gone.
6. Operators currently read one sentence that says planner months are finished and in UTC (`docs/financial-month-to-date-operations.md:49`). Bucket date and completion clock are different (`vcpPlannerRevenueActuals.ts:63–64`, `vcpTrailingWindow.ts:44–56`). Should both be named on the operations page?
7. On a same-timestamp tie, close rate orders by `visit_id` (`vcpPlannerCloseRateActuals.ts:70–72`) and the channel split orders by `appointment_type_id`, then `visit_id` (`vcpPlannerNewPatientChannelActuals.ts:117–119`). The brief cannot tell whether that difference was deliberate. It does change which visit wins, and therefore private versus TPA, when the appointment type is null.
8. Should plan files gain `files:` and `criteria:` in frontmatter (section 5)? The security review accepts a machine-readable file list and a rulings table as long as an implementation edit to `.cursor/plans/*` stays a declared divergence and the check reads the plan from the base branch.
