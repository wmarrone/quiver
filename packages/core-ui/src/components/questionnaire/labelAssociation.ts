import type { Question } from '@quiver/types'

/** How the prompt is tied to its control. Radio groups have no element with id `q-<path>`. */
export function labelAssociation(question: Question): 'control' | 'group' | 'children' {
  if (question.type === 'composite') return 'children'
  if (question.type === 'scale_grid' || question.type === 'row_grid') return 'children'
  if (question.type === 'scale' && question.pointLabels != null) return 'group'
  if (question.type === 'consent' || question.type === 'signature') return 'group'
  if (question.type === 'single_select') return 'group'
  if (question.type === 'boolean' && question.required) return 'group'
  return 'control'
}
