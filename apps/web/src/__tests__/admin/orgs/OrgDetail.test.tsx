import AdminOrgDetailRoute from '@/routes/admin/orgs/[slug]'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const org = {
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

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme`, () => HttpResponse.json(org)),
  http.get(`${testApiBase}/api/orgs/acme/relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/orgs/acme/network`, () =>
    HttpResponse.json({ orgs: [org], relationships: [] }),
  ),
  http.get(`${testApiBase}/api/orgs/acme/auth-domains`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json([org])),
  http.get(`${testApiBase}/api/users`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/rpt/patient-cohorts/rebuild-range`, () =>
    HttpResponse.json({ from: '2024-01', to: '2025-01', earliestDataMonth: null }),
  ),
  http.get(`${testApiBase}/api/rpt/patient-cohorts`, () =>
    HttpResponse.json({ from: '2024-01', to: '2025-01', months: [] }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('AdminOrgDetailRoute', () => {
  it('scrolls vertically with cards and shows overview and section content', async () => {
    renderWithProviders(<AdminOrgDetailRoute />, {
      path: '/admin/orgs/:slug',
      initialEntries: ['/admin/orgs/acme'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Acme' })).toBeInTheDocument(),
    )
    expect(screen.getByText('HIPAA covered entity')).toBeInTheDocument()
    expect(document.querySelector('#org-relationships')).not.toBeNull()
    expect(screen.getByText('How this org connects')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /open full view/i })).toBeInTheDocument()
    expect(screen.getByText('Relationships')).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Set portfolio network (ownership)' }),
      ).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Add auth domain' })).toBeInTheDocument()
    expect(screen.getByText(/dedicated auth domain page/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open users page/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/users',
    )
    expect(screen.getByRole('link', { name: /open locations/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/locations',
    )
    expect(screen.getByRole('link', { name: /open clinical data review/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/clinical-review',
    )
    expect(document.querySelector('#org-locations')).toBeNull()
    expect(document.querySelector('#org-clinical-review')).toBeNull()
  })
})
