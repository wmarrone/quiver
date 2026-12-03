# Metric definitions

This page is generated from the definition registry. It is the catalog of KPIs, datapoints, and rules that the planner, the financial dashboards, and marketing hearing-aid checks share. The same catalog is on the Metric definitions screen and in the assistant tools.

Every bucket date is a calendar date, not a time of day. The service, delivery, payment, adjustment, and return dates are the dates Suno records, read as UTC calendar dates. The visit date is the Suno appointment day when the nightly file set the appointment time, otherwise the clinic-local day of the appointment time from the live connection. A location with no time zone uses Central.

# Removed ids

These ids are gone. A request for one fails closed. There is no alias.

- `vcp.revenue-dollars` (Revenue (dollars)), removed in version 3, replaced by `vcp.revenue-cents`.
- `vcp.new-patient-channel-series` (New patients by booked channel), removed in version 3, replaced by `vcp.new-patients`.
- `rule.excluded-invoice-statuses` (Excluded invoice statuses), removed in version 3, replaced by `rule.countable-invoice`.
- `rule.new-patient-membership` (New-patient membership), removed in version 3, removed.

# Rules

## Countable invoice (`rule.countable-invoice`)

- Id: `rule.countable-invoice`
- Kind: rule
- Unit: none
- Axis: none
- Grain: invoice
- Bucket date: service date (issued_at)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: none
- Sources: Suno [nightly-csv]: Sales → Invoice · Invoice Status (sale: status, sale_discarded_at)

An invoice counts when it is not deactivated and its status is null or neither draft nor canceled. Draft and canceled invoices are omitted. A null status stays in.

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
- Sources: Suno [nightly-csv]: Sales → Line Items · Line Discarded Flag (line_item: item_discarded_at)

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
- Sources: Suno [nightly-csv]: Sales → Line Items · Product Type (line_item: item_type)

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
- Sources: Suno [dual]: Patients → Hearing Aids / Devices · Device Return & Discarded Status (hearing_aid: Discarded At, Sale Item Id); Suno [dual]: Sales → Line Items · Returned & Exchanged Dates (line_item: item_returned_at, item_exchanged_at)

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
- Sources: Suno [nightly-csv]: Sales → Invoice · Service Date (sale: sale_service_date)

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Type (appointment: appointment_type); Quiver config [quiver-native]: Quiver → Appointment Type Mapping · Appointment Type Role & Channel Mapping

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Date & Start Time (appointment: appointment_date, appointment_start_time)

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
- Sources: derived from inputs

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return.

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
- Sources: Suno [nightly-csv]: Sales → Invoice · Service Date (sale: sale_service_date); NOAH [noah-clinical]: Clinical → Audiograms · Audiogram Measure (AUDG) (GET /v1/patients/{id}/noah-sessions/ → AUDG)

A repurchase opportunity is a patient with a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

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
- Sources: Suno [dual]: Schedule → Appointment · Opportunity Flag, Status & Date (appointment: is_opportunity, appointment_status, appointment_date)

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
- Sources: Suno [nightly-csv]: Sales → Invoice · Invoice Status (sale: status, sale_discarded_at)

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Status (appointment: appointment_status)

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Status (appointment: appointment_status)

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
- Sources: Suno [nightly-csv]: Sales → Line Items · Product Type (line_item: item_type)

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
- Sources: Suno [nightly-csv]: Sales → Adjustments · Adjustment Type (adjustment: type, adjustment_discarded_at); Quiver config [quiver-native]: Quiver → Adjustment Type Mapping · Adjustment Role Mapping

An adjustment is a price concession when its type is one the practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions.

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
- Sources: derived from inputs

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
- Sources: Suno [nightly-csv]: Sales → Invoice · Clinic / Location (sale: clinic_id); Suno [nightly-csv]: Schedule → Appointment · Clinic / Location (appointment: clinic_id)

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
- Sources: Quiver config [quiver-native]: Quiver → Org & Access Config · Operating-Unit Access Grants

A membership with unit grants sees only the locations of those operating units. Unrestricted scope does not add a location predicate. Scope none sees no rows.

