import AdminOrgNetworkRoute from '@/routes/admin/org-network/index'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const orgA = {
  id: 1,
  slug: 'net-a',
  name: 'Net A',
  type: 1,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const orgB = {
  id: 2,
  slug: 'net-b',
  name: 'Net B',
  type: 1,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/network`, () =>
    HttpResponse.json({
      orgs: [orgA, orgB],
      relationships: [
        {
          id: 10,
          slug: 'rel-hold',
          sourceOrgId: 1,
          targetOrgId: 2,
          context: 7,
          isHipaaBa: false,
          metadata: null,
          deactivatedAt: null,
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('AdminOrgNetworkRoute', () => {
  it('renders graph title and organization nodes', async () => {
    renderWithProviders(<AdminOrgNetworkRoute />, {
      path: '/admin/org-network',
      initialEntries: ['/admin/org-network'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Organization network' })).toBeInTheDocument(),
    )
    await waitFor(() => expect(screen.getByText('Net A')).toBeInTheDocument())
    expect(screen.getByText('Net B')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Table' })).toBeInTheDocument()
  })
})
