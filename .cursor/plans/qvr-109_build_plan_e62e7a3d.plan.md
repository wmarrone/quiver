---
name: QVR-109 build plan
overview: "Make planner revenue, units, ATP, TPA fee/add-on and the Delivered card/ledger follow the QVR-83 definitions. One bind-free delivery fragment set in @quiver/definitions, one return-reversal helper, a concession module with an empty-until-approved type list, close reversal, both version stamps, docs, copy, and tests. No new endpoint, shape, feature key, or audit event. Revision 3: registry wiring moves with the files it names, close-reversal consumers and counters corrected, G2 unit and share rule, ATP null on a non-positive share sum, fee populations, registry end states. Revision 4: one close-reversal helper and one ATP/fee compute function shared by the snapshot and live paths, reconciliation fixtures extended, candidate-patient join for the test-event union, unit-eligible fragment composed from haidLineSql. Revision 5 (Bob fold-ins): monthly close-reversal export for queryClosersByLocationMonthly, repurchase-rate-monthly follows repurchaseRateActual, RULE_CARRIERS for unitEligibleHaidLineSql and rule.price-concession-types."
todos:
  - id: p0-preconditions
    content: "P0: record on the card (words only) the 11-defaults approval, decisions D1-D8, export check (G1/G2/G3, negative-line type code, quantity sign, date stamps), concession type inventory (codes only)"
    status: pending
  - id: p1-definitions
    content: "P1: deliverySql.ts fragments (no binds), concession type constant (empty), sqlComputation + ruleComputation, new RULE_CARRIERS entries, DEFINITION_VERSION to 2, hashes:write. No dependents or scope-path edits yet"
    status: completed
  - id: p2-building-blocks
    content: "P2: extract PlannerPrimitives helpers; deliveredQuery.ts + deliveredEvents.ts, priceConcessions.ts, closeReversal.ts (each added to rulesCatalog dependents in the same commit); repurchase lookback; marketing device date. Return-dollar helper stubbed to 0 until P5"
    status: completed
  - id: p3-card-ledger
    content: "P3: deliveredCard.ts and deliveredLedger.ts on deliveredQuery.ts; move scope test + FLAGGED_SCOPE_TESTS path + flaggedRelatedComputation + delivered dependents in one commit; delete deliveredClassification; hashes:write"
    status: completed
  - id: p4-planner
    content: "P4: planner revenue, units, ATP, TPA fee/add-on, close KPIs onto the rule; applyCloseReversals helper and shared ATP/fee compute used by both snapshot and live paths (all five live services); PLANNER_SNAPSHOT_COMPUTATION_VERSION to 3; delete invoice window helper and its dependents entries"
    status: completed
  - id: p5-return-dollars
    content: "P5 (gated): G1 implements return dollars; G2 keeps returnDollarsCentsSql at 0 as the final decided behavior (D8); G3 stops and returns to Mark"
    status: pending
  - id: p6-versions-index-deploy
    content: "P6: expand-only index migration, deploy order, recompute trigger, final hashes:write"
    status: completed
  - id: p7-registry-docs-copy
    content: "P7: registry end states per id (reviewStatus unchanged), pinned NOT_YET_REFLECTED list and :333 guard per D6, docs, UI copy and tests, docs:generate, updocs, remove holding comments"
    status: completed
  - id: p8-tests
    content: "P8: new integration test file(s), rewrites, denial and scope cases, injected clock everywhere"
    status: completed
isProject: false
---

# QVR-109 build plan (revision 5): align reporting data with consolidated definitions

Card: QVR-109, `Planning the Build`. The spec is the card description. The evidence is the Linear document "QVR-109 research brief". Where this plan and the registry text disagree, the registry text in `packages/definitions/src/{datapointsCatalog,kpisCatalog,rulesCatalog}.ts` wins. Quotes below are from branch `feature/definition-registry-kpi-cleanup-2026-10` at `df28286e`.

## 0. Preconditions (builder stops if any is missing)

These are preconditions, not assumptions. Each is recorded on the card in words only (no patient data, paths, screenshots, hostnames).

- **P1. Approval.** Mark approves the 11 proposed defaults and decisions D1 to D8 below, either by a card comment or by merging the plan PR.
- **P2. Export check** (a human, outside the test suite, on a real export). Record:
  - How a return is recorded: `G1` `returned_at` only; `G2` both `returned_at` and a negative line; `G3` negative lines only, no `returned_at`.
  - Whether the line total is after discount and includes tax (default 9).
  - For `G2`: the negative line's type code; the sign of its quantity (positive, negative, or zero); and which of `delivered_at`, `returned_at`, `exchanged_at` it carries. The negative line is dated by the delivery rule. If it has a device type code and no `delivered_at`, the device branch drops it and the return dollars disappear with no error. That outcome is treated like `G3`: stop.
- **P3. Concession type inventory.** A human runs a distinct-values query on `cdr_adjustment.adjustment_type` in the test environment and records the type codes only, with a price-concession or write-off label for each. If no approved list exists at build time, the list ships empty (see Phase 1). Concessions are then zero everywhere and the tie test still holds. The builder never invents codes.
- **P4. Null visit anchor.** Decide D1 below.

Outcomes of P2 and what each unlocks:
- `returned_at` drives units, the close reversal and the repurchase lookback under both `G1` and `G2`. Those phases do not wait for P2.
- Only the return dollars wait (Phase 5). `G1`: the helper reverses the whole line (total less tax) on the return date. `G2`: the helper returns 0 for dollars as the final behavior (D8), because the negative line already carries them, dated by the delivery rule. `returned_at` still drives units and the close reversal.
- `G3` is not covered by the spec. The builder stops and returns to Mark.

## Plan decisions beyond the card (Mark confirms in P1)

- **D1. Completed visit with null `visit_anchor_date`** (`CdrVisit.ts:107` is nullable). Recommended: fall back to `DATE(visit.scheduled_at)`. Alternative: drop the line and count the drops. A silent drop breaks R0 (no quiet data loss), so dropping is not acceptable without a visible count.
- **D2. Fee net test.** For the fitting-fee and add-on `> 0` test: net = line total less line tax plus all concessions allocated to that line that posted on or before the as-of date. The posting date otherwise does not matter.
- **D3. A return reverses only a line that passes the delivery classification.** A returned device with no `delivered_at` has nothing to reverse.
- **D4. The Delivered-unverified subtotal includes the reversals of the lines in its own branch.** The subtotal stays a subset of Delivered.
- **D5. Exchange replacement for the close reversal** is the patient's next active hearing-aid line on a countable invoice with a service date after the exchange date, same org.
- **D6. Pending sentence while the concession type list is empty.** Recommended: the nine entries that depend on concessions keep `NOT_YET_REFLECTED` until an approved list ships (list in Phase 7). Alternative: remove it everywhere and add a sentence that the type list is empty.
- **D7. TPA fee populations.** `tpaFitCents` and `tpaAddlCents` sum only lines that pass the D2 test, the same population as `tpaFitCount` (today all three are filtered on `> 0`). Concessions follow the card: they count in the month they post. A concession posted this month on a passing fee line delivered in an earlier month changes this month's cents but not its count. This is intended, and it is the same posting-month behavior as revenue.
- **D8. G2 return dollars.** If P2 records `G2`, `returnDollarsCentsSql()` returning `0` is the final, decided behavior, not a stub. Its doc comment says the negative line carries return dollars by the export decision. The registry and docs say so too.

