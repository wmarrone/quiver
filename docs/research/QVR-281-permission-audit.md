# QVR-281 permission audit

This page records how financial, VCP, and IWMS permissions work, and the per-person assignment Thomas approved. The approved change is in §4. Questions 5 to 8 in §5 are answered by the implementation. Questions 1 to 4 and 9 are not decided.

Read against master `ee3f2cfc`. Every citation is a path and line on that commit. Linear QVR-281 is in Building, with labels `human:spec`, `human:dev`, and `human:plan`. There are no comments on the card. Related cards are QVR-176 (per-person assignment, released), QVR-261 (practice-group roles, released), QVR-152 (`operational.staff.manage`, in SME validation), and QVR-119 (stakeholder relationship grants, still in Specifying Requirements).

This file is outside the operator-docs manifest. It is not a live contract. Identity, feature defaults, and the catalog cited below are.

## Where the card and the code disagree

The card says practice groups follow practice roles and that a Practice Manager has practice financials. The role names are right. The financial key is not.

A practice group is a Network with `is_practice_group` set. Its memberships use Manager, Provider, and PCC (`packages/types/src/userRoles.ts:53–57`). Defaults for those roles are copied from regular Network Admin and User, then IWMS is turned off for Provider and PCC (`packages/types/src/featureAccessDefaults.ts:112–123`, locked by `packages/types/src/__tests__/userRoles.test.ts:156–177`).

So a practice-group Manager gets the **portfolio** dashboard, both VCP keys, and all three IWMS keys. A practice-group Provider or PCC gets the portfolio dashboard and both VCP keys, and does not get IWMS. None of them get `financial.dashboard.practice`. The resolver also refuses that key unless the home org is an audiology or ENT practice (`apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts:67–70`).

Practice financials, in the sense of `financial.dashboard.practice`, belong to audiology and ENT practices only. Practice Manager, Provider, and PCC all have that key and both VCP keys by default. Only the Manager has IWMS.

## 1. Inventory

Seven keys. Defined in `FEATURE_KEYS` (`packages/types/src/featureCatalog.ts:8–22`) and described in `FEATURES` (`:224–285`). Defaults are `defaultFeatureEnabled` (`packages/types/src/featureAccessDefaults.ts:125–176`). A missing `feature_default` row means off. Operators edit the role ceiling in Feature Access; those routes are `requireOperator` (`apps/api/src/routes/orgs.ts:94–96`, `apps/api/src/routes/authDomains.ts:84–88`).

Hats:

- Regular Network: Admin (`org_admin`), User (`org_user`).
- Practice group (Network + practice-group flag): Manager, Provider, PCC.
- Audiology practice and ENT practice: Manager, Provider, PCC. The two org types share one default function.
- Support Service: Admin, User.
- Investor: Admin, User.
- Platform: Admin, User. Every key below defaults off. `vcp.calculator` is the only one of the seven that may be turned on for the operator shell without an org context (`platformStandalone: true` at `featureCatalog.ts:224–228`).

`Per person` below means `networkAssigned: true`. That flag is enforced only on a regular Network. Everywhere else the same key is the role ceiling alone. See §3.

| Key                             | Label                 | Per person today                                | Regular Network Admin | Regular Network User | Practice-group Manager | Practice-group Provider / PCC | Practice Manager | Practice Provider / PCC | Support Service Admin / User | Investor Admin / User | Platform |
| ------------------------------- | --------------------- | ----------------------------------------------- | --------------------- | -------------------- | ---------------------- | ----------------------------- | ---------------- | ----------------------- | ---------------------------- | --------------------- | -------- |
| `financial.dashboard.practice`  | Practice dashboard    | Role                                            | Off                   | Off                  | Off                    | Off                           | On               | On                      | Off                          | Off                   | Off      |
| `financial.dashboard.portfolio` | Portfolio dashboard   | Role                                            | On                    | On                   | On                     | On                            | Off              | Off                     | On                           | On                    | Off      |
| `vcp.calculator`                | VCP Calculator        | Role                                            | On                    | On                   | On                     | On                            | On               | On                      | Off                          | On                    | Off      |
| `vcp.planner`                   | VCP Planner           | Role                                            | On                    | On                   | On                     | On                            | On               | On                      | Off                          | On                    | Off      |
| `operational.facilities.manage` | Facilities management | Per person on a regular Network; role elsewhere | Ceiling on            | Ceiling on           | On                     | Off                           | On               | Off                     | On                           | Off                   | Off      |
| `operational.equipment.manage`  | Equipment management  | Per person on a regular Network; role elsewhere | Ceiling on            | Ceiling on           | On                     | Off                           | On               | Off                     | On                           | Off                   | Off      |
| `operational.staff.manage`      | Staff & licensure     | Per person on a regular Network; role elsewhere | Ceiling on            | Off                  | On                     | Off                           | On               | Off                     | Off                          | Off                   | Off      |

"Ceiling on" means the role grant is on, and a regular Network member still needs an active `user_feature_assignment` row. There is no backfill of those rows (`docs/adr/0021-network-per-person-feature-assignment.md:31`). A new Network Admin can open the portfolio dashboard and VCP on day one, and cannot open Facilities until someone assigns it.

