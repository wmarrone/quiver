export interface CrmSegmentDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized CRM-segment vocabulary for `cdr_patient.crm_segment`.
 * DB stores `code`; API/UI use `key`.
 *
 * Seeded from the audiology-clinic lifecycle that Suno exposes
 * (`crm_segment` 1–4). Vendor-specific codes are translated in the adapter,
 * see `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. New segments are added
 * here when other EHR vendors (Sycle, Blueprint, CounselEAR) bring richer
 * states — adapters then fan in to the shared key set.
 */
export const CRM_SEGMENTS: readonly CrmSegmentDefinition[] = [
  {
    code: 1,
    key: 'prospect',
    name: 'Prospect',
    description: 'Lead or pre-fitting prospect (no purchase yet).',
  },
  {
    code: 2,
    key: 'not_converted',
    name: 'Not Converted',
    description: 'Prospect that disengaged or chose not to purchase.',
  },
  {
    code: 3,
    key: 'ha_user',
    name: 'Hearing-Aid User',
    description: 'Active hearing-aid wearer / patient under care.',
  },
  {
    code: 4,
    key: 'end_of_warranty',
    name: 'End of Warranty',
    description: 'Hearing-aid user whose device warranty has lapsed (re-engagement candidate).',
  },
] as const

export type CrmSegmentKey = (typeof CRM_SEGMENTS)[number]['key']

export const CRM_SEGMENT_BY_CODE: ReadonlyMap<number, CrmSegmentDefinition> = new Map(
  CRM_SEGMENTS.map((t) => [t.code, t]),
)

export const CRM_SEGMENT_BY_KEY: ReadonlyMap<string, CrmSegmentDefinition> = new Map(
  CRM_SEGMENTS.map((t) => [t.key, t]),
)

export function isCrmSegmentKey(value: string): value is CrmSegmentKey {
  return CRM_SEGMENT_BY_KEY.has(value)
}
