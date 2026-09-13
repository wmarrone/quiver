import { VisitsCard } from '@/components/clinicalReview/PatientDetail/VisitsCard'
import type { CdrPatientVisitItem } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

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
  it('links View all appointments to the org list without a date bound', () => {
    render(
      <MemoryRouter>
        <VisitsCard patientSlug="pat1" />
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'View all appointments' })
    expect(link).toHaveAttribute('href', '/clinical-review/appointments?patient=pat1')
    expect(screen.getByRole('table', { name: 'Appointments' })).toBeInTheDocument()
  })
})
