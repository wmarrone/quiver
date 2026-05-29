import type { MeasureClassCode } from './measureClasses.js'

export interface MeasureTypeDefinition {
  /** Four-character code stored in `cdr_patient_measure.type_code`. */
  readonly code: string
  readonly name: string
  readonly description: string
  /** When set, this modality is only valid for these measure classes. */
  readonly applicableClasses?: readonly MeasureClassCode[]
}

/** Measurement modality; JSON shape of `cdr_patient_measure.data` follows `code`. */
export const MEASURE_TYPES: readonly MeasureTypeDefinition[] = [
  {
    code: 'AUDG',
    name: 'Audiogram',
    description: 'Pure-tone (and related) audiometric thresholds.',
  },
  {
    code: 'SPCH',
    name: 'Speech audiometry',
    description: 'Speech recognition / word recognition testing.',
  },
  {
    code: 'TYMP',
    name: 'Tympanometry',
    description: 'Middle-ear immittance / tympanometry.',
  },
  {
    code: 'OAES',
    name: 'Otoacoustic emissions',
    description: 'OAE screening or diagnostic emissions.',
  },
  {
    code: 'REMS',
    name: 'Real ear measurement',
    description: 'REM / probe-microphone real-ear verification.',
  },
  {
    code: 'FITG',
    name: 'Hearing instrument fitting',
    description: 'NOAH hearing instrument selection or fitting payload.',
    applicableClasses: ['VERI'],
  },
  {
    code: 'PROM',
    name: 'PROM / survey',
    description: 'Patient-reported outcome or questionnaire payload.',
  },
  {
    code: 'USLG',
    name: 'Instrument usage logging',
    description: 'HA datalogging / wear time when available.',
    applicableClasses: ['MNTR'],
  },
] as const

export type MeasureTypeCode = (typeof MEASURE_TYPES)[number]['code']

export const MEASURE_TYPE_BY_CODE: ReadonlyMap<string, MeasureTypeDefinition> = new Map(
  MEASURE_TYPES.map((t) => [t.code, t]),
)

export function isMeasureTypeCode(value: string): value is MeasureTypeCode {
  return MEASURE_TYPE_BY_CODE.has(value)
}
