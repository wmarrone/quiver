import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdminBackgroundWorkRoute from './index'

const enqueueOperatorPlannerSnapshot = vi.fn()

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    orgs: {
      list: vi.fn().mockResolvedValue([
        {
          slug: 'practice',
          name: 'Practice',
          type: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
          deactivatedAt: null,
        },
      ]),
    },
    operatorBackgroundWork: {
      listOperatorBackgroundWork: vi.fn().mockResolvedValue({ items: [] }),
      listOperatorPracticeLocations: vi.fn().mockResolvedValue({ locations: [] }),
      enqueueOperatorPlannerSnapshot,
      enqueueOperatorVisitDates: vi.fn(),
    },
  }),
}))

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe('planner snapshot two-step', () => {
  beforeEach(() => {
    enqueueOperatorPlannerSnapshot.mockReset()
    enqueueOperatorPlannerSnapshot
      .mockResolvedValueOnce({ receiptSlug: 'receiptreceiptreceipt1' })
      .mockResolvedValueOnce({ slug: 'workslugworkslugworksl' })
  })

  it('records a dry run and then applies that receipt', async () => {
    wrap(<AdminBackgroundWorkRoute />)
    const select = await screen.findByRole('combobox')
    fireEvent.change(select, { target: { value: 'practice' } })
    const record = await screen.findByRole('button', { name: 'Record dry run' })
    await waitFor(() => expect(record).toBeEnabled())
    fireEvent.click(record)
    expect(
      await screen.findByRole('button', { name: 'Apply planner snapshot' }),
    ).toBeInTheDocument()
    expect(enqueueOperatorPlannerSnapshot).toHaveBeenCalledWith({
      orgSlug: 'practice',
      dryRun: true,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Apply planner snapshot' }))
    expect(await screen.findByRole('button', { name: 'Record dry run' })).toBeInTheDocument()
    expect(enqueueOperatorPlannerSnapshot).toHaveBeenLastCalledWith({
      orgSlug: 'practice',
      receiptSlug: 'receiptreceiptreceipt1',
    })
  })
})
