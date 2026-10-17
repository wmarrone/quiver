# QVR-79 research brief

Research only. This page recommends. It does not choose Mark's open questions, and it does not change application code.

The card asks for three process guardrails: numbered acceptance criteria before a card can enter planning, a feedback path when implemented code diverges from the plan, and one definition registry that VCP plan-tracking metrics and the financial Practice and Portfolio dashboards (`/financial/practice`, `/financial/portfolio`) both use. The example term is "new patient."

This file is a research note. It is outside the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts` lines 5–6 require a deliberate entry). It is a live contract for neither product.

## 1. What exists today

### Plan files

Nine plans sit under `.cursor/plans/`. They share YAML frontmatter (`name`, `overview`, `todos`) and then diverge. There is no shared acceptance-criteria schema, no rulings table required by a template, and no machine-readable list of files a plan is allowed to touch.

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

QVR-69 is the worked example of a human divergence check, and it is still prose. `.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:55–61` records Ford's comparison of a tag and a pull request against the parser files. Lines 376–384 tell the implementation PR what it must state (deploy order, dry run, rollback) and list named tests. Nothing in CI reads that file (section 3).

A requirement skill already sketches acceptance criteria as Given / When / Then. `.claude/skills/quiver-requirement/reference/requirement_template.md:62–66` is `## 7. Acceptance criteria` with a Given / When / Then checkbox. Lines 56–58 ask for compliance-driven criteria mirrored into that section. The skill is a writing aid. `.claude/skills/quiver-requirement/SKILL.md:66–72` walks the template section by section, and acceptance criteria are step 2 of that interview. It does not gate Linear cards or `.cursor/plans`.

### Pull requests, agent rules, and review

There is no pull request template. `.github/` contains `CODEOWNERS` and three workflows (`ci-pr.yml`, `deploy-test.yml`, `release-prod.yml`). A repo search finds no `pull_request_template` file and no `CONTRIBUTING` file.

`AGENTS.md:54–64` is the implementation done bar: types, route and guard, api-client, UI, docs, PHI audit, and a test that would have failed without the change. `.cursor/skills/quiver-completeness/SKILL.md:10–20` walks that same list at review time. `.cursor/rules/quiver-contract.mdc` points agents at `AGENTS.md` and tells them to implement from architecture pages, including `docs/dev/engineering-standards.md`.

`docs/dev/engineering-standards.md:339–341` (R9.1) requires typecheck, lint, and tests before merge. Lines 371–372 (R9.11) say a pull request should state which engineering rules it is exercising or excepting. That is a review convention. It is a different section from "Deviations from plan," and CI does not check the PR body.

`.github/CODEOWNERS:1–4` defaults every path to `@mark-arrowaud`. Lines 6–15 repeat that owner for `/.github/`, `/.cursor/`, `/apps/`, `/infra/`, `/packages/`, `/scripts/`, `/.claude/`, and `/docs/`. A registry file anywhere in the repo would already require that review. The file does not name a second owner per domain.

Names used in plans (Ford, Bob, Blackhat, Craft) are review notes inside those plans. QVR-69's Ford section is the example above. There is no central runbook in `AGENTS.md` that defines those roles or a required "Deviations from plan" heading.

### CI

`.github/workflows/ci-pr.yml` runs on pull requests to `master` (lines 3–4). Jobs:

- `validate` (lines 12–29): `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`.
- `integration` (lines 31–86): MySQL 8.4, `pnpm test:integration` with assistant coverage, then a 90% branch floor for the assistant modules.
- `migration-lint` (lines 88–100): `pnpm migration:lint`.
- `terraform-check` (lines 102–120): `terraform fmt`, `init -backend=false`, `validate` for test and prod.

Root scripts are `package.json:13–18` (`lint`, `typecheck`, `test`, `test:integration`, `migration:lint`). `scripts/migration-lint.ts:1–6` checks migration DDL phase and registration. No job diffs the change against a plan file, and no job matches test names to criterion ids.

### Test names

`docs/dev/engineering-standards.md:387–392` (R10.2) says to test the requirement and to name the test after the rule. Lines 416–417 (R10.7) require inline or committed fixtures with fake identifiers, and forbid `_sandbox/` and `_localdata/`. A search of `apps/**/*.{test,spec}.ts*` finds no `QVR-` or `AC` id in test names or bodies. Filename habits that do exist (`*.denial.test.ts`, `*.smoke.test.tsx`) are examples, and the standards page does not require those suffixes.

