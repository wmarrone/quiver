import { VisitsCard } from '@/components/clinicalReview/PatientDetail/VisitsCard'
import type { CdrPatientVisitItem } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const visit: CdrPatientVisitItem = {
  slug: 'vis1',
  scheduledAt: '2026-09-11T14:00:00.000Z',
  scheduledEndAt: '2026-09-11T14:30:00.000Z',
  startedAt: null,
  endedAt: null,
  status: 'confirmed',
  ehrStatusCode: null,
  ehrOutcomeCode: null,
  location: { slug: 'loc1', name: 'Springfield' },
  provider: { slug: 'staff1', fullName: 'Beth Gidman' },
  appointmentType: {
    slug: 'type1',
    name: 'Testing',
    color: '#3366cc',
    defaultDurationSeconds: 1800,
  },
  ehrAppointmentTypeId: '12',
  notes: null,
  latestCapture: null,
}

let workspaceEnabled = false

vi.mock('@/features/careWorkspace/useCareVisitWorkspace', () => ({
  useCareVisitWorkspaceGate: () => ({ enabled: workspaceEnabled, isLoading: false }),
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({
    data: { rawPayloadAccess: 'granted' },
    isLoading: false,
    isError: false,
  }),
  useCdrPatientVisits: () => ({
    data: { items: [visit], page: 1, pageSize: 25, total: 1 },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

describe('VisitsCard', () => {
  beforeEach(() => {
    workspaceEnabled = false
  })

  it('links View all appointments to the org list without a date bound', () => {
    render(
      <MemoryRouter initialEntries={['/clinical-review/pat1']}>
        <VisitsCard patientSlug="pat1" />
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'View all appointments' })
    expect(link).toHaveAttribute('href', '/clinical-review/appointments?patient=pat1')
    expect(screen.getByRole('table', { name: 'Appointments' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open Care Visit' })).not.toBeInTheDocument()
  })

  it('shows Open Care Visit on customer clinical-review when the rollout gate is on (AC1a, AC1c)', () => {
    workspaceEnabled = true
    render(
      <MemoryRouter initialEntries={['/clinical-review/pat1']}>
        <VisitsCard patientSlug="pat1" />
      </MemoryRouter>,
    )
    const careLink = screen.getByRole('link', { name: 'Open Care Visit' })
    expect(careLink).toHaveAttribute('href', '/clinical-review/pat1/visits/vis1')
  })

  it('never renders Open Care Visit on the operator /admin/orgs view even when enabled (AC1b)', () => {
    workspaceEnabled = true
    render(
      <MemoryRouter initialEntries={['/admin/orgs/practice-a/clinical-review/pat1']}>
        <VisitsCard patientSlug="pat1" />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('link', { name: 'Open Care Visit' })).not.toBeInTheDocument()
  })
})
