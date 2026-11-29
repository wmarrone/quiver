import { NoahDeletedListPage } from '@/components/clinicalReview/NoahDeletedListPage'
import { NoahDeletedSection } from '@/components/clinicalReview/NoahDeletedSection'
import { PatientDetailView } from '@/components/clinicalReview/PatientDetailView'
import { render, screen } from '@testing-library/react'
import type {
  CdrPatientDetailResponse,
  NoahDeletedChartResponse,
  NoahDeletedListItem,
} from '@quiver/types'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let granted = false
let detail: CdrPatientDetailResponse | undefined
let detailError = false
let listItems: NoahDeletedListItem[] = []
let chartItems: NoahDeletedChartResponse['items'] = []
const listNoahDeleted = vi.fn()

vi.mock('@/hooks/useNoahDeleted', () => ({
  useNoahDeletedGranted: () => granted,
  useNoahDeletedList: () => ({
    isLoading: false,
    isError: false,
    data: { items: listItems, page: 1, pageSize: 50, total: listItems.length },
    error: null,
  }),
  useNoahDeletedChart: () => ({
    isLoading: false,
    isError: false,
    data: { items: chartItems },
  }),
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({
    data: detail,
    isError: detailError,
    isLoading: detail == null && !detailError,
  }),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({ data: undefined }),
}))

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({ cdr: { listNoahDeleted, getPatientNoahDeleted: vi.fn() } }),
}))

vi.mock('@/features/presenter', () => ({
  SessionSummary: () => <div>display-sessions-mounted</div>,
  StartDisplayButton: () => <div>start-display-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/DemographicsCard', () => ({
  DemographicsCard: () => <div>demographics-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/PoliciesCard', () => ({
  PoliciesCard: () => <div>policies-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/VisitsCard', () => ({
  VisitsCard: () => <div>visits-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/InvoicesCard', () => ({
  InvoicesCard: () => <div>invoices-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/PaymentsCard', () => ({
  PaymentsCard: () => <div>payments-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/DevicesCard', () => ({
  DevicesCard: () => <div>devices-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/MeasuresCard', () => ({
  MeasuresCard: () => <div>measures-mounted</div>,
}))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="path">{location.pathname}</div>
}

const live = {
  kind: 'patient' as const,
  noahPatientNotice: null,
  patient: {
    slug: 'pat-live',
    givenName: 'Ada',
    familyName: 'Lovelace',
    displayFullName: 'Ada Lovelace',
    dateOfBirth: null,
    ehrId: '1',
    ehrUpdatedAt: null,
    deactivatedAt: null,
    middleName: null,
    preferredName: null,
    sex: null,
    gender: null,
    email: null,
    phone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: null,
    preferredClinicEhrId: null,
    preferredProviderEhrId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  policies: [],
  preferredClinic: null,
  preferredProvider: null,
  measures: [],
  latestCapture: null,
  rawPayloadAccess: 'granted' as const,
}

describe('Deleted in Noah screens', () => {
  beforeEach(() => {
    granted = false
    detail = undefined
    detailError = false
    listItems = []
    chartItems = []
    listNoahDeleted.mockClear()
  })

  it('does not call the API when the feature is off', () => {
    render(
      <MemoryRouter>
        <NoahDeletedListPage />
      </MemoryRouter>,
    )
    expect(screen.getByText('Deleted in Noah is not available.')).toBeInTheDocument()
    expect(listNoahDeleted).not.toHaveBeenCalled()
  })

  it('shows the marker only when the notice is set, and redirects a merge before visit cards mount', () => {
    detail = { ...live, noahPatientNotice: 'deleted_in_noah' }
    const { rerender } = render(
      <MemoryRouter initialEntries={['/clinical-review/pat-live']}>
        <Routes>
          <Route
            path="/clinical-review/:patientSlug"
            element={
              <>
                <PatientDetailView patientSlug="pat-live" />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('Patient deleted in Noah')).toBeInTheDocument()
    expect(screen.getByText('visits-mounted')).toBeInTheDocument()

    detail = { ...live, noahPatientNotice: null }
    rerender(
      <MemoryRouter initialEntries={['/clinical-review/pat-live']}>
        <Routes>
          <Route
            path="/clinical-review/:patientSlug"
            element={
              <>
                <PatientDetailView patientSlug="pat-live" />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.queryByText('Patient deleted in Noah')).not.toBeInTheDocument()

    detail = { kind: 'merged', mergedIntoPatientSlug: 'survivor-slug' }
    rerender(
      <MemoryRouter initialEntries={['/clinical-review/alias-slug']}>
        <Routes>
          <Route
            path="/clinical-review/:patientSlug"
            element={
              <>
                <PatientDetailView patientSlug="alias-slug" />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.queryByText('visits-mounted')).not.toBeInTheDocument()
    expect(screen.queryByText('invoices-mounted')).not.toBeInTheDocument()
    expect(screen.getByTestId('path').textContent).toBe('/clinical-review/survivor-slug')
  })

  it('renders two deleted actions that share a patient and a clock', () => {
    granted = true
    const occurredAt = '2026-10-04T12:00:00.000Z'
    const action = {
      kind: 'deleted_action' as const,
      patientSlug: 'pat-live',
      measureSlug: '',
      removedAt: occurredAt,
      occurredAt,
      occurredAtSource: 'noah' as const,
    }
    listItems = [action, action]
    chartItems = [action, action]
    render(
      <MemoryRouter>
        <NoahDeletedListPage />
        <NoahDeletedSection patientSlug="pat-live" />
      </MemoryRouter>,
    )
    expect(screen.getAllByText(`deleted_action pat-live ${occurredAt}`)).toHaveLength(2)
    expect(screen.getAllByText(`Deleted action without a measure at ${occurredAt}`)).toHaveLength(2)
  })

  it('does not mount visit cards while the chart is loading', () => {
    detail = undefined
    render(
      <MemoryRouter>
        <PatientDetailView patientSlug="pat-live" />
      </MemoryRouter>,
    )
    expect(screen.queryByText('visits-mounted')).not.toBeInTheDocument()
    expect(screen.queryByText('invoices-mounted')).not.toBeInTheDocument()
  })
})