A Manager who is also a provider holds both role keys, and grants union (`packages/types/src/userRoles.ts:77–79`). That does not add the portfolio key to a practice Manager, or the practice key to a practice-group Manager.

The practice and portfolio keys are mutually exclusive by home org type, even if an operator turns the other cell on. A non-practice home cannot be granted the practice key (`resolveEffectiveFeatures.ts:67–70`). A practice home cannot be granted the portfolio key (`:71–74`). Platform is neither (`:46–48`).

`financial.dashboard.portfolio`, both VCP keys, and all three IWMS keys are business-family keys, so the catalog allows `networkAssigned` on them (`featureCatalog.ts:321–327`, and `packages/types/src/__tests__/networkAssignedFeature.test.ts:42` already expects the portfolio key to be allowed). None of the financial or VCP keys carry the flag today.

Retired org types 4 and 6 still appear in the original seed migrations (`apps/api/src/migrations/1745645100017-FinancialDashboardFeatures.ts`, `1745644800013-VcpCalculatorFeature.ts`, `1745645100021-VcpPlannerFeature.ts`, `1745645100018-OperationalFeatures.ts`). They are not in the live org catalog (`packages/types/src/orgTypes.ts:8`).

### What each key is supposed to mean

- Practice dashboard: month-to-date invoiced, delivered, and collected by location. The catalog also says it unlocks Operational → Triage when the session may see PHI (`featureCatalog.ts:251–256`).
- Portfolio dashboard: the same figures rolled up (`:258–263`).
- VCP Calculator: the calculator. It is also one of four keys that open KPI history and metric definitions.
- VCP Planner: build a plan from clinic actuals (`:231–236`).
- Facilities: ownership, lease, and maintenance (`:265–270`).
- Equipment: equipment records, "including financial history" (`:272–278`).
- Staff: state licenses, renewals, and NPIs (`:280–285`). No pay fields are on the staff routes.

There is no key for revenue as distinct from the dashboard, no key for patient-pay versus payer, and no key for the dollar amounts stored on IWMS rows.

## 2. Enforcement map

Guards read `granted` only. `visible` hides nav and does not deny a route (`packages/types/src/featureAccessDecisions.ts:13–15`). A nonclinical scope of `none` hides business nav except `vcp.calculator` (`resolveEffectiveFeatures.ts:86–91`) and, separately, `assertNonclinicalAccess` returns 403 on the dashboard and on KPI history. That scope is not a way to turn off one financial key.

### `financial.dashboard.practice`

Web routes, all behind `RequireFeatureLayout` for this key (`apps/web/src/App.tsx:165–176`):

- `/financial/practice`
- `/financial/practice/opportunity-visits` and `/financial/practice/:metric`, also behind `RequirePhiAccess`

Nav link `/financial/practice` (`apps/web/src/shells/navRegistry.tsx:287–291`). Triage nav on the practice shell uses this key plus PHI (`apps/web/src/shells/buildFeatureNavGroups.ts:204–214`). KPI history and metric definitions in the financial nav appear when any of the four definition keys is visible (`:328–333`).

API, mounted at `/api/financial` (`apps/api/src/app.ts:446`):

