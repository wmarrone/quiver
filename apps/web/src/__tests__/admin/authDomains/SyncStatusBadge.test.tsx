import { SyncStatusBadge } from '@/components/admin/authDomains/SyncStatusBadge'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

const STATES = [
  'unverified',
  'verifying',
  'verified',
  'provisioning',
  'active',
  'deprovisioning',
  'inactive',
  'error',
] as const

describe('SyncStatusBadge', () => {
  for (const state of STATES) {
    it(`renders ${state} with the expected status data attribute`, () => {
      render(<SyncStatusBadge status={state} />)
      const badge = screen.getByLabelText(/Sync status:/)
      expect(badge).toHaveAttribute('data-status', state)
    })
  }

  it('falls back to unverified for unknown statuses', () => {
    render(<SyncStatusBadge status="something-weird" />)
    const badge = screen.getByLabelText(/Sync status:/)
    expect(badge).toHaveAttribute('data-status', 'unverified')
  })

  it('renders a spinner for in-flight states', () => {
    const { container, rerender } = render(<SyncStatusBadge status="verifying" />)
    expect(container.querySelector('svg.animate-spin')).not.toBeNull()
    rerender(<SyncStatusBadge status="provisioning" />)
    expect(container.querySelector('svg.animate-spin')).not.toBeNull()
    rerender(<SyncStatusBadge status="deprovisioning" />)
    expect(container.querySelector('svg.animate-spin')).not.toBeNull()
  })

  it('does not render a spinner for terminal states', () => {
    const { container } = render(<SyncStatusBadge status="active" />)
    expect(container.querySelector('svg.animate-spin')).toBeNull()
  })
})
