export interface PersonTitleDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized honorific / name-prefix vocabulary for `cdr_patient.title`.
 * DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `title`) are mapped to these keys in the
 * EHR adapter — see `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Free-form
 * vendor strings ("Rev.", "Prof.", …) that don't map should be left null until
 * we widen this enum or add a separate `title_text` column.
 */
export const PERSON_TITLES: readonly PersonTitleDefinition[] = [
  {
    code: 1,
    key: 'dr',
    name: 'Dr',
    description: 'Doctor (Dr.).',
  },
  {
    code: 2,
    key: 'mr',
    name: 'Mr',
    description: 'Mister (Mr.).',
  },
  {
    code: 3,
    key: 'mrs',
    name: 'Mrs',
    description: 'Missus (Mrs.).',
  },
  {
    code: 4,
    key: 'ms',
    name: 'Ms',
    description: 'Miss / Ms.',
  },
] as const

export type PersonTitleKey = (typeof PERSON_TITLES)[number]['key']

export const PERSON_TITLE_BY_CODE: ReadonlyMap<number, PersonTitleDefinition> = new Map(
  PERSON_TITLES.map((t) => [t.code, t]),
)

export const PERSON_TITLE_BY_KEY: ReadonlyMap<string, PersonTitleDefinition> = new Map(
  PERSON_TITLES.map((t) => [t.key, t]),
)

export function isPersonTitleKey(value: string): value is PersonTitleKey {
  return PERSON_TITLE_BY_KEY.has(value)
}