| Route                              | Extra gate                                | What comes back                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /practice/month-to-date`      | feature only (`financialDashboard.ts:26`) | Invoiced, delivered, delivered-unverified, collected, adjustments, draft payments, refunds. Location and day rows. No payer split (`packages/types/src/api/financialDashboard.ts:78–118`). |
| `GET /practice/forecast`           | feature only (`:27`)                      | Opportunity-visit counts and invoiced cents, billing queue, upcoming invoiced (`:145–151`).                                                                                                |
| `GET /practice/worklist`           | feature + PHI (`:28`)                     | Patient rows and `amountCents` (`:159–176`).                                                                                                                                               |
| `GET /practice/ledger`             | feature + PHI (`:29`)                     | Patient, invoice, and child payment/adjustment amounts (`:219–237`).                                                                                                                       |
| `GET /practice/opportunity-visits` | feature + PHI (`:30`)                     | Patient rows and `amountCents` (`:250–263`).                                                                                                                                               |

The browser ledger export writes those amounts to CSV (`apps/web/src/lib/financial/ledgerCsv.ts:6–26`). It calls the same ledger route, so it is not reachable without this key and PHI.

Triage at `/operational/triage-worklists` accepts this key or the portfolio key, and requires PHI (`App.tsx:194–206`). The worklist column is a dollar amount (`apps/web/src/components/operational/TriageWorklistsPage.tsx:240–244`). The API for that page is the worklist route above.

### `financial.dashboard.portfolio`

Web routes (`App.tsx:178–192`): `/financial/portfolio`, plus the PHI ledger and opportunity-visit routes. Nav link (`navRegistry.tsx:292–296`). Triage on the portfolio shell uses this key (`buildFeatureNavGroups.ts:204–214`).

API (`financialDashboard.ts:32–36`): the same five shapes as practice, under `/portfolio/`. Month-to-date and forecast are not PHI-gated. Worklist, ledger, and opportunity visits are.

KPI history uses this key as a scope check, not as the only way in. See the leak list.

### `vcp.calculator` and `vcp.planner`

Web:

| Path                                                      | Gate                                 | File                                                                   |
| --------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------- |
| `/vcp`                                                    | `vcp.calculator`                     | `App.tsx:148–149`                                                      |
| `/vcp/planner`                                            | `vcp.planner`                        | `App.tsx:151–152`                                                      |
| `/vcp/plans`, `/vcp/plans/:slug`, and the plan calculator | either VCP key                       | `App.tsx:158–163`                                                      |
| `/definitions`, `/kpi-history`                            | any of the four definition keys      | `App.tsx:154–156`                                                      |
| Operator org detail: plans, planner, KPI history          | same keys, under `/admin/orgs/:slug` | `App.tsx:480–498`, `apps/web/src/shells/buildOrgDetailNav.tsx:222–238` |

Nav: calculator and planner (`navRegistry.tsx:266–276`). Plans are added when either VCP key is visible (`buildFeatureNavGroups.ts:186–194`). KPI history and definitions are added when any definition key is visible (`:328–333`).

API:

| Route                                                                                    | Gate                                     | File                                      |
| ---------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| `GET /api/archimedes/meta`, `POST /api/archimedes/simulate`                              | either VCP key                           | `apps/api/src/routes/archimedes.ts:10–11` |
| `GET /api/archimedes/planner/hydrate`, `GET /planner/breakout`, `POST /planner/simulate` | `vcp.planner`                            | `archimedes.ts:12–14`                     |
| `GET /api/vcp/planner/actuals`, `GET /api/vcp/planner/bind-targets`                      | `vcp.planner`                            | `apps/api/src/routes/vcp.ts:29–31`        |
| Plan list, get, create, patch, status, delete, groups, units, project, revisions         | either VCP key                           | `vcp.ts:34–61`                            |
| `POST /api/vcp/plans/from-breakout`, `POST /api/vcp/plans/:slug/refresh-from-actuals`    | `vcp.planner`                            | `vcp.ts:38`, `vcp.ts:51–55`               |
| `GET /api/vcp/kpi-history`, `GET /api/vcp/kpi-history/tree`                              | any definition key                       | `vcp.ts:63–70`                            |
| `GET /api/definitions`                                                                   | any definition key                       | `apps/api/src/routes/definitions.ts:10`   |
| `GET /api/ops-scope/practices`                                                           | facilities, equipment, or either VCP key | `apps/api/src/routes/opsScope.ts:15–23`   |

Planner actuals are the clinic money feed. The response includes `revenueCents`, monthly revenue, private-pay average transaction price, TPA unit counts and percent, TPA fit fee, TPA add-on revenue, revenue per hour, and a monthly private-versus-TPA new-patient series (`packages/types/src/api/vcpPlanner.ts:112–138`, `:157–158`, `:80–90`, `:231`). Nothing on that route checks a financial dashboard key.

`GET /api/ops-scope/practices` returns practice names for the scope picker, not dollars. `GET /api/ops-scope/assignable-master-data` is facilities-only (`opsScope.ts:24–27`).

### KPI history and metric definitions

Both screens and both API routes share `DEFINITIONS_FEATURE_KEYS`: `vcp.calculator`, `vcp.planner`, `financial.dashboard.practice`, `financial.dashboard.portfolio` (`packages/types/src/api/definitions.ts:41–46`).

KPI history does not require PHI. The architecture page says a caller who cannot see patient details still receives the totals (`docs/kpi-history-architecture.md:5`). The route checks nonclinical scope, then:

- On a practice effective org, portfolio is not required (`apps/api/src/services/kpiHistory/kpiHistoryServe.ts:85–91`, applied at `:117–118` and `:149–150`).
- On any other effective org, missing `financial.dashboard.portfolio` is a not-found (`:85–91`). The tree route returns an empty node list instead (`apps/api/src/controllers/kpiHistoryController.ts:57–59`).

The reader does not drop financial or payer-mix KPIs when the caller holds only a VCP key. `selectedKpiIds` filters by requested id, domain, and class (`kpiHistoryServe.ts:43–58`). Every catalog KPI is served, including:

- Revenue: `vcp.revenue-cents`, `vcp.revenue-per-hour`, `vcp.atp`.
- Payer mix: `vcp.private-atp`, `vcp.tpa-units`, `vcp.tpa-unit-percent`, `vcp.tpa-fit-fee`, `vcp.tpa-add-on`, `vcp.new-patient-private`, `vcp.new-patient-tpa`, `vcp.booked-tpa-sold-private`, `vcp.booked-private-sold-tpa`, `vcp.tpa-fit-rate`.
- Dashboard totals: `financial.invoiced`, `financial.delivered`, `financial.delivered-unverified`, `financial.collected`, `financial.adjustments`, `financial.draft-payments`, `financial.refunds`, `financial.net-delivered`, plus the three live queue KPIs.

Those ids are filled from stored cents (`apps/api/src/services/kpiHistory/evaluateMonthlyKpis.ts:58`, `:110–117`). The definitions catalog describes the same ids (`packages/definitions/src/kpisCatalog.ts:100`, `:177`, `:800–952`).

`GET /api/definitions` returns labels and formulas, not live totals. The page can download that catalog as CSV (`apps/web/src/lib/definitions/definitionsCsv.ts:9–32`). That is a formula leak, not a revenue-number leak.

### Assistant

Assistant tools do not add a second feature check. They call the same routes:

| Tool                                   | Reads                                   | File                                        |
| -------------------------------------- | --------------------------------------- | ------------------------------------------- |
| `get_kpi_history`                      | `GET /api/vcp/kpi-history`              | `apps/api/src/mcp/tools.ts:286–292`         |
| `get_kpi_scope_tree`                   | `GET /api/vcp/kpi-history/tree`         | `tools.ts:277–283`                          |
| `list_definitions`, `get_definition`   | `GET /api/definitions`                  | `tools.ts:190–205`                          |
| `list_iwms_records`, `get_iwms_record` | IWMS list and get routes                | `tools.ts:208–223`                          |
| `get_practice`                         | org profile, locations, operating units | `apps/api/src/mcp/getPracticeTool.ts:19–26` |

`get_practice` does not return dashboard totals. IWMS reads do. The assistant field policy keeps `purchaseCostCents`, `currentValueCents`, and contract `amountCents` (`apps/api/src/mcp/iwmsRedaction.ts:256–257`, `:288`). Equipment and vendor contracts are list resources (`packages/types/src/assistantGrant.ts:197–208`).

### IWMS keys

Web routes in `App.tsx`:

- Facilities only (`:238–287`): contracts, licenses, practices, operating units, location tags, locations, documents, org profile.
- Facilities or equipment (`:288–307`): contacts, vendors, external credentials.
- Equipment only (`:308–329`): audiology and business equipment, and their imports.
- Staff only (`:330–337`): staff roster and licensure.

API mounts are in `apps/api/src/app.ts:415–434`.

| Surface                                                      | Gate                                                                                  | Money in the payload                                                                                                                                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET/POST/PATCH/DELETE /api/equipment`, plus import          | `operational.equipment.manage` (`apps/api/src/routes/equipment.ts:9`)                 | `purchaseCostCents`, `currentValueCents` (`apps/api/src/entities/Equipment.ts:50–54`). The form labels them Purchase cost and Current value (`apps/web/src/components/operational/EquipmentForm.tsx:529–534`). |
| `GET/POST/PATCH/DELETE /api/vendor-contracts`                | facilities (`apps/api/src/routes/vendorContracts.ts:9`)                               | `amountCents` and billing frequency (`apps/api/src/entities/VendorContract.ts:55–60`). Detail sheet shows Amount (`apps/web/src/components/operational/VendorContractDetailSheet.tsx:124`).                    |
| `/api/ops-licenses`, `/api/org-profile`                      | facilities (`opsLicenses.ts:9`, `orgProfile.ts:9`)                                    | No dollar field.                                                                                                                                                                                               |
| `/api/locations`                                             | facilities or `org-admin.locations.manage` (`apps/api/src/routes/locations.ts:15–18`) | No dollar field. The comment at `:6–10` says planner bind-targets exist so VCP does not widen location reads.                                                                                                  |
| `/api/operating-units`, `/api/location-tags`                 | read: facilities, equipment, or org-admin locations; write: facilities                | No dollar field (`operatingUnits.ts:9–14`, `locationTags.ts:9–14`).                                                                                                                                            |
| `/api/contacts`, `/api/vendors`, `/api/external-credentials` | facilities or equipment                                                               | No revenue. Credential reveal is a secret, not a financial total.                                                                                                                                              |
| `/api/documents`                                             | any of the three IWMS keys (`apps/api/src/routes/documents.ts:13–18`)                 | File bytes for the host record. A contract or equipment document can contain amounts.                                                                                                                          |
| `/api/operational/import` templates                          | facilities, equipment, or org-admin locations (`operationalImport.ts:13–18`)          | Templates, not live totals. Import accepts the cost columns.                                                                                                                                                   |
| `/api/staff`                                                 | `operational.staff.manage` (`apps/api/src/routes/staff.ts:10`)                        | Licenses and profile. No compensation field in the controller.                                                                                                                                                 |
| `POST /api/users/from-ehr-user`                              | equipment or `org-admin.users.manage` (`apps/api/src/routes/users.ts:19–22`)          | Creates a user from an EHR row. Not a money route.                                                                                                                                                             |

