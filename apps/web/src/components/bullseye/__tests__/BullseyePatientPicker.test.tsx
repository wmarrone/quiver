import { BullseyePatientPicker } from '@/components/bullseye/BullseyePatientPicker'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatients: () => ({
    data: {
      items: [
        {
          slug: 'pat-in-list',
          displayFullName: 'Listed Patient',
          givenName: 'Listed',
          familyName: 'Patient',
        },
      ],
      page: 1,
      pageSize: 25,
      total: 1,
    },
    isFetching: false,
  }),
}))

function wrap(ui: ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('BullseyePatientPicker', () => {
  it('keeps an orphan selected patient in the trigger when they are not on this page', () => {
    const orphanSlug = 'orphan-patient-slug-xyz'
    wrap(<BullseyePatientPicker patientSlug={orphanSlug} onPatientSlugChange={() => undefined} />)

    const trigger = screen.getByRole('combobox', { name: 'Select patient' })
    expect(trigger).toHaveTextContent('Selected patient')
    expect(trigger).not.toHaveTextContent(orphanSlug)
    expect(trigger).not.toHaveTextContent('Listed Patient')
  })

  it('lists search results in the patient menu', async () => {
    const user = userEvent.setup()
    wrap(<BullseyePatientPicker patientSlug={null} onPatientSlugChange={() => undefined} />)

    await user.click(screen.getByRole('combobox', { name: 'Select patient' }))

    expect(await screen.findByRole('option', { name: 'Listed Patient' })).toBeInTheDocument()
  })
})
