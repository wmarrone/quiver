import type { QuestionFieldProps } from './types.js'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { labelAssociation } from './labelAssociation.js'
import { questionControls } from './questionControlMap.js'

export function QuestionField({
  question,
  value,
  onChange,
  error,
  readOnly,
  answers,
  onAnswer,
  accepted,
  errors,
  prefix,
  scaleDefinitions,
  onApplyAnswers,
  presentation,
}: QuestionFieldProps) {
  const association = labelAssociation(question)
  const controlId = `q-${question.id}`
  const labelId = `${controlId}-label`
  const Control = questionControls[question.type]

  function emit(next: unknown) {
    if (onAnswer != null) onAnswer(question.id, next)
    else onChange(next)
  }

  return (
    <Field data-invalid={error != null ? true : undefined}>
      {association === 'children' ? (
        <div className="text-sm font-medium">{question.prompt}</div>
      ) : association === 'group' ? (
        <div>
          <span id={labelId}>{question.prompt}</span>
          {question.required ? <span aria-hidden="true"> *</span> : null}
        </div>
      ) : (
        <FieldLabel htmlFor={controlId}>
          {question.prompt}
          {question.required ? ' *' : ''}
        </FieldLabel>
      )}
      {question.helpText != null && question.helpText.length > 0 && (
        <FieldDescription>{question.helpText}</FieldDescription>
      )}
      <FieldContent>
        <Control
          question={question}
          value={value}
          onChange={emit}
          id={controlId}
          labelId={association === 'group' ? labelId : undefined}
          readOnly={readOnly}
          answers={answers}
          onAnswer={onAnswer}
          accepted={accepted}
          errors={errors}
          prefix={prefix}
          scaleDefinitions={scaleDefinitions}
          onApplyAnswers={onApplyAnswers}
          presentation={presentation}
        />
        {error != null && <FieldError>{error}</FieldError>}
      </FieldContent>
    </Field>
  )
}