The facilities and equipment screens roll those cents up in the browser. Annual run-rate and one-time spend sum contract `amountCents` (`apps/web/src/components/operational/opsSignals.ts:351–357`). Equipment value sums `currentValueCents` (`opsSignals.ts:324`, `:413`). Those figures render as Annual run-rate and Equipment value (`apps/web/src/components/operational/OpsMetricStrip.tsx:56–71`) and on the practice and operating-unit cards (`PracticeSummaryCard.tsx:100–109`, `OperatingUnitSummaryCard.tsx` shows the same asset and spend pair).

### Financial data reachable without a financial key

These are the leaks. "Financial key" means `financial.dashboard.practice` or `financial.dashboard.portfolio`.

1. **Clinic revenue on VCP alone.** `GET /api/vcp/planner/actuals` is `vcp.planner` only (`vcp.ts:29–31`) and returns `revenueCents`, revenue per hour, private-pay average transaction price, and TPA unit and fee dollars (`vcpPlanner.ts:112–138`). `POST /api/vcp/plans/from-breakout` and `POST /api/vcp/plans/:slug/refresh-from-actuals` pull the same actuals under `vcp.planner` (`vcp.ts:38`, `:51–55`). Archimedes hydrate, breakout, and planner simulate are the same gate (`archimedes.ts:12–14`). A plan saved from those actuals can later be read with only `vcp.calculator` (`vcp.ts:34–40`).

