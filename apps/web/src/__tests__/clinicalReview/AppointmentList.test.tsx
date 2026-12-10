import { AppointmentList } from '@/components/clinicalReview/AppointmentList'
import { ClinicalReviewOutlet } from '@/routes/clinical-review/ClinicalReviewOutlet'
import type { CdrVisitsListQuery } from '@quiver/api-client'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let lastQuery: CdrVisitsListQuery | undefined
let listState: {
  isError: boolean
  isLoading: boolean
  items: unknown[]
  total: number
}

vi.mock('@/hooks/useCdrVisits', () => ({
  useCdrVisits: (query: CdrVisitsListQuery) => {
    lastQuery = query
    return {
      data: { items: listState.items, page: 1, pageSize: 25, total: listState.total },
      isLoading: listState.isLoading,
      isFetching: false,
      isError: listState.isError,
      refetch: vi.fn(),
    }
  },
}))

vi.mock('@/components/clinical/ClinicalPracticeGate', () => ({
  ClinicalPracticeGate: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('@/hooks/clinicalPracticeContext', () => ({
  useClinicalPracticeOptional: () => null,
}))

vi.mock('@/hooks/useNoahDeleted', () => ({
  useNoahDeletedGranted: () => false,
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({ data: { patientIntakeViewEnabled: false } }),
}))

describe('AppointmentList', () => {
  beforeEach(() => {
    lastQuery = undefined
    listState = { isError: false, isLoading: false, items: [], total: 0 }
  })

  it('sends scheduledFrom when the tab has no patient filter', () => {
    render(
      <MemoryRouter initialEntries={['/clinical-review/appointments']}>
        <AppointmentList />
      </MemoryRouter>,
    )
    expect(lastQuery?.scheduledFrom).toEqual(expect.any(String))
    expect(Number.isNaN(Date.parse(lastQuery?.scheduledFrom ?? ''))).toBe(false)
    expect(lastQuery?.patientSlug).toBeUndefined()
    expect(screen.getByRole('heading', { name: 'Appointments' })).toBeInTheDocument()
    expect(screen.getByText('No appointments yet')).toBeInTheDocument()
  })

  it('does not send scheduledFrom when opened from a patient filter', () => {
    render(
      <MemoryRouter initialEntries={['/clinical-review/appointments?patient=pat1']}>
        <AppointmentList />
      </MemoryRouter>,
    )
    expect(lastQuery?.patientSlug).toBe('pat1')
    expect(lastQuery?.scheduledFrom).toBeUndefined()
    expect(lastQuery?.scheduledTo).toBeUndefined()
  })

  it('shows an error state when the list query fails', () => {
    listState = { isError: true, isLoading: false, items: [], total: 0 }
    render(
      <MemoryRouter initialEntries={['/clinical-review/appointments']}>
        <AppointmentList />
      </MemoryRouter>,
    )
    expect(screen.getByText('Failed to load appointments.')).toBeInTheDocument()
  })
})

describe('ClinicalReviewOutlet appointments tab', () => {
  it('renders an Appointments tab that targets the appointments route', () => {
    render(
      <MemoryRouter initialEntries={['/clinical-review']}>
        <Routes>
          <Route path="/clinical-review" element={<ClinicalReviewOutlet />}>
            <Route index element={<p>patients</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Appointments' })
    expect(link).toHaveAttribute('href', '/clinical-review/appointments')
  })
})