## TPA fee role mapping (`rule.tpa-fee-role`)

- Id: `rule.tpa-fee-role`
- Kind: rule
- Unit: none
- Axis: billed
- Grain: line
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none
- Sources: Suno [nightly-csv]: Sales → Line Items · Fee Item Description & Type (line_item: item_type, item); Quiver config [quiver-native]: Quiver → TPA Fee Mapping · Fitting Fee & Add-On Role Mapping

A FEE line counts as a TPA fitting fee or TPA add-on service when its item code is mapped to that role for the practice.

## EHR staff provider flag (`rule.ehr-staff-provider`)

- Id: `rule.ehr-staff-provider`
- Kind: rule
- Unit: none
- Axis: none
- Grain: hour
- Bucket date: none
- Completion clock: none
- Review: as-built
- Inputs: none
- Sources: Suno [partner-api]: Settings → Staff · Provider Flag (GET /v1/staff/ → is_provider, is_audiologist, role, user_type)

An EHR staff record counts toward provider hours available and provider hours used when marked as a provider.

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
- Sources: NOAH [noah-clinical]: Clinical → Audiograms · Audiogram Measure (AUDG) (GET /v1/patients/{id}/noah-sessions/ → AUDG)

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
- Inputs: datapoint.qualifying-hearing-test
- Sources: derived from inputs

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
- Sources: derived from inputs

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Date & Status (appointment: appointment_date, appointment_status, appointment_discarded_at)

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
- Sources: derived from inputs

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
- Sources: Suno [dual]: Sales → Line Items · Returned & Exchanged Dates (line_item: item_returned_at, item_exchanged_at)

A hearing-aid sale is an active hearing-aid line on a countable invoice inside the new-patient sale window. The sale counts on the service date, the day the patient decided to buy, even when the aids are delivered later. Revenue, units, and average transaction price count on delivery instead. A sale stays a sale in its test month. A later return posts a close reversal in the month of the return.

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
- Sources: Suno [dual]: Sales → Line Items · Returned & Exchanged Dates (line_item: item_returned_at, item_exchanged_at)

A close reversal posts when a patient returns every hearing-aid line that made them a close. It counts one patient, in the calendar month of the return date that completes it, at the same location as the close. A partial return does not reverse the close while at least one hearing-aid line from the window is not returned. An exchange does not reverse the close when the replacement’s service date is inside the sale window. An exchange after day 89 does. For a new-patient close, the reversal subtracts one close and adds one tested-not-sold in that month. Over a window that holds both months, closes plus tested-not-sold still equal new patients. A repurchase reversal subtracts from the repurchase count in that month and does not add to tested-not-sold. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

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
- Sources: Suno [nightly-csv]: Sales → Line Items · Line Amount & Tax (line_item: item_amount, item_tax_amount); Suno [nightly-csv]: Sales → Invoice · Service Date (sale: sale_service_date)

Invoiced revenue is the sum of active line amounts on countable invoices, on the invoice service date. The amount is the billed line total before tax. Deactivated lines are omitted. Planner revenue uses delivered revenue instead.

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
- Sources: Suno [dual]: Sales → Line Items · Line Amount, Tax & Delivery Date (line_item: item_amount, item_tax_amount, item_delivered_at, item_returned_at, item_exchanged_at)

Delivered revenue is the sum of active line amounts on countable invoices, on the day the patient received what was sold, before tax. A device line counts on its delivery date. A device with no delivery date does not count. A service or fee line on a completed visit counts on the visit date. A service or fee line on a visit that is not completed does not count. A service or fee line with no visit counts on the service date once that day has passed. Each line counts on its own day, so a delivery split across months is split across those months. Return dollars are not in this amount until an export check decides whether a return is stamped on the original line or posted as its own negative line. An exchange is a return of the original item plus a new delivery of the replacement. The amount is the line total less line tax.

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
- Sources: Suno [dual]: Sales → Line Items · Quantity, Delivery & Return Dates (line_item: item_quantity, item_delivered_at, item_returned_at, item_exchanged_at)

