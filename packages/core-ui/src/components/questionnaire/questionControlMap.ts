import type { ComponentType } from 'react'
import type { QuestionType } from '@quiver/types'
import { CompositeControl } from './CompositeFields.js'
import {
  BooleanControl,
  DateControl,
  FreeTextControl,
  MultiSelectControl,
  NumericControl,
  ScaleControl,
  SingleSelectControl,
  type QuestionControlProps,
} from './questionControls.js'

export const questionControls: Record<QuestionType, ComponentType<QuestionControlProps>> = {
  single_select: SingleSelectControl,
  multi_select: MultiSelectControl,
  free_text: FreeTextControl,
  numeric: NumericControl,
  scale: ScaleControl,
  date: DateControl,
  boolean: BooleanControl,
  composite: CompositeControl,
}

export type { QuestionControlProps }
