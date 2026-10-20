import { useEffect, type ComponentType } from 'react'
import type { Question, QuestionType } from '@quiver/types'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { Slider } from '@quiver/core-ui/components/ui/slider'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'

export type QuestionControlProps = {
  question: Question
  value: unknown
  onChange: (value: unknown) => void
  id: string
  readOnly?: boolean
}

function SingleSelectControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'single_select' }>
  return (
    <RadioGroup
      value={typeof value === 'string' ? value : ''}
      onValueChange={(v) => onChange(v)}
      disabled={readOnly}
    >
      {q.options.map((opt) => (
        <div key={opt.code} className="flex items-center gap-2">
          <RadioGroupItem value={opt.code} id={`${id}-${opt.code}`} />
          <Label htmlFor={`${id}-${opt.code}`}>{opt.label}</Label>
        </div>
      ))}
    </RadioGroup>
  )
}

function MultiSelectControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'multi_select' }>
  return (
    <div className="flex flex-col gap-2">
      {q.options.map((opt) => {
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
}

function FreeTextControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'free_text' }>
  return q.multiline ? (
    <Textarea
      id={id}
      value={typeof value === 'string' ? value : ''}
      maxLength={q.maxLength}
      disabled={readOnly}
      onChange={(e) => onChange(e.target.value)}
      rows={4}
    />
  ) : (
    <Input
      id={id}
      value={typeof value === 'string' ? value : ''}
      maxLength={q.maxLength}
      disabled={readOnly}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

function NumericControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'numeric' }>
  return (
    <Input
      id={id}
      type="number"
      value={typeof value === 'number' ? value : ''}
      min={q.min}
      max={q.max}
      step={q.step ?? (q.integerOnly ? 1 : 'any')}
      disabled={readOnly}
      onChange={(e) => {
        const n = e.target.value === '' ? undefined : Number(e.target.value)
        onChange(n)
      }}
    />
  )
}

function ScaleControl({ question, value, onChange, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'scale' }>
  useEffect(() => {
    if (readOnly) return
    if (value === undefined) {
      onChange(q.min)
    }
  }, [onChange, q, readOnly, value])

  const num = typeof value === 'number' ? value : q.min
  return (
    <div className="space-y-2">
      <Slider
        min={q.min}
        max={q.max}
        step={q.step}
        value={[num]}
        disabled={readOnly}
        onValueChange={(v) => onChange(v[0])}
      />
      <div className="text-muted-foreground flex justify-between text-xs">
        <span>{q.minLabel ?? q.min}</span>
        <span className="text-foreground font-medium">{num}</span>
        <span>{q.maxLabel ?? q.max}</span>
      </div>
    </div>
  )
}

function DateControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'date' }>
  return (
    <Input
      id={id}
      type="date"
      value={typeof value === 'string' ? value : ''}
      min={q.minDate}
      max={q.maxDate}
      disabled={readOnly}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

function BooleanControl({ question, value, onChange, id, readOnly }: QuestionControlProps) {
  const q = question as Extract<Question, { type: 'boolean' }>
  if (q.required) {
    const selected = value === true ? 'true' : value === false ? 'false' : ''
    return (
      <RadioGroup
        value={selected}
        onValueChange={(v) => onChange(v === 'true')}
        disabled={readOnly}
      >
        <div className="flex items-center gap-2">
          <RadioGroupItem value="true" id={`${id}-true`} />
          <Label htmlFor={`${id}-true`}>{q.trueLabel}</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="false" id={`${id}-false`} />
          <Label htmlFor={`${id}-false`}>{q.falseLabel}</Label>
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
      <Label htmlFor={id}>{value === true ? q.trueLabel : q.falseLabel}</Label>
    </div>
  )
}

export const questionControls: Record<QuestionType, ComponentType<QuestionControlProps>> = {
  single_select: SingleSelectControl,
  multi_select: MultiSelectControl,
  free_text: FreeTextControl,
  numeric: NumericControl,
  scale: ScaleControl,
  date: DateControl,
  boolean: BooleanControl,
}
