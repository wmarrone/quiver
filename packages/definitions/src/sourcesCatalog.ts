import type { DefinitionSourceBinding } from '@quiver/types'

// ── Shared canonical source bindings ─────────────────────────────────────────
// One Suno / NOAH / Quiver source field has one area, label, channel, and
// uiContext, reused by every definition that reads it directly.

const INVOICE_STATUS_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'nightly-csv',
  area: 'Sales → Invoice',
  label: 'Invoice Status',
  uiContext: 'The Status dropdown at the top of the Invoice form in Suno.',
  feedKind: 'sale',
  csvColumns: ['status', 'sale_discarded_at'],
  note: 'Reads invoice status and discarded timestamp; the sale.csv total rollup is not used.',
}

const INVOICE_SERVICE_DATE_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'nightly-csv',
  area: 'Sales → Invoice',
  label: 'Service Date',
  uiContext: 'The Service Date input at the top of the Invoice form in Suno.',
  feedKind: 'sale',
  csvColumns: ['sale_service_date'],
  note: 'Read as a UTC calendar date.',
}

const LINE_ITEM_RETURN_EXCHANGE_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'dual',
  area: 'Sales → Line Items',
  label: 'Returned & Exchanged Dates',
  uiContext:
    'The Returned Date and Exchanged Date inputs on a hearing-aid line item inside a Suno Invoice.',
  feedKind: 'line_item',
  csvColumns: ['item_returned_at', 'item_exchanged_at'],
  apiFields: ['GET /v1/sale-items/ → returned_at, exchanged_at'],
  note: 'Read as UTC calendar dates.',
}

const LINE_ITEM_PRODUCT_TYPE_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'nightly-csv',
  area: 'Sales → Line Items',
  label: 'Product Type',
  uiContext: 'The Item / Product selector on a line item row inside a Suno Invoice.',
  feedKind: 'line_item',
  csvColumns: ['item_type'],
  note: 'Arrives only from the nightly CSV (the Partner API does not carry product type).',
}

const APPOINTMENT_TYPE_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'dual',
  area: 'Schedule → Appointment',
  label: 'Appointment Type',
  uiContext: 'The Appointment Type dropdown on the Appointment form in the Suno Schedule.',
  feedKind: 'appointment',
  csvColumns: ['appointment_type'],
  apiFields: ['GET /v1/clinics/{id}/appointment-types/ → name'],
  note: 'Suno hearing_test_conducted is not used.',
}

const APPOINTMENT_STATUS_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'dual',
  area: 'Schedule → Appointment',
  label: 'Appointment Status',
  uiContext: 'The Status dropdown on the Appointment form in the Suno Schedule.',
  feedKind: 'appointment',
  csvColumns: ['appointment_status'],
  apiFields: ['GET /v1/appointments/ → status'],
}

const APPOINTMENT_BOOKED_DURATION_SOURCE: DefinitionSourceBinding = {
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
  note: 'Uses booked slot duration (or appointment type default), not Arrived-to-Completed timestamps.',
}

const PAYMENT_ENTRY_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'nightly-csv',
  area: 'Sales → Payments',
  label: 'Payment Amount & Date',
  uiContext: 'The Payment Amount and Payment Date fields on a Payment entry inside a Suno Invoice.',
  feedKind: 'payment',
  csvColumns: ['payment_amount', 'payment_date', 'payment_discarded_at'],
  note: 'Payment date is read as a UTC calendar date.',
}

const REFUND_ENTRY_SOURCE: DefinitionSourceBinding = {
  origin: 'suno',
  channel: 'nightly-csv',
  area: 'Sales → Refunds',
  label: 'Refund Amount & Date',
  uiContext: 'The Refund Amount and Refund Date fields on a Refund entry inside a Suno Invoice.',
  feedKind: 'refund',
  csvColumns: ['amount', 'refund_date', 'refund_discarded_at'],
  note: 'Refund date is read as a UTC calendar date.',
}

const QUIVER_APPOINTMENT_TYPE_MAPPING_SOURCE: DefinitionSourceBinding = {
  origin: 'quiver-config',
  channel: 'quiver-native',
  area: 'Quiver → Appointment Type Mapping',
  label: 'Appointment Type Role & Channel Mapping',
  note: 'Practice maps each Suno appointment type to its clinical role and booked payer channel in Quiver.',
}