## Registry text the build implements (quoted)

- `datapoint.delivered-revenue` (`datapointsCatalog.ts:160`): "A device line counts on its delivery date. A device with no delivery date does not count. A service or fee line on a completed visit counts on the visit date. A service or fee line on a visit that is not completed does not count. A service or fee line with no visit counts on the service date once that day has passed. Each line counts on its own day, so a delivery split across months is split across those months. A return reduces the amount once, on the return date. An exchange is a return of the original item plus a new delivery of the replacement. The amount is the line total less line tax."
- `datapoint.haid-delivered` (`:177`): "Its quantity counts on its delivery date. An undelivered aid is not a unit yet. A returned aid subtracts its quantity on the return date. An exchange counts as a return plus a new delivery."
- `vcp.atp` (`kpisCatalog.ts:152`): "Pooled average of invoices with an active hearing-aid line whose net pre-tax price is above zero: the sum of each invoice's net pre-tax price times its delivered share, divided by the sum of delivered shares. Delivered share is the hearing-aid quantity delivered that month divided by the invoice's total hearing-aid quantity, counted line by line. A line with quantity 2 has one delivery date, so it counts in full or not at all. Net price is the active-line total before tax, less that invoice's price concessions. A returned aid takes back its delivered share and its dollars in the month of the return. A closed month's average can change when a later concession posts."
- `datapoint.close-reversal` (`datapointsCatalog.ts:127`): "A close reversal posts when a patient returns every hearing-aid line that made them a close. It counts one patient, in the Central month of the return that completes it [reworded to calendar month, default 3], at the same location as the close. A partial return does not reverse the close while at least one hearing-aid line from the window is not returned. An exchange does not reverse the close when the replacement's service date is inside the sale window. An exchange after day 89 does."
- `vcp.tpa-fit-rate` (`kpisCatalog.ts:595`, axis `booked`): "any hearing-aid close within 90 days, minus close reversals posted in the window, divided by booked-TPA new patients."
- `vcp.booked-tpa-sold-private` (`:555`) and `vcp.booked-private-sold-tpa` (`:575`): "Closed new patients booked as TPA whose qualifying hearing-aid sale was private-pay [or booked private, sold TPA], minus close reversals posted in the window for those sales."
- `datapoint.price-concession` (`:220`): "In revenue it counts in the month it posts. Average transaction price ties it to its sale. The concession belongs to the line named on the adjustment. When the adjustment names no line, it is split across the invoice's active lines in proportion to their pre-tax amounts."
- `rule.price-concession-types` (`rulesCatalog.ts:305`): "The mapped type list is open until the adjustment types are inventoried."
- `financial.delivered-unverified` (`kpisCatalog.ts:812`): "Non-device lines with no visit whose service date has already passed, before tax. Included in Delivered and shown as its own subtotal."

## Design

```mermaid
flowchart LR
  consts["definitions: deliverySql.ts + concession types constant"]
  fp["definitionFingerprint: sqlComputation + flagged rule.device-product-types"]
  base["metrics/deliveredQuery.ts"]
  card["deliveredCard.ts + deliveredLedger.ts"]
  ev["deliveredEvents.ts"]
  conc["priceConcessions.ts"]
  rev["closeReversal.ts"]
  planner["planner revenue, units, ATP, TPA fee, close KPIs"]
  snap["snapshot primitives + versions"]
  consts --> fp
  consts --> base
  base --> card
  base --> ev
  ev --> planner
  conc --> planner
  rev --> planner
  planner --> snap
```

File split in `apps/api/src/services/metrics/` (each stays under 500 lines):
- `deliveredQuery.ts`: the base line query (line, invoice and visit joins with `org_id`, countable and active scope, location filter) and the composition of `deliveredInWindowSql` and `returnedInWindowSql` with the caller's windows. Everything else builds on it.
- `deliveredCard.ts`: card day sums and the unverified subtotal.
- `deliveredLedger.ts`: ledger rows, ledger count, child lines.
- `deliveredEvents.ts`: planner delivery and return events by location and month.
- `priceConcessions.ts`, `closeReversal.ts`.

Event model used by card, ledger, revenue, units and ATP (one place, so a return is reversed once and on its own date):
- A **delivery event** has a date from `deliveredDateSql`, sign +1, and amounts from the line.
- A **return event** exists only for a line that passes the delivery classification (D3). Its date is `returnedDateSql`: `DATE(returned_at)`, or `DATE(exchanged_at)` when `returned_at` is null. It has sign -1, the same quantity (partial quantity is not supported), and the same net amount (total less tax), applied once.
- **Unit-eligible line:** an active HAID line with `quantity > 0` and `total_amount_cents >= 0`. Only unit-eligible lines create unit events and delivered share, under every outcome. A line with negative quantity or a negative amount (the `G2` negative line) contributes dollars only. The bound is `>= 0`, not `> 0`: a TPA fitting's $0 hearing-aid line is still a delivered unit.
- A month's figure is the sum of delivery events dated in it plus return events dated in it.
- Location for both events is the invoice's attributed location (`attributedLocationSql('invoice.location_id')`).

## Phase 1. Definitions package (fragments, constant, version)

Files: new `packages/definitions/src/deliverySql.ts` (re-exported from the package index and imported by `definitionFingerprint.ts`; keep [sql.ts](packages/definitions/src/sql.ts) small), [rules.ts](packages/definitions/src/rules.ts) or a new `priceConcession.ts` for the type list, [definitionFingerprint.ts](packages/definitions/src/definitionFingerprint.ts), [version.ts](packages/definitions/src/version.ts), [catalog.test.ts](packages/definitions/src/__tests__/catalog.test.ts).

**Wiring choice:** registry edits that name a file happen in the commit that creates or deletes that file. `catalog.test.ts:410` reads every `dependents` file, and `scripts/write-definition-hashes.ts:14` reads every `FLAGGED_SCOPE_TESTS` path, so both fail on a path that does not exist yet. Phase 1 changes no `dependents` entry and no scope-test path. Phase 2 adds each new metrics module as a dependent in the commit that creates it. Phase 3 moves the `rule.device-product-types` scope test and its dependents. Phase 4 removes `invoiceWindow` when it deletes that file.

Contract for every fragment:
- No binds. A fragment is a plain string. Catalog constants are inlined through `sqlStringList`, the way `countableInvoiceSql` does. Window bounds are never inside a fragment; the caller passes window SQL it built (`locationInstantWindowOr` returns TypeORM named parameters). `SqlFragment` with positional `?` is not used here, because the card query (`financialMonthToDateService.ts:387`) and the ledger queries (`financialLedgers.ts` about `:347` and `:747`) use named parameters.
- Column names are snake_case (works in SELECT, GROUP BY and WHERE in the TypeORM query builder, as `countableInvoiceSql` already does).
- Fixed aliases, passed as arguments with these defaults: `line`, `invoice`, `visit`.
- The visit join the fragments assume, exactly: `LEFT JOIN cdr_visit visit ON visit.id = invoice.visit_id AND visit.org_id = invoice.org_id AND visit.deactivated_at IS NULL`. In TypeORM property form, the same join text is `visit.id = invoice.visitId AND visit.orgId = invoice.orgId AND visit.deactivatedAt IS NULL`.

