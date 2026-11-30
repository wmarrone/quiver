import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { AssignableMasterDataResponse, OrgOperationalProfileResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const profile: OrgOperationalProfileResponse = {
  id: 7,
  slug: 'prof-kid',
  orgId: 2,
  legalNames: [],
  dbaNames: [],
  taxId: null,
  entityStructure: null,
  yearFounded: null,
  hqAddressLine1: null,
  hqAddressLine2: null,
  hqCity: null,
  hqState: null,
  hqPostalCode: null,
  hqCountry: 'US',
  acquisitionDate: null,
  notes: null,
  ownerContactSlug: 'ct-owner',
  ownerContactName: 'Olive Owner',
  ownerContactTitle: 'Owner',
  primaryContactSlug: 'ct-primary',
  primaryContactName: 'Pris Primary',
  primaryContactTitle: 'Manager',
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const childContacts: AssignableMasterDataResponse = {
  ownerOrgSlug: 'kid-a',
  ownerName: 'Kid A Practice',
  vendors: [],
  contacts: [],
  canCreateInline: false,
}

let pickerSearches: string[] = []

const server = setupServer(
  http.get(`${testApiBase}/api/org-profile`, () => HttpResponse.json(profile)),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, ({ request }) => {
    pickerSearches.push(new URL(request.url).search)
    return HttpResponse.json(childContacts)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  pickerSearches = []
})
afterAll(() => server.close())

function renderForm(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('OrgProfileForm contacts', () => {
  it('QVR-178-WEB-05 names child contacts and asks for the child contact list', async () => {
    renderForm(<OrgProfileForm ownerPracticeSlug="kid-a" />)

    expect(await screen.findByDisplayValue('Olive Owner — Owner')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Pris Primary — Manager')).toBeInTheDocument()
    const shown = screen.getAllByRole('combobox').map((el) => (el as HTMLInputElement).value)
    expect(shown).not.toContain('ct-owner')
    expect(shown).not.toContain('ct-primary')
    await waitFor(() => expect(pickerSearches).toContain('?ownerPracticeSlug=kid-a'))
    expect(pickerSearches.every((s) => s === '?ownerPracticeSlug=kid-a')).toBe(true)
  })

  it('QVR-178-WEB-05 asks for the caller own contact list with no parameter', async () => {
    renderForm(<OrgProfileForm />)

    await screen.findByDisplayValue('Olive Owner — Owner')
    await waitFor(() => expect(pickerSearches).toContain(''))
    expect(pickerSearches.every((s) => s === '')).toBe(true)
  })
})
