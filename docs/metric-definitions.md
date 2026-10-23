# Metric definitions

This page is generated from the definition registry. It is the catalog of KPIs, datapoints, and rules that the planner, the financial dashboards, and marketing hearing-aid checks share. The same catalog is on the Metric definitions screen and in the assistant tools.

Every bucket date is a calendar date, not a time of day. The service, delivery, payment, adjustment, and return dates are the dates Suno records, read as UTC calendar dates. The visit date is the Suno appointment day when the nightly file set the appointment time, otherwise the clinic-local day of the appointment time from the live connection. A location with no time zone uses Central.

# Rules

## Excluded invoice statuses (`rule.excluded-invoice-statuses`)

- Id: `rule.excluded-invoice-statuses`
- Kind: rule
- Unit: none
- Axis: none
- Grain: invoice
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

Draft and canceled invoices are omitted. A null status stays in.

## Countable invoice (`rule.countable-invoice`)

- Id: `rule.countable-invoice`
- Kind: rule
- Unit: none
- Axis: none
- Grain: invoice
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.excluded-invoice-statuses

An invoice counts when it is not deactivated and its status is null or neither draft nor canceled.

## Active invoice line (`rule.active-line`)

- Id: `rule.active-line`
- Kind: rule
- Unit: none
- Axis: none
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

A line counts when it is not deactivated.

## Hearing-aid line (`rule.hearing-aid-line`)

- Id: `rule.hearing-aid-line`
- Kind: rule
- Unit: none
- Axis: none
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

A hearing-aid line is a product whose catalog key is hearing_aid.

## Hearing aid not returned (`rule.hearing-aid-not-returned`)

- Id: `rule.hearing-aid-not-returned`
- Kind: rule
- Unit: none
- Axis: none
- Grain: device
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: rule.hearing-aid-line

A hearing-aid device counts as not returned when it is neither deactivated nor discarded and its linked hearing-aid line has no return date. The check is on the patient and is not tied to the triggering visit.

## New-patient sale window (`rule.new-patient-sale-window`)

- Id: `rule.new-patient-sale-window`
- Kind: rule
- Unit: days
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.hearing-aid-line, rule.countable-invoice

A hearing-aid sale counts toward a test when the invoice service date falls on the test day through day 89. That date is the day the patient decided to buy. Revenue, units, and average transaction price count on delivery instead.

## Testing appointment (`rule.testing-appointment`)

- Id: `rule.testing-appointment`
- Kind: rule
- Unit: none
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

A testing appointment has an appointment type mapped to testing or test_and_fit.

## First-test tie-break (`rule.first-test-tie-break`)

- Id: `rule.first-test-tie-break`
- Kind: rule
- Unit: none
- Axis: none
- Grain: visit
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.testing-appointment

When two qualifying tests for one new patient share a timestamp, the visit with the lower visit id wins. A null appointment type does not win on that tie. The channel split, the cohort, and close rate use that same visit.

## Tested not sold (`rule.tested-not-sold`)

- Id: `rule.tested-not-sold`
- Kind: rule
- Unit: none
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.new-patient-sale-window, datapoint.haid-sale, datapoint.close-reversal

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return. Not yet reflected in reported numbers.

## New-patient membership (`rule.new-patient-membership`)

- Id: `rule.new-patient-membership`
- Kind: rule
- Unit: none
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.testing-appointment, rule.first-test-tie-break

For one window, the monthly cohort new-patient count and the close-rate new-patient count are the same count.

## Repurchase opportunity (`rule.repurchase-opportunity`)

- Id: `rule.repurchase-opportunity`
- Kind: rule
- Unit: none
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.hearing-aid-line, rule.countable-invoice

A repurchase opportunity is a patient with a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either. Not yet reflected in reported numbers.

## Upcoming opportunity visit (`rule.upcoming-opportunity-visit`)

- Id: `rule.upcoming-opportunity-visit`
- Kind: rule
- Unit: none
- Axis: none
- Grain: visit
- Bucket date: scheduled_at in the location month
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: rule.testing-appointment

