export interface OrgTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

export const ORG_TYPES: readonly OrgTypeDefinition[] = [
  {
    code: 0,
    key: 'platform',
    name: 'Platform',
    description: 'Quiver operator org used for platform-wide administration.',
  },
  {
    code: 7,
    key: 'investor',
    name: 'Investor',
    description:
      'Financial stakeholder org; sources stakeholder relationships for portfolio visibility.',
  },
  {
    code: 6,
    key: 'franchisor',
    name: 'Franchisor',
    description:
      'Brand and franchise program org; franchise relationships attach to a Network, not individual practices.',
  },
  {
    code: 1,
    key: 'network',
    name: 'Network',
    description:
      'Administrative grouping of practices (MSO, multi-EHR business entity, or similar); target of franchise and buying-group edges.',
  },
  {
    code: 4,
    key: 'buying_group',
    name: 'Buying Group',
    description:
      'Group purchasing org; buying-group relationships attach to a Network covering member practices.',
  },
  {
    code: 5,
    key: 'support_service',
    name: 'Support Service',
    description:
      'Delegated RCM, IT, or billing org; may support a Network or an individual practice under contract.',
  },
  {
    code: 2,
    key: 'aud_practice',
    name: 'Audiology Practice',
    description:
      'HIPAA covered audiology clinic org; models one EHR practice instance (1:1 by convention until CDR).',
  },
  {
    code: 3,
    key: 'ent_practice',
    name: 'ENT Practice',
    description:
      'HIPAA covered ENT clinic org; models one EHR practice instance (1:1 by convention until CDR).',
  },
] as const

/** Types allowed when creating an org via admin UI or POST /api/orgs (platform is migration-seeded only). */
export const ORG_TYPES_CREATABLE = ORG_TYPES.filter((t) => t.key !== 'platform')

/** Numeric code for the Platform organization type (`key: 'platform'`). */
export const PLATFORM_ORG_TYPE_CODE: number = ORG_TYPES.find((t) => t.key === 'platform')!.code

export function isPlatformOrgTypeCode(orgTypeCode: number): boolean {
  return orgTypeCode === PLATFORM_ORG_TYPE_CODE
}

export type OrgTypeKey = (typeof ORG_TYPES)[number]['key']

export const ORG_TYPE_BY_CODE: ReadonlyMap<number, OrgTypeDefinition> = new Map(
  ORG_TYPES.map((t) => [t.code, t]),
)

export const ORG_TYPE_BY_KEY: ReadonlyMap<string, OrgTypeDefinition> = new Map(
  ORG_TYPES.map((t) => [t.key, t]),
)