const QUIVER_ADJUSTMENT_MAPPING_SOURCE: DefinitionSourceBinding = {
  origin: 'quiver-config',
  channel: 'quiver-native',
  area: 'Quiver → Adjustment Type Mapping',
  label: 'Adjustment Role Mapping',
  note: 'Practice maps each Suno adjustment type in Quiver; unmapped or blank types default to Other.',
}

const NOAH_AUDIOGRAM_SOURCE: DefinitionSourceBinding = {
  origin: 'noah',
  channel: 'noah-clinical',
  area: 'Clinical → Audiograms',
  label: 'Audiogram Measure (AUDG)',
  apiFields: ['GET /v1/patients/{id}/noah-sessions/ → AUDG'],
  note: 'An audiogram measure linked to a visit counts as a qualifying hearing test.',
}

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
  'rule.countable-invoice': [INVOICE_STATUS_SOURCE],
  'rule.active-line': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Line Discarded Flag',
      uiContext: 'The Delete / Discard action on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_discarded_at'],
      note: 'Excludes discarded or deactivated invoice lines.',
    },
  ],
  'rule.hearing-aid-line': [LINE_ITEM_PRODUCT_TYPE_SOURCE],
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
    LINE_ITEM_RETURN_EXCHANGE_SOURCE,
  ],
  'rule.new-patient-sale-window': [INVOICE_SERVICE_DATE_SOURCE],
  'rule.testing-appointment': [APPOINTMENT_TYPE_SOURCE, QUIVER_APPOINTMENT_TYPE_MAPPING_SOURCE],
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
      note: 'Used to order qualifying tests chronologically.',
    },
  ],
  'rule.repurchase-opportunity': [INVOICE_SERVICE_DATE_SOURCE, NOAH_AUDIOGRAM_SOURCE],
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
      note: 'is_opportunity arrives only from the nightly CSV.',
    },
  ],
  'rule.billing-queue-statuses': [INVOICE_STATUS_SOURCE],
  'rule.stuck-visit-statuses': [APPOINTMENT_STATUS_SOURCE],
  'rule.kept-visit-statuses': [APPOINTMENT_STATUS_SOURCE],
  'rule.device-product-types': [LINE_ITEM_PRODUCT_TYPE_SOURCE],
  'rule.price-concession-types': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Type',
      uiContext: 'The Adjustment Type dropdown on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['type', 'adjustment_discarded_at'],
    },
    QUIVER_ADJUSTMENT_MAPPING_SOURCE,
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
      note: 'Blank or unlinked clinic_id routes to the Unattributed bucket.',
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
      note: 'Matches Fee lines by line description (item) against Quiver per-org fee role mappings.',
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
      uiContext: 'The Provider / Audiologist role checkbox on a Staff profile in Suno Settings.',
      apiFields: ['GET /v1/staff/ → is_provider, is_audiologist, role, user_type'],
      note: 'Staff records are synced from the Suno Partner API only (no nightly staff CSV).',
    },
  ],

  // ── Datapoints ─────────────────────────────────────────────────────────────
  'datapoint.qualifying-hearing-test': [NOAH_AUDIOGRAM_SOURCE],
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
    },
  ],
  'datapoint.haid-sale': [LINE_ITEM_RETURN_EXCHANGE_SOURCE],
  'datapoint.close-reversal': [LINE_ITEM_RETURN_EXCHANGE_SOURCE],
  'datapoint.revenue': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Line Items',
      label: 'Line Amount & Tax',
      uiContext: 'The Amount and Tax inputs on a line item row inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_amount', 'item_tax_amount'],
      note: 'Pre-tax revenue equals item_amount minus item_tax_amount; amount_adjusted and sale.csv total are ignored.',
    },
    INVOICE_SERVICE_DATE_SOURCE,
  ],
  'datapoint.delivered-revenue': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Line Amount, Tax & Delivery Date',
      uiContext:
        'The Amount, Tax, and Delivered Date inputs on a line item row inside a Suno Invoice.',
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
        'The Quantity, Delivered Date, and Returned Date inputs on a hearing-aid line item in a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_quantity', 'item_delivered_at', 'item_returned_at', 'item_exchanged_at'],
      apiFields: ['GET /v1/sale-items/ → delivered_at, returned_at, exchanged_at'],
    },
  ],
  'datapoint.payment': [PAYMENT_ENTRY_SOURCE, REFUND_ENTRY_SOURCE],
  'datapoint.adjustment': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Type & Date',
      uiContext:
        'The Amount, Adjustment Type, and Date inputs on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['amount', 'type', 'adjustment_date', 'adjustment_discarded_at'],
    },
    QUIVER_ADJUSTMENT_MAPPING_SOURCE,
  ],
  'datapoint.price-concession': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Line Link & Date',
      uiContext:
        'The Amount, Line Item selector, and Date inputs on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: [
        'amount',
        'sale_id',
        'sale_item_id',
        'adjustment_date',
        'adjustment_discarded_at',
      ],
      note: 'Reads the optional line-item foreign key on the adjustment.',
    },
  ],
  'datapoint.netted-adjustment': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Adjustments',
      label: 'Adjustment Amount, Sale Link & Date',
      uiContext: 'The Amount and Date inputs on an Adjustment entry inside a Suno Invoice.',
      feedKind: 'adjustment',
      csvColumns: ['amount', 'sale_id', 'adjustment_date', 'adjustment_discarded_at'],
    },
  ],
  'datapoint.booked-channel': [APPOINTMENT_TYPE_SOURCE, QUIVER_APPOINTMENT_TYPE_MAPPING_SOURCE],
  'datapoint.billed-channel': [
    {
      origin: 'suno',
      channel: 'ui-report-csv',
      area: 'Sales / Payments → Managed Care Plan',
      label: 'Managed Care Plan',
      uiContext: 'The Managed Care Plan selector on a Suno Invoice.',
      csvColumns: ['Managed Care Plan'],
      note: 'Populated today from break-glass Suno UI-report CSVs (nightly payment.csv managed_care_plan is not yet projected).',
    },
  ],
  'datapoint.active-database-patient': [
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Schedule → Appointment',
      label: 'Appointment Date & Discarded Flag',
      uiContext: 'The Date input on the Appointment form in the Suno Schedule.',
      feedKind: 'appointment',
      csvColumns: ['appointment_date', 'appointment_discarded_at'],
    },
    {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Patients → Profile',
      label: 'Patient Discarded Flag',
      uiContext: 'The Active / Status toggle on the Patient profile in Suno Patients.',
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
  'datapoint.provider-hours-used': [APPOINTMENT_BOOKED_DURATION_SOURCE],
  'datapoint.hearing-aid-device-date': [
    {
      origin: 'suno',
      channel: 'dual',
      area: 'Sales → Line Items',
      label: 'Delivered Date / Observed Device Date',
      uiContext: 'The Delivered Date input on the hearing-aid line item inside a Suno Invoice.',
      feedKind: 'line_item',
      csvColumns: ['item_delivered_at'],
      apiFields: ['GET /v1/devices/ → delivered_at, purchase_date'],
      note: 'Falls back to the observed device date from /v1/devices/ when the line item has no delivery date.',
    },
  ],

  // ── KPIs with direct source conditions beyond upstream inputs ──────────────
  'vcp.test-appt-no-show': [APPOINTMENT_STATUS_SOURCE],
  'vcp.test-appt-canceled': [APPOINTMENT_STATUS_SOURCE],
  'financial.draft-payments': [INVOICE_STATUS_SOURCE, PAYMENT_ENTRY_SOURCE],
  'financial.refunds': [REFUND_ENTRY_SOURCE],
  'vcp.minutes-existing': [APPOINTMENT_BOOKED_DURATION_SOURCE],
  'vcp.minutes-new-helped': [APPOINTMENT_BOOKED_DURATION_SOURCE],
  'vcp.minutes-new-not-helped': [APPOINTMENT_BOOKED_DURATION_SOURCE],
  'vcp.minutes-tpa-helped': [APPOINTMENT_BOOKED_DURATION_SOURCE],
}