### Where metric words are defined

Both products read MySQL through TypeORM. A search of application TypeScript finds no `duckdb` import. `planning/context/system-architecture.md:28` and `docs/dev/engineering-standards.md:122` allow SQLite or DuckDB only for a named case with a one-line rationale. That case is unused for these metrics, so there is one engine today and no MySQL-versus-DuckDB parity suite.

There is no `packages/definitions`. The closest registry is two prose rows in `packages/types/src/vcp/facts.ts:11–25` (`VCP_FACT_DEFINITIONS`: new-patient count and repurchase opportunity count). Financial services do not import that object. A search of `apps/api/src/services/financial` finds no new-patient, close-rate, ATP, show-rate, or tested-not-sold computation. The Practice and Portfolio dashboards are money cards plus a visit forecast. `docs/financial-month-to-date-architecture.md:11` states they are money-only. `packages/types/src/featureCatalog.ts:238–248` describes the two feature keys as month-to-date invoiced, delivered, and collected.

What the two stacks already share is narrower than a metric registry:

- Excluded invoice statuses `draft` and `canceled` (`apps/api/src/services/vcp/vcpPlannerInvoiceWindow.ts:4`), imported by the financial month-to-date service (`apps/api/src/services/financial/financialMonthToDateService.ts:29` and `:78`) and by ledgers, opportunity visits, and worklists.
- Unattributed location id `0` (`apps/api/src/services/vcp/vcpAttributedLocation.ts:5`), imported by the same financial services.
- Hearing-test appointment keys `testing` and `test_and_fit` (`packages/types/src/quiverAppointmentTypes.ts:36–37`), used by VCP cohort SQL and by the financial forecast predicate.
- The same org rollup service (`financialMonthToDateService.ts:30` imports `VcpOrgRollupService`).

#### VCP terms (MySQL)

Qualifying hearing test for cohorts and close rate is the union in `apps/api/src/services/vcp/vcpHearingTestEvents.ts:31–63`: an AUDG measure or a mapped `testing` / `test_and_fit` appointment, status in `completed`, `arrived`, or `ready` (`vcpPlannerActiveDatabaseActuals.ts:12`, aliased at `vcpHearingTestEvents.ts:7`), with `visit_anchor_at` and `visit_anchor_date` set. Prose attribution is `docs/vcp-planner-data-and-attribution.md:64–84`.