2. **KPI history revenue and payer mix with only the calculator.** Any one of the four definition keys opens `GET /api/vcp/kpi-history` (`vcp.ts:63–64`). On a practice effective org, `financial.dashboard.portfolio` is not required (`kpiHistoryServe.ts:85–91`). The body includes `vcp.revenue-cents`, the `financial.*` cent KPIs, and the private-versus-TPA KPIs (`evaluateMonthlyKpis.ts:58`, `:110–117`; catalog ids in `kpisCatalog.ts`). Holding `vcp.calculator` is enough. The same body is what `get_kpi_history` returns. The architecture page states this on purpose (`docs/kpi-history-architecture.md:27`).

3. **Switching into a practice bypasses the portfolio key.** Portfolio is required only when the effective org is not a practice (`kpiHistoryServe.ts:85–91`). A Network user whose portfolio grant was turned off, and who still has `vcp.calculator` (the default), can set the org context to a child practice and read that practice's historical revenue, `financial.*` totals, and private-versus-TPA KPIs. The practice dashboard route still denies them, because that key is judged on the home org (`resolveEffectiveFeatures.ts:67–70`).

4. **IWMS dollar amounts.** Equipment purchase cost and current value, the Equipment value rollup, contract amount, and the Annual run-rate rollup are gated by facilities or equipment, not by a financial key. Citations are in the IWMS table above. The assistant keeps those fields (`iwmsRedaction.ts:256–257`, `:288`).

5. **Patient-pay versus payer on clinical review, with no financial key.** `GET /api/cdr/invoices`, `GET /api/cdr/invoices/:slug`, `GET /api/cdr/line-items`, `GET /api/cdr/payments`, and `GET /api/cdr/payments/:slug` use `cdr.clinical-review.read` or `bullseye.viewer` (`apps/api/src/routes/cdr.ts:66`, `:137–141`). They do not use `requirePhiAccess`. The comment says patient identity is redacted when the session cannot see PHI, and the amounts stay (`cdr.ts:107–109`). Line items include `patientResponsibilityCents` and `insurerResponsibilityCents` (`packages/types/src/api/cdrInvoices.ts:70–71`). Payments include `amountCents` and `payerType` (`packages/types/src/api/cdrPayments.ts:26–31`). Invoice list rows include `totalAmountCents` (`cdrInvoices.ts:15`). Both clinical keys default on for Network Admin, Network User, and every practice role (`featureAccessDefaults.ts:154–161`). They default off for Investor and Support Service.

6. **Definitions describe the money formulas.** `GET /api/definitions` and the CSV download name revenue, private-pay average transaction price, and the financial cent KPIs. They do not return a practice's numbers. Same four keys as KPI history.

Not leaks of this kind:

- Dashboard month-to-date, forecast, ledger, worklist, opportunity visits, triage, and the ledger CSV all require a financial dashboard key. Ledger, worklist, opportunity visits, and triage also require PHI.
- The practice dashboard response has no patient-pay versus payer field (`financialDashboard.ts:78–88`). That split is not on the dashboard. It is on planner actuals, KPI history, and clinical line items.
- Staff licensure does not return pay.
- Fee and adjustment mappings are `org-admin.users.manage` or `org-admin.locations.manage` (`cdr.ts:70–73`, `:144–148`). They are catalogs, not a practice revenue total.
- Marketing list CSV is a different feature and is not a financial export.

## 3. Assignment mechanics, and what reuse takes

### What QVR-176 does today

`networkAssigned: true` on a catalog key means: on a regular Network (`org_type` Network and not a practice group), the role grant is only a ceiling. The user also needs an active `user_feature_assignment` (`featureCatalog.ts:191–195`, `docs/adr/0021-network-per-person-feature-assignment.md:18–21`). Practices, practice groups, Support Services, Investors, and Platform ignore the flag (`FeatureAccessResolver.ts:42–44`, `:100–101`).

Schema:

- `user_feature_assignment`: slug, user, org, feature key, `all_practices`, reason code, note, who granted it, when, channel, and soft revoke columns (`apps/api/src/entities/UserFeatureAssignment.ts:16–66`).
- `user_feature_assignment_practice`: the selected practices when `all_practices` is false (`apps/api/src/entities/UserFeatureAssignmentPractice.ts:13–33`).

Reason codes are `role_responsibility`, `project_support`, `temporary_coverage`, `onboarding`, `delegated_admin`, and `other` (`packages/types/src/api/featureAssignments.ts:6–12`).

API, all behind `org-admin.users.manage`:

- `GET` and `POST /api/users/:slug/memberships/:orgSlug/feature-assignments` (`apps/api/src/routes/users.ts:26`, `:33–34`).
- `PATCH /api/feature-assignments/:slug` and `POST /api/feature-assignments/:slug/revoke` (`apps/api/src/routes/featureAssignments.ts:9–11`).

