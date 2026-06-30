import type { ComponentType } from 'react'
import { CLINIC_PERSONA_QUESTIONNAIRE_SLUG, MINI_COG_QUESTIONNAIRE_SLUG } from '@quiver/types'
import { ClinicPersonaRenderer } from './custom/clinicPersona/ClinicPersonaRenderer.js'
import { MiniCogRenderer } from './custom/miniCog/MiniCogRenderer.js'
import type { QuestionnaireRunnerProps } from './types.js'

const CUSTOM_RENDERERS: Record<string, ComponentType<QuestionnaireRunnerProps>> = {
  [CLINIC_PERSONA_QUESTIONNAIRE_SLUG]: ClinicPersonaRenderer,
  [MINI_COG_QUESTIONNAIRE_SLUG]: MiniCogRenderer,
}

/** Returns a slug-specific renderer, or null to use the default QuestionnaireRunner. */
export function getCustomRenderer(slug: string): ComponentType<QuestionnaireRunnerProps> | null {
  return CUSTOM_RENDERERS[slug] ?? null
}