| Term | Where the meaning is written | Where it is computed |
| --- | --- | --- |
| New patients (monthly cohort) | `packages/types/src/vcp/facts.ts:16–17`: first-ever hearing test at the practice falls in that month. Attribution: `docs/vcp-planner-data-and-attribution.md:73`. | `apps/api/src/services/vcp/vcpPatientCohortQueries.ts:46–52` drops anyone with a prior test. Earliest event that month: `vcpHearingTestEvents.ts:156–159` (`test_at`, then `visit_id`). Stored as `cohort_type = 'new_patient'` on `rpt_org_monthly_cohort_member` (`apps/api/src/entities/RptOrgMonthlyCohortMember.ts:13–15`). |
| Available new patients (`availNew`) | `packages/types/src/archimedes/levers.ts:85–93`: "New private-pay opportunities" per month. | `apps/api/src/services/archimedes/hydrateFromPlannerActuals.ts:103–125` takes the cohort total, splits a TPA share, and sets `availNew` to the private share per month. The calculator then treats that input as a lever (`apps/api/src/services/archimedes/simulate.ts:84` starts `simulateArchimedes`). |
| Close rate | `packages/types/src/api/vcpPlanner.ts:187–188`: HAID sale within 90 days of first test, divided by new patients in the window. Attribution: `docs/vcp-planner-data-and-attribution.md:77`. | `vcpPlannerCloseRateActuals.ts:63–101`: lifetime first test (`ORDER BY test_at, visit_id`), window on `first_test_date`, HAID invoice with `DATE_ADD(..., INTERVAL ? DAY)` bound to `NEW_PATIENT_TIME_ON_DAYS` (`vcpVisitDuration.ts:3`, value 90; bind at `vcpPlannerCloseRateActuals.ts:114`). |
| New-patient channel / TPA close | `vcpPlanner.ts:189–207`: booked channel; unmapped and AUDG-only count as private. | `vcpPlannerNewPatientChannelActuals.ts:109–137`: same lifetime-first idea, with `ORDER BY test_at, appointment_type_id, visit_id`, then `payer_channel = 'tpa'` else private. |
| ATP | `docs/vcp-planner-data-and-attribution.md:68`: pooled dollars over qualifying invoices. Lever help: `levers.ts:118–126` (private-pay). | `vcpPlannerAverageTransactionPriceActuals.ts:43–74`: invoices that have an HAID line and a positive total. Private ATP excludes managed care (`vcpManagedCare.ts:8–18`: `managed_care_plan` on the invoice or a live payment). Hydration prefers the private figure (`hydrateFromPlannerActuals.ts:143–148`). |
| Revenue | `docs/vcp-planner-data-and-attribution.md:66`. | `vcpPlannerRevenueActuals.ts:60–66`: sum of invoice `total_amount_cents` by invoice month and location. The projection's revenue is modeled: `simulate.ts:135–136` (`haidPriv * valPriv` and `haidTpa * valTpa`). |
| HA units | `docs/vcp-planner-data-and-attribution.md:67`. | `vcpPlannerUnitActuals.ts:38–57`: sum of HAID line quantity. TPA units use the managed-care predicate, which is the invoice predicate above, separate from booked `payer_channel`. |
| Show rate | `docs/vcp-planner-data-and-attribution.md:92–96`: kept ÷ scheduled, patient-level, trailing window. | Scheduled patients: mapped types only, statuses include `no_show` (`vcpHearingTestEvents.ts:9–16` and `:245–293`). Kept: `completed`, `arrived`, `ready` (`:183–231`). Rate helper: `vcpPlannerPatientOpportunityActuals.ts:26–33`. |
| Appointment outcomes | `docs/vcp-planner-data-and-attribution.md:100–105`: appointment grain. The page says these totals will not reconcile with show rate. | Same document, lines 100–105. This split is written down as expected. |
| Tested-not-sold | `packages/types/src/api/vcpPlanner.ts:215–216`: no HAID sale within one calendar month. | `vcpPlannerTnsActuals.ts:50–63`: cohort rows in the window, sale window `INTERVAL ? MONTH` bound to `TNS_SALE_FOLLOW_UP_MONTHS` (`vcpVisitDuration.ts:4–6`, value 1). |
| Repurchase | `facts.ts:22–24`: prior test and a HAID purchase at least four years before the month's test (`REPURCHASE_LOOKBACK_YEARS` at `vcpHearingTestEvents.ts:346`). Rate: `vcpPlanner.ts:213`. | Rate SQL uses a 90-day HAID window (`vcpPlannerRepurchaseRateActuals.ts:75` and bind `:93`). Hydration divides that window percent by the month count (`hydrateFromPlannerActuals.ts:162–165`). |
| Opportunistic close | `vcpPlanner.ts:175–186` and `docs/vcp-planner-data-and-attribution.md:107–111`: completed opportunity whose anchoring test was not a mapped testing type; close is a hearing-aid sale within 90 days. | The 90-day constant is `NEW_PATIENT_TIME_ON_DAYS` (`vcpVisitDuration.ts:3`). |
| Active database and decline | `docs/vcp-planner-data-and-attribution.md:80–81`. | Visit statuses `completed`, `arrived`, `ready` (`vcpPlannerActiveDatabaseActuals.ts:12`). |
| Planner month | `packages/types/src/timeZones.ts:35` sets `PLANNER_REFERENCE_TIME_ZONE` to `America/Chicago`. `packages/types/src/vcp/planMonths.ts:81–88` says the boundary is that zone and is independent of the viewer and of UTC. | `vcpTrailingWindow.ts:1–8` and `:44–65` close the trailing window on the previous completed month in that zone. `docs/adr/0010-vcp-civil-date-axis.md:24–25` records the same Central boundary. |