The service rejects anything that is not a regular Network (`featureAssignmentService.ts:60–66`, `:135–141`, helper at `accessVisibilityScope.ts:18–19`). It rejects a key that is not `networkAssigned` (`featureAssignmentService.ts:143–149`). It rejects a role that is not eligible (`:152–163`). It rejects assigning to yourself (`:112–123`). Create, scope change, and revoke write `FEATURE_ASSIGNMENT_GRANTED`, `FEATURE_ASSIGNMENT_UPDATED`, and `FEATURE_ASSIGNMENT_REVOKED` (`:260`, `:393`, `:459`). Details carry the feature key, practice slugs or `all`, and the reason code. The note is not copied into the audit details (`:269` stores `hasNote` only).

UI: Assigned features renders only on an active regular Network membership (`apps/web/src/components/users/UserMembershipsPanel.tsx:170–176`, section in `NetworkFeatureAssignmentsSection.tsx`). Feature Access labels those cells "Eligible roles (per-person assignment)" only for a regular Network (`apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx:258–261`). A Network Admin holds `org-admin.users.manage` by default and can assign IWMS. That admin cannot edit Feature Access. Only an operator can (`orgs.ts:94–96`).

Turning the role ceiling off denies the key even if an assignment row remains (ADR-0021). That part can stay.

### What would have to change to reuse it

The tables, audit actions, reason codes, self-assignment ban, and role ceiling can stay. Four limits stop a straight reuse.

1. **The flag does nothing outside a regular Network.** `isRegularNetwork` is the guard in the resolver (`FeatureAccessResolver.ts:42–44`) and in the write service (`featureAssignmentService.ts:135–141`). Practice groups and practices need that guard opened, or a second flag with the same tables. Opening it for practice groups is the smaller change: they already have child practices, so `all_practices` and `user_feature_assignment_practice` still mean something. A practice does not have child practices. An assignment there is "this person, this key, this practice," and the practice picker should not appear. Location limits already exist as the nonclinical grant (`orgUsesNonclinicalGrants`, `userRoles.ts:44–46`). Reusing the practice-list table as a location list would be a second scope model.

2. **Financial keys are not marked assignable.** Setting `networkAssigned: true` on a business key is allowed and, on a regular Network, would automatically hit the existing resolver, CRUD, and UI (`featureCatalog.ts:321–327`, ADR-0021 consequence at `:53`). That covers Network Admin and User only. It does not cover practice groups or practices until item 1 is done.

3. **The practice and portfolio keys are tied to home org type.** A Network or practice-group member cannot hold `financial.dashboard.practice` (`resolveEffectiveFeatures.ts:67–70`). Per-person assignment of that key on those hats would still deny. The key they actually have is `financial.dashboard.portfolio`. Withholding "the financials" from a Network person means withholding the portfolio key, and withholding the VCP actuals that do not check it.

4. **No backfill would lock people out.** The IWMS flip did not create assignment rows (`docs/adr/0021-network-per-person-feature-assignment.md:31`). Copying that for financial keys would remove the portfolio dashboard and VCP from every current Network Admin and User until someone assigns them. That changes access. A backfill of one active all-practices row per current eligible member keeps today's access, and an admin can revoke one person afterward. Practices need a whole-practice row instead of a practice list. Practice groups can use the same all-practices row.

Who can assign, if the route stays on `org-admin.users.manage`: Network Admin, practice Manager, and practice-group Manager. Provider, PCC, and Network User cannot. Operators can assign when their own checklist grants that key, and they remain the only editors of the role ceiling.

Identity architecture still says the assigned keys are facilities and equipment only (`docs/identity-and-auth-architecture.md:643`). The catalog and `docs/features-roles-and-shells.md:118` already include staff. A later implementation that adds financial keys has to update the identity page in the same change. This audit does not.

### QVR-119, left alone

QVR-119 is a grant on a stakeholder relationship, from an Investor org to one target org. It is not a grant to a person on a hat. The card is still in Specifying Requirements. Its proposal is a new `financial.dashboard.stakeholder` key on two new routes, a detail level of totals versus per-practice, and a block on every other route when the only path to the target is a stakeholder edge.

Today, before that card, an Investor home already has the portfolio dashboard and both VCP keys on by default (`featureAccessDefaults.ts:91–96`). A stakeholder context can reach portfolio month-to-date, forecast, and planner actuals with those keys. QVR-281 should not store that grant in `user_feature_assignment`, and should not turn the stakeholder edge into a per-person financial key. Investor and Support Service stay role-based.

## 4. Approved proposal

Thomas approved this proposal, including one change to the earlier draft: the four keys are per person on every hat, not only on Networks, practices, and practice groups. Support Service, Investor, and Platform are included. No new keys. The leaks in §2 stay as they are. QVR-119's per-relationship grants stay untouched. Assigning a key to a person on an Investor hat is in scope. A grant to an organization on a stakeholder relationship is not.

The four financial and VCP keys already exist, and they are already separate from IWMS. What was missing is a per-person row. This does not change what each key returns.

Mark these four keys per-person, using the QVR-176 tables, API, audit, and self-assignment ban:

- `financial.dashboard.practice`
- `financial.dashboard.portfolio`
- `vcp.calculator`
- `vcp.planner`

Apply that requirement on every home org type: a regular Network, an audiology or ENT practice, a practice group, a Support Service, an Investor, and Platform.

