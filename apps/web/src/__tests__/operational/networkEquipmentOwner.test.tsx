import { EquipmentForm } from '@/components/operational/EquipmentForm'
import { isExplicitOwnerChosen } from '@/components/operational/OwnerPracticePicker'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let equipmentPosts = 0

const server = setupServer(
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [{ orgId: 20, orgSlug: 'hub', name: 'Hub Clinic', ehrSystem: null, ehrPracticeId: null, isSelf: false }],
      selfOrgId: 10,
      selfOrgSlug: 'arrow-network',
      selfName: 'Arrow Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 1,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/users`, () => HttpResponse.json([])),
  http.post(`${testApiBase}/api/equipment`, () => {
    equipmentPosts += 1
    return HttpResponse.json({ slug: 'eq-1' }, { status: 201 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  equipmentPosts = 0
})
afterAll(() => server.close())

describe('isExplicitOwnerChosen', () => {
  it('is false when neither practice nor Network-wide is chosen', () => {
    expect(isExplicitOwnerChosen({ networkWide: false, ownerPracticeSlug: '' })).toBe(false)
    expect(isExplicitOwnerChosen({ networkWide: false, ownerPracticeSlug: null })).toBe(false)
  })

  it('is true for a practice slug or an explicit Network-wide choice', () => {
    expect(isExplicitOwnerChosen({ networkWide: false, ownerPracticeSlug: 'hub' })).toBe(true)
    expect(isExplicitOwnerChosen({ networkWide: true, ownerPracticeSlug: '' })).toBe(true)
  })
})

describe('Network equipment owner', () => {
  it('does not POST when owner is left unset (no silent Network-wide)', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <EquipmentForm
              open
              onOpenChange={onOpenChange}
              equipment={null}
              lockedCategory="audiology"
            />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByLabelText(/^owner$/i)).toBeInTheDocument()
    })
    await user.click(screen.getByLabelText(/^type$/i))
    await user.click(await screen.findByRole('option', { name: 'Sound booth' }))
    await user.click(screen.getByRole('button', { name: /^create$/i }))

    await waitFor(() => {
      expect(onOpenChange).not.toHaveBeenCalled()
    })
    expect(equipmentPosts).toBe(0)
  })
})