Follow-up windows compare invoice `issued_at` to the civil test date. `docs/adr/0010-vcp-civil-date-axis.md:29–30` says a sale on the civil day of the test counts, day 89 of a 90-day window counts, and day 90 does not. `docs/vcp-planner-data-and-attribution.md:57` says a same-day sale counts toward close rate, channel close, repurchase close, opportunistic close, and visit-time helped, and does not count as tested-not-sold, and it calls that window 90 days.

#### Financial Practice and Portfolio terms (MySQL)

The contract is `docs/financial-month-to-date-architecture.md`. Operations prose is `docs/financial-month-to-date-operations.md`. UI help for the three headline cards is `apps/web/src/components/financial/FinancialKpiHelp.tsx` (invoiced, delivered, collected). Windows are per location time zone, with `America/Chicago` when the zone is null (`docs/financial-month-to-date-architecture.md:27`).

| Term | Contract | Computation cited here |
| --- | --- | --- |
| Invoiced | Architecture lines 33–35: sum of line `total_amount_cents` on the parent invoice's `issued_at`, civil through as-of. | `financialMonthToDateService.ts:382–404`. |
| Delivered | Architecture lines 48–61: device lines `HAID`, `ACC`, `SUP`, `COIM` on `delivered_at`; completed-visit services on `scheduled_at`; unverified non-device lines on `issued_at`. Type codes: `packages/types/src/api/financialDashboard.ts:17–18`. | The architecture page is the contract. This brief did not re-walk every branch of the SQL. |
| Collected, draft-sale payments, refunds, adjustments | Architecture lines 36–39. | Adjustments sum `cdr_adjustment.amount_cents` on `adjusted_at` (`financialMonthToDateService.ts:416–418`). Collected, draft-sale payments, and refunds are specified in the architecture rows above. |
| Net delivered | Architecture lines 133–135: `deliveredCents + adjustmentCents`, derived in the UI. | Same lines. |
| Remaining opportunity visits | Architecture lines 69: Suno `is_opportunity` true, or mapped `testing` / `test_and_fit`. Omit `canceled` and `rescheduled`. `scheduled_at` still in this location month and not yet elapsed. The page says this is separate from the VCP patient-opportunity cohort. | `financialForecastOpportunity.ts:4–47`. |
| Upcoming invoiced | Architecture line 70: `issued_at` after as-of and still in this wall month. | Same line. |
| Billing queue | Architecture line 71: status `ready_to_bill` or `in_billing`. Status list: `financialDashboard.ts:24`. | Same lines. |
| Stuck appointments (worklist, Operational page) | Architecture lines 86: `scheduled_at` before local end of day, status `confirmed`, `unconfirmed`, `arrived`, `ready`. Status list: `financialDashboard.ts:25–30`. | Same lines. |

`docs/financial-month-to-date-architecture.md:5` and `:137–138` say the dashboard will not dollar-tie-out to the VCP Planner: the planner uses completed months on the Central boundary and a snapshot; this view uses live rows and each location's zone for an in-progress month. `docs/financial-month-to-date-operations.md:47–49` tells operators the same split and then describes the planner as finished months in UTC from a nightly snapshot.

### Duplicate or conflicting definitions

These are the conflicts a registry would have to pick up. Each one has two (or more) writings that a reader can cite today.

1. **Tested-not-sold sale window.** Code and the public type say one calendar month: `vcpVisitDuration.ts:4–6`, `vcpPlannerTnsActuals.ts:57–58`, `packages/types/src/api/vcpPlanner.ts:215–216`. The attribution page groups tested-not-sold with the 90-day same-day rule: `docs/vcp-planner-data-and-attribution.md:57`. ADR-0010's context says the old instant comparison made tested-not-sold high and states the 90-day civil rule for the sale window: `docs/adr/0010-vcp-civil-date-axis.md:11` and `:29–30`. Close, repurchase, and the type's opportunistic close use 90 days (`vcpPlannerCloseRateActuals.ts:96` and `:114`; `vcpPlannerRepurchaseRateActuals.ts:75` and `:93`). The TNS unit test locks the one-month constant (section 3), so a green suite currently agrees with the code and disagrees with the attribution sentence.

