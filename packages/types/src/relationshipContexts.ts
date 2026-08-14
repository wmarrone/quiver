export interface RelationshipPartyRole {
  readonly label: string
  readonly verbActive: string
  readonly verbPassive: string
}

export interface RelationshipRoles {
  readonly source: RelationshipPartyRole
  readonly target: RelationshipPartyRole
}

export interface RelationshipContextDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
  readonly isHierarchical: boolean
  readonly roles: RelationshipRoles
}

/** Retired relationship-context codes (must not be reused): 1 = franchise, 3 = buying_group. */

export const RELATIONSHIP_CONTEXTS: readonly RelationshipContextDefinition[] = [
  {
    code: 0,
    key: 'portfolio',
    name: 'Portfolio',
    description:
      'Equity or legal control: a network organization holds a practice in its portfolio (typically an MSO or holding structure over a clinic).',
    isHierarchical: true,
    roles: {
      source: {
        label: 'Portfolio parent',
        verbActive: 'holds in portfolio',
        verbPassive: 'held in portfolio of',
      },
      target: {
        label: 'Practice in portfolio',
        verbActive: 'holds in portfolio',
        verbPassive: 'held in portfolio of',
      },
    },
  },
  {
    code: 2,
    key: 'support_service',
    name: 'Support Service',
    description:
      'Delegated back-office (RCM, IT, billing, etc.) under contract, without equity or brand authority over the client organization.',
    isHierarchical: true,
    roles: {
      source: {
        label: 'Service provider',
        verbActive: 'provides services to',
        verbPassive: 'receives services from',
      },
      target: {
        label: 'Client',
        verbActive: 'provides services to',
        verbPassive: 'receives services from',
      },
    },
  },
  {
    code: 6,
    key: 'stakeholder',
    name: 'Stakeholder',
    description:
      'Investor or portfolio stakeholder: read-only access across organizations; health information views are limited when access is only through this relationship.',
    isHierarchical: true,
    roles: {
      source: {
        label: 'Investor',
        verbActive: 'invests in',
        verbPassive: 'has investment from',
      },
      target: {
        label: 'Portfolio company',
        verbActive: 'invests in',
        verbPassive: 'has investment from',
      },
    },
  },
  {
    code: 7,
    key: 'holding',
    name: 'Holding',
    description:
      'Parent-network governance: one network holds another network in its structure (regional tiers, national roll-ups, or a wrapper network representing a single multi-EHR business). Forms a directed hierarchy; cycles are rejected.',
    isHierarchical: true,
    roles: {
      source: {
        label: 'Parent network',
        verbActive: 'holds',
        verbPassive: 'held by',
      },
      target: {
        label: 'Child network',
        verbActive: 'holds',
        verbPassive: 'held by',
      },
    },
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

/** Role label for the organization on the given side of the relationship (source = leading party). */
export function relationshipRoleLabelForSide(
  contextCode: number,
  side: 'source' | 'target',
): string {
  const def = RELATIONSHIP_CONTEXT_BY_CODE.get(contextCode)
  if (def == null) {
    return ''
  }
  return def.roles[side].label
}

/** Role label for "this org" when viewing a relationship row (true if this org is the relationship source). */
export function relationshipViewerRoleLabel(contextCode: number, viewerIsSource: boolean): string {
  return relationshipRoleLabelForSide(contextCode, viewerIsSource ? 'source' : 'target')
}

/** Role label for the other organization in a create flow (viewer is source when direction is outgoing). */
export function relationshipOtherPartyRoleLabel(
  contextCode: number,
  viewerIsSource: boolean,
): string {
  return relationshipRoleLabelForSide(contextCode, viewerIsSource ? 'target' : 'source')
}
