export interface AudiologyEquipmentTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Equipment type vocabulary when `equipment.category` is audiology.
 * Codes are independent of business equipment types. DB stores `code`; API/UI use `key`.
 */
export const AUDIOLOGY_EQUIPMENT_TYPES: readonly AudiologyEquipmentTypeDefinition[] = [
  {
    code: 1,
    key: 'sound_booth',
    name: 'Sound booth',
    description: 'Sound-attenuating booth.',
  },
  {
    code: 2,
    key: 'audiometer',
    name: 'Audiometer',
    description: 'Audiometer.',
  },
  {
    code: 3,
    key: 'tympanometer',
    name: 'Tympanometer',
    description: 'Tympanometer / middle-ear analyzer.',
  },
  {
    code: 4,
    key: 'otoscope',
    name: 'Otoscope',
    description: 'Otoscope.',
  },
  {
    code: 5,
    key: 'real_ear',
    name: 'Real-ear',
    description: 'Real-ear measurement system.',
  },
  {
    code: 6,
    key: 'test_box',
    name: 'Test box',
    description: 'Hearing-aid test box.',
  },
  {
    code: 7,
    key: 'oae',
    name: 'OAE',
    description: 'Otoacoustic emissions system.',
  },
  {
    code: 8,
    key: 'ear_mold',
    name: 'Ear mold',
    description: 'Ear-mold lab / related equipment.',
  },
  {
    code: 9,
    key: 'captioncall',
    name: 'CaptionCall',
    description: 'CaptionCall or similar captioning phone equipment.',
  },
  {
    code: 10,
    key: 'other',
    name: 'Other',
    description: 'Other audiology equipment.',
  },
] as const

export type AudiologyEquipmentTypeKey = (typeof AUDIOLOGY_EQUIPMENT_TYPES)[number]['key']

export const AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE: ReadonlyMap<
  number,
  AudiologyEquipmentTypeDefinition
> = new Map(AUDIOLOGY_EQUIPMENT_TYPES.map((t) => [t.code, t]))

export const AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY: ReadonlyMap<
  string,
  AudiologyEquipmentTypeDefinition
> = new Map(AUDIOLOGY_EQUIPMENT_TYPES.map((t) => [t.key, t]))

export function isAudiologyEquipmentTypeKey(value: string): value is AudiologyEquipmentTypeKey {
  return AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.has(value)
}
