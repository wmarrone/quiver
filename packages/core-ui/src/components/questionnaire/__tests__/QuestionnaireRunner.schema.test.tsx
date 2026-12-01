import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type QuestionnaireSchema } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { QuestionnaireRunner } from '../QuestionnaireRunner.js'

const EMPTY_DOCUMENT = {
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [],
} as QuestionnaireSchema

const UPDATE_REQUIRED = 'This form needs an update — please refresh'
const EMPTY_SHELL = 'This questionnaire has no questions yet (placeholder or empty definition).'

function renderRunner(schema: unknown, answers: Record<string, unknown> = {}) {
  return render(
    <QuestionnaireRunner
      schema={schema as QuestionnaireSchema}
      answers={answers}
      onChange={vi.fn()}
    />,
  )
}

describe('QuestionnaireRunner schema states', () => {
  it('pathShowIfValidatesAndRenders', () => {
    const schema = {
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'ear',
          type: 'single_select',
          prompt: 'Ear surgery',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'yes', label: 'Yes' },
            { code: 'no', label: 'No' },
          ],
        },
        {
          id: 'detail',
          type: 'free_text',
          prompt: 'Which ear',
          required: false,
          sectionId: 'main',
          order: 1,
          maxLength: 40,
          multiline: false,
          showIf: { operator: 'not_equals', path: 'ear', value: 'no' },
        },
      ],
    } as QuestionnaireSchema
    const { rerender } = renderRunner(schema, { ear: 'yes' })
    expect(screen.getByText('Which ear')).toBeInTheDocument()
    rerender(<QuestionnaireRunner schema={schema} answers={{ ear: 'no' }} onChange={vi.fn()} />)
    expect(screen.queryByText('Which ear')).not.toBeInTheDocument()
  })

  it('unknownSchemaVersionRendersUpdateRequired', () => {
    renderRunner({ schemaVersion: 99 })
    expect(screen.getByRole('status')).toHaveTextContent(UPDATE_REQUIRED)
    expect(screen.queryByText(EMPTY_SHELL)).not.toBeInTheDocument()
    renderRunner({ schemaVersion: 2 })
    expect(
      screen.getAllByRole('status').every((node) => node.textContent === UPDATE_REQUIRED),
    ).toBe(true)
  })

  it('unknownItemTypeRendersUpdateRequired', () => {
    renderRunner({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'grid',
          type: 'matrix',
          prompt: 'Grid',
          required: true,
          sectionId: 'main',
          order: 0,
        },
      ],
    })
    expect(screen.getByRole('status')).toHaveTextContent(UPDATE_REQUIRED)
    expect(screen.queryByText(EMPTY_SHELL)).not.toBeInTheDocument()
  })

  it('migratedConsultingRendersEmptyShell', () => {
    renderRunner(EMPTY_DOCUMENT)
    expect(screen.getByText(EMPTY_SHELL)).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('parseFailureRendersUpdateRequired', () => {
    renderRunner({ not: 'a schema' })
    expect(screen.getByRole('status')).toHaveTextContent(UPDATE_REQUIRED)
    expect(screen.queryByText(EMPTY_SHELL)).not.toBeInTheDocument()
  })

  it('stubPatientIntakeRendersEmptyShellFromSchema', () => {
    renderRunner(EMPTY_DOCUMENT)
    expect(screen.getByText(EMPTY_SHELL)).toBeInTheDocument()
    expect(screen.queryByText(UPDATE_REQUIRED)).not.toBeInTheDocument()
  })

  it('shows a required error when the parent passes an empty error map', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const schema = {
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'legal_name',
          type: 'free_text',
          prompt: 'Legal name',
          required: true,
          sectionId: 'main',
          order: 0,
        },
      ],
    } as QuestionnaireSchema
    render(
      <QuestionnaireRunner
        schema={schema}
        answers={{}}
        onChange={vi.fn()}
        onSubmit={onSubmit}
        errors={{}}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    expect(screen.getByText('This question is required')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
