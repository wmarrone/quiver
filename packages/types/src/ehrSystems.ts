export interface EhrSystemDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/** Authoritative EHR / OMS systems for CDR ingestion. DB stores `code`; API/UI use `key`. */
export const EHR_SYSTEMS: readonly EhrSystemDefinition[] = [
  {
    code: 1,
    key: 'suno',
    name: 'Suno',
    description: 'Suno practice management / EHR exports.',
  },
  {
    code: 2,
    key: 'counselear',
    name: 'CounselEAR',
    description: 'CounselEAR clinical / office system.',
  },
  {
    code: 3,
    key: 'blueprint',
    name: 'Blueprint',
    description: 'Blueprint OMS / clinical system.',
  },
  {
    code: 4,
    key: 'sycle',
    name: 'Sycle',
    description: 'Sycle practice management.',
  },
] as const

export type EhrSystemKey = (typeof EHR_SYSTEMS)[number]['key']

export const EHR_SYSTEM_BY_CODE: ReadonlyMap<number, EhrSystemDefinition> = new Map(
  EHR_SYSTEMS.map((t) => [t.code, t]),
)

export const EHR_SYSTEM_BY_KEY: ReadonlyMap<string, EhrSystemDefinition> = new Map(
  EHR_SYSTEMS.map((t) => [t.key, t]),
)

export function isEhrSystemKey(value: string): value is EhrSystemKey {
  return EHR_SYSTEM_BY_KEY.has(value)
}
