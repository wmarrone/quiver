/**
 * Reserved `audit_log.action` values for Clinical Data Repository (CDR) mutations.
 * Use `resourceType` + `resourceId` (numeric PK) per existing audit pattern; put public
 * `slug` identifiers inside `details`, never in the primary resource id field.
 */
export const CDR_AUDIT_ACTIONS = {
  orgEhrConnection: {
    upserted: 'org_ehr_connection.upserted',
    deleted: 'org_ehr_connection.deleted',
    testSucceeded: 'org_ehr_connection.test_succeeded',
    testFailed: 'org_ehr_connection.test_failed',
    autoSyncUpdated: 'org_ehr_connection.auto_sync_updated',
    fullResyncQueued: 'org_ehr_connection.full_resync_queued',
    fullResyncCancelled: 'org_ehr_connection.full_resync_cancelled',
    fileImportQueued: 'org_ehr_connection.file_import_queued',
    fileImportCancelled: 'org_ehr_connection.file_import_cancelled',
    syncStarted: 'org_ehr_connection.sync_started',
  },
  /** Phase 1 — tables in 1745645100001-CdrInitialSchema */
  patient: {
    create: 'cdr_patient.create',
    update: 'cdr_patient.update',
    deactivate: 'cdr_patient.deactivate',
    read: 'cdr_patient.read',
    list: 'cdr_patient.list',
  },
  noahPatient: {
    list: 'cdr_noah_patient.list',
    read: 'cdr_noah_patient.read',
  },
  patientPolicy: {
    create: 'cdr_patient_policy.create',
    update: 'cdr_patient_policy.update',
    deactivate: 'cdr_patient_policy.deactivate',
  },
  ehrUser: {
    create: 'cdr_ehr_user.create',
    update: 'cdr_ehr_user.update',
    deactivate: 'cdr_ehr_user.deactivate',
  },
  ingestionRun: {
    start: 'cdr_ingestion_run.start',
    finish: 'cdr_ingestion_run.finish',
  },
  clinicalMeasuresBackfill: {
    started: 'cdr_clinical_measures_backfill.started',
  },
  /** Unattended EventBridge tick — not an ingestion-run row (skips have none). */
  scheduledHarvest: {
    tickStart: 'cdr_scheduled_harvest.tick_start',
    orgTerminal: 'cdr_scheduled_harvest.org_terminal',
  },
  sourceCapture: {
    archive: 'cdr_source_capture.archive',
  },

  appointmentType: {
    create: 'cdr_appointment_type.create',
    update: 'cdr_appointment_type.update',
    deactivate: 'cdr_appointment_type.deactivate',
  },
  feeMapping: {
    update: 'cdr_fee_mapping.update',
  },
  adjustmentTypeMapping: {
    create: 'cdr_adjustment_type_mapping.create',
    update: 'cdr_adjustment_type_mapping.update',
    delete: 'cdr_adjustment_type_mapping.delete',
    sampleRead: 'cdr_adjustment_type_mapping.sample_read',
  },
  /** Phase 2 CDR audit actions — see docs/clinical-data-repository-architecture.md */
  visit: {
    create: 'cdr_visit.create',
    update: 'cdr_visit.update',
    deactivate: 'cdr_visit.deactivate',
    list: 'cdr_visit.list',
    lookup: 'cdr_visit.lookup',
  },
  invoice: {
    create: 'cdr_invoice.create',
    update: 'cdr_invoice.update',
    deactivate: 'cdr_invoice.deactivate',
    read: 'cdr_invoice.read',
    list: 'cdr_invoice.list',
  },
  patientDevice: {
    create: 'cdr_patient_device.create',
    update: 'cdr_patient_device.update',
    deactivate: 'cdr_patient_device.deactivate',
    list: 'cdr_patient_device.list',
  },
  patientMeasure: {
    create: 'cdr_patient_measure.create',
    update: 'cdr_patient_measure.update',
    deactivate: 'cdr_patient_measure.deactivate',
    unaidedResultsRead: 'cdr_patient_measure.unaided_results_read',
  },
  lineItem: {
    create: 'cdr_line_item.create',
    update: 'cdr_line_item.update',
    deactivate: 'cdr_line_item.deactivate',
    list: 'cdr_line_item.list',
  },
  inboundDrop: {
    list: 'cdr_inbound_drop.list',
  },
  inboundFile: {
    list: 'cdr_inbound_file.list',
  },
  inboundInbox: {
    list: 'cdr_inbound_inbox.list',
  },
  sageExportAllowlist: {
    list: 'sage_export_allowlist.list',
    replace: 'sage_export_allowlist.replace',
  },
  sageExportPublish: {
    list: 'sage_export_publish.list',
  },
  payment: {
    create: 'cdr_payment.create',
    update: 'cdr_payment.update',
    deactivate: 'cdr_payment.deactivate',
    read: 'cdr_payment.read',
    list: 'cdr_payment.list',
  },
  intakeSnapshot: {
    read: 'cdr_intake_snapshot.read',
    unmatchedList: 'cdr_intake_snapshot.unmatched_list',
  },
  intakeAssignment: {
    read: 'cdr_intake_assignment.read',
    propose: 'cdr_intake_assignment.propose',
    upsert: 'cdr_intake_assignment.upsert',
    deactivate: 'cdr_intake_assignment.deactivate',
  },
} as const

type Leaf<T> = T extends Record<string, infer V> ? V : never

/** Every reserved `audit_log.action` string under `CDR_AUDIT_ACTIONS`. */
export type CdrAuditAction = Leaf<Leaf<typeof CDR_AUDIT_ACTIONS>>