Fragments (each is hashed in `sqlComputation()` at the fixed aliases):
1. `deliveredDeviceBranchSql()`: `(line.type_code IN (<DEVICE_TYPE_CODES>) AND line.delivered_at IS NOT NULL)`.
2. `deliveredServiceBranchSql()`: non-device line, `invoice.visit_id IS NOT NULL`, `visit.status = 'completed'`, and a visit date that exists (the anchor, or with D1 the scheduled-date fallback). A non-completed visit makes the line not delivered.
3. `deliveredUnverifiedBranchSql()`: non-device line, `invoice.visit_id IS NULL`, `invoice.issued_at IS NOT NULL`.
4. `deliveredDateSql()`: a `CASE` returning a calendar date, for SELECT and GROUP BY only. Device: `DATE(line.delivered_at)`. Service: `COALESCE(visit.visit_anchor_date, DATE(visit.scheduled_at))` (D1). Unverified: `DATE(invoice.issued_at)`. Else NULL. Do not use this expression in WHERE: a CASE there prevents index use.
5. `deliveredInWindowSql({ device, service, serviceScheduledFallback, unverified })`: the WHERE shape. It takes the window SQL strings the caller built and returns `((<device branch> AND <device>) OR (<service branch> AND (<service> OR (visit.visit_anchor_date IS NULL AND <serviceScheduledFallback>))) OR (<unverified branch> AND <unverified>))`. The caller builds `device` on `line.delivered_at`, `service` on `visit.visit_anchor_date`, `serviceScheduledFallback` on `visit.scheduled_at`, and `unverified` on `invoice.issued_at`, all with `locationInstantWindowOr(locSql, <column>, catalog, <prefix>, 'civilThroughAsOf')`. Every comparison is on a bare column, so indexes can be used. A date column compared with the window bounds works because the `civilThroughAsOf` bounds are UTC-midnight dates.
6. `returnedDateSql()`: `CASE WHEN line.returned_at IS NOT NULL THEN DATE(line.returned_at) WHEN line.exchanged_at IS NOT NULL THEN DATE(line.exchanged_at) END`.
7. `returnedInWindowSql({ returned, exchanged })`: `((line.returned_at IS NOT NULL AND <returned>) OR (line.returned_at IS NULL AND line.exchanged_at IS NOT NULL AND <exchanged>))`. Callers build `returned` and `exchanged` windows on those bare columns.
8. `netLineCentsSql()`: `(line.total_amount_cents - COALESCE(line.line_tax_cents, 0))` (default 9).
9. `unitEligibleHaidLineSql(lineAlias = 'line')`: composed as `(${haidLineSql(lineAlias)} AND ${activeLineSql(lineAlias)} AND ${lineAlias}.quantity > 0 AND ${lineAlias}.total_amount_cents >= 0)`. It does not hardcode `'HAID'`, so the type code stays in one place (`HEARING_AID_TYPE_CODE`) for the fingerprint and the carrier test.
10. `priceConcessionTypeSql(adjAlias = 'adj')`: `adj.adjustment_type IN (<PRICE_CONCESSION_ADJUSTMENT_TYPES>)`. When the list is empty it returns `1=0` (`sqlStringList` throws on an empty list, so this function must special-case it).

Constants:
- `PRICE_CONCESSION_ADJUSTMENT_TYPES` in `@quiver/definitions`: `readonly string[]`, empty until P3 is recorded. It is a code list in the package, not a database table (per-organization editing is SME-open; if SME later wants that, the write route needs `assertUnrestrictedNonclinical` and a fail-closed `requireAuditLog` before the write). Add it to `ruleComputation()` so the fingerprint hashes it.
- `rule.price-concession-types` text stays pending and unapproved.

Phase 1 registry edits (none of them names a file path):
- Add the fragment computation to `sqlComputation()`.
- Add the carriers to `RULE_CARRIERS` in `catalog.test.ts` (`:434-474`), each `from: '@quiver/definitions'`. Adding a carrier is harmless before a dependent uses it. `countableInvoiceSql` and `activeLineSql` already carry their rules.
  - `rule.device-product-types`: keep `DEVICE_TYPE_CODES` (the worklists still import it) and add `deliveredDeviceBranchSql`, `deliveredDateSql`, and `deliveredInWindowSql`.
  - `rule.hearing-aid-line` (`:441-444`): add `unitEligibleHaidLineSql` beside `haidLineSql` and `HEARING_AID_TYPE_CODE`.
  - `rule.price-concession-types`: add a new entry with `priceConcessionTypeSql` and `PRICE_CONCESSION_ADJUSTMENT_TYPES`. It must exist before Phase 2 adds `priceConcessions.ts` to that rule's `dependents`, because `catalog.test.ts:415` expects carriers for any entry with dependents.
- Bump `DEFINITION_VERSION` from 1 to 2 once, here. Fix the stale doc comment in `version.ts` ("Nothing reads this until the cohort stamp takes it over").
- Run `pnpm --filter @quiver/definitions hashes:write`. This is safe now because every `FLAGGED_SCOPE_TESTS` path still exists. The hash test (`definitionHashCheck.test.ts:43`) compares the live fingerprint with the committed baseline, so run `hashes:write` again at the end of every later phase that edits a fragment, the constant, or a scope-test file, and as the last step of the work.

## Phase 2. Shared building blocks (no consumer changes yet)

Order inside the phase matters. Each new file is added to `rulesCatalog.ts` `dependents` in the commit that creates it, and each new file must import its carrier:
- `countableDependents` and `activeLineDependents` (`:30-40`) get the new modules that call `countableInvoiceSql` or `activeLineSql`.
- `rule.hearing-aid-line` `dependents` gets `deliveredEvents.ts`, which imports `unitEligibleHaidLineSql`.
- `rule.price-concession-types` `dependents` (`rulesCatalog.ts:309`, empty today) gets `priceConcessions.ts`, which imports `priceConcessionTypeSql`.

