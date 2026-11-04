import type { QuestionFieldProps } from './types.js'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { questionControls } from './questionControlMap.js'

export function QuestionField({ question, value, onChange, error, readOnly }: QuestionFieldProps) {
  const id = `q-${question.id}`
  const Control = questionControls[question.type]

  return (
    <Field data-invalid={error != null ? true : undefined}>
      <FieldLabel htmlFor={id}>
        {question.prompt}
        {question.required ? ' *' : ''}
      </FieldLabel>
      {question.helpText != null && question.helpText.length > 0 && (
        <FieldDescription>{question.helpText}</FieldDescription>
      )}
      <FieldContent>
        <Control
          question={question}
          value={value}
          onChange={onChange}
          id={id}
          readOnly={readOnly}
        />
        {error != null && <FieldError>{error}</FieldError>}
      </FieldContent>
    </Field>
  )
}
