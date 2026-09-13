import { OrgList } from '@/components/admin/orgs/OrgList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const orgs = [
  {
    id: 1,
    slug: 'alpha',
    name: 'Alpha Clinic',
    type: 2,
    isHipaaCe: false,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    userCount: 3,
    locationCount: 5,
  },
  {
    id: 2,
    slug: 'beta',
    name: 'Beta Network',
    type: 1,
    isHipaaCe: false,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    userCount: 0,
    locationCount: 0,
  },
  {
    id: 3,
    slug: 'gamma',
    name: 'Gamma Clinic',
    type: 2,
    isHipaaCe: true,
    ehrSystem: 1,
    ehrPracticeId: '1333',
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    userCount: 1,
    locationCount: 1,
  },
  {
    id: 4,
    slug: 'delta-group',
    name: 'Delta Group',
    type: 1,
    isHipaaCe: true,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: true,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    userCount: 2,
    locationCount: 0,
  },
]

const server = setupServer(
  http.get(`${testApiBase}/api/orgs`, ({ request }) => {
    const u = new URL(request.url)
    const type = u.searchParams.get('type')
    if (type === '1') {
      return HttpResponse.json(orgs.filter((o) => o.type === 1))
    }
    return HttpResponse.json(orgs)
  }),
  http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OrgList', () => {
  it('renders rows from org list', async () => {
    const onCreate = vi.fn()
    renderWithProviders(<OrgList onCreateClick={onCreate} />)
    await waitFor(() => {
      expect(screen.getByText('Alpha Clinic')).toBeInTheDocument()
    })
    expect(screen.getByText('Beta Network')).toBeInTheDocument()
    expect(screen.queryByText('beta')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open organization Alpha Clinic' })).toHaveAttribute(
      'data-slug',
      'alpha',
    )
    expect(screen.getByRole('link', { name: 'View users for Alpha Clinic (3)' })).toHaveAttribute(
      'href',
      '/admin/orgs/alpha/users',
    )
    expect(screen.getByRole('link', { name: 'View users for Beta Network (0)' })).toHaveAttribute(
      'href',
      '/admin/orgs/beta/users',
    )
    expect(screen.getByRole('link', { name: 'View locations for Alpha Clinic (5)' })).toHaveAttribute(
      'href',
      '/admin/orgs/alpha/locations',
    )
    expect(screen.getByRole('link', { name: 'View locations for Beta Network (0)' })).toHaveAttribute(
      'href',
      '/admin/orgs/beta/locations',
    )
    expect(screen.getByText('Suno 1333')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.getByText('Practice Group')).toBeInTheDocument()
    expect(screen.getAllByText('Network').length).toBeGreaterThan(0)
  })

  it('search matches EHR practice id', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgList onCreateClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Gamma Clinic')).toBeInTheDocument())
    await user.type(screen.getByPlaceholderText('Name or slug'), '1333')
    expect(screen.getByText('Gamma Clinic')).toBeInTheDocument()
    expect(screen.queryByText('Alpha Clinic')).not.toBeInTheDocument()
  })

  it('empty state when filter yields no rows', async () => {
    server.use(
      http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json(orgs)),
      http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
    )
    const user = userEvent.setup()
    const onCreate = vi.fn()
    renderWithProviders(<OrgList onCreateClick={onCreate} />)
    await waitFor(() => expect(screen.getByText('Alpha Clinic')).toBeInTheDocument())
    const search = screen.getByPlaceholderText('Name or slug')
    await user.type(search, 'zzznomatch')
    expect(screen.getByText('No organizations match')).toBeInTheDocument()
  })

  it('refresh triggers another list request', async () => {
    const user = userEvent.setup()
    let count = 0
    server.use(
      http.get(`${testApiBase}/api/orgs`, () => {
        count += 1
        return HttpResponse.json(orgs)
      }),
      http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
    )
    renderWithProviders(<OrgList onCreateClick={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Alpha Clinic')).toBeInTheDocument())
    const initial = count
    expect(initial).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(count).toBeGreaterThan(initial))
  })
})