1. **Pure refactor commit first:** extract the `PlannerPrimitives` type, `emptyPrimitives`, `primitivesHaveActivity`, and `mergePrimitives` from [vcpPlannerPrimitives.ts](apps/api/src/services/vcp/vcpPlannerPrimitives.ts) (756 lines) into a new `apps/api/src/services/vcp/vcpPlannerPrimitiveTypes.ts`, re-exported from the old path. There is no behavior change and the existing tests pass. The new counters (Phase 4) are added only in the new file, plus the gather step that stays in the old file.
2. **Base query and events:** `deliveredQuery.ts` and `deliveredEvents.ts`. Every join carries `org_id` (`visit.org_id = invoice.org_id`, `line2.org_id = line.org_id`). The events give amounts and unit-eligible HAID quantities by location and month, split private and TPA by `managedCareInvoiceCondition`. The return-dollar part is a named function `returnDollarsCentsSql()` in `deliveredQuery.ts`, stubbed to the constant `0` in this phase with a comment that Phase 5 decides it. No PR leaves Building while it is still an undecided stub.
3. **Concessions:** `priceConcessions.ts`.
   - Source: `cdr_adjustment adj` joined to `cdr_invoice invoice` on `adj.invoice_id = invoice.id AND adj.org_id = invoice.org_id`, with `countableInvoiceSql('invoice')` and `priceConcessionTypeSql('adj')`. Only adjustments on a countable invoice count. A concession follows the invoice's location. It keeps its stored sign: a concession is normally negative, so net = lines + concessions.
   - Cutoff: every concession read has `DATE(adj.adjusted_at) <= <as-of civil date>`, bound from the injected as-of date. This applies to revenue (posting month inside the window and on or before as-of), to ATP `net(I)`, and to the D2 fee net. Tests stay deterministic with an injected clock.
   - Line link: `adj.line_item_id` names the line. A null link means no line: split across the invoice's active lines by pre-tax amount, with remainder cents to the largest line (ties go to the lowest line id). An invoice with no active lines drops the concession.
   - The split is a pure function `allocateNoLineConcession(lines, cents)` in the same file. It is unit-tested alone and run in TypeScript over only the no-line rows, a small set.
   - Outputs: (a) concessions by location and posting month (`DATE(adj.adjusted_at)`), unallocated, for revenue; (b) per-line allocations with the posting date, for ATP and the fee test.
   - Null-link count: the module also returns `nullLinkCount`, the number of in-scope price-concession adjustments with a null `line_item_id`. It is stored as the snapshot counter `adjustmentNullLinkCount` and is not mapped into the API response. R7.1 says there is no structured logger yet, so nothing is logged and `console` is not used.
   - This is the only new file where `cdr_adjustment` text lives, so `metricsBoundary.test.ts` stays green without an `ALLOW` change.
4. **Close reversal:** `closeReversal.ts`. Rules from the registry text, then the query shape.
   - **Close set `S`:** the active hearing-aid lines on countable invoices inside the close's 90-day window, found by the same `haidSaleWithinWindowJoinSql` join. That join is unchanged, so test months keep their closes.
   - **Taken back:** a line in `S` is taken back when `returned_at` is not null, or when `exchanged_at` is not null and its replacement (D5) has a service date outside the window or does not exist. An exchange after day 89 reverses; this is marked SME-open. An exchange whose replacement's service date is inside the window does not count.
   - **Posting:** the reversal posts only when every line in `S` is taken back, so a partial return does not reverse. It posts in the calendar month of the latest taking-back date among the lines (the return that completes it), at the close's location.
   - **Query shape (driven from the window):**
     1. Find return and exchange events dated in the window: `cdr_line_item` HAID lines matched by `returnedInWindowSql` on bare `returned_at` and `exchanged_at`, so the new `(org_id, returned_at)` and `(org_id, exchanged_at)` indexes apply. This gives candidate `(org_id, patient_id)` pairs.
     2. For those patients only, load the test events from the source each consumer already uses: `sqlHearingTestEventsUnion` and `hearingTestEventsUnionParams` from `vcpHearingTestEvents.ts`, the same source `vcpPlannerNewPatientChannelActuals.ts:7` imports. The shared union only takes org ids (`hearingTestEventsUnionParams` returns `[orgIds, orgIds]`), so do not add a parameter to it. Wrap it as a derived table and join that table to the candidate set: `FROM (<sqlHearingTestEventsUnion()>) ev INNER JOIN (<candidate returns query>) cand ON cand.org_id = ev.org_id AND cand.patient_id = ev.patient_id`. Bind `hearingTestEventsUnionParams(orgIds)` first, then the candidate query's binds, in placeholder order.
     3. For each test event, build `S` with `haidSaleWithinWindowJoinSql`, check that every line is taken back, and check that the completing date falls in the window.
   - **Lookback:** the test event can be from any month before the window. The lookback is unbounded, pending SME ("a return long after the trial period" is SME-open). The candidate-patient restriction keeps the query small.
   - **Attributes, from the same test-event row and sale join the consumers use**, so a reversal agrees with the close it reverses:
     - `patientType`: new patient or repurchase, from the event union and `patientIdsInRepurchaseCohortForEvents`.
     - `opportunistic`: the flag the opportunistic consumer reads from the event.
     - `bookedChannel`: from the appointment type payer-channel mapping on the event, as in the channel consumer.
     - `billedChannel`: `managedCareInvoiceCondition` on the sale invoice, as the cross-channel counts use it.
     - `locationId`: the close's location, attributed the way each consumer attributes its close (first-test or cohort location).
   - **Exports:** `queryCloseReversalsByLocation` (window totals per location, with the attributes above, for the six window counters) and `queryCloseReversalsByLocationMonthly` (new-patient reversal counts keyed by `(locationId, returnYear, returnMonth, bookedChannel)`, where `bookedChannel` is `'private'` or `'tpa'`, the same key shape `queryClosersByLocationMonthly` returns).
   - **Consumers:** listed with their counters in Phase 4. `vcpPlannerVisitTimeActuals.ts` must NOT consume the reversal. A catalog test near `catalog.test.ts:344` ("counts a close reversal in the return month and leaves the sale on the service date") enforces this at the registry level.
5. **Repurchase lookback:** in [vcpHearingTestEvents.ts](apps/api/src/services/vcp/vcpHearingTestEvents.ts) (`patientIdsInRepurchaseCohortForEvents`, `:341-379`), ignore a hearing-aid line whose `returned_at` date is before the test day. Only `returned_at` removes a prior purchase. An exchanged line (`exchanged_at` set, `returned_at` null) still counts as a prior purchase, because the replacement exists. A return after the test day does not change that month's cohort. Optional (Could): fold the per-event `MAX(invoice.issued_at)` queries into one set query in the same edit.
6. **Marketing device date:** in [evaluateMatch.ts](apps/api/src/services/marketing/evaluateMatch.ts), `deviceEventAt` (`:106-108`) becomes `asDate(device.lineDeliveredAt) ?? asDate(device.observedAt)`. Add the both-dates case to the existing `apps/api/src/services/marketing/__tests__/evaluateMatch.test.ts`.
7. Run `hashes:write` if a fragment changed in this phase.

## Phase 3. Delivered card and ledger on the shared rule

Files: [financialMonthToDateService.ts](apps/api/src/services/financial/financialMonthToDateService.ts) (`queryDeliveredDayCents`, about `:357-430`), [financialLedgers.ts](apps/api/src/services/financial/financialLedgers.ts) (`listDeliveredLedger` about `:338-420`, and the `loadLineChildren` `delivered` case about `:720-785`), [financialLocationPredicates.ts](apps/api/src/services/financial/financialLocationPredicates.ts), [deliveredClassification.ts](apps/api/src/services/financial/deliveredClassification.ts).

