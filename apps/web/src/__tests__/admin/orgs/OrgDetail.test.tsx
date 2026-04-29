import AdminOrgDetailRoute from '@/routes/admin/orgs/[slug]'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const org = {
  id: 1,
  slug: 'acme',
  name: 'Acme',
  type: 2,
  isHipaaCe: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme`, () => HttpResponse.json(org)),
  http.get(`${testApiBase}/api/orgs/acme/relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json([org])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('AdminOrgDetailRoute', () => {
  it('switches tabs and shows overview fields', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AdminOrgDetailRoute />, {
      path: '/admin/orgs/:slug',
      initialEntries: ['/admin/orgs/acme'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Acme' })).toBeInTheDocument(),
    )
    expect(screen.getByText('HIPAA covered entity')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Relationships' }))
    expect(screen.getByRole('button', { name: 'Add relationship' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Auth domains' }))
    expect(screen.getByText(/Auth Domain admin screen/i)).toBeInTheDocument()
  })
})
