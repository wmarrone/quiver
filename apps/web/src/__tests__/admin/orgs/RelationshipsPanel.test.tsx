import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { OrgRelationshipResponse, OrgResponse } from '@quiver/types'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const orgA: OrgResponse = {
  id: 1,
  slug: 'acme',
  name: 'Acme',
  type: 2,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const orgB: OrgResponse = {
  id: 2,
  slug: 'holdco',
  name: 'Holdco',
  type: 1,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const orgInv: OrgResponse = {
  id: 3,
  slug: 'fund',
  name: 'Fund',
  type: 7,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const relPortfolio: OrgRelationshipResponse = {
  id: 10,
  slug: 'r1',
  sourceOrgId: 2,
  sourceOrgSlug: 'net',
  targetOrgId: 1,
  targetOrgSlug: 'prac',
  context: 0,
  isHipaaBa: false,
  metadata: null,
  deactivatedAt: null,
  createdAt: '2025-01-02T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
}

const relStakeholder: OrgRelationshipResponse = {
  id: 11,
  slug: 'r2',
  sourceOrgId: 3,
  sourceOrgSlug: 'inv',
  targetOrgId: 1,
  targetOrgSlug: 'prac',
  context: 6,
  isHipaaBa: false,
  metadata: null,
  deactivatedAt: null,
  createdAt: '2025-01-03T00:00:00.000Z',
  updatedAt: '2025-01-03T00:00:00.000Z',
}

const server = setupServer(
  http.delete(
    `${testApiBase}/api/org-relationships/*`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post(`${testApiBase}/api/org-relationships`, () =>
    HttpResponse.json({ ...relPortfolio, id: 99 }, { status: 201 }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('RelationshipsPanel', () => {
  it('lists relationship contexts in one table and shows practice-specific link actions', () => {
    renderWithProviders(
      <RelationshipsPanel
        org={orgA}
        bundle={{ relationships: [relPortfolio, relStakeholder], hasHipaaBa: true }}
        orgDirectory={[orgA, orgB, orgInv]}
        isLoading={false}
      />,
      { path: '/panel', initialEntries: ['/panel'] },
    )
    expect(screen.getByRole('heading', { name: 'Relationships' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Organization' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Relationship type' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: "This org's role" })).toBeInTheDocument()
    expect(screen.getAllByText('Portfolio').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Stakeholder').length).toBeGreaterThan(0)
    expect(screen.getByText('Practice in portfolio')).toBeInTheDocument()
    expect(screen.getByText('Portfolio company')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set parent network' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Link support service provider' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Link investor for portfolio visibility' }),
    ).toBeInTheDocument()
  })

  it('portfolio remove dialog explains soft end of portfolio link', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <RelationshipsPanel
        org={orgA}
        bundle={{ relationships: [relPortfolio, relStakeholder], hasHipaaBa: true }}
        orgDirectory={[orgA, orgB, orgInv]}
        isLoading={false}
      />,
      { path: '/panel', initialEntries: ['/panel'] },
    )
    const removeButtons = screen.getAllByRole('button', { name: 'Remove' })
    await user.click(removeButtons[0]!)
    expect(await screen.findByText(/ends the active portfolio link/i)).toBeInTheDocument()
  })

  it('non-portfolio remove dialog says the relationship can be added again', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <RelationshipsPanel
        org={orgA}
        bundle={{ relationships: [relPortfolio, relStakeholder], hasHipaaBa: true }}
        orgDirectory={[orgA, orgB, orgInv]}
        isLoading={false}
      />,
      { path: '/panel', initialEntries: ['/panel'] },
    )
    const removeButtons = screen.getAllByRole('button', { name: 'Remove' })
    await user.click(removeButtons[1]!)
    expect(
      await screen.findByText(
        'This ends the relationship and its access path. The record is kept for history, and you can add the relationship again later.',
      ),
    ).toBeInTheDocument()
  })
})
