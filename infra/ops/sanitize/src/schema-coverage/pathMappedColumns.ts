/**
 * Columns the loaded map still walks by path. A path whose parent is not in this list fails
 * the closed-list test. Adding a column is a reviewed code change.
 */
export const PATH_MAPPED_COLUMNS = [
  'cdr_patient_measure.data',
  'noah_es_event.reference_ids_json',
  'workflow_response.scores',
  'vcp_plan_revision.working_snapshot',
  'vcp_plan_frozen_month.payload',
  'vcp_plan.default_model',
  'vcp_plan_unit.model',
  'workflow_definition.schema',
  'marketing_support_list_download_grant.member_slugs_json',
  'rpt_org_location_monthly_kpi_snapshot.primitives',
] as const

/**
 * Vendor documents have no code source. The list is these names, not a pattern.
 * Every entry must carry `unmapped: drop`.
 */
export const VENDOR_SHAPED_JSON_COLUMNS = ['cdr_patient_measure.data'] as const