- **One query:** `deliveredCard.ts` and `deliveredLedger.ts` (on `deliveredQuery.ts`) replace the three copies: card day sums, ledger rows and count, and child lines. Both financial files call them. This is the move the comment at `financialMonthToDateService.ts:358-361` said waits for this card; remove that comment.
- **Amount:** `netLineCentsSql()` summed on delivery events, minus the return events' net amounts (`returnDollarsCentsSql()`, decided in Phase 5). The card does not subtract price concessions (comment ab169834). A ledger row's `amountCents` is the sum of that invoice's lines delivered in the window, plus the return reversals dated in the window. It is not the invoice total. Child-line amounts follow the same rule.
- **Service-branch window:** replace `locationServiceDeliveredWindowOr(...)` with `locationInstantWindowOr(locSql, 'visit.visit_anchor_date', catalog, prefix, 'civilThroughAsOf')`, plus the D1 scheduled-date fallback window on `visit.scheduled_at`, both passed into `deliveredInWindowSql`. The mixed day fold is removed.
- **Unverified subtotal** (`deliveredUnverifiedCents`, `financial.delivered-unverified`): it stays, before tax, and includes the reversals of its own branch (D4). "Once that day has passed" keeps today's meaning: the service date is on or before the location's as-of date, from the `civilThroughAsOf` window. The as-of date is injected through the catalog the caller already builds, never `NOW()` (R10.7).
- **Scope-test move, in one commit:**
  - Create `apps/api/src/services/metrics/__tests__/deliveredQuery.test.ts` with real assertions. Behavior first: a device with and without `delivered_at`, a completed and a non-completed visit, a null anchor following D1, and the unverified branch through as-of. Then the fragment shape: visit anchor present, `ended_at` absent.
  - Set `FLAGGED_SCOPE_TESTS['rule.device-product-types']` in `definitionHashCheck.ts` to that path.
  - Add the delivery fragments to `flaggedRelatedComputation('rule.device-product-types')` (`definitionFingerprint.ts:90`). A later change to a fragment then forces a scope-test change, which is the intent of comment 318c54cb.
  - In `rulesCatalog.ts`, replace the `delivered` const (`:27`, `deliveredClassification.ts`) with `deliveredQuery.ts` in the `rule.device-product-types` dependents (`:292`). Add `deliveredCard.ts` and `deliveredLedger.ts` where they call the countable and active-line helpers.
  - Delete `deliveredClassification.ts` and `deliveredClassification.test.ts` (the forbidden-column assertions at `:44` and `:70` go with it).
  - Run `hashes:write`.
- **Also delete:** `locationServiceDeliveredWindowOr`, `financialDeliveredDayModeSql`, `financialDeliveredInstantSql`, `financialDeliveredCandidateSql`, `financialDeliveredUnverifiedCaseSql`, `DELIVERED_SQL`, `FINANCIAL_DELIVERED_SQL_FORBIDDEN`, `assertDeliveredSqlOmitsCloseOutColumns`, and `FINANCIAL_DELIVERED_DEVICE_CODES`. Keep `locationBeforeInstantOr`, because `financialWorklists.ts:200` still uses it. Drop the `endOfLocalDayExclusive` import if it becomes unused.
- **Tests:** in `financialLocationPredicates.test.ts`, remove the service-delivered case at `:79` and keep the stuck-appointment case at `:89`. Update `financialCivilDateWindows.test.ts`.
- **Unchanged:** the Missing-serial and Undelivered-devices worklists stay on `line.deliveredAt` (device branch only).
- **Scoping and guards:** every new join predicates `org_id` in addition to the outer `org_id IN (...)` and the location filter (`UNATTRIBUTED_LOCATION_ID = 0` only for unrestricted reads). Month-to-date keeps `assertNonclinicalAccess`. The delivered ledger keeps `requireFeature`, `requirePhiAccess()`, and its existing read audit action.

## Phase 4. Planner onto the rule

Files: [revenueByLocationMonth.ts](apps/api/src/services/metrics/revenueByLocationMonth.ts), [vcpPlannerUnitActuals.ts](apps/api/src/services/vcp/vcpPlannerUnitActuals.ts), [vcpPlannerAverageTransactionPriceActuals.ts](apps/api/src/services/vcp/vcpPlannerAverageTransactionPriceActuals.ts), [vcpPlannerTpaEconomicsActuals.ts](apps/api/src/services/vcp/vcpPlannerTpaEconomicsActuals.ts), `vcpPlannerPrimitives.ts` (gather and assemble only), `vcpPlannerPrimitiveTypes.ts`, `completedMonthOutputs.ts`, [vcpPlannerMetricSnapshot.ts](apps/api/src/services/vcp/vcpPlannerMetricSnapshot.ts).

- **Revenue** (private and TPA split, monthly series, T3 and T12, completed months, revenue per hour). A month's figure is the sum of:
  - delivery events' net cents dated in the month;
  - return events' net cents (negative) dated in the month;
  - concessions posted in the month, on or before as-of, with their stored sign.

  The private/TPA split uses `managedCareInvoiceCondition`. Completed months stay on the Central clock. Revenue per hour keeps its denominator.
- **Units** (hearing-aid, TPA, TPA unit mix): a month's figure is the unit-eligible quantity on delivery events dated in the month, minus the unit-eligible quantity on return events dated in the month. An exchange is a return event on `exchanged_at` (when `returned_at` is null) plus the replacement's own delivery event. Units are counts, so tax and concessions do not apply. Under `G2` the negative line is not unit-eligible, so it cannot count twice.
- **ATP and private ATP**, per invoice `I` with at least one active HAID line, for month `m`:
  - `haidQty(I)` = the sum of `quantity` over the unit-eligible HAID lines of `I`. Exclude `I` from ATP when `haidQty(I) <= 0`.
  - `dq(I, m)` = the unit-eligible quantity on the HAID delivery events of `I` dated in `m`, minus the unit-eligible quantity on the HAID return events of `I` dated in `m`. It is counted line by line, so a line counts in full or not at all.
  - `share(I, m) = dq(I, m) / haidQty(I)`. It is negative in a return month: a returned aid takes back its delivered share and its dollars.
  - `net(I)` = the pre-tax amount (total less tax) summed over the active lines of `I`, including negative lines, plus all price concessions on `I` posted on or before as-of. Concessions keep their stored sign, use the per-line allocation, and count only on a countable invoice. The numerator scope stays the whole invoice's active-line total (default 6).
  - `I` qualifies when `net(I) > 0`.
  - `ATP(m)` = the sum over qualifying `I` of `net(I) * share(I, m)`, divided by the sum over qualifying `I` of `share(I, m)`. ATP is null when that share sum is `<= 0`, for example a month that holds only returns. A closed month's ATP can move when a later concession posts, as the registry says.
  - **Private ATP:** the same, restricted to invoices where `NOT managedCareInvoiceCondition('invoice')`.
  - **Rounding:** happens once, at the end, in `computeAverageTransactionPriceActual(weightedCents, shareSum)` (whole dollars, as today). The counters hold unrounded floats, and the `<= 0` null check runs on the pooled share sum after merging locations and months. That one function serves both paths: `assemblePlannerActuals` (snapshot) and the live wrapper `queryVcpPlannerAverageTransactionPriceActuals`, which must sum the same per-location rows into `atpWeightedCents` and `atpShareSum` and then call it. No second ATP formula exists.
  - **Snapshot counters:** replace `atpTotalCents` and `atpInvoiceCount` with `atpWeightedCents` (float, the sum of `net * share`) and `atpShareSum` (float). Replace `atpPrivateTotalCents` and `atpPrivateInvoiceCount` with `atpPrivateWeightedCents` and `atpPrivateShareSum`. Update `assemblePlannerActuals` (`:700-705`) and `primitivesHaveActivity` (`:210-211`) to read the new names.
