import { useEffect } from 'react'
import type { QuestionFieldProps } from './types.js'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Slider } from '@quiver/core-ui/components/ui/slider'

export function QuestionField({ question, value, onChange, error, readOnly }: QuestionFieldProps) {
  const id = `q-${question.id}`

  useEffect(() => {
    if (readOnly) return
    if (question.type === 'scale' && value === undefined) {
      onChange(question.min)
    }
  }, [question, onChange, readOnly, value])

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
        {renderControl(question, value, onChange, id, readOnly)}
        {error != null && <FieldError>{error}</FieldError>}
      </FieldContent>
    </Field>
  )
}

function renderControl(
  question: QuestionFieldProps['question'],
  value: unknown,
  onChange: (v: unknown) => void,
  id: string,
  readOnly?: boolean,
) {
  switch (question.type) {
    case 'single_select':
      return (
        <RadioGroup
          value={typeof value === 'string' ? value : ''}
          onValueChange={(v) => onChange(v)}
          disabled={readOnly}
        >
          {question.options.map((opt) => (
            <div key={opt.code} className="flex items-center gap-2">
              <RadioGroupItem value={opt.code} id={`${id}-${opt.code}`} />
              <Label htmlFor={`${id}-${opt.code}`}>{opt.label}</Label>
            </div>
          ))}
        </RadioGroup>
      )
    case 'multi_select':
      return (
        <div className="flex flex-col gap-2">
          {question.options.map((opt) => {
            const selected = Array.isArray(value) ? value.includes(opt.code) : false
            return (
              <div key={opt.code} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${opt.code}`}
                  checked={selected}
                  disabled={readOnly}
                  onCheckedChange={(checked) => {
                    const current = Array.isArray(value) ? [...value] : []
                    if (checked === true) {
                      if (!current.includes(opt.code)) current.push(opt.code)
                    } else {
                      const idx = current.indexOf(opt.code)
                      if (idx >= 0) current.splice(idx, 1)
                    }
                    onChange(current)
                  }}
                />
                <Label htmlFor={`${id}-${opt.code}`}>{opt.label}</Label>
              </div>
            )
          })}
        </div>
      )
    case 'free_text':
      return question.multiline ? (
        <Textarea
          id={id}
          value={typeof value === 'string' ? value : ''}
          maxLength={question.maxLength}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
        />
      ) : (
        <Input
          id={id}
          value={typeof value === 'string' ? value : ''}
          maxLength={question.maxLength}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'numeric':
      return (
        <Input
          id={id}
          type="number"
          value={typeof value === 'number' ? value : ''}
          min={question.min}
          max={question.max}
          step={question.step ?? (question.integerOnly ? 1 : 'any')}
          disabled={readOnly}
          onChange={(e) => {
            const n = e.target.value === '' ? undefined : Number(e.target.value)
            onChange(n)
          }}
        />
      )
    case 'scale': {
      const num = typeof value === 'number' ? value : question.min
      return (
        <div className="space-y-2">
          <Slider
            min={question.min}
            max={question.max}
            step={question.step}
            value={[num]}
            disabled={readOnly}
            onValueChange={(v) => onChange(v[0])}
          />
          <div className="text-muted-foreground flex justify-between text-xs">
            <span>{question.minLabel ?? question.min}</span>
            <span className="text-foreground font-medium">{num}</span>
            <span>{question.maxLabel ?? question.max}</span>
          </div>
        </div>
      )
    }
    case 'date':
      return (
        <Input
          id={id}
          type="date"
          value={typeof value === 'string' ? value : ''}
          min={question.minDate}
          max={question.maxDate}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'boolean':
      if (question.required) {
        const selected = value === true ? 'true' : value === false ? 'false' : ''
        return (
          <RadioGroup
            value={selected}
            onValueChange={(v) => onChange(v === 'true')}
            disabled={readOnly}
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="true" id={`${id}-true`} />
              <Label htmlFor={`${id}-true`}>{question.trueLabel}</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="false" id={`${id}-false`} />
              <Label htmlFor={`${id}-false`}>{question.falseLabel}</Label>
            </div>
          </RadioGroup>
        )
      }
      return (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            checked={value === true}
            disabled={readOnly}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <Label htmlFor={id}>{value === true ? question.trueLabel : question.falseLabel}</Label>
        </div>
      )
  }
}
