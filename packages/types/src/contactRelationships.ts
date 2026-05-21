export interface ContactRelationshipDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized relationship between a patient and an emergency contact or
 * responsible party. Superset of {@link POLICYHOLDER_RELATIONSHIPS} — Suno uses
 * `contact_relationship` on patient payloads (not `policyholder_relationship`).
 *
 * No `cdr_patient` columns yet; vocabulary + adapter mapping for future ingest.
 */
export const CONTACT_RELATIONSHIPS: readonly ContactRelationshipDefinition[] = [
  {
    code: 1,
    key: 'self',
    name: 'Self',
    description: 'Contact is the patient.',
  },
  {
    code: 2,
    key: 'spouse',
    name: 'Spouse',
    description: 'Contact is the spouse of the patient.',
  },
  {
    code: 3,
    key: 'child',
    name: 'Child',
    description: 'Contact is a child or dependent of the patient.',
  },
  {
    code: 4,
    key: 'other',
    name: 'Other',
    description: 'Other relationship.',
  },
  {
    code: 5,
    key: 'sibling',
    name: 'Sibling',
    description: 'Contact is a sibling of the patient.',
  },
  {
    code: 6,
    key: 'parent',
    name: 'Parent',
    description: 'Contact is a parent of the patient.',
  },
  {
    code: 7,
    key: 'partner',
    name: 'Partner',
    description: 'Contact is the partner of the patient.',
  },
  {
    code: 8,
    key: 'caregiver',
    name: 'Caregiver',
    description: 'Contact is a caregiver for the patient.',
  },
  {
    code: 9,
    key: 'friend',
    name: 'Friend',
    description: 'Contact is a friend of the patient.',
  },
  {
    code: 10,
    key: 'grandchild',
    name: 'Grandchild',
    description: 'Contact is a grandchild of the patient.',
  },
  {
    code: 11,
    key: 'guardian',
    name: 'Guardian',
    description: 'Contact is a guardian of the patient.',
  },
  {
    code: 12,
    key: 'relative',
    name: 'Relative',
    description: 'Contact is a relative of the patient.',
  },
] as const

export type ContactRelationshipKey = (typeof CONTACT_RELATIONSHIPS)[number]['key']

export const CONTACT_RELATIONSHIP_BY_CODE: ReadonlyMap<number, ContactRelationshipDefinition> =
  new Map(CONTACT_RELATIONSHIPS.map((t) => [t.code, t]))

export const CONTACT_RELATIONSHIP_BY_KEY: ReadonlyMap<string, ContactRelationshipDefinition> =
  new Map(CONTACT_RELATIONSHIPS.map((t) => [t.key, t]))

export function isContactRelationshipKey(value: string): value is ContactRelationshipKey {
  return CONTACT_RELATIONSHIP_BY_KEY.has(value)
}
