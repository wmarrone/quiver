export interface EntityStructureDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Legal entity-structure vocabulary for `org_operational_profile.entity_structure`.
 * DB stores `code`; API/UI use `key`.
 */
export const ENTITY_STRUCTURES: readonly EntityStructureDefinition[] = [
  {
    code: 1,
    key: 'llc',
    name: 'LLC',
    description: 'Limited Liability Company.',
  },
  {
    code: 2,
    key: 's_corp',
    name: 'S-Corp',
    description: 'S Corporation.',
  },
  {
    code: 3,
    key: 'c_corp',
    name: 'C-Corp',
    description: 'C Corporation.',
  },
  {
    code: 4,
    key: 'pc',
    name: 'PC',
    description: 'Professional Corporation.',
  },
  {
    code: 5,
    key: 'pllc',
    name: 'PLLC',
    description: 'Professional Limited Liability Company.',
  },
  {
    code: 6,
    key: 'other',
    name: 'Other',
    description: 'Other or unlisted entity structure.',
  },
] as const

export type EntityStructureKey = (typeof ENTITY_STRUCTURES)[number]['key']

export const ENTITY_STRUCTURE_BY_CODE: ReadonlyMap<number, EntityStructureDefinition> = new Map(
  ENTITY_STRUCTURES.map((t) => [t.code, t]),
)

export const ENTITY_STRUCTURE_BY_KEY: ReadonlyMap<string, EntityStructureDefinition> = new Map(
  ENTITY_STRUCTURES.map((t) => [t.key, t]),
)

export function isEntityStructureKey(value: string): value is EntityStructureKey {
  return ENTITY_STRUCTURE_BY_KEY.has(value)
}