2. **"New patient" is three counts, and two of them break ties differently.** The monthly cohort is the first-ever test in that month (`facts.ts:16–17`, `vcpPatientCohortQueries.ts:46–52`). Close rate's denominator is the lifetime first test whose date falls in the trailing window (`vcpPlannerCloseRateActuals.ts:76–86` and `:134`). `availNew` is the private-pay slice of the monthly cohort, divided by the month count (`hydrateFromPlannerActuals.ts:103–125`, label at `levers.ts:85–86`). On a timestamp tie, close rate orders by `visit_id` (`vcpPlannerCloseRateActuals.ts:70–72`) and the channel split orders by `appointment_type_id` then `visit_id` (`vcpPlannerNewPatientChannelActuals.ts:117–119`). The financial dashboards do not compute any of these.

3. **Revenue versus invoiced, and which clock "the planner month" is.** VCP revenue sums invoice header cents over completed Central months (`vcpPlannerRevenueActuals.ts:60–66`; month boundary `planMonths.ts:81–88` and `timeZones.ts:35`). Financial invoiced sums line cents through as-of in each location's civil window (`docs/financial-month-to-date-architecture.md:33–35`, query at `financialMonthToDateService.ts:386–396`). The architecture page says the products will not tie (`:137–138`). The operations page tells operators the planner uses finished months in UTC (`docs/financial-month-to-date-operations.md:49`), which disagrees with `America/Chicago` in `planMonths.ts:83–88` and with ADR-0010 line 24.

4. **"Opportunity" and show rate versus the financial visit list.** VCP show rate is distinct patients with a mapped testing appointment (`vcpHearingTestEvents.ts:245–293`), including `no_show` (`:9–16`), and it does not use the AUDG branch of the hearing-test union (`:31–47`). Kept status is `completed`, `arrived`, `ready`. Financial remaining opportunity visits are visit rows, include future appointments, and match `is_opportunity = true` or a mapped testing type, while dropping only `canceled` and `rescheduled` (`financialForecastOpportunity.ts:24–34`; architecture line 69). Appointment-level VCP outcomes are a third grain, and the attribution page already says they will not match show rate (`docs/vcp-planner-data-and-attribution.md:100–105`). Stuck appointments use yet another status list (`financialDashboard.ts:25–30`).

5. **TPA versus private, and HA units versus device dollars.** Booked channel is the appointment type's `payer_channel`, and anything unmapped becomes private (`vcpPlannerNewPatientChannelActuals.ts:100–102` and `:134–137`). Managed care for ATP, revenue split, and HA units is `managed_care_plan` on the invoice or a payment (`vcpManagedCare.ts:8–18`). HA units are HAID quantity only (`vcpPlannerUnitActuals.ts:11` and `:57`). Financial delivered device dollars include `HAID`, `ACC`, `SUP`, and `COIM` (`financialDashboard.ts:17–18`; architecture lines 50–52). A clinic can be "TPA" on the appointment and "private" on the invoice, or the reverse, and the two screens will both be following a written rule.

A further semantic split, smaller than those five: repurchase rate in the type is a window percent (`vcpPlanner.ts:213`), and hydration stores that percent divided by the number of months as the monthly lever (`hydrateFromPlannerActuals.ts:162–165`).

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

Planner actuals also pass the nonclinical-scope gate that the financial controller uses (`assertNonclinicalAccess` at `financialDashboardController.ts:59`; architecture line 99 says that gate is the same one as planner actuals). Membership `none` is 403 even when the feature key is granted.

Tables these queries read or write: `cdr_visit`, `cdr_patient_measure`, `cdr_appointment_type`, `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_fee_mapping`, `rpt_org_monthly_cohort_member`, `rpt_org_monthly_cohort_materialized` (created with the cohort enum in `apps/api/src/migrations/1745645100029-RptOrgMonthlyPatientCohorts.ts:28`). Cohort rows store `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`).

### Financial Practice and Portfolio

Mounted at `apps/api/src/app.ts:396`. Router: `apps/api/src/routes/financialDashboard.ts:22–36`.