An upcoming opportunity visit is a visit Suno marked as an opportunity, or a testing appointment. Canceled and rescheduled visits are out. Draft stays in.

## Billing-queue statuses (`rule.billing-queue-statuses`)

- Id: `rule.billing-queue-statuses`
- Kind: rule
- Unit: none
- Axis: none
- Grain: invoice
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none

The billing queue is invoices whose status is ready to bill or in billing.

## Stuck-visit statuses (`rule.stuck-visit-statuses`)

- Id: `rule.stuck-visit-statuses`
- Kind: rule
- Unit: none
- Axis: none
- Grain: visit
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none

A stuck appointment is a visit whose status is confirmed, unconfirmed, arrived, or ready.

## Kept visit statuses (`rule.kept-visit-statuses`)

- Id: `rule.kept-visit-statuses`
- Kind: rule
- Unit: none
- Axis: none
- Grain: visit
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

A kept hearing-test visit has status completed, arrived, or ready. The active database uses that same status list.

## Device product types (`rule.device-product-types`)

- Id: `rule.device-product-types`
- Kind: rule
- Unit: none
- Axis: none
- Grain: line
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none

Device dollars include hearing aids, accessories, supplies, and cochlear implants.

## Price concession types (`rule.price-concession-types`)

- Id: `rule.price-concession-types`
- Kind: rule
- Unit: none
- Axis: none
- Grain: adjustment
- Bucket date: none
- Completion clock: none
- Review: provisional-pending-sme
- Inputs: none

An adjustment is a price concession when its type is mapped as one, such as a contractual allowance or a courtesy reduction. A write-off of an unpaid balance is not a price concession. The mapped type list is open until the adjustment types are inventoried. Not yet reflected in reported numbers.

## Serial product types (`rule.serial-product-types`)

- Id: `rule.serial-product-types`
- Kind: rule
- Unit: none
- Axis: none
- Grain: line
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: rule.device-product-types

Serial-numbered products are hearing aids and cochlear implants.

## Unattributed location (`rule.unattributed-location`)

- Id: `rule.unattributed-location`
- Kind: rule
- Unit: none
- Axis: none
- Grain: none
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none

A visit or invoice with no location is counted in the unattributed bucket, location 0.

## Nonclinical unit grants (`rule.nonclinical-unit-grants`)

- Id: `rule.nonclinical-unit-grants`
- Kind: rule
- Unit: none
- Axis: none
- Grain: none
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none

A membership with unit grants sees only the locations of those operating units. Unrestricted scope does not add a location predicate. Scope none sees no rows.

# Datapoints

## Qualifying hearing test (`datapoint.qualifying-hearing-test`)

- Id: `datapoint.qualifying-hearing-test`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment, rule.kept-visit-statuses, rule.first-test-tie-break

A qualifying hearing test is the earliest testing appointment, or an audiogram visit, for a patient in the window.

## New patient (`datapoint.new-patient`)

- Id: `datapoint.new-patient`
- Kind: datapoint
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.qualifying-hearing-test, rule.new-patient-membership

A new patient is a person whose first qualifying hearing test at the practice falls in the window.

## Repurchase opportunity (`datapoint.repurchase-opportunity`)

- Id: `datapoint.repurchase-opportunity`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.repurchase-opportunity

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either. Not yet reflected in reported numbers.

## Scheduled testing appointment (`datapoint.testing-appointment-scheduled`)

- Id: `datapoint.testing-appointment-scheduled`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment

Mapped testing appointments in the window (appointment grain). Includes canceled and still-booked visits. Counts appointments, not distinct patients.

## Kept testing appointment (`datapoint.testing-appointment-kept`)

- Id: `datapoint.testing-appointment-kept`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment, rule.kept-visit-statuses

Mapped testing appointments that reached arrived, ready, or completed status. Appointment grain.

## Hearing-aid sale (`datapoint.haid-sale`)

