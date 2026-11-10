import { useEffect, useMemo, useState } from 'react'
import {
  addressablePathsFor,
  evaluateShowIf,
  ownPointLabel,
  rowGridComposite,
  scalePointValues,
  type Question,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { FieldError } from '@quiver/core-ui/components/ui/field'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { CompositeFields } from './CompositeFields.js'
import type { QuestionControlProps } from './questionControls.js'

type GridQuestion = Extract<Question, { type: 'scale_grid' | 'row_grid' }>

function rowError(questionId: string, rowId: string, errors: Record<string, string> | undefined) {
  if (errors == null) return undefined
  const exact = `${questionId}.${rowId}`
  if (errors[exact] != null) return errors[exact]
  const nested = Object.keys(errors).find((key) => key.startsWith(`${exact}.`))
  return nested == null ? undefined : errors[nested]
}

export function GridFields({
  question,
  answers = {},
  accepted = {},
  onAnswer,
  onApplyAnswers,
  readOnly,
  errors,
  scaleDefinitions = [],
}: QuestionControlProps & { question: GridQuestion }) {
  const [index, setIndex] = useState(0)
  const skipPath = `${question.id}.skip`
  const skipped = question.skip?.enabled === true && answers[skipPath] === true
  const shownRows = useMemo(
    () =>
      skipped
        ? []
        : question.rows.filter((row) => row.showIf == null || evaluateShowIf(row.showIf, accepted)),
    [accepted, question.rows, skipped],
  )
  const rowIndex = shownRows.length === 0 ? 0 : Math.min(index, shownRows.length - 1)
  const current = shownRows[rowIndex]
  const currentError = current == null ? undefined : rowError(question.id, current.id, errors)

  useEffect(() => {
    const idx = shownRows.findIndex((row) => rowError(question.id, row.id, errors) != null)
    if (idx >= 0) setIndex(idx)
  }, [errors, question.id, shownRows])

  function setSkip(checked: boolean) {
    const patch: Record<string, unknown> = { [skipPath]: checked }
    if (checked) {
      for (const path of addressablePathsFor(question)) {
        if (path !== skipPath) patch[path] = undefined
      }
    }
    if (onApplyAnswers != null) onApplyAnswers(patch)
    else {
      for (const [path, value] of Object.entries(patch)) onAnswer?.(path, value)
    }
  }

  return (
    <div data-grid="" className="flex w-full flex-col gap-4">
      {question.skip?.enabled === true && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={answers[skipPath] === true}
            disabled={readOnly}
            onChange={(event) => setSkip(event.target.checked)}
          />
          {question.skip.prompt}
        </label>
      )}
      {!skipped && current != null && question.type === 'scale_grid' && (
        <ScaleRow
          gridId={question.id}
          row={current}
          definition={
            'scaleDefinitionId' in current
              ? scaleDefinitions.find((item) => item.id === current.scaleDefinitionId)
              : undefined
          }
          value={answers[`${question.id}.${current.id}`]}
          readOnly={readOnly}
          error={currentError}
          onChange={(value) => onAnswer?.(`${question.id}.${current.id}`, value)}
        />
      )}
      {!skipped && current != null && question.type === 'row_grid' && (
        <div className="flex w-full flex-col gap-2">
          <p className="text-sm font-medium">{current.prompt}</p>
          <CompositeFields
            question={rowGridComposite(question)}
            answers={answers}
            accepted={accepted}
            onAnswer={onAnswer}
            readOnly={readOnly}
            errors={errors}
            prefix={`${question.id}.${current.id}`}
            namePrefix={current.prompt}
          />
          {currentError != null && <FieldError>{currentError}</FieldError>}
        </div>
      )}
      {!skipped && shownRows.length > 1 && (
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={rowIndex === 0}
            onClick={() => setIndex((value) => Math.max(0, value - 1))}
          >
            Previous row
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={rowIndex >= shownRows.length - 1}
            onClick={() => setIndex((value) => Math.min(shownRows.length - 1, value + 1))}
          >
            Next row
          </Button>
        </div>
      )}
    </div>
  )
}

function ScaleRow({
  gridId,
  row,
  definition,
  value,
  readOnly,
  error,
  onChange,
}: {
  gridId: string
  row: { id: string; prompt: string; scaleDefinitionId?: string }
  definition: { min: number; max: number; step: number; pointLabels: unknown } | undefined
  value: unknown
  readOnly?: boolean
  error?: string
  onChange: (value: number) => void
}) {
  const points =
    definition == null
      ? []
      : (scalePointValues(definition.min, definition.max, definition.step) ?? [])
  const legendId = `q-${gridId}-${row.id}-legend`
  return (
    <fieldset className="flex w-full flex-col gap-2">
      <legend id={legendId} className="text-sm font-medium">
        {row.prompt}
      </legend>
      <RadioGroup
        className="flex w-full flex-col"
        aria-labelledby={legendId}
        value={typeof value === 'number' ? String(value) : ''}
        onValueChange={(next) => onChange(Number(next))}
        disabled={readOnly}
      >
        {points.map((point) => {
          const optionId = `q-${gridId}-${row.id}-${point}`
          const label = ownPointLabel(definition?.pointLabels, point) ?? String(point)
          return (
            <div key={point} className="flex items-center gap-2">
              <RadioGroupItem value={String(point)} id={optionId} />
              <Label htmlFor={optionId}>
                <span className="sr-only">{row.prompt} </span>
                {label}
              </Label>
            </div>
          )
        })}
      </RadioGroup>
      {error != null && <FieldError>{error}</FieldError>}
    </fieldset>
  )
}

export function ScaleGridControl(props: QuestionControlProps) {
  if (props.question.type !== 'scale_grid') return null
  return <GridFields {...props} question={props.question} />
}

export function RowGridControl(props: QuestionControlProps) {
  if (props.question.type !== 'row_grid') return null
  return <GridFields {...props} question={props.question} />
}