A delivered hearing aid is an active hearing-aid line on a countable invoice. Its quantity counts on its delivery date. An undelivered aid is not a unit yet. A returned aid subtracts its quantity on the return date. An exchange counts as a return plus a new delivery.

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
- Sources: Suno [nightly-csv]: Sales → Payments · Payment Amount & Date (payment: payment_amount, payment_date, payment_discarded_at); Suno [nightly-csv]: Sales → Refunds · Refund Amount & Date (refund: amount, refund_date, refund_discarded_at)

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
- Sources: Suno [nightly-csv]: Sales → Adjustments · Adjustment Amount, Type & Date (adjustment: amount, type, adjustment_date, adjustment_discarded_at); Quiver config [quiver-native]: Quiver → Adjustment Type Mapping · Adjustment Role Mapping

Adjustments are amounts posted in the month for a price concession, a write-off, a negotiated rate, or Other. The financial adjustments figure is the month’s full ledger, including adjustments with no invoice, and it is not the same total as the four buckets on the net figures. They are not folded into collected.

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
- Sources: Suno [nightly-csv]: Sales → Adjustments · Adjustment Amount, Line Link & Date (adjustment: amount, sale_id, sale_item_id, adjustment_date, adjustment_discarded_at)

Price concessions are the adjustment types each practice has mapped as a price concession. A write-off or a negotiated rate is not a price concession. Unmapped and typeless adjustments are Other, not concessions. In revenue a price concession counts in the month it posts. Average transaction price ties it to its sale. The concession belongs to the line named on the adjustment. When the adjustment names no line, it is split across the invoice's active lines in proportion to their pre-tax amounts.

## Netted adjustment (`datapoint.netted-adjustment`)

- Id: `datapoint.netted-adjustment`
- Kind: datapoint
- Unit: cents
- Axis: none
- Grain: adjustment
- Bucket date: adjustment date (adjusted_at)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: rule.countable-invoice, rule.active-line
- Sources: Suno [nightly-csv]: Sales → Adjustments · Adjustment Amount, Sale Link & Date (adjustment: amount, sale_id, adjustment_date, adjustment_discarded_at)

A netted adjustment is a live adjustment on a countable invoice that still has an active line, counted at the invoice location. Deactivated adjustments, adjustments with no invoice, and adjustments on an invoice with no active line are not in this amount. Draft and canceled invoices are excluded.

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Type (appointment: appointment_type); Quiver config [quiver-native]: Quiver → Appointment Type Mapping · Appointment Type Role & Channel Mapping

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
- Sources: Suno [ui-report-csv]: Sales / Payments → Managed Care Plan · Managed Care Plan (Managed Care Plan)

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
- Sources: Suno [nightly-csv]: Schedule → Appointment · Appointment Date & Discarded Flag (appointment: appointment_date, appointment_discarded_at); Suno [nightly-csv]: Patients → Profile · Patient Discarded Flag (patient: patient_id, patient_discarded_at)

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
- Inputs: rule.ehr-staff-provider
- Sources: Quiver config [quiver-native]: Quiver → Provider Hours · Monthly Provider Hour Assignments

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
- Inputs: rule.ehr-staff-provider
- Sources: Suno [dual]: Schedule → Appointment · Booked Slot Start & End Time (appointment: appointment_date, appointment_start_time, appointment_end_time)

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
- Sources: Suno [dual]: Sales → Line Items · Delivered Date / Observed Device Date (line_item: item_delivered_at)

A hearing-aid device’s date is the delivery date of its linked hearing-aid line. When that line has no delivery date, the date is the device’s observed date. Marketing delay windows count that date in UTC calendar dates.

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
- Inputs: datapoint.delivered-revenue, datapoint.netted-adjustment, datapoint.price-concession, datapoint.billed-channel
- Sources: derived from inputs

Sum of delivered revenue before tax on completed Central months. The same delivery rule as the Delivered card, not Invoiced. Draft, canceled, and deactivated invoices are excluded. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For revenue in cents, the four buckets sum to gross revenue minus net revenue, and that identity is checked in cents.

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
- Sources: derived from inputs

Sum of hearing-aid line quantities on the day each aid was delivered, less returned aids on their return date. Whole units. An undelivered aid is not a unit yet.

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
- Sources: derived from inputs

