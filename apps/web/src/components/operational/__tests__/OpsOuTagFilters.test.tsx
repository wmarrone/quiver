import { OPS_LENS_ALL, OpsOuTagFilters } from '@/components/operational/OpsOuTagFilters'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const server = setupServer(
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderFilters() {
  return renderWithProviders(
    <OpsOuTagFilters
      operatingUnitFilter={OPS_LENS_ALL}
      onOperatingUnitChange={() => {}}
      tagFilter={OPS_LENS_ALL}
      onTagChange={() => {}}
    />,
    { initialEntries: ['/contracts'], path: '/contracts' },
  )
}

describe('OpsOuTagFilters', () => {
  it('hides both selects after an empty successful load', async () => {
    renderFilters()
    await waitFor(() => {
      expect(screen.queryByText('Operating unit')).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Location tag')).not.toBeInTheDocument()
  })

  it('shows Location tag, with a tooltip, when tags exist', async () => {
    server.use(
      http.get(`${testApiBase}/api/operating-units`, () =>
        HttpResponse.json([{ slug: 'midwest', name: 'Midwest', ownerOrgSlug: 'hub' }]),
      ),
      http.get(`${testApiBase}/api/location-tags`, () =>
        HttpResponse.json([{ slug: 'ohio', name: 'Ohio', ownerOrgSlug: 'hub' }]),
      ),
    )
    renderFilters()
    expect(await screen.findByText('Operating unit')).toBeInTheDocument()
    expect(screen.getByText('Location tag')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'About location tags' })).toBeInTheDocument()
    expect(screen.queryByText('Tag')).not.toBeInTheDocument()
  })
})
