import { useState } from 'react'
import { ownPointLabel, scalePointValues, type Question } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { CompositeFields } from './CompositeFields.js'
import type { QuestionControlProps } from './questionControls.js'

type GridQuestion = Extract<Question, { type: 'scale_grid' | 'row_grid' }>

function rowPaths(question: GridQuestion): string[] {
  if (question.type === 'scale_grid') {
    return question.rows.map((row) => `${question.id}.${row.id}`)
  }
  const paths: string[] = []
  for (const row of question.rows) {
    for (const column of question.columns) paths.push(`${question.id}.${row.id}.${column.id}`)
  }
  return paths
}

export function GridFields({
  question,
  answers = {},
  accepted = {},
  onAnswer,
  readOnly,
  errors,
  scaleDefinitions = [],
}: QuestionControlProps & { question: GridQuestion }) {
  const [index, setIndex] = useState(0)
  const rowCount = question.rows.length
  const rowIndex = Math.min(index, rowCount - 1)
  const skipPath = `${question.id}.skip`
  const skipped = question.skip?.enabled === true && answers[skipPath] === true

  function setSkip(checked: boolean) {
    onAnswer?.(skipPath, checked)
    if (checked) {
      for (const path of rowPaths(question)) onAnswer?.(path, undefined)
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
      {!skipped && question.type === 'scale_grid' && question.rows[rowIndex] != null && (
        <ScaleRow
          gridId={question.id}
          row={question.rows[rowIndex]!}
          definition={scaleDefinitions.find(
            (item) => item.id === question.rows[rowIndex]?.scaleDefinitionId,
          )}
          value={answers[`${question.id}.${question.rows[rowIndex]!.id}`]}
          readOnly={readOnly}
          onChange={(value) => onAnswer?.(`${question.id}.${question.rows[rowIndex]!.id}`, value)}
        />
      )}
      {!skipped && question.type === 'row_grid' && question.rows[rowIndex] != null && (
        <div className="flex w-full flex-col gap-2">
          <p className="text-sm font-medium">{question.rows[rowIndex]!.prompt}</p>
          <CompositeFields
            question={{
              id: question.id,
              type: 'composite',
              prompt: question.prompt,
              required: false,
              sectionId: question.sectionId,
              order: question.order,
              subFields: question.columns,
            }}
            answers={answers}
            accepted={accepted}
            onAnswer={onAnswer}
            readOnly={readOnly}
            errors={errors}
            prefix={`${question.id}.${question.rows[rowIndex]!.id}`}
            namePrefix={question.rows[rowIndex]!.prompt}
          />
        </div>
      )}
      {!skipped && rowCount > 1 && (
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
            disabled={rowIndex >= rowCount - 1}
            onClick={() => setIndex((value) => Math.min(rowCount - 1, value + 1))}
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
  onChange,
}: {
  gridId: string
  row: { id: string; prompt: string }
  definition: { min: number; max: number; step: number; pointLabels: unknown } | undefined
  value: unknown
  readOnly?: boolean
  onChange: (value: number) => void
}) {
  const points =
    definition == null
      ? []
      : (scalePointValues(definition.min, definition.max, definition.step) ?? [])
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-sm font-medium">{row.prompt}</p>
      <RadioGroup
        className="flex w-full flex-col"
        aria-label={row.prompt}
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
    </div>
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
