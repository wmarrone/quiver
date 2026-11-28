import { AppFeatureAccessAccordion } from '@/routes/admin/feature-access/AppFeatureAccessAccordion'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

describe('AppFeatureAccessAccordion (network-assigned visibility)', () => {
  it('shows per-person assignment ceiling copy and holder count link on regular Network orgs', () => {
    render(
      <MemoryRouter>
        <AppFeatureAccessAccordion
          roles={['org_admin', 'org_user']}
          roleLabel={(r) => (r === 'org_admin' ? 'Admin' : 'User')}
          getFeatureAccess={() => 'enabled'}
          onFeatureAccessChange={vi.fn()}
          holdersOrgSlug="net-abc"
          holderCounts={{
            'operational.facilities.manage': 3,
            'operational.equipment.manage': 0,
          }}
          isRegularNetwork
        />
      </MemoryRouter>,
    )

    expect(
      screen.getAllByText('Eligible roles (per-person assignment)').length,
    ).toBeGreaterThanOrEqual(2)
    const link = screen.getByRole('link', { name: '3' })
    expect(link).toHaveAttribute(
      'href',
      '/admin/orgs/net-abc/users?featureKey=operational.facilities.manage',
    )
  })

  it('does not show per-person Network copy on non-Network orgs', () => {
    render(
      <MemoryRouter>
        <AppFeatureAccessAccordion
          roles={['org_admin', 'org_user']}
          roleLabel={(r) => (r === 'org_admin' ? 'Admin' : 'User')}
          getFeatureAccess={() => 'enabled'}
          onFeatureAccessChange={vi.fn()}
          isRegularNetwork={false}
        />
      </MemoryRouter>,
    )

    expect(screen.queryByText('Eligible roles (per-person assignment)')).not.toBeInTheDocument()
  })
})
