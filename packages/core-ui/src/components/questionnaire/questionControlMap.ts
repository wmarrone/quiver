import type { ComponentType } from 'react'
import type { QuestionType } from '@quiver/types'
import { CompositeControl } from './CompositeFields.js'
import { ConsentControl } from './ConsentFields.js'
import { SignatureControl } from './SignatureFields.js'
import { RowGridControl, ScaleGridControl } from './GridFields.js'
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
  scale_grid: ScaleGridControl,
  row_grid: RowGridControl,
  consent: ConsentControl,
  signature: SignatureControl,
}

export type { QuestionControlProps }
