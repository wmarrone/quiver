export interface RelationshipContextDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
  readonly isHierarchical: boolean
}

export const RELATIONSHIP_CONTEXTS: readonly RelationshipContextDefinition[] = [
  {
    code: 0,
    key: 'owner',
    name: 'Owner',
    description:
      'Equity / legal control: the source org is the parent or holding company over the target practice.',
    isHierarchical: true,
  },
  {
    code: 1,
    key: 'franchise',
    name: 'Franchise',
    description:
      'Brand and franchise agreement: the franchisor does not own the clinic but has contractual oversight and may provide some bundled services.',
    isHierarchical: true,
  },
  {
    code: 2,
    key: 'support_service',
    name: 'Support Service',
    description:
      'Delegated back-office (RCM, IT, billing, etc.) under contract. No equity or brand authority over the target.',
    isHierarchical: true,
  },
  {
    code: 3,
    key: 'buying_group',
    name: 'Buying Group',
    description: 'Group purchasing or contracting organization over member practices.',
    isHierarchical: true,
  },
  {
    code: 6,
    key: 'stakeholder',
    name: 'Stakeholder',
    description:
      'Investor or portfolio stakeholder: read-only cross-org access; PHI-bearing surfaces are hidden when this edge is on the access path.',
    isHierarchical: true,
  },
] as const

export type RelationshipContextKey = (typeof RELATIONSHIP_CONTEXTS)[number]['key']

/** Fast membership test: codes where `isHierarchical` is true. */
export const HIERARCHICAL_CONTEXTS: ReadonlySet<number> = new Set(
  RELATIONSHIP_CONTEXTS.filter((c) => c.isHierarchical).map((c) => c.code),
)

export const RELATIONSHIP_CONTEXT_BY_CODE: ReadonlyMap<number, RelationshipContextDefinition> =
  new Map(RELATIONSHIP_CONTEXTS.map((c) => [c.code, c]))

export const RELATIONSHIP_CONTEXT_BY_KEY: ReadonlyMap<string, RelationshipContextDefinition> =
  new Map(RELATIONSHIP_CONTEXTS.map((c) => [c.key, c]))
