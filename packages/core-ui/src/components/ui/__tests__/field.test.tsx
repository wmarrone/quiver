import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Field, FieldError, FieldLabel, useFieldControl } from '../field'

function BoundInput() {
  const control = useFieldControl()
  return <input data-testid="control" {...control} />
}

describe('Field / useFieldControl', () => {
  it('associates label, control, and error via id / aria-describedby', () => {
    render(
      <Field data-invalid>
        <FieldLabel>Email</FieldLabel>
        <BoundInput />
        <FieldError errors={[{ message: 'Email is required' }]} />
      </Field>,
    )

    const input = screen.getByTestId('control')
    const label = screen.getByText('Email')
    const alert = screen.getByRole('alert')

    expect(label).toHaveAttribute('for', input.id)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.getAttribute('aria-describedby')).toBe(alert.id)
    expect(alert).toHaveTextContent('Email is required')
  })

  it('omits aria-describedby when there is no description or error', () => {
    render(
      <Field>
        <FieldLabel>Name</FieldLabel>
        <BoundInput />
      </Field>,
    )

    expect(screen.getByTestId('control')).not.toHaveAttribute('aria-describedby')
    expect(screen.getByTestId('control')).toHaveAttribute('aria-invalid', 'false')
  })
})