| Surface | Web | API | Guards |
| --- | --- | --- | --- |
| Practice money and forecast | `/financial/practice` (`App.tsx:149–150`) | `GET /api/financial/practice/month-to-date`, `GET .../forecast` | `financial.dashboard.practice` |
| Portfolio money and forecast | `/financial/portfolio` (`App.tsx:162–166`) | `GET /api/financial/portfolio/month-to-date`, `GET .../forecast` | `financial.dashboard.portfolio` |
| Ledgers | `/financial/{practice\|portfolio}/:metric` behind `RequirePhiAccess` (`App.tsx:151–160` and `:167–176`) | `GET /api/financial/{view}/ledger` | feature key and `requirePhiAccess()` (`financialDashboard.ts:24`, `:29`, and `:35`) |
| Opportunity visit list | `/financial/{view}/opportunity-visits` | `GET /api/financial/{view}/opportunity-visits` | feature key and `requirePhiAccess()` (`financialDashboard.ts:30` and `:36`) |
| Triage worklists | `/operational/triage-worklists` (architecture lines 79–81) | `GET /api/financial/{view}/worklist` | feature key and `requirePhiAccess()` (`financialDashboard.ts:28` and `:34`) |

Every financial handler also calls `assertNonclinicalAccess` (`financialDashboardController.ts:57–60`). Scope query params are `locationId`, `operatingUnitSlug`, `tagSlug`, and `practiceSlug` (`packages/types/src/api/financialDashboard.ts:32–38`). Architecture lines 93–99: unit grants prune location dollars before the fold; unattributed location `0` is included on an unrestricted read.

Ledger kinds: `invoiced`, `delivered`, `collected`, `draft-payments`, `refunds`, `billing-queue`, `upcoming-invoiced` (architecture lines 119–125). PHI reads audit as `financial_dashboard.ledger.read`, `financial_dashboard.opportunity_visits.read`, and `financial_dashboard.worklist.read` (architecture lines 69, 81, and 129).

Tables named by the metric contract: `cdr_invoice`, `cdr_line_item`, `cdr_payment`, `cdr_adjustment`, `cdr_visit`, and `cdr_appointment_type` (architecture lines 33–40, 48–61, and 69). Freshness reads `org_ehr_connection.last_sync_at` and the latest consumed sale / line-item inbound file (architecture lines 141–143).

The money responses are aggregates. The ledger, opportunity-visit list, and worklists return patient-linked rows and require `requirePhiAccess()`. Changing an inclusion predicate changes which of those rows a caller can open.

## 3. Related tests and gaps

Tests that pin a definition today:

- `apps/api/src/services/vcp/__tests__/vcpPlannerTnsActuals.test.ts:33–56` is named "counts opportunities with no HAID sale within one calendar month" and expects the bound follow-up to equal `TNS_SALE_FOLLOW_UP_MONTHS`. A change to a 90-day window fails this test. A change to the attribution sentence at `docs/vcp-planner-data-and-attribution.md:57` does not.
- Financial dashboard denial and guard tests exist at `apps/api/src/__tests__/routes/financialDashboard.denial.test.ts` and `financialDashboard.guards.test.ts`. Service tests under `apps/api/src/services/financial/__tests__/` cover windows, rollup, forecast opportunity, and scoped access. They assert the financial predicates. They do not compare a total to a VCP total.
- Web smoke tests under `apps/web/src/__tests__/vcp/` and `apps/web/src/__tests__/financial/` render labels and routes. They are not a shared fixture of metric inputs and expected outputs.

Gaps relative to the card:

- There is no golden fixture that runs one patient-and-invoice story through both the VCP cohort SQL and the financial month-to-date SQL.
- There is no MySQL-versus-DuckDB parity test, because there is no DuckDB path (section 1).
- CI cannot compare touched files to a plan. Plans have no file manifest, and `.github/workflows/ci-pr.yml` never reads `.cursor/plans/` (section 1). A script could be added later. It would be guessing if it scraped prose paths out of today's plans.
- CI cannot check that every acceptance criterion has a test. Criterion ids are not in the repo, and test names do not carry them (`docs/dev/engineering-standards.md:391–392` asks for rule names, and the suite follows that).
- The TNS unit test is an example of R10.2's failure mode in reverse: it locks the implementation constant. It would stay green if the business rule in the attribution page were the one Mark wants.

`docs/dev/engineering-standards.md:398–401` (R10.3) sets a 90% coverage target and marks the general gate aspirational. The assistant-module floor in `ci-pr.yml:80–81` is the coverage gate that actually runs. A registry module would fall under the general rule until someone adds it to a gated set.

