/** Re-export only. Phase 5 must import this list — do not copy the literals. */
export { SUNO_FEED_CAPTURE_KINDS } from '@quiver/types'

export type GraphNodeId =
  | 'staff'
  | 'referral_source'
  | 'managed_care_plan'
  | 'tag'
  | 'clinic'
  | 'appointment_type'
  | 'insurer'
  | 'patient'
  | 'appointment'
  | 'sale'
  | 'line_item'
  | 'payment'
  | 'refund'
  | 'adjustment'
  | 'hearing_aid'
  | 'policy'
  | 'device'
  | 'noah_clinical'
  | 'sale_item'
  | 'intake_submission'

/** Harvest runner kinds — excludes `noah_clinical` (dedicated action) and `hearing_aid`. */
export type HarvestRunnerKind =
  | 'clinic'
  | 'ehr_user'
  | 'appointment_type'
  | 'tag'
  | 'managed_care_plan'
  | 'referral_source'
  | 'patient'
  | 'patient_policy'
  | 'visit'
  | 'device'
  | 'line_item'
  | 'intake_submission'

export const GRAPH_HARVEST_KIND: Partial<Record<GraphNodeId, HarvestRunnerKind>> = {
  clinic: 'clinic',
  staff: 'ehr_user',
  appointment_type: 'appointment_type',
  tag: 'tag',
  managed_care_plan: 'managed_care_plan',
  referral_source: 'referral_source',
  patient: 'patient',
  policy: 'patient_policy',
  appointment: 'visit',
  device: 'device',
  sale_item: 'line_item',
  intake_submission: 'intake_submission',
}

export const METADATA_HARVEST_KINDS = [
  'clinic',
  'ehr_user',
  'appointment_type',
  'tag',
  'managed_care_plan',
  'referral_source',
] as const satisfies readonly HarvestRunnerKind[]

export const METADATA_HARVEST_KIND_SET = new Set<string>(METADATA_HARVEST_KINDS)
