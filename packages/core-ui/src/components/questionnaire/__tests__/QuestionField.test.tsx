import { fireEvent, render, screen } from '@testing-library/react'
import { TEST_ALL_TYPES_QUESTIONNAIRE, type Question } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { QuestionField } from '../QuestionField.js'
import { questionControls } from '../questionControlMap.js'

function question(id: string): Question {
  const found = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find((q) => q.id === id)
  if (found == null) throw new Error(`missing fixture question ${id}`)
  return found
}

describe('questionControlMapMatchesRegisteredTypes', () => {
  it('has one control for each registered question type and no extra key', () => {
    expect(Object.keys(questionControls).sort()).toEqual([
      'boolean',
      'composite',
      'consent',
      'date',
      'free_text',
      'multi_select',
      'numeric',
      'row_grid',
      'scale',
      'scale_grid',
      'signature',
      'single_select',
    ])
  })
})

describe('QuestionField select and text', () => {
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
})

describe('QuestionField scale, date, and boolean', () => {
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
})

describe('QuestionField filled values', () => {
  it('shows a selected single-select radio', () => {
    render(
      <QuestionField question={question('preferred_contact')} value="email" onChange={vi.fn()} />,
    )
    expect(screen.getByRole('radio', { name: 'Email' })).toBeChecked()
  })

  it('uses an empty string when free text and date values are not strings', () => {
    const comments = render(
      <QuestionField question={question('comments')} value={undefined} onChange={vi.fn()} />,
    )
    expect(screen.getByRole('textbox')).toHaveValue('')
    comments.unmount()
    const phone = render(
      <QuestionField question={question('phone_number')} value={1} onChange={vi.fn()} />,
    )
    expect(screen.getByRole('textbox')).toHaveValue('')
    phone.unmount()
    render(<QuestionField question={question('start_date')} value={undefined} onChange={vi.fn()} />)
    const date = document.querySelector('input[type="date"]')
    if (!(date instanceof HTMLInputElement)) throw new Error('missing date input')
    expect(date.value).toBe('')
  })

  it('shows a numeric value and reports cleared and typed numbers', () => {
    const onChange = vi.fn()
    const numeric = question('years_experience')
    if (numeric.type !== 'numeric') throw new Error('fixture question is not numeric')
    render(
      <QuestionField
        question={{ ...numeric, step: 1, integerOnly: false }}
        value={4}
        onChange={onChange}
      />,
    )
    const input = document.querySelector('input[type="number"]')
    if (input == null) throw new Error('missing number input')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.change(input, { target: { value: '6' } })
    expect(onChange).toHaveBeenNthCalledWith(1, undefined)
    expect(onChange).toHaveBeenNthCalledWith(2, 6)
  })
})

describe('QuestionField multi-select toggles', () => {
  it('checks an option from an empty selection and unchecks a selected one', () => {
    const onChange = vi.fn()
    const { unmount } = render(
      <QuestionField question={question('interests')} value={undefined} onChange={onChange} />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hearing health' }))
    expect(onChange).toHaveBeenCalledWith(['hearing'])
    unmount()
    onChange.mockClear()
    render(
      <QuestionField question={question('interests')} value={['hearing']} onChange={onChange} />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Balance' }))
    expect(onChange).toHaveBeenCalledWith(['hearing', 'balance'])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hearing health' }))
    expect(onChange).toHaveBeenCalledWith([])
  })
})

describe('QuestionField labels', () => {
  it('falls back to scale bounds when labels are absent and shows both boolean states', () => {
    const satisfaction = question('satisfaction')
    if (satisfaction.type !== 'scale') throw new Error('fixture question is not scale')
    const { minLabel: _minLabel, maxLabel: _maxLabel, ...unlabeled } = satisfaction
    const { unmount } = render(<QuestionField question={unlabeled} value={2} onChange={vi.fn()} />)
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    unmount()
    const newsletter = question('newsletter')
    const selected = render(<QuestionField question={newsletter} value={true} onChange={vi.fn()} />)
    expect(screen.getByRole('radio', { name: 'Yes, sign me up' })).toBeChecked()
    selected.unmount()
    const declined = render(
      <QuestionField question={newsletter} value={false} onChange={vi.fn()} />,
    )
    expect(screen.getByRole('radio', { name: 'No thanks' })).toBeChecked()
    declined.unmount()
    render(
      <QuestionField
        question={{ ...newsletter, required: false }}
        value={true}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByText('Yes, sign me up')).toBeInTheDocument()
  })
})

describe('QuestionField scale seed', () => {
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