- Id: `datapoint.haid-sale`
- Kind: datapoint
- Unit: count
- Axis: billed
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.hearing-aid-line, rule.countable-invoice, rule.active-line, rule.new-patient-sale-window

A hearing-aid sale is an active hearing-aid line on a countable invoice inside the new-patient sale window. The sale counts on the service date, the day the patient decided to buy, even when the aids are delivered later. Revenue, units, and average transaction price count on delivery instead. A sale stays a sale in its test month. A later return posts a close reversal in the month of the return. Not yet reflected in reported numbers.

## Close reversal (`datapoint.close-reversal`)

- Id: `datapoint.close-reversal`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: return date (returned_at)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.haid-sale, rule.new-patient-sale-window

A close reversal posts when a patient returns every hearing-aid line that made them a close. It counts one patient, in the Central month of the return that completes it, at the same location as the close. A partial return does not reverse the close while at least one hearing-aid line from the window is not returned. An exchange does not reverse the close when the replacement’s service date is inside the sale window. An exchange after day 89 does. For a new-patient close, the reversal subtracts one close and adds one tested-not-sold in that month. Over a window that holds both months, closes plus tested-not-sold still equal new patients. A repurchase reversal subtracts from the repurchase count in that month and does not add to tested-not-sold. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Invoiced revenue (`datapoint.revenue`)

- Id: `datapoint.revenue`
- Kind: datapoint
- Unit: cents
- Axis: billed
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.countable-invoice, rule.active-line

Invoiced revenue is the sum of active line amounts on countable invoices, on the invoice service date. The amount is the billed line total, gross, including tax. Deactivated lines are omitted. Planner revenue uses delivered revenue instead.

## Delivered revenue (`datapoint.delivered-revenue`)

- Id: `datapoint.delivered-revenue`
- Kind: datapoint
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.countable-invoice, rule.active-line, rule.device-product-types

Delivered revenue is the sum of active line amounts on countable invoices, on the day the patient received what was sold, before tax. A device line counts on its delivery date. A device with no delivery date does not count. A service or fee line on a completed visit counts on the visit date. A service or fee line on a visit that is not completed does not count. A service or fee line with no visit counts on the service date once that day has passed. Each line counts on its own day, so a delivery split across months is split across those months. A return reduces the amount once, on the return date. An exchange is a return of the original item plus a new delivery of the replacement. The amount is the line total less line tax. Not yet reflected in reported numbers.

## Delivered hearing aid (`datapoint.haid-delivered`)

- Id: `datapoint.haid-delivered`
- Kind: datapoint
- Unit: count
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.hearing-aid-line, rule.countable-invoice, rule.active-line

A delivered hearing aid is an active hearing-aid line on a countable invoice. Its quantity counts on its delivery date. An undelivered aid is not a unit yet. A returned aid subtracts its quantity on the return date. An exchange counts as a return plus a new delivery. Not yet reflected in reported numbers.

## Payment (`datapoint.payment`)

