export interface MeasureClassDefinition {
  /** Four-character code stored in `cdr_patient_measure.class_code`. */
  readonly code: string
  readonly name: string
  readonly description: string
}

/** Clinical purpose of a measurement (orthogonal to modality / `type_code`). */
export const MEASURE_CLASSES: readonly MeasureClassDefinition[] = [
  {
    code: 'DIAG',
    name: 'Diagnostic',
    description: 'Baseline or diagnostic evaluation.',
  },
  {
    code: 'VERI',
    name: 'Verification',
    description: 'Verification of device fitting or treatment effect.',
  },
  {
    code: 'VALI',
    name: 'Validation',
    description: 'Outcome validation or post-fitting validation.',
  },
  {
    code: 'SCRN',
    name: 'Screening',
    description: 'Screening or pass/fail style check.',
  },
  {
    code: 'MNTR',
    name: 'Monitoring',
    description: 'Longitudinal monitoring or follow-up measurement.',
  },
] as const

export type MeasureClassCode = (typeof MEASURE_CLASSES)[number]['code']

export const MEASURE_CLASS_BY_CODE: ReadonlyMap<string, MeasureClassDefinition> = new Map(
  MEASURE_CLASSES.map((c) => [c.code, c]),
)

export function isMeasureClassCode(value: string): value is MeasureClassCode {
  return MEASURE_CLASS_BY_CODE.has(value)
}
