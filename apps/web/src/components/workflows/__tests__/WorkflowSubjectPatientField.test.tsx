import { WorkflowSubjectPatientField } from '@/components/workflows/WorkflowSubjectPatientField'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatients: () => ({
    data: {
      pages: [
        {
          items: [
            {
              slug: 'pat-in-list',
              displayFullName: 'Listed Patient',
              givenName: 'Listed',
              familyName: 'Patient',
            },
          ],
        },
      ],
    },
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
}))

function wrap(ui: ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('WorkflowSubjectPatientField', () => {
  it('does not show a raw slug for an orphan selected patient', () => {
    const orphanSlug = 'orphan-patient-slug-xyz'
    wrap(
      <WorkflowSubjectPatientField patientSlug={orphanSlug} onPatientSlugChange={() => undefined} />,
    )

    const select = screen.getByLabelText('Subject patient')
    const orphanOption = Array.from(select.querySelectorAll('option')).find(
      (o) => o.value === orphanSlug,
    )
    expect(orphanOption).toBeDefined()
    expect(orphanOption?.textContent).toBe('Selected patient')
    expect(orphanOption?.textContent).not.toContain(orphanSlug)
    expect(screen.getByText('Listed Patient')).toBeInTheDocument()
  })
})
