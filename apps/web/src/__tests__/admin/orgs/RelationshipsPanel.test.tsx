import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen } from '@testing-library/react'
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
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const orgB: OrgResponse = {
  id: 2,
  slug: 'vendorco',
  name: 'Vendor Co',
  type: 5,
  isHipaaCe: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const relOwner: OrgRelationshipResponse = {
  id: 10,
  slug: 'r1',
  sourceOrgId: 2,
  targetOrgId: 1,
  context: 0,
  isHipaaBa: false,
  metadata: null,
  deactivatedAt: null,
  createdAt: '2025-01-02T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
}

const relVendor: OrgRelationshipResponse = {
  id: 11,
  slug: 'r2',
  sourceOrgId: 2,
  targetOrgId: 1,
  context: 4,
  isHipaaBa: true,
  metadata: null,
  deactivatedAt: null,
  createdAt: '2025-01-03T00:00:00.000Z',
  updatedAt: '2025-01-03T00:00:00.000Z',
}

const server = setupServer(
  http.delete(
    `${testApiBase}/api/org-relationships/:id`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post(`${testApiBase}/api/org-relationships`, () =>
    HttpResponse.json({ ...relOwner, id: 99 }, { status: 201 }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('RelationshipsPanel', () => {
  it('groups hierarchical vs partnership rows', () => {
    renderWithProviders(
      <RelationshipsPanel
        org={orgA}
        bundle={{ relationships: [relOwner, relVendor], hasHipaaBa: true }}
        orgDirectory={[orgA, orgB]}
        isLoading={false}
      />,
      { path: '/panel', initialEntries: ['/panel'] },
    )
    expect(screen.getByRole('heading', { name: 'Hierarchical' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Partnership and other' })).toBeInTheDocument()
    expect(screen.getAllByText('Owner').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Vendor').length).toBeGreaterThan(0)
  })
})