- Id: `datapoint.payment`
- Kind: datapoint
- Unit: cents
- Axis: none
- Grain: payment
- Bucket date: payment date (paid_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: rule.countable-invoice

Collected sums payments and credit payments as positive and refunds as negative, on the payment date, read as a UTC calendar date, through today.

## Adjustment (`datapoint.adjustment`)

- Id: `datapoint.adjustment`
- Kind: datapoint
- Unit: cents
- Axis: none
- Grain: adjustment
- Bucket date: adjustment date (adjusted_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: none

Adjustments are write-offs and similar amounts posted in the month. They are not folded into collected.

## Price concession (`datapoint.price-concession`)

- Id: `datapoint.price-concession`
- Kind: datapoint
- Unit: cents
- Axis: none
- Grain: adjustment
- Bucket date: adjustment date (adjusted_at)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.price-concession-types, rule.countable-invoice

A price concession is an adjustment mapped as a price concession on a countable invoice. In revenue it counts in the month it posts. Average transaction price ties it to its sale. Both timings are pending SME review. The concession belongs to the line named on the adjustment. When the adjustment names no line, it is split across the invoice's active lines in proportion to their pre-tax amounts. Not yet reflected in reported numbers.

## Booked channel (`datapoint.booked-channel`)

- Id: `datapoint.booked-channel`
- Kind: datapoint
- Unit: none
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment

Booked channel is the payer channel on the patient’s first testing appointment type. An unmapped type, or a test recorded only from an audiogram, counts as private.

## Billed channel (`datapoint.billed-channel`)

- Id: `datapoint.billed-channel`
- Kind: datapoint
- Unit: none
- Axis: billed
- Grain: invoice
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.countable-invoice

Billed channel is managed care on the sale. A sale is TPA when the invoice or one of its payments carries a managed-care plan. A payment that posts later with a managed-care plan moves the sale to TPA, so a closed month’s channel split can change.

## Active-database patient (`datapoint.active-database-patient`)

- Id: `datapoint.active-database-patient`
- Kind: datapoint
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.kept-visit-statuses

Distinct patients with completed, arrived, or ready visits in the prior 18 months.

## Provider hours available (`datapoint.provider-hours-available`)

- Id: `datapoint.provider-hours-available`
- Kind: datapoint
- Unit: hours
- Axis: none
- Grain: hour
- Bucket date: none
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

Provider hours available for patient care each month.

## Provider hours used (`datapoint.provider-hours-used`)

- Id: `datapoint.provider-hours-used`
- Kind: datapoint
- Unit: hours
- Axis: none
- Grain: hour
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none

Provider hours currently used for patient care each month.

## Hearing-aid device date (`datapoint.hearing-aid-device-date`)

- Id: `datapoint.hearing-aid-device-date`
- Kind: datapoint
- Unit: none
- Axis: none
- Grain: device
- Bucket date: delivery date (delivered_at) of the linked hearing-aid line, or the observed date when there is no delivery date
- Completion clock: UTC calendar date
- Review: provisional-pending-sme
- Inputs: rule.hearing-aid-line

A hearing-aid device’s date is the delivery date of its linked hearing-aid line. When that line has no delivery date, the date is the device’s observed date. Marketing delay windows count that date in UTC calendar dates. Not yet reflected in reported numbers.

# KPIs

## Revenue (`vcp.revenue-cents`)

- Id: `vcp.revenue-cents`
- Kind: kpi
- Unit: cents
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.price-concession, datapoint.billed-channel

Sum of delivered revenue before tax, net of price concessions posted in the month, on completed Central months. The same delivery rule as the Delivered card, not Invoiced. Draft, canceled, and deactivated invoices are excluded. Not yet reflected in reported numbers.

## Revenue (dollars) (`vcp.revenue-dollars`)

- Id: `vcp.revenue-dollars`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.price-concession

Whole USD for the selected window, from delivered revenue before tax, net of price concessions posted in the month. Not yet reflected in reported numbers.

## Hearing-aid units (`vcp.ha-units`)

- Id: `vcp.ha-units`
- Kind: kpi
- Unit: count
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.haid-delivered

Sum of hearing-aid line quantities on the day each aid was delivered, less returned aids on their return date. Whole units. An undelivered aid is not a unit yet. Not yet reflected in reported numbers.

## TPA hearing-aid units (`vcp.tpa-units`)

- Id: `vcp.tpa-units`
- Kind: kpi
- Unit: count
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.haid-delivered, datapoint.billed-channel

Delivered hearing-aid units on invoices or payments that carry a managed-care plan. Not yet reflected in reported numbers.

## TPA unit mix (`vcp.tpa-unit-percent`)

- Id: `vcp.tpa-unit-percent`
- Kind: kpi
- Unit: percent
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.tpa-units, vcp.ha-units

TPA hearing-aid units as a percent of hearing-aid units, both counted on delivery. Null when the total is zero. Not yet reflected in reported numbers.

## Average transaction price (`vcp.atp`)

- Id: `vcp.atp`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.haid-delivered, datapoint.price-concession

Pooled average of invoices with an active hearing-aid line whose net pre-tax price is above zero: the sum of each invoice's net pre-tax price times its delivered share, divided by the sum of delivered shares. Delivered share is the hearing-aid quantity delivered that month divided by the invoice's total hearing-aid quantity, counted line by line. A line with quantity 2 has one delivery date, so it counts in full or not at all. Net price is the active-line total before tax, less that invoice's price concessions. A returned aid takes back its delivered share and its dollars in the month of the return. A closed month's average can change when a later concession posts. A TPA fitting's $0 hearing-aid invoice does not qualify. A later concession can take an invoice out. Null when there are none. Not yet reflected in reported numbers.

## Avg transaction price (`vcp.private-atp`)

- Id: `vcp.private-atp`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.haid-delivered, datapoint.price-concession, datapoint.billed-channel

The same average as average transaction price, for private-pay hearing-aid invoices only. A private-pay invoice has no managed-care plan on the invoice or a payment. In the Planner, this is hydrated from those invoices when available. Not yet reflected in reported numbers.

## TPA fitting fee (`vcp.tpa-fit-fee`)

- Id: `vcp.tpa-fit-fee`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.billed-channel, datapoint.delivered-revenue, datapoint.price-concession

Fee the provider collects per TPA fitting, before tax and net of price concessions on those fee lines. The bulk of the transaction happens directly between the patient and the payer. Mapped fitting-fee lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA fitting fee when available. Not yet reflected in reported numbers.

## TPA add-on services (`vcp.tpa-add-on`)

- Id: `vcp.tpa-add-on`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.billed-channel, datapoint.delivered-revenue, datapoint.price-concession

Additional billable services per TPA patient after the fitting, before tax and net of price concessions on those fee lines, if your arrangement allows it. Mapped add-on lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA add-on when available. Not yet reflected in reported numbers.

## Active database size (`vcp.active-database`)

- Id: `vcp.active-database`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.active-database-patient

Distinct patients seen in the last 18 months.

## Database decline (`vcp.decline-rate`)

- Id: `vcp.decline-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.active-database-patient

Patients who left the 18-month active set compared with the prior month, divided by that prior month's active database.

## Provider hours available (`vcp.hours-available`)

- Id: `vcp.hours-available`
- Kind: kpi
- Unit: hours
- Axis: none
- Grain: hour
- Bucket date: assignment month
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.provider-hours-available

Provider hours available for patient care each month.

## Provider hours used (`vcp.used-provider-hours`)

- Id: `vcp.used-provider-hours`
- Kind: kpi
- Unit: hours
- Axis: none
- Grain: hour
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.provider-hours-used

Provider hours currently used for patient care each month.

## Utilization (`vcp.utilization`)

- Id: `vcp.utilization`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: hour
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.used-provider-hours, vcp.hours-available

Used provider hours divided by available hours. Null when available hours are zero.

## Revenue / provider hour (`vcp.revenue-per-hour`)

- Id: `vcp.revenue-per-hour`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.price-concession, vcp.hours-available

Whole USD of net delivered revenue per available hour. Null when hours are zero or no practice orgs. Not yet reflected in reported numbers.

## Scheduled patient opportunities (`vcp.patient-opp-scheduled`)

- Id: `vcp.patient-opp-scheduled`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.qualifying-hearing-test

Distinct patients with a mapped testing or test-and-fit visit scheduled in each month who would qualify for the new-patient or repurchase cohort at schedule time (includes no-shows). Patient-level — earliest qualifying hearing-test event that month.

## Completed patient opportunities (`vcp.patient-opportunity`)

- Id: `vcp.patient-opportunity`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient, datapoint.repurchase-opportunity

Sum of completed patient opportunities (new patients plus repurchase opportunities). A hearing-aid line returned before the test day is not a prior purchase, so the repurchase part of this count can change. Not yet reflected in reported numbers.

## Show rate (`vcp.show-rate`)

- Id: `vcp.show-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.patient-opp-scheduled, vcp.patient-opp-kept

Kept patient opportunities divided by scheduled patient opportunities for the trailing window. Patient-level cohort; not comparable to appointment-grain test visit counts.

## Kept patient opportunities (`vcp.patient-opp-kept`)

- Id: `vcp.patient-opp-kept`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.qualifying-hearing-test, rule.kept-visit-statuses

Scheduled patient opportunities whose visit reached arrived, ready, or completed status. Numerator companion to show rate.

## Scheduled testing appointments (`vcp.test-appt-scheduled`)

- Id: `vcp.test-appt-scheduled`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.testing-appointment-scheduled

Mapped testing appointments in the window (appointment grain). Includes canceled and still-booked visits. Counts appointments, not distinct patients.

## Kept testing appointments (`vcp.test-appt-kept`)

- Id: `vcp.test-appt-kept`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.testing-appointment-kept

Mapped testing appointments that reached arrived, ready, or completed status. Appointment grain.

## No-show testing appointments (`vcp.test-appt-no-show`)

- Id: `vcp.test-appt-no-show`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment

Mapped testing appointments with status no_show. Appointment grain.

## Canceled testing appointments (`vcp.test-appt-canceled`)

- Id: `vcp.test-appt-canceled`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: rule.testing-appointment

Mapped testing appointments with status canceled. Appointment grain.

## Opportunistic opportunities (`vcp.opportunistic-opps`)

- Id: `vcp.opportunistic-opps`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.qualifying-hearing-test, rule.testing-appointment

Completed patient opportunities whose anchoring hearing test was not on a mapped testing or test-and-fit appointment type.

## Opportunistic closes (`vcp.opportunistic-closed`)

- Id: `vcp.opportunistic-closed`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.opportunistic-opps, datapoint.haid-sale, datapoint.close-reversal

Opportunistic opportunities with a hearing-aid sale within 90 days of the test, minus close reversals of those opportunities posted in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Opportunistic share (`vcp.opportunistic-share`)

- Id: `vcp.opportunistic-share`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.opportunistic-opps, vcp.patient-opportunity

Opportunistic opportunities as a percent of all completed patient opportunities in the window. The denominator includes repurchase opportunities, so a returned prior purchase changes it. Not yet reflected in reported numbers.

## Close rate (`vcp.close-rate`)

- Id: `vcp.close-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient, datapoint.haid-sale, datapoint.close-reversal

Share of new opportunities that close to a sale: new patients with a hearing-aid sale within 90 days of their first test, minus close reversals posted in the window, divided by new patients in the window. A sale stays in its test month. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## New patient count (`vcp.new-patients`)

- Id: `vcp.new-patients`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient, rule.new-patient-membership

Count of patients whose first-ever hearing test at the practice falls in each month of the selected window. For one window, this count and the close-rate new-patient count are the same count.

## New TPA patients (`vcp.new-patient-tpa`)

- Id: `vcp.new-patient-tpa`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.new-patient, datapoint.booked-channel

New patients whose first hearing-test appointment type is mapped to TPA. Unmapped and audiogram-only tests count as private.

## New private-pay patients (`vcp.new-patient-private`)

- Id: `vcp.new-patient-private`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.new-patient, datapoint.booked-channel

New patients whose first hearing-test appointment type is private-pay or unmapped.

## New patients by booked channel (`vcp.new-patient-channel-series`)

- Id: `vcp.new-patient-channel-series`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.new-patient-tpa, vcp.new-patient-private

Monthly new patients by booked payer channel: patients whose first-ever hearing test at the practice falls in that month, split by appointment-type mapping (unmapped counts as private).

## Booked TPA, sold private (`vcp.booked-tpa-sold-private`)

- Id: `vcp.booked-tpa-sold-private`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.booked-channel, datapoint.billed-channel, datapoint.haid-sale, datapoint.close-reversal

Closed new patients booked as TPA whose qualifying hearing-aid sale was private-pay, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Booked private, sold TPA (`vcp.booked-private-sold-tpa`)

- Id: `vcp.booked-private-sold-tpa`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.booked-channel, datapoint.billed-channel, datapoint.haid-sale, datapoint.close-reversal

Closed new patients booked as private whose qualifying hearing-aid sale was TPA, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## TPA fit rate (`vcp.tpa-fit-rate`)

- Id: `vcp.tpa-fit-rate`
- Kind: kpi
- Unit: percent
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.booked-channel, datapoint.haid-sale, datapoint.close-reversal

Share of booked-TPA new-patient opportunities that result in a fitting: any hearing-aid close within 90 days, minus close reversals posted in the window, divided by booked-TPA new patients. Measured from appointment-type payer-channel mapping. Unmapped appointment types count as private, so the TPA denominator depends on mapping completeness. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Repurchase opportunities (`vcp.repurchase-opportunity`)

- Id: `vcp.repurchase-opportunity`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.repurchase-opportunity

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either. Not yet reflected in reported numbers.

## Repurchase rate (`vcp.repurchase-rate`)

- Id: `vcp.repurchase-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.repurchase-opportunity, datapoint.haid-sale, datapoint.close-reversal

Repurchase rate for the window: repurchase opportunities with a hearing-aid sale within 90 days of the test, minus close reversals posted in the window, divided by repurchase opportunities in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Database repurchase (`vcp.repurchase-rate-monthly`)

- Id: `vcp.repurchase-rate-monthly`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.repurchase-rate

Share of your existing active database that repurchases each month. In the Planner, this is the measured repurchase rate for the window (share of repurchase opportunities that bought within 90 days, minus close reversals posted in the window) divided by the number of months in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## Tested not sold (`vcp.tested-not-sold-count`)

- Id: `vcp.tested-not-sold-count`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.tested-not-sold, datapoint.new-patient, datapoint.close-reversal

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero. Not yet reflected in reported numbers.

## New private-pay opportunities (`vcp.avail-new`)

- Id: `vcp.avail-new`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient, datapoint.booked-channel

New private-pay patient opportunities each month. In the Planner, new patients are split by booked channel (the payer channel on the appointment type). When booked-channel counts are missing, the split falls back to the billed hearing-aid unit mix, counted in the month the aids were delivered. That fallback mixes booked and billed channels, and it splits this month's tests by this month's deliveries. Not yet reflected in reported numbers.

## New TPA opportunities (`vcp.tpa-new`)

- Id: `vcp.tpa-new`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient, datapoint.booked-channel

New TPA (insurance-funded) patient opportunities each month. Your TPA share of new patients is calculated from this and your private-pay opportunities. In the Planner, the TPA count uses the booked channel. TPA patients still take provider time but earn a fitting fee instead of the full transaction price.

## Time / existing patient (`vcp.minutes-existing`)

- Id: `vcp.minutes-existing`
- Kind: kpi
- Unit: minutes
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.active-database-patient

Annual maintenance minutes per existing patient.

## Existing patients seen (`vcp.existing-patients-seen`)

- Id: `vcp.existing-patients-seen`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.active-database-patient

Distinct existing patients actually seen in the window. Much smaller than the 18-month active database. The Planner uses it to calibrate existing-visit load.

## Existing seen rate (`vcp.existing-seen-rate`)

- Id: `vcp.existing-seen-rate`
- Kind: kpi
- Unit: none
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.existing-patients-seen, vcp.used-provider-hours, vcp.active-database

Share of the active database actually seen for maintenance visits in a year. The Planner prefers a residual solve from measured used hours (after modelled new + repurchase load) so Current Actuals reconcile utilization; falls back to existing patients seen ÷ active database when residual inputs are missing.

## Time / helped new patient (`vcp.minutes-new-helped`)

- Id: `vcp.minutes-new-helped`
- Kind: kpi
- Unit: minutes
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.new-patient, datapoint.haid-sale

Total minutes (including follow-ups) spent in the first year with a new patient who was helped. A later return does not move these minutes.

## Time / not-helped new patient (`vcp.minutes-new-not-helped`)

- Id: `vcp.minutes-new-not-helped`
- Kind: kpi
- Unit: minutes
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.new-patient, datapoint.haid-sale

Total minutes spent with a new patient who did not receive help. A later return does not move these minutes.

## Time / TPA fitting (`vcp.minutes-tpa-helped`)

- Id: `vcp.minutes-tpa-helped`
- Kind: kpi
- Unit: minutes
- Axis: billed
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: datapoint.new-patient, datapoint.billed-channel, datapoint.haid-sale

Total provider minutes per TPA fitting. In the Planner, this is hydrated from visit time for helped new patients whose qualifying hearing-aid invoice is managed-care when available. A later return does not move these minutes.

## Invoiced (`financial.invoiced`)

- Id: `financial.invoiced`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.revenue

Dollars billed this month, using the invoice service date.

## Delivered (`financial.delivered`)

- Id: `financial.delivered`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: location time zone through as-of
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue

What was actually given to the patient this month, before tax — not the invoice date. Not yet reflected in reported numbers.

## Delivered, unverified (`financial.delivered-unverified`)

- Id: `financial.delivered-unverified`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: location time zone through as-of
- Review: provisional-pending-sme
- Inputs: financial.delivered

Non-device lines with no visit whose service date has already passed, before tax. Included in Delivered and shown as its own subtotal. The service date is the right day for a line with no visit. Not yet reflected in reported numbers.

## Collected (`financial.collected`)

- Id: `financial.collected`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: payment
- Bucket date: payment date (paid_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.payment

Cash in this month: payments minus refunds, on live sales, on the day the payment posted.

## Adjustments (`financial.adjustments`)

- Id: `financial.adjustments`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: adjustment
- Bucket date: adjustment date (adjusted_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.adjustment

Adjustments (write-offs and similar) posted this month. They are not folded into collected.

## Draft-sale payments (`financial.draft-payments`)

- Id: `financial.draft-payments`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: payment
- Bucket date: payment date (paid_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.payment

Cash already taken on sales that are still draft. Those dollars are not inside Collected.

## Refunds (`financial.refunds`)

- Id: `financial.refunds`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: payment
- Bucket date: payment date (paid_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.payment

Cash returned this month on live sales. Adding it back does not increase Collected; it is already netted out.

## Net delivered (`financial.net-delivered`)

- Id: `financial.net-delivered`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: the Delivered date for delivered lines, and the adjustment date (adjusted_at) for adjustments
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: financial.delivered, financial.adjustments

This month's delivered plus this month's adjustments, added as stored. A write-off is already negative, so it reduces the total. The sum includes every adjustment posted this month, not only write-offs on these deliveries. Planner net revenue takes price concessions into account only.

## Upcoming opportunity visits (`financial.upcoming-opportunity-visits`)

- Id: `financial.upcoming-opportunity-visits`
- Kind: kpi
- Unit: count
- Axis: none
- Grain: visit
- Bucket date: scheduled_at in the location month
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: rule.upcoming-opportunity-visit

Upcoming Testing and Test-and-Fit visits this month, plus any visit Suno marked as an opportunity. This is a count of visits, not patients, and it is not the VCP show rate.

## Upcoming invoiced (`financial.upcoming-invoiced`)

- Id: `financial.upcoming-invoiced`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: service date (issued_at)
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: datapoint.revenue

Billed sales whose service date is still this month, after today. The same line sum as Invoiced, on a later window.

## Billing queue (`financial.billing-queue`)

- Id: `financial.billing-queue`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: invoice
- Bucket date: none
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: rule.billing-queue-statuses, datapoint.revenue

Invoices whose status is ready to bill or in billing. A completed sale with an outstanding balance is collected versus invoiced, not this queue.