The catalog flag is `networkAssigned`, with `personAssignment: 'all-orgs'` on these four keys. IWMS keys stay `regular-network` only. Do not widen that org check to the three IWMS keys. Facilities, equipment, and staff stay per-person only on a regular Network. Widening IWMS is an open question, because a practice Provider still cannot be singled out for facilities until that happens.

Home-org type still drops the dashboard key that does not apply (`resolveEffectiveFeatures.ts:67–74`). A Network or practice-group member can be assigned `financial.dashboard.portfolio`, `vcp.calculator`, and `vcp.planner`. A practice member can be assigned `financial.dashboard.practice` and the two VCP keys. Assigning the other dashboard key does nothing.

On a regular Network this is enough to separate IWMS from financials. IWMS is already a per-person row. Revoking the three portfolio and VCP rows leaves facilities, equipment, or staff in place. Leaving `vcp.calculator` or `vcp.planner` assigned still opens clinic revenue and the private-pay versus TPA figures, because those keys do that today (§2). Withholding financials from one person means revoking all of the keys they hold from this list of four, not only the dashboard key.

On a practice or practice group, the same revoke works for someone who already has IWMS through the role. A practice Manager can lose the practice dashboard and both VCP keys and keep facilities, because facilities are still the role grant. A practice Provider still has no IWMS row to grant. Turning the Provider ceiling on for facilities would give facilities to every Provider. That remaining limit is open question 1.

### Where money still shows without a financial key

Assignment does not close these. They stay as they are in §2 unless a later card changes a key.

- Equipment purchase cost, current value, Equipment value, contract amount, and Annual run-rate follow facilities or equipment, not a financial key.
- Clinical review invoices, line items, and payments follow `cdr.clinical-review.read` or `bullseye.viewer`. Line items carry patient responsibility and insurer responsibility. Payments carry an amount and a payer type. No financial key is checked (`cdr.ts:137–141`).
- `vcp.calculator` alone still opens KPI history, including `vcp.revenue-cents`, the `financial.*` cent rows, and the private-versus-TPA rows, when the effective org is a practice (`kpiHistoryServe.ts:85–91`).
- `vcp.planner` alone still returns planner actuals: revenue, private-pay average transaction price, and TPA units and fees (`vcp.ts:29–31`, `vcpPlanner.ts:112–138`).
- Metric definitions still describe those formulas for anyone who holds any of the four keys.

A person with none of the four keys does not get the dashboard, VCP, KPI history, or planner actuals. A person with only the calculator still does get historical revenue. That is the current meaning of the key, kept on purpose.

### Defaults that keep today's access

Do not change a `defaultFeatureEnabled` cell. Do not change who the role ceiling includes. The inventory table in §1 is the ceiling after this change.

The new check would lock people out if it shipped the way IWMS did, with no assignment rows (`docs/adr/0021-network-per-person-feature-assignment.md:31`). Backfill instead, in the same release as the flag. One active assignment per member who is already eligible:

| Hat                       | Keys to backfill for each eligible member                                                                                                            | Scope                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Regular Network           | `financial.dashboard.portfolio`, `vcp.calculator`, `vcp.planner` for Admin and User. Not the practice dashboard.                                     | All practices in that network                |
| Practice group            | The same three keys, for Manager, Provider, and PCC                                                                                                  | All practices in that group                  |
| Audiology or ENT practice | `financial.dashboard.practice`, `vcp.calculator`, `vcp.planner` for Manager, Provider, and PCC. Not the portfolio dashboard.                         | The practice itself. No child-practice list. |
| Support Service           | Whichever of the four the role ceiling already grants. Defaults are the portfolio dashboard for Admin and User, and neither VCP key.                 | Whole organization                           |
| Investor                  | Whichever of the four the role ceiling already grants. Defaults are the portfolio dashboard and both VCP keys for Admin and User.                    | Whole organization                           |
| Platform                  | Whichever of the four the role ceiling already grants. Defaults are off. The practice and portfolio dashboards stay inapplicable to a Platform home. | Whole organization                           |

Skip the backfill when that org has already turned the role ceiling off for that key, and when the key is inapplicable to the home org type. Do not write a stakeholder grant. Do not create IWMS rows on practices or practice groups.

After the backfill, an admin revokes one person's portfolio row, or one VCP row, without editing the role and without touching an IWMS assignment. The role ceiling still wins: ceiling off denies the key even if a row remains.

Location narrowing stays the nonclinical grant. This card does not add a location list to financial assignments.

Who assigns: any holder of `org-admin.users.manage`, and operators. That is not limited to the three named admin roles. A person still cannot assign a key to themselves. Whether assignment should become operator-only is question 7.

### Proposed acceptance criteria

These are a proposal for the card. They are not approved scope.