- **TPA fitting fee and add-on:**
  - Join fee lines to `cdr_fee_mapping` on `org_id` and description, as today.
  - Date a fee line by `deliveredDateSql`: the completed visit date, or the service date with no visit. A fee on a non-completed visit is left out.
  - Passing line: D2 net `> 0`. Per D7, all three counters use passing lines only.
  - `tpaFitCents` = the pre-tax cents of passing fitting-fee lines delivered in the month, plus concessions posted in the month (on or before as-of) that are allocated to passing fitting-fee lines.
  - `tpaFitCount` = the count of passing fitting-fee lines delivered in the month.
  - `tpaAddlCents` = the same as `tpaFitCents`, for passing add-on lines. It stays divided by `tpaFitCount`, as today.
  - The names are unchanged; the meaning changes.
  - The live wrapper `queryVcpPlannerTpaEconomicsActuals` and the snapshot path both call `computeTpaEconomicsActual(fitCents, fitCount, addlCents)` on the same per-location rows.
- **Close-reversal counters.** All seven are numbers in `REQUIRED_PRIMITIVE_COUNTER_KEYS`. They are stored separately and subtracted in `assemblePlannerActuals`, so the raw closes stay visible in the snapshot.
  - `closeReversalNewCount` is subtracted from `closeClosedCount` in `closeRateActual` (`percent2(p.closeClosedCount, p.closeNewPatientCount)`, `vcpPlannerPrimitives.ts:732`). It is added to `tnsCount` in `patientTestedNotSoldCountActual` (`:740`).
  - `closeReversalOpportunisticCount` is subtracted from `opportunisticOppClosedCount` in `opportunisticOppClosedCountActual` (`:730`).
  - `closeReversalRepurchaseCount` is subtracted from `repurchasedCount` in `repurchaseRateActual` (`:739`). It does not add to `tnsCount`. There is no per-month repurchase close series: `vcp.repurchase-rate-monthly` is derived in `hydrateFromPlannerActuals.ts:163-166` as `repurchaseRateActual / months`, so it picks up the reversal through `repurchaseRateActual` with no extra code.
  - `closeReversalBookedTpaCount` (new patients, booked TPA) is subtracted from `channelBookedTpaClosedCount` in `tpaCloseRateActual` (`percent2(p.channelBookedTpaClosedCount, p.channelNewTpaCount)`, `:737`). The TPA fit rate is a booked-channel KPI (`vcp.tpa-fit-rate`, axis `booked`).
  - `closeReversalBookedTpaBilledPrivateCount` is subtracted from `channelBookedTpaSoldPrivateCount` in `bookedTpaSoldPrivateCountActual` (`:735`, `vcp.booked-tpa-sold-private`).
  - `closeReversalBookedPrivateBilledTpaCount` is subtracted from `channelBookedPrivateSoldTpaCount` in `bookedPrivateSoldTpaCountActual` (`:736`, `vcp.booked-private-sold-tpa`).
  - `adjustmentNullLinkCount` is not mapped to any response field.
  - **Both paths apply the reversals through one helper.** On a snapshot miss, `VcpPlannerActualsService` (`vcpPlannerActualsService.ts:254-367`) builds the response straight from the separate live services and never calls `assemblePlannerActuals`. After deploy, every snapshot misses for up to 36 hours, which is exactly when the live path serves.
    - Add `apps/api/src/services/vcp/vcpPlannerCloseReversalApply.ts` with one pure function, `applyCloseReversals(base, reversals)`. It takes the raw close counters (`closeClosedCount`, `tnsCount`, `opportunisticOppClosedCount`, `repurchasedCount`, `channelBookedTpaClosedCount`, `channelBookedTpaSoldPrivateCount`, `channelBookedPrivateSoldTpaCount`) and the six reversal counters, and returns the adjusted counters using the mapping above.
    - `assemblePlannerActuals` calls it before computing `percent2(...)`.
    - Each of the five live services calls `queryCloseReversalsByLocation` (from `closeReversal.ts`) for its window, then the same helper, before computing its rate or count: `vcpPlannerCloseRateActuals.ts`, `vcpPlannerOpportunisticTestingActuals.ts`, `vcpPlannerRepurchaseRateActuals.ts`, `vcpPlannerTnsActuals.ts`, and `vcpPlannerNewPatientChannelActuals.ts` (`parseTpaCloseRatePercent`, defined at `:78` and called at `:270`).
    - **Monthly closers:** `queryClosersByLocationMonthly` (`vcpPlannerNewPatientChannelActuals.ts:395-445`, called by `completedMonthOutputs.ts:150`) is a close count by `(locationId, year, month, booked_channel)`. Subtract `queryCloseReversalsByLocationMonthly` rows on the same key, matching the reversal's return year and month to the closer row's year and month. A key that has reversals but no closer row emits a row with a negative count; do not drop it (R0).
    - To avoid five reversal queries per live request, `VcpPlannerActualsService` may run the reversal query once and pass the rows to the five services. The builder picks one way and uses it for all five.
    - Unit-test `applyCloseReversals` alone. The reconciliation test in Phase 8 proves the two paths agree.
  - Counts and rates may go below zero in a short window, as the registry's accepted tradeoff says. Do not clamp.
- **Delete** `applyVcpPlannerInvoiceWindow`, `invoiceActiveLineCentsSql`, and `applyPositiveInvoiceTotalFilter` (the file `vcpPlannerInvoiceWindow.ts`) once unused. Its only callers are the four queries moved here: `revenueByLocationMonth.ts`, `vcpPlannerUnitActuals.ts` (twice), `vcpPlannerAverageTransactionPriceActuals.ts`, and `vcpPlannerTpaEconomicsActuals.ts`. The Invoiced card uses `invoicedByLocationDay.ts`. In the same commit, remove `invoiceWindow` from `countableDependents` and `activeLineDependents` in `rulesCatalog.ts` (`:11`, `:30-40`). Replace the comment at `invoicedByLocationDay.ts:19-23` (it says QVR-109 changes planner revenue) with an accurate one.
- **Version:** bump `PLANNER_SNAPSHOT_COMPUTATION_VERSION` from 2 to 3 and update its doc comment. Add every new counter key to `REQUIRED_PRIMITIVE_COUNTER_KEYS`, and remove retired keys from any list that names them.
- **Archimedes:** hydrate needs no logic change. It keeps writing `availNew` and `tpaNew` from the delivered TPA unit mix. The registry end state is in Phase 7.
- **Scoping:** every joined table predicates `org_id` (`visit.org_id = invoice.org_id`, `adj.org_id = invoice.org_id`, `line2.org_id = line.org_id`), and `inScopeLocationIds` pruning stays. Aggregate routes keep `assertNonclinicalAccess`, and the planner responses carry no PHI.

## Phase 5. Return dollars (gated on P2)