Delivered hearing-aid units on invoices or payments that carry a managed-care plan.

## TPA share of units (`vcp.tpa-unit-percent`)

- Id: `vcp.tpa-unit-percent`
- Kind: kpi
- Unit: percent
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.tpa-units, vcp.ha-units
- Sources: derived from inputs

TPA hearing-aid units as a percent of hearing-aid units, both counted on delivery. Null when the total is zero.

## Average transaction price (all payers) (`vcp.atp`)

- Id: `vcp.atp`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.haid-delivered, datapoint.netted-adjustment, datapoint.price-concession
- Sources: derived from inputs

Pooled average of invoices with an active hearing-aid line whose net pre-tax price is above zero: the sum of each invoice's net pre-tax price times its delivered share, divided by the sum of delivered shares. Delivered share is the hearing-aid quantity delivered that month divided by the invoice's total hearing-aid quantity, counted line by line. A line with quantity 2 has one delivery date, so it counts in full or not at all. Net price is the active-line total before tax, less that invoice's live sale-attached adjustments. A returned aid takes back its delivered share and its dollars in the month of the return. A closed month's average can change when a later adjustment posts. A TPA fitting's $0 hearing-aid invoice does not qualify. A later adjustment can take an invoice out. Null when there are none. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

## Average transaction price (private pay) (`vcp.private-atp`)

- Id: `vcp.private-atp`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: delivery date (delivered_at) of the hearing-aid line
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.delivered-revenue, datapoint.haid-delivered, datapoint.netted-adjustment, datapoint.price-concession, datapoint.billed-channel
- Sources: derived from inputs

The same average as average transaction price, for private-pay hearing-aid invoices only. A private-pay invoice has no managed-care plan on the invoice or a payment. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

## TPA fitting fee (`vcp.tpa-fit-fee`)

- Id: `vcp.tpa-fit-fee`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.billed-channel, datapoint.delivered-revenue, datapoint.netted-adjustment, datapoint.price-concession, rule.tpa-fee-role
- Sources: derived from inputs

Fee the provider collects per TPA fitting, before tax and net of live sale-attached adjustments on those fee lines. The bulk of the transaction happens directly between the patient and the payer. Mapped fitting-fee lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA fitting fee when available. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

## TPA add-on services (`vcp.tpa-add-on`)

- Id: `vcp.tpa-add-on`
- Kind: kpi
- Unit: dollars
- Axis: billed
- Grain: line
- Bucket date: the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.billed-channel, datapoint.delivered-revenue, datapoint.netted-adjustment, datapoint.price-concession, rule.tpa-fee-role
- Sources: derived from inputs

Additional billable services per TPA patient after the fitting, before tax and net of live sale-attached adjustments on those fee lines, if your arrangement allows it. Mapped add-on lines count on the completed visit's date, or on the service date when the fee has no visit. A fee on a visit that is not completed does not count. In the Planner, this is hydrated from FEE lines mapped as TPA add-on when available. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For an average or a fee, the four buckets are the adjustment cents that figure already nets on the invoices or fee lines that remain after a full write-off, using the same rows and the same posting-time rule.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

The monthly KPI is the pooled share of patients who left the 18-month active set: the sum of those who left, divided by the sum of the prior month's active database. The Planner lever is that monthly ratio annualized over twelve months.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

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
- Sources: derived from inputs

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
- Inputs: datapoint.delivered-revenue, datapoint.netted-adjustment, datapoint.price-concession, vcp.hours-available
- Sources: derived from inputs

Whole USD of net delivered revenue per available hour. Null when hours are zero or no practice orgs. The figure is net of every live sale-attached adjustment, meaning a live adjustment on a countable invoice that still has an active line, counted at the invoice location. The deducted amount is broken down as price concession, write-off, negotiated rate, and Other. Delivered revenue uses the delivery date, adjustments post on the adjustment date, and average transaction price already folds those adjustments into the sale. For revenue in cents, the four buckets sum to gross revenue minus net revenue, and that identity is checked in cents. Revenue per hour reuses the revenue-cents breakdown for the same scope.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

