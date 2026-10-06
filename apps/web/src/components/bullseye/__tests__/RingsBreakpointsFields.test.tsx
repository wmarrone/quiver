import { BullseyeConfigControls } from '@/components/bullseye/BullseyeConfigControls'
import { chartToConfig } from '@/components/bullseye/bullseyeConfigState'
import { RingsBreakpointsFields } from '@/components/bullseye/RingsBreakpointsFields'
import { BULLSEYE_FALLBACK_CHART, BULLSEYE_RING_MAX, BULLSEYE_RING_MIN } from '@quiver/types'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

describe('operator chart controls', () => {
  it('renders a non-fallback chart', () => {
    render(
      <BullseyeConfigControls
        title="Operator configuration"
        config={chartToConfig({ rings: 4, breakpoints: [3, 6, 10, 17] })}
        seed={BULLSEYE_FALLBACK_CHART}
        frequencies={[250]}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByText('Operator configuration')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Breakpoint 4' })).toHaveValue(17)
  })
})

describe('RingsBreakpointsFields', () => {
  it('pads a session list with the last gap', () => {
    const onChange = vi.fn()
    render(
      <RingsBreakpointsFields
        mode="session"
        rings={4}
        breakpoints={[3, 6, 10, 17]}
        seed={BULLSEYE_FALLBACK_CHART}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rings' }), { target: { value: '5' } })
    expect(onChange).toHaveBeenCalledWith({ rings: 5, breakpoints: [3, 6, 10, 17, 24] })
  })

  it('keeps the previous session value and shows its own range message', () => {
    const onChange = vi.fn()
    render(
      <RingsBreakpointsFields
        mode="session"
        rings={2}
        breakpoints={[-200, -100]}
        seed={BULLSEYE_FALLBACK_CHART}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Breakpoint 1' }), {
      target: { value: '-200.5' },
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('breakpoint out of range')
    expect(screen.queryByText('Invalid request')).not.toBeInTheDocument()
  })

  it('clamps a typed ring count into the shared range', () => {
    const onChange = vi.fn()
    render(
      <RingsBreakpointsFields
        mode="session"
        rings={3}
        breakpoints={[5, 10, 15]}
        seed={BULLSEYE_FALLBACK_CHART}
        onChange={onChange}
      />,
    )
    const rings = screen.getByRole('spinbutton', { name: 'Rings' })
    for (const typed of ['0', '11', '100000']) {
      fireEvent.change(rings, { target: { value: typed } })
    }
    expect(onChange.mock.calls.length).toBeGreaterThan(0)
    for (const [next] of onChange.mock.calls) {
      expect(next.rings).toBeGreaterThanOrEqual(BULLSEYE_RING_MIN)
      expect(next.rings).toBeLessThanOrEqual(BULLSEYE_RING_MAX)
      expect(next.breakpoints).toHaveLength(next.rings)
    }
  })

  it('ignores an empty rings value', () => {
    const onChange = vi.fn()
    render(
      <RingsBreakpointsFields
        mode="settings"
        rings={3}
        breakpoints={[5, 10, 15]}
        seed={BULLSEYE_FALLBACK_CHART}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rings' }), { target: { value: '' } })
    expect(onChange).not.toHaveBeenCalled()
  })
})
