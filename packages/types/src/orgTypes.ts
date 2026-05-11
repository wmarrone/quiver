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
    description: 'The Quiver operator org (platform administrators).',
  },
  {
    code: 7,
    key: 'investor',
    name: 'Investor',
    description:
      'A stakeholder or investor org; typically the source of stakeholder relationships for portfolio visibility.',
  },
  {
    code: 6,
    key: 'franchisor',
    name: 'Franchisor',
    description: 'A franchisor organization.',
  },
  {
    code: 1,
    key: 'network',
    name: 'Network',
    description: 'A network of orgs operating under shared governance or branding.',
  },
  {
    code: 4,
    key: 'buying_group',
    name: 'Buying Group',
    description: 'A buying group organization.',
  },
  {
    code: 5,
    key: 'support_service',
    name: 'Support Service',
    description: 'A support services organization.',
  },
  {
    code: 2,
    key: 'aud_practice',
    name: 'Audiology Practice',
    description: 'An audiology practice.',
  },
  {
    code: 3,
    key: 'ent_practice',
    name: 'ENT Practice',
    description: 'An ENT practice.',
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
