import type { AnswerPath } from '../schemas/questionnaires/answerPath.js'
import type { QuestionnaireSchema } from '../schemas/questionnaires.js'
import { addressablePathsFor } from '../schemas/questionnaires/itemTypes/registry.js'

/** Canonical slug for the non-assignable Arrow Patient Intake render template (<= 24 chars). */
export const ARROW_PATIENT_INTAKE_SLUG = 'arrow-patient-intake' as const

export const ARROW_PATIENT_INTAKE_TITLE = 'Arrow Patient Intake' as const

export type IntakeRenderTemplateRegistry = Readonly<Record<string, QuestionnaireSchema>>

export function intakeTemplateRegistryKey(
  definitionSlug: string,
  definitionVersion: number,
): string {
  return `${definitionSlug}@v${definitionVersion}`
}

/**
 * Frozen version-keyed registry of published Arrow Patient Intake render
 * templates (Bob fold-in 2).
 *
 * Intentionally empty while content gate FLO45P-6 holds MQ1 (published DSSI-11
 * text/bands/scoring) and MQ2 (Megan's sheet and Waterloo 3063 mapping).
 * Published v1 is added here only after MQ1 and MQ2 arrive, with future
 * versions added beside v1 without mutating older versions.
 */
export const DEFAULT_INTAKE_RENDER_TEMPLATES: IntakeRenderTemplateRegistry = Object.freeze({})

/**
 * Resolve the immutable render template for a snapshot's stamped
 * `(definitionSlug, definitionVersion)` pair. Returns `null` when unknown so
 * the staff viewer renders an explicit unsupported-version message instead of
 * laying out an old snapshot against the wrong template version.
 */
export function resolveIntakeRenderTemplate(
  definitionSlug: string,
  definitionVersion: number,
  registry: IntakeRenderTemplateRegistry = DEFAULT_INTAKE_RENDER_TEMPLATES,
): QuestionnaireSchema | null {
  const key = intakeTemplateRegistryKey(definitionSlug, definitionVersion)
  if (!Object.hasOwn(registry, key)) return null
  return registry[key]!
}

/** Collect every addressable `AnswerPath` defined by a questionnaire schema. */
export function collectSchemaAddressablePaths(schema: QuestionnaireSchema): readonly AnswerPath[] {
  const paths: AnswerPath[] = []
  for (const question of schema.questions) {
    paths.push(...addressablePathsFor(question))
  }
  return paths
}
