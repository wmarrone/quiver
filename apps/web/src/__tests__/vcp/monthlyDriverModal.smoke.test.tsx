import { VcpMonthlyDriverModal } from '@/components/vcp/VcpMonthlyDriverModal'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const scenario = {
  id: 'goal',
  name: 'Goal',
  color: '#047857',
  vals: { availNew: 12 },
}

describe('VcpMonthlyDriverModal smoke', () => {
  it('shows empty copy when the plan has no start month', () => {
    render(
      <VcpMonthlyDriverModal
        open
        onOpenChange={() => undefined}
        scenario={scenario}
        startDate=""
        projectionMonths={12}
        planStatus="draft"
        leverKey="availNew"
        leverLabel="New patients"
        goalValue={12}
        onChange={() => undefined}
      />,
    )
    expect(
      screen.getByText(/needs a start month before months can be authored/i),
    ).toBeInTheDocument()
  })

  it('renders named months and applies a linear ramp on forward months', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <VcpMonthlyDriverModal
        open
        onOpenChange={() => undefined}
        scenario={scenario}
        startDate="2027-03-01"
        projectionMonths={12}
        planStatus="draft"
        leverKey="availNew"
        leverLabel="New patients"
        goalValue={12}
        onChange={onChange}
      />,
    )
    expect(screen.getByText('Mar 2027')).toBeInTheDocument()
    expect(screen.getByText('Feb 2028')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Ramp from'))
    await user.type(screen.getByLabelText('Ramp from'), '10')
    await user.clear(screen.getByLabelText('to'))
    await user.type(screen.getByLabelText('to'), '20')
    await user.click(screen.getByRole('button', { name: /Apply linear ramp/i }))
    expect(onChange).toHaveBeenCalled()
    const last = onChange.mock.calls.at(-1)?.[0] as { monthly?: Record<string, unknown> }
    expect(last.monthly?.['2027-03']).toBeDefined()
  })

  it('discloses Unattributed hours stay uncommitted', () => {
    render(
      <VcpMonthlyDriverModal
        open
        onOpenChange={() => undefined}
        scenario={scenario}
        startDate="2027-03-01"
        projectionMonths={12}
        planStatus="draft"
        leverKey="availableHours"
        leverLabel="Hours available"
        goalValue={160}
        hoursNull
        onChange={() => undefined}
      />,
    )
    expect(screen.getByText(/Unattributed hours have no history/i)).toBeInTheDocument()
  })

  it('opens the committed-targets tab', async () => {
    const user = userEvent.setup()
    render(
      <VcpMonthlyDriverModal
        open
        onOpenChange={() => undefined}
        scenario={scenario}
        startDate="2027-03-01"
        projectionMonths={12}
        planStatus="draft"
        leverKey="availNew"
        leverLabel="New patients"
        goalValue={12}
        onChange={() => undefined}
      />,
    )
    await user.click(screen.getByRole('radio', { name: 'Committed targets' }))
    expect(screen.getByText('Revenue private, billed ($)')).toBeInTheDocument()
    expect(screen.getByText('New buyers private, booked')).toBeInTheDocument()
  })
})