## 4. Risks

**Definitions that also filter rows.** The financial opportunity predicate decides which visits appear on a PHI list (`financialForecastOpportunity.ts:29–34`, route guard at `financialDashboard.ts:30`). Stuck-appointment statuses decide which visits appear on the worklist (`financialDashboard.ts:25–30`, architecture line 86). Hearing-test keys and visit statuses decide who enters a cohort (`vcpHearingTestEvents.ts:7–16` and `:31–63`). Nonclinical scope and unit grants decide which locations' dollars are summed (`financialDashboardController.ts:59`, architecture lines 93–99). A registry edit that changes one of those predicates changes access to PHI or to location totals. Hiding a link is not the control (architecture lines 69 and 89). Those entries need a security read on the same pull request as the wording change.

**PHI in the registry and in fixtures.** Cohort membership stores `patient_id` (`RptOrgMonthlyCohortMember.ts:15–18`). Ledger and opportunity responses carry patient-linked fields under `requirePhiAccess()`. A definition entry should carry meaning, owner, and formula only. `docs/dev/engineering-standards.md:416–417` (R10.7) already forbids real patient payloads in fixtures. QVR-69's plan states the same limit for its own fixture (`.cursor/plans/qvr_69_audiogram_parser_66a.plan.md:35`). A shared golden fixture for these metrics has to be synthetic identifiers and amounts.

**Historical numbers move when a formula moves.** ADR-0010 bumps `computation_version` on the planner snapshot when the civil-date definition changes, so a pre-change slice misses (`docs/adr/0010-vcp-civil-date-axis.md:26`). That is a pin of the stored slice until precompute runs. It is not a general policy for financial month-to-date, which reads live rows (architecture lines 137–138). Choosing pin versus recompute for a shared term is still open (section 6). Shipping a "correction" that recomputes completed planner months will change numbers people have already used.

**Agents and prose.** If a registry page is written as instructions to the model, an agent can treat a metric sentence as a build order. The requirement template and `AGENTS.md` already tell agents which pages are contracts. A registry that agents read should stay data: term, formula, owner, effective date. Build orders stay in the card and the plan.

**Two clocks.** ADR-0010 line 39 notes that month-to-date still uses each location's zone, so the products can disagree for the last hours of a Pacific month. A registry that publishes one "month" without naming the clock will recreate the UTC-versus-Central sentence in the operations page (`docs/financial-month-to-date-operations.md:49` versus `planMonths.ts:83–88`).

This brief contains no patient data, host names, key ARNs, account ids, or secrets.

## 5. Recommended scope

Recommended. Mark still decides.

**Must, on this card (parts 1 and 2).** Process only.

- Require numbered, testable acceptance criteria before a card enters planning. The shape already drafted in `.claude/skills/quiver-requirement/reference/requirement_template.md:62–66` (Given / When / Then, including the compliance lines from lines 56–58) is a usable bar. Each criterion should name the entry point and the change that would make a test fail, which is the standard `AGENTS.md:64` and R10.1–R10.2 already ask of code (`engineering-standards.md:382–392`).
- When the card touches auth, PHI, tenancy, infra, or external input, add criteria for who may act, what PHI is touched and where it may appear, the audit action, and the denial when the guard is missing. That matches the done bar's denial case (`AGENTS.md:64`) and the financial routes that already combine `requireFeature` with `requirePhiAccess()` (`financialDashboard.ts:28–36`).
- Add a pull request section "Deviations from plan" that is allowed to say none. R9.11 (`engineering-standards.md:371–372`) covers engineering-rule exceptions and does not cover plan drift. QVR-69 shows the review people already do by hand (`qvr_69_audiogram_parser_66a.plan.md:55–61` and `:376–384`). A template file under `.github/` would make the heading exist; CI still would not judge the prose.
- Keep divergence narrow in the way the card's opinion round described: a criterion with no test, a behavior with no criterion, a file the plan did not list, a reversed decision, or a schema, API, or deploy-order change. Renames inside a listed file stay off that list, or every refactor becomes a product review.

**Could, after parts 1 and 2 have a stable plan shape.**

