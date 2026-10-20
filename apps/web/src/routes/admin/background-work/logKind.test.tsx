import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdminBackgroundWorkRoute from './index'

const list = vi.fn()
const listOperatorBackgroundWork = vi.fn()
const listOperatorPracticeLocations = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    orgs: { list },
    operatorBackgroundWork: {
      listOperatorBackgroundWork,
      listOperatorPracticeLocations,
      enqueueOperatorPlannerSnapshot: vi.fn(),
      enqueueOperatorVisitDates: vi.fn(),
    },
  }),
}))

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe('background work log kind', () => {
  beforeEach(() => {
    list.mockResolvedValue([])
    listOperatorPracticeLocations.mockResolvedValue({ locations: [] })
    listOperatorBackgroundWork.mockResolvedValue({
      items: [
        {
          slug: 'workslugworkslugworksl',
          orgSlug: 'practice',
          orgName: 'Practice',
          kind: 'rpt.patient_cohorts_recompute',
          status: 'succeeded',
          outcome: 'completed',
          attempt: 1,
          availableAt: '2026-06-01T12:00:00.000Z',
          claimedAt: null,
          finishedAt: '2026-06-01T12:05:00.000Z',
          lastError: null,
          resultCounts: null,
        },
      ],
    })
  })

  it('labels a cohort recompute row in the log', async () => {
    wrap(<AdminBackgroundWorkRoute />)
    expect(await screen.findByText('Patient cohort recompute')).toBeInTheDocument()
  })
})
