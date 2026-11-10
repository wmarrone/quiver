import { validateCompositeFields, type Question, type QuestionnaireAnswers } from '@quiver/types'
import { FieldError } from '@quiver/core-ui/components/ui/field'
import { Label } from '@quiver/core-ui/components/ui/label'
import { questionControls } from './questionControlMap.js'
import type { QuestionControlProps } from './questionControls.js'

export type CompositeFieldsProps = {
  question: Extract<Question, { type: 'composite' }>
  answers?: QuestionnaireAnswers
  accepted?: QuestionnaireAnswers
  onAnswer?: (path: string, value: unknown) => void
  readOnly?: boolean
  errors?: Record<string, string>
  prefix?: string
  namePrefix?: string
}

export function CompositeFields({
  question,
  answers = {},
  accepted = {},
  onAnswer,
  readOnly,
  errors,
  prefix,
  namePrefix,
}: CompositeFieldsProps) {
  const root = prefix ?? question.id
  const prior: QuestionnaireAnswers = { ...accepted }
  for (const sub of question.subFields) delete prior[`${root}.${sub.id}`]
  const visible = new Set<string>(
    validateCompositeFields(question, answers, root, prior).visiblePaths,
  )
  return (
    <div className="flex w-full flex-col gap-4">
      {question.subFields.map((sub, index) => {
        const path = `${root}.${sub.id}`
        if (!visible.has(path)) return null
        const Control = questionControls[sub.type]
        const controlId = `q-${path}`
        const labelId = `${controlId}-label`
        const group = sub.type === 'single_select' || (sub.type === 'boolean' && sub.required)
        const synthetic = {
          ...sub,
          sectionId: question.sectionId,
          order: index,
        } as Question
        return (
          <div key={path} className="flex flex-col gap-2">
            {group ? (
              <div>
                <span id={labelId}>
                  {namePrefix != null ? <span className="sr-only">{namePrefix} </span> : null}
                  {sub.prompt}
                </span>
                {sub.required ? <span aria-hidden="true"> *</span> : null}
              </div>
            ) : (
              <Label htmlFor={controlId}>
                {namePrefix != null ? <span className="sr-only">{namePrefix} </span> : null}
                {sub.prompt}
                {sub.required ? ' *' : ''}
              </Label>
            )}
            {sub.helpText != null && sub.helpText.length > 0 && (
              <p className="text-muted-foreground text-sm">{sub.helpText}</p>
            )}
            <Control
              question={synthetic}
              value={answers[path]}
              onChange={(value) => onAnswer?.(path, value)}
              id={controlId}
              labelId={group ? labelId : undefined}
              readOnly={readOnly}
              answers={answers}
              onAnswer={onAnswer}
            />
            {errors?.[path] != null && <FieldError>{errors[path]}</FieldError>}
          </div>
        )
      })}
    </div>
  )
}

export function CompositeControl({
  question,
  answers,
  accepted,
  onAnswer,
  readOnly,
  errors,
  prefix,
}: QuestionControlProps) {
  if (question.type !== 'composite') return null
  return (
    <CompositeFields
      question={question}
      answers={answers}
      accepted={accepted}
      onAnswer={onAnswer}
      readOnly={readOnly}
      errors={errors}
      prefix={prefix}
    />
  )
}
