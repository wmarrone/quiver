import { PatientDetailView } from '@/components/clinicalReview/PatientDetailView'
import type { CdrPatientDetailResponse } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let detail: CdrPatientDetailResponse | undefined

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({
    data: detail,
    isError: false,
    isLoading: detail == null,
  }),
}))

vi.mock('@/hooks/useNoahDeleted', () => ({
  useNoahDeletedGranted: () => false,
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({ data: undefined }),
}))

vi.mock('@/features/presenter', () => ({
  SessionSummary: () => <div />,
  StartDisplayButton: () => <div />,
}))

vi.mock('@/components/clinicalReview/PatientDetail/DemographicsCard', () => ({
  DemographicsCard: () => <div>demographics-mounted</div>,
}))
vi.mock('@/components/clinicalReview/PatientDetail/PoliciesCard', () => ({
  PoliciesCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientDetail/VisitsCard', () => ({
  VisitsCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientDetail/InvoicesCard', () => ({
  InvoicesCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientDetail/PaymentsCard', () => ({
  PaymentsCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientDetail/DevicesCard', () => ({
  DevicesCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientDetail/MeasuresCard', () => ({
  MeasuresCard: () => <div />,
}))
vi.mock('@/components/clinicalReview/PatientIntake/PatientIntakeSection', () => ({
  PatientIntakeSection: ({ patientSlug }: { patientSlug: string }) => (
    <div data-testid="patient-intake-section">intake-for-{patientSlug}</div>
  ),
}))

const baseLive: Extract<CdrPatientDetailResponse, { kind: 'patient' }> = {
  kind: 'patient',
  noahPatientNotice: null,
  patient: {
    slug: 'pat-live',
    givenName: 'Jane',
    familyName: 'Synthetic',
    displayFullName: 'Jane Synthetic',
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
  rawPayloadAccess: 'granted',
}

function renderView() {
  return render(
    <MemoryRouter initialEntries={['/clinical-review/pat-live']}>
      <Routes>
        <Route
          path="/clinical-review/:patientSlug"
          element={<PatientDetailView patientSlug="pat-live" />}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PatientDetailView patientIntakeViewEnabled gate (QVR-45-FLAG-UI)', () => {
  beforeEach(() => {
    detail = undefined
  })

  it('does not mount PatientIntakeSection when patientIntakeViewEnabled is false or absent', () => {
    detail = { ...baseLive, patientIntakeViewEnabled: false }
    const { rerender } = renderView()
    expect(screen.getByText('demographics-mounted')).toBeInTheDocument()
    expect(screen.queryByTestId('patient-intake-section')).not.toBeInTheDocument()

    detail = { ...baseLive }
    rerender(
      <MemoryRouter initialEntries={['/clinical-review/pat-live']}>
        <Routes>
          <Route
            path="/clinical-review/:patientSlug"
            element={<PatientDetailView patientSlug="pat-live" />}
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('patient-intake-section')).not.toBeInTheDocument()
  })

  it('mounts PatientIntakeSection when patientIntakeViewEnabled is true', () => {
    detail = { ...baseLive, patientIntakeViewEnabled: true }
    renderView()
    expect(screen.getByTestId('patient-intake-section')).toHaveTextContent('intake-for-pat-live')
  })
})
