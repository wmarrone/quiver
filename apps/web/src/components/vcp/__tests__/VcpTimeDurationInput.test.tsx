import { VcpTimeDurationInput } from '@/components/vcp/VcpTimeDurationInput'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

describe('VcpTimeDurationInput', () => {
  it('renders hours and minutes from total minutes', () => {
    render(<VcpTimeDurationInput value={105} onChange={vi.fn()} aria-label="TIME NEW HELPED" />)

    expect(screen.getByRole('combobox', { name: 'TIME NEW HELPED hours' })).toHaveTextContent('1h')
    expect(screen.getByRole('combobox', { name: 'TIME NEW HELPED minutes' })).toHaveTextContent(
      '45m',
    )
  })

  it('emits combined minutes when hours change', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<VcpTimeDurationInput value={45} onChange={onChange} aria-label="TIME ON EXISTING" />)

    await user.click(screen.getByRole('combobox', { name: 'TIME ON EXISTING hours' }))
    await user.click(screen.getByRole('option', { name: '1h' }))

    expect(onChange).toHaveBeenCalledWith(105)
  })

  it('emits combined minutes when minutes change', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<VcpTimeDurationInput value={60} onChange={onChange} aria-label="TIME ON EXISTING" />)

    await user.click(screen.getByRole('combobox', { name: 'TIME ON EXISTING minutes' }))
    await user.click(screen.getByRole('option', { name: '30m' }))

    expect(onChange).toHaveBeenCalledWith(90)
  })
})
