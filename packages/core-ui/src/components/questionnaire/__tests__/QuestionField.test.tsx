import { render, screen } from '@testing-library/react'
import { QUESTION_TYPES, TEST_ALL_TYPES_QUESTIONNAIRE, type Question } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { QuestionField } from '../QuestionField.js'
import { questionControls } from '../questionControls.js'

function question(id: string): Question {
  const found = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find((q) => q.id === id)
  if (found == null) throw new Error(`missing fixture question ${id}`)
  return found
}

describe('questionControlMapMatchesRegisteredTypes', () => {
  it('has one control for each registered question type and no extra key', () => {
    expect(Object.keys(questionControls).sort()).toEqual([...QUESTION_TYPES].sort())
  })
})

describe('QuestionField', () => {
  it('renders a radio for single select', () => {
    render(
      <QuestionField
        question={question('preferred_contact')}
        value={undefined}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByText('Email')).toBeInTheDocument()
  })

  it('renders a checkbox group for multi select', () => {
    render(<QuestionField question={question('interests')} value={[]} onChange={vi.fn()} />)
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('renders a textarea when multiline is set and an input when it is not', () => {
    const { unmount } = render(
      <QuestionField question={question('comments')} value="" onChange={vi.fn()} />,
    )
    expect(screen.getByRole('textbox').tagName).toBe('TEXTAREA')
    unmount()
    render(<QuestionField question={question('phone_number')} value="" onChange={vi.fn()} />)
    expect(screen.getByRole('textbox').tagName).toBe('INPUT')
  })

  it('renders a number input for numeric', () => {
    render(
      <QuestionField
        question={question('years_experience')}
        value={undefined}
        onChange={vi.fn()}
      />,
    )
    expect(document.querySelector('input[type="number"]')).not.toBeNull()
  })

  it('renders a slider for scale', () => {
    render(<QuestionField question={question('satisfaction')} value={3} onChange={vi.fn()} />)
    expect(screen.getByRole('slider')).toBeInTheDocument()
  })

  it('renders a date input for date', () => {
    render(<QuestionField question={question('start_date')} value="" onChange={vi.fn()} />)
    expect(document.querySelector('input[type="date"]')).not.toBeNull()
  })

  it('renders two radios when boolean is required and one checkbox when it is not', () => {
    const newsletter = question('newsletter')
    const { unmount } = render(
      <QuestionField question={newsletter} value={undefined} onChange={vi.fn()} />,
    )
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(screen.getByText('Yes, sign me up')).toBeInTheDocument()
    expect(screen.getByText('No thanks')).toBeInTheDocument()
    unmount()
    render(
      <QuestionField
        question={{ ...newsletter, required: false }}
        value={false}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('calls onChange with the scale minimum when the value is unset', () => {
    const satisfaction = question('satisfaction')
    const onChange = vi.fn()
    render(<QuestionField question={satisfaction} value={undefined} onChange={onChange} />)
    expect(onChange).toHaveBeenCalledWith(
      satisfaction.type === 'scale' ? satisfaction.min : undefined,
    )
  })

  it('does not seed a read-only scale', () => {
    const onChange = vi.fn()
    render(
      <QuestionField
        question={question('satisfaction')}
        value={undefined}
        onChange={onChange}
        readOnly
      />,
    )
    expect(onChange).not.toHaveBeenCalled()
  })
})