- **`G1`:** replace the `returnDollarsCentsSql()` stub in `deliveredQuery.ts`. Return events carry the line's net cents, negative, once, on `returnedDateSql`.
- **`G2`:** `returnDollarsCentsSql()` keeps returning `0` as the final decided behavior (D8). Update its doc comment from "stub" to the decision, and say in the registry and docs that the negative line carries return dollars, dated by the delivery rule.
- **`G3`, or a `G2` negative line that the device branch would drop:** stop, comment to Mark, and do not build.
- **Gated tests:**
  - `G1`: a returned quantity-1 line reverses its net cents once on the return date; an exchange with only `exchanged_at` reverses the original on that date; a month with a return and a later re-delivery shows each on its own date.
  - `G2`: the negative line's dollars land once, the unit count reverses once, and the ATP share reverses once.
- Run `hashes:write`.

## Phase 6. Index, versions, deploy

- **Index (decided now):** one expand-only migration, following the naming pattern in `apps/api/src/migrations`, adds `(org_id, delivered_at)`, `(org_id, returned_at)`, and `(org_id, exchanged_at)` on `cdr_line_item`, with matching `@Index` entries in `CdrLineItem.ts` (the current list is `:18-23`). The cost is small on a nightly-fed table. The builder cannot run a representative EXPLAIN, because a local database is not representative. A human runs EXPLAIN on the new queries in the test environment after deploy and records the result in words on the card. Add a note to `docs/vcp-planner-performance.md`.
- **Deploy order:**
  1. Deploy the migration.
  2. Deploy the API with `DEFINITION_VERSION` 2 and `PLANNER_SNAPSHOT_COMPUTATION_VERSION` 3.
  3. Trigger the operator cohort recompute immediately with `POST /api/rpt/patient-cohorts/recompute` (`routes/rpt.ts:26`, `rptCohortRecomputeController`), or wait for the scheduled work item `COHORT_RECOMPUTE_WORK_KIND` (`scheduledWorkQueue.ts`). `runGuardedCohortRecompute.ts` recomputes cohort months and then writes snapshots under one fence.

  Until the recompute finishes, every snapshot row is a version miss and the live path serves the new line-grain queries for up to 36 hours (`SNAPSHOT_MAX_AGE_MS`). Run the same sequence in production after the release tag.
- **Expectation to state in the PR:** Archimedes plan baselines move only when a plan is created or refreshed from actuals. Private ATP, the fitting fee, and the add-on are hydrated levers.
- Check `tests/integration/rpt/definitionVersion.test.ts:24` (it mocks `DEFINITION_VERSION` as 2) when the constant moves.
- Final step: `pnpm --filter @quiver/definitions hashes:write`.

## Phase 7. Registry text, docs, UI copy

**Registry rules.** Edit [datapointsCatalog.ts](packages/definitions/src/datapointsCatalog.ts), [kpisCatalog.ts](packages/definitions/src/kpisCatalog.ts) (951 lines: edit only, do not add), and [rulesCatalog.ts](packages/definitions/src/rulesCatalog.ts).
- Leave every `reviewStatus` unchanged. SME-review entries need SME approval before as-built (comment ab169834 item 13). The "pins the provisional set" list (`catalog.test.ts:118-167`) does not change.
- Only `NOT_YET_REFLECTED` is removed (the `pendingLanguage(...)` wrapper becomes plain text where it is removed).

**End state for each of the 34 entries in the pinned list at `catalog.test.ts:170-208`:**
- **Lose `NOT_YET_REFLECTED` (25):**
  - Datapoints: `datapoint.close-reversal`, `datapoint.delivered-revenue`, `datapoint.haid-delivered`, `datapoint.haid-sale`, `datapoint.hearing-aid-device-date`, `datapoint.repurchase-opportunity`.
  - Financial: `financial.delivered`, `financial.delivered-unverified`.
  - Rules: `rule.repurchase-opportunity`, `rule.tested-not-sold`.
  - Planner: `vcp.avail-new`, `vcp.booked-private-sold-tpa`, `vcp.booked-tpa-sold-private`, `vcp.close-rate`, `vcp.ha-units`, `vcp.opportunistic-closed`, `vcp.opportunistic-share`, `vcp.patient-opportunity`, `vcp.repurchase-opportunity`, `vcp.repurchase-rate`, `vcp.repurchase-rate-monthly`, `vcp.tested-not-sold-count`, `vcp.tpa-fit-rate`, `vcp.tpa-unit-percent`, `vcp.tpa-units`.
- **Keep it under D6 as recommended (9):** `datapoint.price-concession`, `rule.price-concession-types`, `vcp.atp`, `vcp.private-atp`, `vcp.revenue-cents`, `vcp.revenue-dollars`, `vcp.revenue-per-hour`, `vcp.tpa-add-on`, `vcp.tpa-fit-fee`. If Mark picks the D6 alternative, all 34 lose it, and these nine gain a sentence that the price-concession type list is empty, so no concession is subtracted yet.
- The pinned list becomes exactly the "keep" set (nine ids), or an empty list under the D6 alternative.

**Specific entries:**
- `vcp.patient-opportunity` (`kpisCatalog.ts:345`) and `vcp.opportunistic-share` (`:474`) already carry the pending sentence. End state: `NOT_YET_REFLECTED` removed, and their explanatory sentence about a returned prior purchase kept.
- `vcp.avail-new` (`:670`). End state: `NOT_YET_REFLECTED` removed, and the delivered-unit-mix fallback text kept.
- `vcp.tpa-new` (`:685`, no pending sentence today). End state: still no `NOT_YET_REFLECTED`. Add one sentence matching `vcp.avail-new`: when booked-channel counts are missing, the split falls back to the billed hearing-aid unit mix, counted in the month the aids were delivered.
- `datapoint.close-reversal` (`datapointsCatalog.ts:127`): reword "the Central month of the return" to "the calendar month of the return date" (default 3).
- `rule.price-concession-types` and the concession timing text stay unapproved wording.
- Under `G2`, `datapoint.delivered-revenue` adds that a return's dollars come from the negative line (D8).

**The guard at `catalog.test.ts:333`** ("keeps a pending sentence on every return and repurchase consumer"): returns and repurchase are reflected after this PR, so delete it. Replace it with a narrowed guard: while `PRICE_CONCESSION_ADJUSTMENT_TYPES` is empty, every entry that reaches `datapoint.price-concession` or `rule.price-concession-types` keeps `NOT_YET_REFLECTED`. Under the D6 alternative, it instead checks that those entries carry the empty-list sentence. The guard at `:343` (visit-time minutes do not reach the reversal) stays as is.

**Docs:**
- `docs/vcp-planner-data-and-attribution.md`: "Central month of the return" appears at lines 87 and 577; fix both.
- `docs/financial-month-to-date-architecture.md`: remove the "stays in the financial service until QVR-109" text (`:25`), the "Correction pending" banner (`:52`), the visit-anchor prohibition (`:60`), the mixed-fold descriptions (`:65`, `:113`, `:117`), and the "cannot tie" statement (`:141`).
- `docs/financial-month-to-date-operations.md:9`: replace "a completed appointment on the clinic's scheduled day" with the visit date, before tax, net of returns.
- Then run `pnpm --filter @quiver/definitions docs:generate` (it regenerates `docs/metric-definitions.md`, which has the same wording at `:387`) and `pnpm updocs`. Operator pages must not link to repo-only paths.