Sum of completed patient opportunities (new patients plus repurchase opportunities). A hearing-aid line returned before the test day is not a prior purchase, so the repurchase part of this count can change.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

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
- Sources: derived from inputs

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
- Sources: derived from inputs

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Status (appointment: appointment_status)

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
- Sources: Suno [dual]: Schedule → Appointment · Appointment Status (appointment: appointment_status)

Mapped testing appointments with status canceled. Appointment grain.

## Testing no-show rate (`vcp.test-appt-no-show-rate`)

- Id: `vcp.test-appt-no-show-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.test-appt-no-show, vcp.test-appt-scheduled
- Sources: derived from inputs

No-show testing appointments divided by scheduled testing appointments. A lower rate is better. Null when none were scheduled.

## Testing cancel rate (`vcp.test-appt-cancel-rate`)

- Id: `vcp.test-appt-cancel-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: appointment
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: as-built
- Inputs: vcp.test-appt-canceled, vcp.test-appt-scheduled
- Sources: derived from inputs

Canceled testing appointments divided by scheduled testing appointments. A lower rate is better. Null when none were scheduled.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

Opportunistic opportunities with a hearing-aid sale within 90 days of the test, minus close reversals of those opportunities posted in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

## Opportunistic close rate (`vcp.opportunistic-close-rate`)

- Id: `vcp.opportunistic-close-rate`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.opportunistic-closed, vcp.opportunistic-opps
- Sources: derived from inputs

Opportunistic closes after reversals, divided by opportunistic opportunities. Null when there are no opportunities. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

## Opportunistic share of completed opportunities (`vcp.opportunistic-share`)

- Id: `vcp.opportunistic-share`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.opportunistic-opps, vcp.patient-opportunity
- Sources: derived from inputs

Opportunistic opportunities as a percent of all completed patient opportunities in the window. The denominator includes repurchase opportunities, so a returned prior purchase changes it.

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
- Sources: derived from inputs

Share of new opportunities that close to a sale: new patients with a hearing-aid sale within 90 days of their first test, minus close reversals posted in the window, divided by new patients in the window. A sale stays in its test month. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

## New patient count (`vcp.new-patients`)

- Id: `vcp.new-patients`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.new-patient
- Sources: derived from inputs

Count of patients whose first-ever hearing test at the practice falls in each month of the selected window. Close rate uses this same count as its denominator. The monthly series is the booked TPA and private split of that count. Unmapped and audiogram-only tests count as private.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

New patients whose first hearing-test appointment type is private-pay or unmapped.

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
- Sources: derived from inputs

Closed new patients booked as TPA whose qualifying hearing-aid sale was private-pay, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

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
- Sources: derived from inputs

Closed new patients booked as private whose qualifying hearing-aid sale was TPA, minus close reversals posted in the window for those sales. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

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
- Sources: derived from inputs

Share of booked-TPA new-patient opportunities that result in a fitting: any hearing-aid close within 90 days, minus close reversals posted in the window, divided by booked-TPA new patients. Measured from appointment-type payer-channel mapping. Unmapped appointment types count as private, so the TPA denominator depends on mapping completeness. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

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
- Sources: derived from inputs

Count of patients in the repurchase cohort across months in the selected window. Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month’s test. A hearing-aid line returned before the test day is not a prior purchase. A return after the test day does not change that month’s cohort. A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.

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
- Sources: derived from inputs

Repurchase rate for the window: repurchase opportunities with a hearing-aid sale within 90 days of the test, minus close reversals posted in the window, divided by repurchase opportunities in the window. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

## Database repurchase (`vcp.repurchase-rate-monthly`)

- Id: `vcp.repurchase-rate-monthly`
- Kind: kpi
- Unit: percent
- Axis: none
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: datapoint.repurchase-opportunity, datapoint.haid-sale, datapoint.close-reversal, vcp.active-database
- Sources: derived from inputs

Repurchases divided by the sum of the monthly active-database counts. The Planner lever is that value. This is not the repurchase close rate. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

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
- Sources: derived from inputs

