import { ClinicalPracticeGate } from '@/components/clinical/ClinicalPracticeGate'
import { ClinicalPracticeProvider } from '@/hooks/clinicalPracticeContext'
import { useClinicalPracticeKey } from '@/hooks/useClinicalPhiQueryEnabled'
import { useCdrPatients } from '@/hooks/useCdrPatients'
import {
  clearClinicalPracticeStorageForUser,
  clinicalPracticeStorageKey,
  writeClinicalPracticeSlug,
} from '@/lib/clinicalPracticeStorage'
import { resetAllQueries } from '@/lib/resetAppState'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/resetAppState', () => ({
  resetAllQueries: vi.fn(async () => undefined),
}))

const networkPrincipal = {
  id: 1,
  slug: 'net-user',
  email: 'net@example.com',
  firstName: 'Net',
  lastName: 'User',
  orgId: 10,
  orgSlug: 'arrow-network',
  orgType: 1,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 1,
  homeOrgId: 10,
  homeOrgType: 1,
  homeIsAdmin: true,
}

let patientListCalls = 0
let lastPatientOrgContext: string | null = null

const twoPractices = {
  practices: [
    {
      orgId: 20,
      orgSlug: 'hub',
      name: 'Hub Clinic',
      ehrSystem: 1,
      ehrPracticeId: '42',
      isSelf: false,
    },
    {
      orgId: 21,
      orgSlug: 'spoke',
      name: 'Spoke Clinic',
      ehrSystem: null,
      ehrPracticeId: null,
      isSelf: false,
    },
  ],
  selfOrgId: 10,
  selfOrgSlug: 'arrow-network',
  selfName: 'Arrow Network',
  canOwnNetworkScope: true,
  operationalScopeOrgCount: 2,
}

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({ principal: networkPrincipal, impersonation: null }),
  ),
  http.get(`${testApiBase}/api/ops-scope/practices`, () => HttpResponse.json(twoPractices)),
  http.get(`${testApiBase}/api/cdr/patients`, ({ request }) => {
    patientListCalls += 1
    lastPatientOrgContext = request.headers.get('X-Org-Context')
    return HttpResponse.json({ items: [], page: 1, pageSize: 25, total: 0 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  patientListCalls = 0
  lastPatientOrgContext = null
  sessionStorage.clear()
  vi.mocked(resetAllQueries).mockClear()
})
afterAll(() => server.close())

function LocationProbe() {
  const loc = useLocation()
  return <span data-testid="location-search">{loc.search}</span>
}

function PatientsProbe() {
  const q = useCdrPatients({ limit: 50 })
  const practiceKey = useClinicalPracticeKey()
  return (
    <div>
      <span data-testid="fetch-status">{q.fetchStatus}</span>
      <span data-testid="is-fetched">{String(q.isFetched)}</span>
      <span data-testid="practice-key">{practiceKey ?? ''}</span>
    </div>
  )
}

function renderClinical(path: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <ClinicalPracticeProvider>
            <LocationProbe />
            <Routes>
              <Route
                path="/clinical-review"
                element={
                  <ClinicalPracticeGate>
                    <Link to="/bullseye">To Bullseye</Link>
                    <PatientsProbe />
                  </ClinicalPracticeGate>
                }
              />
              <Route
                path="/bullseye"
                element={
                  <ClinicalPracticeGate>
                    <PatientsProbe />
                  </ClinicalPracticeGate>
                }
              />
            </Routes>
          </ClinicalPracticeProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('Clinical practice gate (portfolio Network)', () => {
  it('does not fetch CDR patients until a reachable practice is selected', async () => {
    renderClinical('/clinical-review')

    await waitFor(() => {
      expect(screen.getByText(/select a practice to review clinical data/i)).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.queryByTestId('fetch-status')).not.toBeInTheDocument()
  })

  it('shows Practice unavailable without fallback when ?practice= is not in the reachable set (AC 6)', async () => {
    renderClinical('/clinical-review?practice=gone-practice')

    await waitFor(() => {
      expect(screen.getByText('Practice unavailable')).toBeInTheDocument()
      expect(
        screen.getByText("That practice isn't available to you. Ask your manager."),
      ).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=gone-practice')
    expect(screen.queryByLabelText(/^practice$/i)).not.toBeInTheDocument()
  })

  it('does not fall back to stored practice when ?practice= is unreachable (AC 6)', async () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    renderClinical('/clinical-review?practice=gone-practice')

    await waitFor(() => {
      expect(screen.getByText('Practice unavailable')).toBeInTheDocument()
      expect(
        screen.getByText("That practice isn't available to you. Ask your manager."),
      ).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=gone-practice')
    expect(screen.queryByLabelText(/^practice$/i)).not.toBeInTheDocument()
  })

  it('does not fall back to the sole reachable practice when ?practice= is unreachable (AC 6)', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 20,
              orgSlug: 'hub',
              name: 'Hub Clinic',
              ehrSystem: 1,
              ehrPracticeId: '42',
              isSelf: false,
            },
          ],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 1,
        }),
      ),
    )
    renderClinical('/clinical-review?practice=gone-practice')

    await waitFor(() => {
      expect(screen.getByText('Practice unavailable')).toBeInTheDocument()
      expect(
        screen.getByText("That practice isn't available to you. Ask your manager."),
      ).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=gone-practice')
    expect(screen.queryByLabelText(/^practice$/i)).not.toBeInTheDocument()
  })

  it('shows Practice unavailable when ?practice= is requested and portfolio has zero reachable practices (AC 6)', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 0,
        }),
      ),
    )
    renderClinical('/clinical-review?practice=gone-practice')

    await waitFor(() => {
      expect(screen.getByText('Practice unavailable')).toBeInTheDocument()
      expect(
        screen.getByText("That practice isn't available to you. Ask your manager."),
      ).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=gone-practice')
    expect(screen.queryByLabelText(/^practice$/i)).not.toBeInTheDocument()
  })

  it('drops a sessionStorage slug that is not reachable', async () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'stale-practice')
    renderClinical('/clinical-review')

    await waitFor(() => {
      expect(screen.getByText(/select a practice to review clinical data/i)).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
  })

  it('enables PHI queries once a practice is selected; change calls resetAllQueries', async () => {
    const user = userEvent.setup()
    renderClinical('/clinical-review')

    await waitFor(() => {
      expect(screen.getByLabelText(/^practice$/i)).toBeInTheDocument()
    })
    // Wait until the select is interactive (ops-scope finished loading).
    await waitFor(() => {
      expect(screen.getByRole('combobox')).not.toBeDisabled()
    })

    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Hub Clinic (Suno 42)' }))

    await waitFor(() => {
      expect(screen.getByTestId('fetch-status')).toBeInTheDocument()
    })
    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('hub')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('hub')
    expect(vi.mocked(resetAllQueries)).toHaveBeenCalled()

    const callsAfterFirst = patientListCalls
    vi.mocked(resetAllQueries).mockClear()

    await waitFor(() => {
      expect(screen.getByRole('combobox')).not.toBeDisabled()
    })
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Spoke Clinic' }))

    await waitFor(() => {
      expect(vi.mocked(resetAllQueries)).toHaveBeenCalled()
    })
    await waitFor(() => {
      expect(screen.getByTestId('fetch-status')).toBeInTheDocument()
      expect(patientListCalls).toBeGreaterThan(callsAfterFirst)
    })
    expect(lastPatientOrgContext).toBe('spoke')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('spoke')
  })

  it('with one reachable practice lock-shows the name and sends X-Org-Context', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 20,
              orgSlug: 'hub',
              name: 'Hub Clinic',
              ehrSystem: 1,
              ehrPracticeId: '42',
              isSelf: false,
            },
          ],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 1,
        }),
      ),
    )
    renderClinical('/clinical-review')

    await waitFor(() => {
      expect(screen.getByDisplayValue('Hub Clinic (Suno 42)')).toBeInTheDocument()
    })
    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('hub')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('hub')
  })

  it('keeps the same practice and header when navigating Clinical → Bullseye', async () => {
    const user = userEvent.setup()
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    renderClinical('/clinical-review')

    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('hub')

    await user.click(screen.getByRole('link', { name: /to bullseye/i }))

    await waitFor(() => {
      expect(screen.getByLabelText(/^practice$/i)).toHaveTextContent('Hub Clinic')
    })
    expect(lastPatientOrgContext).toBe('hub')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('hub')
  })

  it('keeps the same practice when navigating Clinical → Bullseye via storage', async () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    renderClinical('/bullseye')

    await waitFor(() => {
      expect(screen.getByTestId('fetch-status')).toBeInTheDocument()
    })
    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('hub')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('hub')
    // Practice control shows the stored practice as the selected option label.
    expect(screen.getByLabelText(/^practice$/i)).toHaveTextContent('Hub Clinic')
  })

  it('clearClinicalPracticeStorageForUser removes user+hat keys (logout / hat-switch)', () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    writeClinicalPracticeSlug('net-user', 'other-hat', 'spoke')
    writeClinicalPracticeSlug('other-user', 'arrow-network', 'hub')

    clearClinicalPracticeStorageForUser('net-user')

    expect(
      sessionStorage.getItem(clinicalPracticeStorageKey('net-user', 'arrow-network')),
    ).toBeNull()
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('net-user', 'other-hat'))).toBeNull()
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('other-user', 'arrow-network'))).toBe(
      'hub',
    )
  })

  it('preserves reachable ?practice= while ops-scope loads asynchronously and beats stored practice (AC 6)', async () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    let opsScopeRequested = false
    let resolveOpsScope!: () => void
    const opsScopeGate = new Promise<void>((resolve) => {
      resolveOpsScope = resolve
    })
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, async () => {
        opsScopeRequested = true
        await opsScopeGate
        return HttpResponse.json(twoPractices)
      }),
    )

    renderClinical('/clinical-review?practice=spoke')

    // Wait until homeSession has settled (ops-scope query is only enabled once principal != null,
    // so needsPracticeGate is now true) and flush React effects inside act while ops-scope is held.
    await waitFor(() => {
      expect(opsScopeRequested).toBe(true)
    })
    await act(async () => {
      await Promise.resolve()
    })

    // URL must not have been stripped while ops-scope is in flight.
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=spoke')
    expect(patientListCalls).toBe(0)

    resolveOpsScope()

    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('spoke')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('spoke')
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=spoke')
  })

  it('shows an error + Retry state without PHI fetches when ops-scope fails, preserving ?practice=', async () => {
    const user = userEvent.setup()
    let attempts = 0
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () => {
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json({ message: 'Backend down' }, { status: 500 })
        }
        return HttpResponse.json(twoPractices)
      }),
    )

    renderClinical('/clinical-review?practice=spoke')

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(patientListCalls).toBe(0)
    expect(screen.getByTestId('location-search')).toHaveTextContent('?practice=spoke')
    expect(screen.queryByText(/isn't available to you/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /retry/i }))

    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBe('spoke')
    expect(screen.getByTestId('practice-key')).toHaveTextContent('spoke')
  })

  it('practice-level user ignores ?practice= and sends no X-Org-Context', async () => {
    const audCode = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({
          principal: {
            ...networkPrincipal,
            orgId: 20,
            orgSlug: 'hub',
            orgType: audCode,
            homeOrgId: 20,
            homeOrgType: audCode,
          },
          impersonation: null,
        }),
      ),
    )

    renderClinical('/clinical-review?practice=other-practice')

    await waitFor(() => expect(patientListCalls).toBeGreaterThan(0))
    expect(lastPatientOrgContext).toBeNull()
    expect(screen.queryByLabelText(/^practice$/i)).not.toBeInTheDocument()
  })
})