**UI copy (not optional):**
- [MonthToDateDashboard.tsx:167](apps/web/src/components/financial/MonthToDateDashboard.tsx) says "the completed visit's scheduled day". [FinancialKpiHelp.tsx:64](apps/web/src/components/financial/FinancialKpiHelp.tsx) says "visit's scheduled day in the clinic time zone". Also check the device paragraph above it, and say the dollars are before tax and net of returns.
- Search `apps/web/src/__tests__` (including `financial/routes.smoke.test.tsx`) for the old strings and update any test that asserts them.
- Read `apps/web/src/lib/vcp/__tests__/archimedesTrends.test.ts` around `:31`, which asserts catalog text, and update it if the reworded catalog text changes its expectation.

**Holding comments:** remove the QVR-109 holding comments at `financialMonthToDateService.ts:358-361` and `invoicedByLocationDay.ts:19-23`.

## Phase 8. Tests (requirement-first, inline synthetic fixtures, injected clock in every test)

Put new focused files under `tests/integration/vcp/` or `tests/integration/financial/`. Do not append to the 1,032-line `planner-civil-date.test.ts`. No `_sandbox/` or `_localdata/` (R9.9).

- **Tie test:** for one location and one closed month with no concessions, the Delivered card equals the planner's gross delivered figure. The grain is one location because both sides attribute location by `invoice.location_id`.
- **Delivery:**
  - An undelivered device is excluded.
  - A device delivered in a later month than its invoice counts in the delivery month.
  - A pair delivered in two months splits the ATP share.
  - A taxable line nets out its tax.
  - A fee on a completed visit is dated by the visit date; a fee on an incomplete visit is left out.
  - A completed visit with a null anchor follows D1.
  - A TPA fitting's $0 hearing-aid line counts as a delivered unit.
- **Returns:**
  - A returned quantity-1 line reverses its unit on the return date, not in the delivery month.
  - An exchange with only `exchanged_at` reverses on that date.
  - ATP takes back the share in the return month.
  - A month that holds only returns gives a null ATP.
  - An invoice whose unit-eligible HAID quantity is 0 is excluded from ATP.
- **Concessions:**
  - A concession on an invoice with no active lines is dropped.
  - A concession on a non-countable invoice is ignored.
  - An adjustment with a null line link is split by pre-tax amount, with remainder cents to the largest line.
  - With the empty type list, every concession is zero.
  - A collection write-off is excluded from planner revenue.
  - A later concession moves a closed month's ATP.
  - A concession posted after the injected as-of date is ignored.
  - A fee line netted to zero by a concession does not count as a fitting and adds no cents (D7).
- **Close reversal:**
  - Each counter adjusts the response field mapped to it, including the two booked-and-billed cross counts.
  - Visit-time minutes do not change on a return.
  - Closes plus tested-not-sold equal new patients over a window holding both months.
  - A reversal in the window for a close from a test month before the window is counted.
  - The monthly closers series subtracts a reversal in its return month and booked channel, including a month with reversals and no closes.
  - A partial return does not reverse.
  - An exchange with an in-window replacement does not reverse.
  - The negative tests from comment 637f9163: a return does not change the test month's close rate; a repurchase return does not add to tested-not-sold; a returned prior purchase does not block repurchase.
- **Repurchase lookback:**
  - A line returned before the test day is ignored.
  - A return after the test day changes nothing.
  - An exchanged prior line still counts as a prior purchase.
- **Marketing:** a device with both dates uses the delivery date. This is a new case in the existing `evaluateMatch.test.ts`.
- **Denial and scope:**
  - An org mismatch on joined tables returns nothing from another org.
  - A scoped user without access to a location gets none of its rows.
  - `canAccessPhi=false` still gets a 403 or redaction on the ledger and worklists.
- **Snapshot equals live:** extend the fixtures in `apps/api/src/services/vcp/__tests__/vcpPlannerSnapshotReconciliation.test.ts`, which already asserts "snapshot equals live actuals" per horizon (`:706`, `:719`, `:728`). Add a returned hearing-aid line that reverses a close, an exchange, a price concession (with a made-up type code injected for the test only: `priceConcessions.ts` reads the list through one exported getter, and the test `vi.mock`s that getter, so the shipped constant stays empty), a no-line concession, a pair delivered across two months (fractional ATP share), and a fee line on a completed visit. Without these cases the test passes whether or not the live path applies reversals, concessions and the share formula. With them, it is the test that proves both paths agree.
- **Registry guards:** the narrowed `catalog.test.ts` guard (D6), and the visit-time guard at `:343`.
- **Rewrites named on the card:**
  - In `planner-civil-date.test.ts`: the revenue and ATP tests (`:311`, `:364`), the snapshot-version test (`:678`), and the HTTP visit-day test (`:572`).
  - The location-attribution mock in `vcpLocationAttributionReconciliation.test.ts`, where a line-grain mock replaces the query-builder one.
  - The civil-date window tests, and both pinned lists in the catalog test.
  - `revenueParity.test.ts` stays as the scope check.
- **Pure-function tests:** `allocateNoLineConcession`, and `computeAverageTransactionPriceActual` with fractional and negative shares.
- **Shape-only checks** (they do not count toward done-bar item 7, which needs behavior tests): the fragment strings have no `?` and no `:param`, use the aliases as specified, and the empty-list concession fragment returns `1=0`.

## Order of work, branch, PR

1. Record the P0 preconditions. Phases 1 to 4 can start after P1, P3 and P4. Phase 5 waits for P2.
2. Build Phases 1 to 5 in order, then Phases 6 and 7.
   - Write the Phase 8 tests inside each phase, with a final pass at the end.
   - Edit a registry path only in the commit that creates or deletes the file it names.
   - Run `hashes:write` at the end of each phase that touches a fragment, the constant, or a scope-test file, and as the last step.
3. **Branch:** a new branch off PR 62's head (`feature/definition-registry-kpi-cleanup-2026-10`), with the PR base set to that branch. Committing directly on PR 62 is the alternative; that is Mark's call. If PR 62 merges first: retarget to master, rebase, regenerate `baselines/definition-hashes.json` with `hashes:write` (do not merge it by hand), then run `docs:generate`.
4. **PR titles:** this plan PR ends with `(plan only)`, and the build PR ends with `(implementation)`. This plan file's name is `qvr-109_build_plan_e62e7a3d.plan.md`; do not create a second plan file.

## Done bar check

- **Types, route, client, UI:** no new endpoint and no response-shape change; this is a numbers-and-copy change. The UI copy is updated in the files named above.
- **Docs:** updated and synced (`docs:generate`, `pnpm updocs`). Hashes and both versions are regenerated.
- **PHI:** no new read or write, so no new audit event. The ledger and worklist guards and audit actions are unchanged and covered by denial tests.
- **Tests:** the behavior tests above fail without this change, including the negative and scope cases. Shape-only checks are extra. Nothing patient-level goes on Linear.

## Still SME-open (not decided here)

- Concession timing and the type list.
- One catalog list versus a per-org map.
- The no-line split as a business rule.
- Discount and tax in the line total.
- Exchange after day 89.
- A return long after the trial period (the close-reversal lookback is unbounded until this is decided).
- Helped-patient minutes on a return.