A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold. A sale on the test day through day 89 is a close and is not tested-not-sold. A sale on day 90 is not a close, and the patient stays tested-not-sold. No patient is both. A close reversal adds the patient to tested-not-sold in the month of the return. Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.

## New private-pay opportunities (`vcp.avail-new`)

- Id: `vcp.avail-new`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.new-patient-private
- Sources: derived from inputs

The KPI is the month's booked private-pay new-patient count. The Planner lever is that count divided by the number of months. Unmapped and audiogram-only tests count as private.

## New TPA opportunities (`vcp.tpa-new`)

- Id: `vcp.tpa-new`
- Kind: kpi
- Unit: count
- Axis: booked
- Grain: patient
- Bucket date: visit date (visit_anchor_date)
- Completion clock: America/Chicago completed month
- Review: provisional-pending-sme
- Inputs: vcp.new-patient-tpa
- Sources: derived from inputs

The KPI is the month's booked TPA new-patient count. The Planner lever is that count divided by the number of months. TPA patients still take provider time but earn a fitting fee instead of the full transaction price.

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
- Sources: Suno [dual]: Schedule → Appointment · Booked Slot Start & End Time (appointment: appointment_date, appointment_start_time, appointment_end_time)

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
- Sources: derived from inputs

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
- Sources: derived from inputs

Existing patients seen, annualized as times twelve divided by the number of months, divided by the active database. The Planner may instead solve a residual from measured hours, and it clamps the lever to 0–24. History uses only this count path and does not clamp it.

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
- Sources: Suno [dual]: Schedule → Appointment · Booked Slot Start & End Time (appointment: appointment_date, appointment_start_time, appointment_end_time)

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
- Sources: Suno [dual]: Schedule → Appointment · Booked Slot Start & End Time (appointment: appointment_date, appointment_start_time, appointment_end_time)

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
- Sources: Suno [dual]: Schedule → Appointment · Booked Slot Start & End Time (appointment: appointment_date, appointment_start_time, appointment_end_time)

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
- Sources: derived from inputs

Dollars billed this month, before tax, using the invoice service date. Collected includes tax, so the gap between Invoiced and Collected is not the unpaid balance.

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
- Sources: derived from inputs

What was actually given to the patient this month, before tax — not the invoice date.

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
- Sources: derived from inputs

Non-device lines with no visit whose service date has already passed, before tax. Included in Delivered and shown as its own subtotal. The service date is the right day for a line with no visit.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

Adjustments posted this month, for a price concession, a write-off, a negotiated rate, or Other. The financial adjustments figure is the month’s full ledger, including adjustments with no invoice, and it is not the same total as the four buckets on the net figures. They are not folded into collected.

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
- Sources: Suno [nightly-csv]: Sales → Invoice · Invoice Status (sale: status, sale_discarded_at); Suno [nightly-csv]: Sales → Payments · Payment Amount & Date (payment: payment_amount, payment_date, payment_discarded_at)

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
- Sources: Suno [nightly-csv]: Sales → Refunds · Refund Amount & Date (refund: amount, refund_date, refund_discarded_at)

Cash returned this month on live sales. Adding it back does not increase Collected; it is already netted out.

## Delivered after this month's adjustments (`financial.net-delivered`)

- Id: `financial.net-delivered`
- Kind: kpi
- Unit: cents
- Axis: none
- Grain: line
- Bucket date: the Delivered date for delivered lines, and the adjustment date (adjusted_at) for adjustments
- Completion clock: location time zone through as-of
- Review: as-built
- Inputs: financial.delivered, financial.adjustments
- Sources: derived from inputs

This month's deliveries after every adjustment posted this month, including write-offs on older sales. The sum is the full ledger, so it is not matched to planner net revenue.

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
- Sources: derived from inputs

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
- Sources: derived from inputs

Billed sales whose service date is still this month, after today, before tax. The same line sum as Invoiced, on a later window.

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
- Sources: derived from inputs

Invoices whose status is ready to bill or in billing. A completed sale with an unpaid balance is not in this queue. That sale still counts in Invoiced, before tax, and stays unpaid in Collected, which includes tax, so the gap between Invoiced and Collected is not the unpaid balance.
