import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { questionnaireSchema, type Question, type QuestionnaireAnswers } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { QuestionField } from '../QuestionField.js'
import { QuestionnaireRunner } from '../QuestionnaireRunner.js'

const section = { id: 'main', title: 'Main', order: 0 }

function labels(min: number, max: number): Record<string, string> {
  const out: Record<string, string> = {}
  for (let value = min; value <= max; value += 1) out[String(value)] = `Point ${value}`
  return out
}

const likert = { id: 'likert', min: 1, max: 7, step: 1, pointLabels: labels(1, 7) }

function schemaFor(questions: unknown[]) {
  return questionnaireSchema.parse({
    schemaVersion: 1,
    sections: [section],
    questions,
    scaleDefinitions: [likert],
  })
}

describe('rating grids', () => {
  it('shows every point label for the current scale row on phone and iPad', () => {
    const schema = schemaFor([
      {
        id: 'symptoms',
        type: 'scale_grid',
        prompt: 'Symptoms',
        required: true,
        sectionId: 'main',
        order: 0,
        rows: [
          { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
          { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
        ],
      },
    ])
    const question = schema.questions[0]
    if (question == null) throw new Error('missing question')
    render(
      <QuestionField
        question={question}
        value={undefined}
        onChange={vi.fn()}
        onAnswer={vi.fn()}
        scaleDefinitions={schema.scaleDefinitions}
      />,
    )
    for (let point = 1; point <= 7; point += 1) {
      expect(screen.getByText(`Point ${point}`)).toBeInTheDocument()
    }
    expect(screen.queryByText('Tinnitus')).not.toBeInTheDocument()
    const root = document.querySelector('[data-grid]')
    expect(root?.className).toContain('flex-col')
    expect(root?.className).toContain('w-full')
    expect(root?.className).not.toContain('flex-row')
    expect(screen.getByRole('radiogroup', { name: 'Hearing' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Hearing Point 1/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next row' }))
    expect(screen.getByRole('radiogroup', { name: 'Tinnitus' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: 'Hearing' })).not.toBeInTheDocument()
  })

  it('names a row-grid textbox with the row prompt and the column prompt', () => {
    const schema = schemaFor([
      {
        id: 'conditions',
        type: 'row_grid',
        prompt: 'Conditions',
        required: true,
        sectionId: 'main',
        order: 0,
        rows: [{ id: 'tinnitus', prompt: 'Tinnitus' }],
        columns: [
          {
            id: 'details',
            type: 'free_text',
            prompt: 'Details',
            required: true,
            multiline: false,
          },
        ],
      },
    ])
    const question = schema.questions[0] as Question
    render(
      <QuestionField
        question={question}
        value={undefined}
        onChange={vi.fn()}
        onAnswer={vi.fn()}
        answers={{}}
      />,
    )
    expect(screen.getByRole('textbox', { name: /Tinnitus/ })).toHaveAccessibleName(/Details/)
  })

  it('renders a slider when a scale has no point labels and radios when it does', () => {
    const slider = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          id: 'mood',
          type: 'scale',
          prompt: 'Mood',
          required: true,
          sectionId: 'main',
          order: 0,
          min: 1,
          max: 5,
          step: 1,
        },
      ],
    }).questions[0] as Question
    const { unmount } = render(<QuestionField question={slider} value={3} onChange={vi.fn()} />)
    expect(screen.getByRole('slider')).toBeInTheDocument()
    unmount()
    const labeled = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          id: 'mood',
          type: 'scale',
          prompt: 'Mood',
          required: true,
          sectionId: 'main',
          order: 0,
          min: 1,
          max: 7,
          step: 1,
          pointLabels: labels(1, 7),
        },
      ],
    }).questions[0] as Question
    render(<QuestionField question={labeled} value={undefined} onChange={vi.fn()} />)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(7)
  })

  it('hides the rows and drops their answers when skip is checked', async () => {
    const schema = schemaFor([
      {
        id: 'symptoms',
        type: 'scale_grid',
        prompt: 'Symptoms',
        required: true,
        sectionId: 'main',
        order: 0,
        skip: { enabled: true, prompt: 'None of these apply' },
        rows: [
          { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
          { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
        ],
      },
    ])
    function Harness() {
      const [answers, setAnswers] = useState<QuestionnaireAnswers>({ 'symptoms.hearing': 3 })
      return (
        <>
          <QuestionnaireRunner
            schema={schema}
            answers={answers}
            onChange={setAnswers}
            onSubmit={() => undefined}
          />
          <pre data-testid="answers">{JSON.stringify(answers)}</pre>
        </>
      )
    }
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'Hearing' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'None of these apply' }))
    expect(await screen.findByRole('checkbox', { name: 'None of these apply' })).toBeChecked()
    expect(screen.queryByRole('radiogroup', { name: 'Hearing' })).not.toBeInTheDocument()
    expect(screen.getByTestId('answers')).toHaveTextContent('{"symptoms.skip":true}')
  })

  it('hides a scale row and a condition row whose showIf fails', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [section],
      scaleDefinitions: [likert],
      questions: [
        {
          id: 'gate',
          type: 'boolean',
          prompt: 'Show the first rows',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        {
          id: 'symptoms',
          type: 'scale_grid',
          prompt: 'Symptoms',
          required: true,
          sectionId: 'main',
          order: 1,
          rows: [
            {
              id: 'hearing',
              prompt: 'Hearing',
              scaleDefinitionId: 'likert',
              showIf: { operator: 'equals', path: 'gate', value: true },
            },
            { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
          ],
        },
        {
          id: 'conditions',
          type: 'row_grid',
          prompt: 'Conditions',
          required: true,
          sectionId: 'main',
          order: 2,
          rows: [
            { id: 'tinnitus', prompt: 'Tinnitus' },
            {
              id: 'dizziness',
              prompt: 'Dizziness',
              showIf: { operator: 'equals', path: 'gate', value: true },
            },
          ],
          columns: [
            {
              id: 'note',
              type: 'free_text',
              prompt: 'Note',
              required: false,
              multiline: false,
            },
          ],
        },
      ],
    })
    render(
      <QuestionnaireRunner
        schema={schema}
        answers={{ gate: false }}
        onChange={vi.fn()}
        onSubmit={() => undefined}
      />,
    )
    expect(screen.queryByRole('radiogroup', { name: 'Hearing' })).not.toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Tinnitus' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Dizziness/ })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Tinnitus/ })).toBeInTheDocument()
  })

  it('shows a scale-row error and jumps to a later row that failed', async () => {
    const schema = schemaFor([
      {
        id: 'symptoms',
        type: 'scale_grid',
        prompt: 'Symptoms',
        required: true,
        sectionId: 'main',
        order: 0,
        rows: [
          { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
          { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
        ],
      },
    ])
    function Harness() {
      const [answers, setAnswers] = useState<QuestionnaireAnswers>({ 'symptoms.hearing': 3 })
      return (
        <QuestionnaireRunner
          schema={schema}
          answers={answers}
          onChange={setAnswers}
          onSubmit={() => undefined}
        />
      )
    }
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'Hearing' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('radiogroup', { name: 'Tinnitus' })).toBeInTheDocument()
    expect(screen.getByText('This question is required')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: 'Hearing' })).not.toBeInTheDocument()
  })
})