- **AC1, IWMS without the four keys.** On a regular Network, an access admin assigns facilities, equipment, or staff to one user and revokes that user's portfolio, calculator, and planner assignments. That user opens the IWMS screen and receives 403 on `/api/financial/portfolio/month-to-date`, `/api/vcp/planner/actuals`, `/api/vcp/kpi-history`, and `/api/archimedes/simulate`. Another user in the same role, still holding the backfilled rows, receives 200 on those routes.
- **AC2, the four keys are independent.** On that network, the admin can revoke only `vcp.planner` and leave the portfolio dashboard and the calculator. Planner actuals are 403. The portfolio dashboard and KPI history still load, because the calculator key opens KPI history today.
- **AC3, practice.** On an audiology or ENT practice, revoking one Manager's practice-dashboard, calculator, and planner rows returns 403 on the practice dashboard and both VCP routes for that Manager. That Manager still opens facilities. Another Manager in the practice still has all three.
- **AC4, practice group.** The same revoke of portfolio, calculator, and planner on one practice-group Manager returns 403 on the portfolio dashboard and both VCP routes. Another Manager in the group still has them. The practice-dashboard key cannot be assigned on this hat.
- **AC5, no access change on ship.** Seed the current defaults, run the backfill, and read the dashboard, KPI history, and planner actuals as a Network User, a practice Provider, a practice-group PCC, a Support Service user, and an Investor user. Each receives the same success they receive before the flag. A Platform user receives calculator access only when that role ceiling was already on.
- **AC6, wrong dashboard key.** Assigning `financial.dashboard.practice` on a Network, or `financial.dashboard.portfolio` on a practice, does not grant it. The reason stays `org-type-not-applicable`.
- **AC7, ceiling still wins.** Turning `financial.dashboard.portfolio` off for Network User denies every Network User, including one whose assignment row is still active.
- **AC8, self-assignment and audit.** A caller cannot assign one of the four keys to themselves. Grant, scope change, and revoke write `FEATURE_ASSIGNMENT_GRANTED`, `FEATURE_ASSIGNMENT_UPDATED`, and `FEATURE_ASSIGNMENT_REVOKED`. Details include the feature key and not a dollar amount.
- **AC9, leaks left in place.** Equipment and contract amounts still return for an IWMS holder who has none of the four keys. Clinical review invoice, line-item, and payment amounts still return under the clinical keys. This card does not add a key and does not null those fields.
- **AC10, stakeholder path unchanged.** An assignment row is for a person on a hat, including an Investor hat. It does not create or change a per-relationship grant. QVR-119 remains the owner of that path.

### Migration

- Set `networkAssigned: true` on the four keys in `featureCatalog.ts`. Do not add a feature key. Do not edit `defaultFeatureEnabled`.
- Teach `FeatureAccessResolver` and the assignment service to require an active row for those four keys on every home org type. Leave the IWMS keys on the regular-Network check they have now.
- On a practice, Support Service, Investor, or Platform, accept an assignment with no child practices. The practice picker stays hidden. `all_practices` is the whole organization.
- On a Network or practice group, keep the existing all-practices or selected-practice scope.
- Backfill the rows in the table above for active memberships whose role ceiling is on. One summary audit row records counts only, the same shape as the IWMS flip, and the backfill does create the per-person rows that flip refused to create.
- Show the four keys in Assigned features on every active membership (`UserMembershipsPanel.tsx`).
- Update the identity sentence that still lists only facilities and equipment (`docs/identity-and-auth-architecture.md:643`) and the features page (`docs/features-roles-and-shells.md:118`) so the four keys are named. Do not change what KPI history returns for someone who still holds `vcp.calculator`.

## 5. Open questions for Thomas and Mark

No new key is proposed. These are the choices that would add or retarget one.

1. **IWMS on a practice and a practice group.** The four financial keys become per-person there. Facilities, equipment, and staff stay role-wide. A Provider still cannot be given facilities without every Provider receiving them. Should those three IWMS keys use the same per-person check on practices and practice groups, with a backfill so current Managers keep them?

2. **Revenue inside `vcp.calculator` and `vcp.planner`.** Withholding the dashboard key does not withhold historical revenue or the private-pay versus TPA figures while either VCP key remains. Should a later card split those numbers onto their own keys, or is revoking the VCP rows the withhold Mark wants?

3. **Clinical review amounts.** Invoice totals, patient responsibility, insurer responsibility, and payment amounts are readable with no financial key (`cdr.ts:137–141`). Should a later card require one of the four keys for those cents, or does clinical review keep them?

4. **IWMS dollar amounts.** Equipment cost, current value, and contract amount are readable with no financial key. Should a later card add a key that nulls those fields, or do they stay on the IWMS keys?

5. **Backfill or lockout.** Answered by the implementation: the migration backfills active members whose role ceiling is on, so access does not drop on ship. Recording that choice on the card is still open. A person added after ship, a reactivated member, and the first admin of a new org have none of the four keys until someone else assigns them.

6. **Practice scope.** Answered by the implementation: a practice assigns the whole organization. A Network or practice group uses a practice list. Location limits stay on the nonclinical grant. The financial keys do not have their own location list.

7. **Who may assign.** The implementation keeps assignment on `org-admin.users.manage`. Any holder of that key, and operators, can assign. A person cannot assign their own keys. Whether this should become operator-only is still open.

8. **Practice-group dashboard.** Answered by the implementation: a practice group keeps `financial.dashboard.portfolio` as a per-person row. The practice dashboard does not apply on that hat.

9. **QVR-119.** Investor access stays the role, plus whatever that card grants on a relationship. If that allowlist later distinguishes revenue from payer mix, it is decided there, not by a new key here.