- Put criterion ids in test names and add a CI check that each id appears. That check is empty until ids exist. R10.2's "name the test after the rule" (`engineering-standards.md:391–392`) can sit beside an id.
- Add a CI check that compares the pull request's paths to a file list in the plan. Do that only once the plan has an explicit list. Scraping today's prose will false-fail.
- Treat an undeclared diff in auth, PHI, IAM, migrations, or audit as a review stop. The mechanism is the PR section plus CODEOWNERS (`.github/CODEOWNERS:3–4`), which already routes every path to one reviewer.

**Out of this card. Recommended as its own card (part 3).**

- A definition registry and a shared computation module. The financial dashboards do not compute "new patient," close rate, ATP, show rate, tested-not-sold, or HA units (section 1). Pointing both UIs at one module means either moving money formulas, moving clinical formulas, or writing a third layer. That is a product change with the conflicts in section 1 still unresolved. Bob's order (criteria, then divergence, then the registry as its own card) matches the size of the work.
- DuckDB adapters and a parity test. There is no DuckDB implementation to adapt (section 1).
- Recomputing or pinning history. ADR-0010 already versions planner snapshots (`docs/adr/0010-vcp-civil-date-axis.md:26`). A blanket recompute is a separate decision.
- Copying this research page into operator-docs. Operators should see the chosen definitions in the existing architecture pages (`docs/vcp-planner-data-and-attribution.md`, `docs/financial-month-to-date-architecture.md`), which are already the contracts those screens claim.

When the registry card is written, a small starter set is safer than a 10–15 metric dump: the five conflicts above (tested-not-sold window, new patient, revenue versus invoiced and the month clock, opportunity, TPA versus private and units versus device dollars). Each entry wants an owner, an effective date, the clock, the grain (patient, visit, invoice, line), and the dependents (which route and which doc). Financial code already imports VCP helpers for excluded statuses and unattributed location (`financialMonthToDateService.ts:28–30`). Extending that pattern, or adding a types module next to `VCP_FACT_DEFINITIONS` (`facts.ts:11–25`), is an implementation choice for that card. Generated prose should replace the sentences that currently disagree, and the golden test should state the chosen rule so it fails when the other rule is still in a doc.

Approval of meaning: CODEOWNERS already requires `@mark-arrowaud` on every path (`.github/CODEOWNERS:3–15`). A domain owner can be the person who proposes the wording. This brief does not assign that owner.

## 6. Open questions

The code does not answer these.

1. Split the registry into its own card, and keep acceptance criteria and divergence on QVR-79? This brief recommends yes (section 5). Mark decides.
2. When a definition changes, do stored planner months stay as reported until someone recomputes, or do they move? ADR-0010 versions snapshots and then expects precompute (`docs/adr/0010-vcp-civil-date-axis.md:26` and `:40`). Financial month-to-date has no snapshot to pin (architecture lines 137–138). The policy can differ by surface, and the card does not say which one is wanted.
3. Who approves a change in meaning: always the CODEOWNERS reviewer, or a domain owner (finance, clinical) with that reviewer merging? The repo has one code owner for every path (`.github/CODEOWNERS:3–4`). It does not name a finance or clinical owner for a metric.
4. For tested-not-sold, is the intended window one calendar month (the code and `vcpPlanner.ts:215–216`) or 90 civil days (the attribution sentence and ADR-0010)? The test suite currently guards the first.
5. For "new patient," which count should a shared term mean: the monthly first-ever cohort, the lifetime-first close-rate denominator, or the private-pay monthly lever? The financial screens do not show the phrase today. Should they, or is the shared registry only for terms both screens already display (invoiced versus revenue, opportunity, device dollars versus HA units)?
6. Is the operations sentence that planner months are UTC (`docs/financial-month-to-date-operations.md:49`) a doc defect against `planMonths.ts:83–88`, or is there an operator-facing UTC view this brief did not find?
7. On a same-timestamp tie, should close rate and the channel split use the same `ORDER BY`? They do not today (`vcpPlannerCloseRateActuals.ts:70–72` versus `vcpPlannerNewPatientChannelActuals.ts:117–119`). The brief cannot tell whether that was deliberate.
8. Should plan files stay as free-form Markdown under `.cursor/plans/`, or does a machine-readable file list and rulings table become part of the criteria gate? CI cannot enforce either until that shape exists (section 3).
