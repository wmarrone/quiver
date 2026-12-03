import type { DefinitionSourceBinding } from '@quiver/types'

/**
 * Direct source provenance bindings keyed by definition id.
 *
 * Rules:
 * - Every leaf definition (`inputs.length === 0`) must have at least one binding.
 * - Composite definitions only declare bindings for source fields they read directly
 *   beyond their `inputs[]`; transitive provenance is derived by `upstreamSourcesOf`.
 * - Every `origin: 'suno'` binding must include a concise `uiContext` naming one
 *   recognizable Suno UI form/control.
 */
export const SOURCES_BY_DEFINITION_ID: Readonly<
  Record<string, readonly DefinitionSourceBinding[]>
> = {
  // ── Rules ──────────────────────────────────────────────────────────────────
  'rule.countable-invoice': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Invoice Status & Discarded Flag',
      uiContext: 'The Status dropdown at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['status', 'sale_discarded_at'],
      note: 'Excludes Draft and Canceled invoices and discarded records; blank status counts. The sale.csv total rollup is not used.',
    },
  ],
  'rule.active-line': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Line Discarded Flag',
      uiContext: 'A line item row in the Line Items table inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_discarded_at'],
      note: 'Excludes discarded or deactivated invoice lines.',
    },
  ],
  'rule.hearing-aid-line': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Product Type',
      uiContext: 'The Item / Product selector on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_type'],
      note: 'Only lines whose nightly-CSV item_type maps to hearing_aid qualify (the Partner API does not carry product type).',
    },
  ],
  'rule.hearing-aid-not-returned': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Patients → Hearing Aids / Devices',
      label: 'Device Return & Discarded Status',
      uiContext: 'The Hearing Aids list on a patient profile in Suno.',
      feedKind: 'hearing_aid',
      csvColumns: ['Discarded At', 'Sale Item Id'],
      apiFields: ['GET /v1/devices/ → returned_at'],
      note: 'Is Active on hearing_aid.csv does not mark a device returned or deactivated.',
    },
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Returned Date',
      uiContext:
        'The Returned Date field on the linked hearing-aid line item inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_returned_at'],
      apiFields: ['GET /v1/sale-items/ → returned_at'],
    },
  ],
  'rule.new-patient-sale-window': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Service Date',
      uiContext: 'The Service Date input at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['sale_service_date'],
      note: 'Counts sales whose invoice service date falls on the test day through day 89.',
    },
  ],
  'rule.testing-appointment': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Type',
      uiContext: 'The Appointment Type dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_type'],
      apiFields: ['GET /v1/clinics/{id}/appointment-types/ → name'],
      note: 'Suno hearing_test_conducted is not used.',
    },
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Appointment Type Mapping',
      label: 'Testing / Test-and-Fit Mapping',
      note: 'Practice maps each Suno appointment type to testing or test_and_fit inside Quiver.',
    },
  ],
  'rule.first-test-tie-break': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Date & Start Time',
      uiContext: 'The Date and Start Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_date', 'appointment_start_time'],
      apiFields: ['GET /v1/appointments/ → start_moment'],
      note: 'Used to order qualifying tests and break ties by lower visit id.',
    },
  ],
  'rule.repurchase-opportunity': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Service Date',
      uiContext: 'The Service Date input at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['sale_service_date'],
      note: 'Checks whether the most recent prior hearing-aid purchase was at least 4 years before the test.',
    },
    {
      origin: 'noah',
      channel: 'noah-clinical',
      area: 'Clinical → Audiograms',
      label: 'Prior Qualifying Hearing Test',
      apiFields: ['GET /v1/patients/{id}/noah-sessions/ → AUDG'],
      note: 'Counts a prior audiogram visit even when no testing appointment type was mapped.',
    },
  ],
  'rule.upcoming-opportunity-visit': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Opportunity Flag, Status & Date',
      uiContext:
        'The Opportunity checkbox and Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['is_opportunity', 'appointment_status', 'appointment_date'],
      apiFields: ['GET /v1/appointments/ → status, start_moment'],
      note: 'is_opportunity arrives only from the nightly CSV; canceled and rescheduled visits are excluded.',
    },
  ],
  'rule.billing-queue-statuses': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Invoice Status',
      uiContext: 'The Status dropdown at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['status'],
      note: 'Matches invoices in Ready to Bill or In Billing status.',
    },
  ],
  'rule.stuck-visit-statuses': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Status',
      uiContext: 'The Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_status'],
      apiFields: ['GET /v1/appointments/ → status'],
      note: 'Matches Confirmed, Unconfirmed, Arrived, or Ready visits.',
    },
  ],
  'rule.kept-visit-statuses': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Status',
      uiContext: 'The Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_status'],
      apiFields: ['GET /v1/appointments/ → status'],
      note: 'Matches Completed, Arrived, or Ready visits.',
    },
  ],
  'rule.device-product-types': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Product Type',
      uiContext: 'The Item / Product selector on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_type'],
      note: 'Includes hearing aids, accessories, supplies, and cochlear implants.',
    },
  ],
  'rule.price-concession-types': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Type',
      uiContext: 'The Adjustment Type dropdown on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['type', 'adjustment_discarded_at'],
      note: 'Unmapped or blank adjustment types are grouped as Other.',
    },
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Adjustment Type Mapping',
      label: 'Adjustment Role Mapping',
      note: 'Practice maps each Suno adjustment type in Quiver to Price concession, Write-off, or Negotiated rate.',
    },
  ],
  'rule.unattributed-location': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Clinic / Location',
      uiContext: 'The Clinic / Location selector on the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['clinic_id'],
      note: 'Blank or unlinked clinic_id routes to the Unattributed bucket (location 0).',
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Schedule → Appointment',
      label: 'Clinic / Location',
      uiContext: 'The Clinic / Location selector on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['clinic_id'],
    },
  ],
  'rule.nonclinical-unit-grants': [
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Org & Access Config',
      label: 'Operating-Unit Access Grants',
      note: 'Configured on user memberships inside Quiver; no Suno field exists for unit grants.',
    },
  ],
  'rule.tpa-fee-role': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Fee Item Description & Type',
      uiContext: 'The Item description on a Fee line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_type', 'item'],
      note: 'Matches Fee lines (item_type = Fee) by line description (item) against Quiver per-org fee role mappings.',
    },
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → TPA Fee Mapping',
      label: 'Fitting Fee & Add-On Role Mapping',
      note: 'Practice maps Fee line descriptions in Quiver to TPA fitting fee or TPA add-on service.',
    },
  ],
  'rule.ehr-staff-provider': [
    {
      origin: 'suno',
      channel: 'partner-api',
      area: 'Settings → Staff',
      label: 'Provider Flag',
      uiContext: 'The Provider / Audiologist role settings on a Staff profile in Suno Settings.',
      apiFields: ['GET /v1/staff/ → is_provider, is_audiologist, role, user_type'],
      note: 'Staff records are synced from the Suno Partner API only (no nightly staff CSV).',
    },
  ],

  // ── Datapoints ─────────────────────────────────────────────────────────────
  'datapoint.qualifying-hearing-test': [
    {
      origin: 'noah',
      channel: 'noah-clinical',
      area: 'Clinical → Audiograms',
      label: 'Audiogram Measure (AUDG)',
      apiFields: ['GET /v1/patients/{id}/noah-sessions/ → AUDG'],
      note: 'An audiogram measure linked to a visit counts as a qualifying test even without a mapped testing appointment type.',
    },
  ],
  'datapoint.testing-appointment-scheduled': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Date & Status',
      uiContext: 'The Date input and Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_date', 'appointment_status', 'appointment_discarded_at'],
      apiFields: ['GET /v1/appointments/ → start_moment, status'],
      note: 'Includes canceled and booked testing appointments in the window.',
    },
  ],
  'datapoint.haid-sale': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Return & Exchange Dates',
      uiContext:
        'The Returned Date and Exchanged Date inputs on a hearing-aid line item in a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_returned_at', 'item_exchanged_at'],
    },
  ],
  'datapoint.close-reversal': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Returned & Exchanged Dates',
      uiContext:
        'The Returned Date and Exchanged Date inputs on a hearing-aid line item in a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_returned_at', 'item_exchanged_at'],
      apiFields: ['GET /v1/sale-items/ → returned_at, exchanged_at'],
    },
  ],
  'datapoint.revenue': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Line Amount & Tax',
      uiContext: 'The Amount and Tax columns on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_amount', 'item_tax_amount'],
      note: 'Pre-tax revenue equals item_amount minus item_tax_amount; amount_adjusted and sale.csv total are ignored.',
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Service Date',
      uiContext: 'The Service Date input at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['sale_service_date'],
    },
  ],
  'datapoint.delivered-revenue': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Line Amount, Tax & Delivery Date',
      uiContext:
        'The Amount, Tax, and Delivered Date fields on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: [
        'item_amount',
        'item_tax_amount',
        'item_delivered_at',
        'item_returned_at',
        'item_exchanged_at',
      ],
      apiFields: [
        'GET /v1/sale-items/ → delivered_at, returned_at, exchanged_at',
        'GET /v1/devices/ → delivered_at, returned_at',
      ],
      note: 'Pre-tax revenue (item_amount minus item_tax_amount) bucketed on delivery date.',
    },
  ],
  'datapoint.haid-delivered': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Quantity, Delivery & Return Dates',
      uiContext:
        'The Quantity, Delivered Date, and Returned Date fields on a hearing-aid line item in a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_quantity', 'item_delivered_at', 'item_returned_at', 'item_exchanged_at'],
      apiFields: ['GET /v1/sale-items/ → delivered_at, returned_at, exchanged_at'],
    },
  ],
  'datapoint.payment': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Payments',
      label: 'Payment Amount & Date',
      uiContext:
        'The Payment Amount and Payment Date fields on a Payment entry inside a Suno Invoice.',
      feedKind: 'payment',
      csvColumns: ['payment_amount', 'payment_date', 'payment_discarded_at'],
      note: 'Collected sums payments as positive and refunds as negative on payment date.',
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Refunds',
      label: 'Refund Amount & Date',
      uiContext:
        'The Refund Amount and Refund Date fields on a Refund entry inside a Suno Invoice.',
      feedKind: 'refund',
      csvColumns: ['amount', 'refund_date', 'refund_discarded_at'],
    },
  ],
  'datapoint.adjustment': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Type & Date',
      uiContext:
        'The Amount, Adjustment Type, and Date fields on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['amount', 'type', 'adjustment_date', 'adjustment_discarded_at'],
    },
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Adjustment Type Mapping',
      label: 'Adjustment Role Mapping',
      note: 'Practice maps each Suno adjustment type in Quiver to Price concession, Write-off, or Negotiated rate; unmapped or blank = Other.',
    },
  ],
  'datapoint.price-concession': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Line Link & Date',
      uiContext:
        'The Amount, Line Item link, and Date fields on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: [
        'amount',
        'sale_id',
        'sale_item_id',
        'adjustment_date',
        'adjustment_discarded_at',
      ],
      note: 'When no line item is named on the adjustment, the concession is split across active lines on the sale.',
    },
  ],
  'datapoint.netted-adjustment': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Sale Link & Date',
      uiContext: 'The Amount and Date fields on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['amount', 'sale_id', 'adjustment_date', 'adjustment_discarded_at'],
    },
  ],
  'datapoint.booked-channel': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Type',
      uiContext: 'The Appointment Type dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_type'],
      apiFields: ['GET /v1/clinics/{id}/appointment-types/ → name'],
      note: 'An unmapped appointment type or an audiogram-only test defaults booked channel to Private.',
    },
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Appointment Type Mapping',
      label: 'Booked Payer Channel Mapping',
      note: 'Practice maps each Suno appointment type in Quiver to Private or TPA.',
    },
  ],
  'datapoint.billed-channel': [
    {
      origin: 'suno',
      channel: 'ui-report-csv',
      area: 'Sales / Payments → Managed Care Plan',
      label: 'Managed Care Plan',
      uiContext: 'The Managed Care Plan selector on a Suno Invoice or Payment.',
      csvColumns: ['Managed Care Plan'],
      note: 'Populated today from break-glass Suno UI-report CSVs (nightly payment.csv managed_care_plan is not yet projected). A later payment with a managed-care plan shifts the sale to TPA.',
    },
  ],
  'datapoint.active-database-patient': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Schedule → Appointment & Patients',
      label: 'Visit Date & Patient Active Flag',
      uiContext: 'The Patient profile and Appointment Date in Suno.',
      feedKind: 'appointment',
      csvColumns: ['appointment_date', 'appointment_discarded_at'],
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Patients → Profile',
      label: 'Patient Discarded Flag',
      uiContext: 'The Patient record in Suno Patients.',
      feedKind: 'patient',
      csvColumns: ['patient_id', 'patient_discarded_at'],
    },
  ],
  'datapoint.provider-hours-available': [
    {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Provider Hours',
      label: 'Monthly Provider Hour Assignments',
      note: 'Available provider hours are entered directly in Quiver rather than read from Suno schedules.',
    },
  ],
  'datapoint.provider-hours-used': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Booked Slot Start & End Time',
      uiContext: 'The Start Time and End Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_date', 'appointment_start_time', 'appointment_end_time'],
      apiFields: [
        'GET /v1/appointments/ → start_moment, end_moment',
        'GET /v1/clinics/{id}/appointment-types/ → default_duration',
      ],
      note: 'Uses booked slot duration (or appointment type default duration), not Arrived-to-Completed timestamps.',
    },
  ],
  'datapoint.hearing-aid-device-date': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items & Patients → Hearing Aids',
      label: 'Delivered Date / Observed Device Date',
      uiContext:
        'The Delivered Date input on the hearing-aid line item inside a Suno Invoice (or the Hearing Aids list on the patient profile).',
      feedKind: 'line_item',
      csvColumns: ['item_delivered_at'],
      apiFields: ['GET /v1/devices/ → delivered_at, purchase_date'],
    },
  ],

  // ── KPIs with direct source conditions beyond upstream inputs ──────────────
  'vcp.test-appt-no-show': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Status (No Show)',
      uiContext: 'The Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_status'],
      apiFields: ['GET /v1/appointments/ → status'],
      note: 'Counts testing appointments with status Noshow or No Show.',
    },
  ],
  'vcp.test-appt-canceled': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Appointment Status (Canceled)',
      uiContext: 'The Status dropdown on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_status'],
      apiFields: ['GET /v1/appointments/ → status'],
      note: 'Counts testing appointments with status Canceled.',
    },
  ],
  'financial.draft-payments': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Invoice Status (Draft)',
      uiContext: 'The Status dropdown at the top of the Invoice form in Suno.',
      feedKind: 'sale',
      csvColumns: ['status'],
      note: 'Isolates payments attached to invoices in Draft status.',
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Payments',
      label: 'Payment Amount & Date',
      uiContext:
        'The Payment Amount and Payment Date fields on a Payment entry inside a Suno Invoice.',
      feedKind: 'payment',
      csvColumns: ['payment_amount', 'payment_date', 'payment_discarded_at'],
    },
  ],
  'financial.refunds': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Refunds',
      label: 'Refund Amount & Date',
      uiContext:
        'The Refund Amount and Refund Date fields on a Refund entry inside a Suno Invoice.',
      feedKind: 'refund',
      csvColumns: ['amount', 'refund_date', 'refund_discarded_at'],
      note: 'Isolates refund records on refund date.',
    },
  ],
  'vcp.minutes-existing': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Booked Slot Duration',
      uiContext: 'The Start Time and End Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_start_time', 'appointment_end_time'],
      apiFields: [
        'GET /v1/appointments/ → start_moment, end_moment',
        'GET /v1/clinics/{id}/appointment-types/ → default_duration',
      ],
      note: 'Uses booked slot length (or appointment type default), not Arrived-to-Completed timestamps.',
    },
  ],
  'vcp.minutes-new-helped': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Booked Slot Duration',
      uiContext: 'The Start Time and End Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_start_time', 'appointment_end_time'],
      apiFields: [
        'GET /v1/appointments/ → start_moment, end_moment',
        'GET /v1/clinics/{id}/appointment-types/ → default_duration',
      ],
      note: 'Uses booked slot length (or appointment type default), not Arrived-to-Completed timestamps.',
    },
  ],
  'vcp.minutes-new-not-helped': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Booked Slot Duration',
      uiContext: 'The Start Time and End Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_start_time', 'appointment_end_time'],
      apiFields: [
        'GET /v1/appointments/ → start_moment, end_moment',
        'GET /v1/clinics/{id}/appointment-types/ → default_duration',
      ],
      note: 'Uses booked slot length (or appointment type default), not Arrived-to-Completed timestamps.',
    },
  ],
  'vcp.minutes-tpa-helped': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Schedule → Appointment',
      label: 'Booked Slot Duration',
      uiContext: 'The Start Time and End Time inputs on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_start_time', 'appointment_end_time'],
      apiFields: [
        'GET /v1/appointments/ → start_moment, end_moment',
        'GET /v1/clinics/{id}/appointment-types/ → default_duration',
      ],
      note: 'Uses booked slot length (or appointment type default), not Arrived-to-Completed timestamps.',
    },
  ],
}
