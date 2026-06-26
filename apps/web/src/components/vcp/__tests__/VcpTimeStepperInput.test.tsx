import { VcpTimeStepperInput } from '@/components/vcp/VcpTimeStepperInput'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

describe('VcpTimeStepperInput', () => {
  it('displays planner-style formatted time', () => {
    render(<VcpTimeStepperInput value={105} onChange={vi.fn()} aria-label="TIME NEW HELPED" />)

    expect(screen.getByText('1h 45m')).toBeInTheDocument()
  })

  it('displays em dash when value is null', () => {
    render(<VcpTimeStepperInput value={null} onChange={vi.fn()} aria-label="TIME ON EXISTING" />)

    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('increments by 15 minutes', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<VcpTimeStepperInput value={45} onChange={onChange} aria-label="TIME ON EXISTING" />)

    await user.click(screen.getByRole('button', { name: 'Increase TIME ON EXISTING' }))

    expect(onChange).toHaveBeenCalledWith(60)
  })

  it('decrements by 15 minutes', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<VcpTimeStepperInput value={60} onChange={onChange} aria-label="TIME ON EXISTING" />)

    await user.click(screen.getByRole('button', { name: 'Decrease TIME ON EXISTING' }))

    expect(onChange).toHaveBeenCalledWith(45)
  })
})
