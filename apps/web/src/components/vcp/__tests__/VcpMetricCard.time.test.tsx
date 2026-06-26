import { VcpMetricCard } from '@/components/vcp/VcpMetricCard'
import { vcpMetricCardConfig } from '@/components/vcp/vcpCalculatorConfig'
import { emptyVcpMetricTriple } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

describe('VcpMetricCard time fields', () => {
  it('renders stepper controls for calculator actual time fields', () => {
    render(
      <VcpMetricCard
        config={vcpMetricCardConfig('minutesSpentNewHelped')}
        values={{ ...emptyVcpMetricTriple(), actual: 105 }}
        variant="calculator"
        onMetricChange={vi.fn()}
      />,
    )

    expect(screen.getByText('1h 45m')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Increase TIME NEW HELPED' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decrease TIME NEW HELPED' })).toBeInTheDocument()
  })

  it('displays planner actual time values as hrs/min', () => {
    render(
      <VcpMetricCard
        config={vcpMetricCardConfig('minutesSpentExisting')}
        values={{ ...emptyVcpMetricTriple(), actual: 50 }}
        variant="planner"
        onMetricChange={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('TIME ON EXISTING')).toHaveTextContent('50m')
  })

  it('commits goal changes through the hrs/min popover', async () => {
    const user = userEvent.setup()
    const onMetricChange = vi.fn()

    render(
      <VcpMetricCard
        config={vcpMetricCardConfig('minutesSpentNewNotHelped')}
        values={{ ...emptyVcpMetricTriple(), goal: 45 }}
        variant="calculator"
        onMetricChange={onMetricChange}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'TIME NEW NOT HELPED goal' }))
    await user.click(screen.getByRole('combobox', { name: 'TIME NEW NOT HELPED goal hours' }))
    await user.click(screen.getByRole('option', { name: '1h' }))

    expect(onMetricChange).toHaveBeenCalledWith('minutesSpentNewNotHelped', 'goal', 105)
  })
})
