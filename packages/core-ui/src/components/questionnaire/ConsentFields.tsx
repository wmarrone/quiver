import type { Question } from '@quiver/types'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import type { QuestionControlProps } from './questionControls.js'

export type ConsentPresentation = {
  title: string
  summary: string
  body: string
}

type ConsentControlProps = QuestionControlProps & {
  presentation?: ConsentPresentation
}

export function ConsentControl({
  question,
  value,
  onChange,
  id,
  readOnly,
  presentation,
}: ConsentControlProps) {
  const consent = question as Extract<Question, { type: 'consent' }>
  const title = presentation?.title ?? consent.documentKey
  const titleId = `${id}-title`
  return (
    <fieldset className="flex flex-col gap-3" aria-labelledby={titleId}>
      <legend id={titleId} className="text-sm font-medium">
        {title}
      </legend>
      {presentation != null && presentation.summary.length > 0 ? (
        <p>{presentation.summary}</p>
      ) : null}
      {presentation != null && presentation.body.length > 0 ? (
        <details>
          <summary>Read the full text</summary>
          <p className="whitespace-pre-wrap">{presentation.body}</p>
        </details>
      ) : null}
      {consent.required ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-agree`}
            checked={value === 'agree'}
            disabled={readOnly}
            onCheckedChange={(checked) => onChange(checked === true ? 'agree' : undefined)}
          />
          <Label htmlFor={`${id}-agree`}>
            <span className="sr-only">{title}. </span>I agree
          </Label>
        </div>
      ) : (
        <RadioGroup
          value={value === 'agree' || value === 'decline' ? value : ''}
          onValueChange={(next) => onChange(next)}
          disabled={readOnly}
          aria-labelledby={titleId}
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem value="agree" id={`${id}-agree`} />
            <Label htmlFor={`${id}-agree`}>
              <span className="sr-only">{title}. </span>I agree
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="decline" id={`${id}-decline`} />
            <Label htmlFor={`${id}-decline`}>
              <span className="sr-only">{title}. </span>I decline
            </Label>
          </div>
        </RadioGroup>
      )}
    </fieldset>
  )
}
