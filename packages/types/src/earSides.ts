export interface EarSideDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/** Ear sidedness for `cdr_patient_device.ear`. DB stores `code`; API/UI use `key`. */
export const EAR_SIDES: readonly EarSideDefinition[] = [
  {
    code: 1,
    key: 'left',
    name: 'Left',
    description: 'Left ear.',
  },
  {
    code: 2,
    key: 'right',
    name: 'Right',
    description: 'Right ear.',
  },
  {
    code: 3,
    key: 'bilateral',
    name: 'Bilateral',
    description: 'Both ears.',
  },
] as const

export type EarSideKey = (typeof EAR_SIDES)[number]['key']

export const EAR_SIDE_BY_CODE: ReadonlyMap<number, EarSideDefinition> = new Map(
  EAR_SIDES.map((s) => [s.code, s]),
)

export const EAR_SIDE_BY_KEY: ReadonlyMap<string, EarSideDefinition> = new Map(
  EAR_SIDES.map((s) => [s.key, s]),
)

export function isEarSideKey(value: string): value is EarSideKey {
  return EAR_SIDE_BY_KEY.has(value)
}
