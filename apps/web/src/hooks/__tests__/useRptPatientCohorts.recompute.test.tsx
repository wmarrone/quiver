import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@quiver/api-client'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RptPatientCohortRefreshCard,
  usePatientCohortFullRefresh,
} from '@/components/reporting/RptPatientCohortRefreshCard'
import {
  COHORT_RECOMPUTE_QUEUED,
  COHORT_RECOMPUTE_RUNNING,
  useRecomputeRptPatientCohortsMutation,
  useRptPatientCohortStatusQuery,
} from '@/hooks/useRptPatientCohorts'

const recomputePatientCohorts = vi.fn()
const getPatientCohortRecompute = vi.fn()
const getPatientCohortRebuildRange = vi.fn()
const listPatientCohortStatus = vi.fn()

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}))

vi.mock('@/providers/ApiClientProvider', () => ({
  ApiClientProvider: ({ children }: { children: ReactNode }) => children,
  useApiClient: () => ({
    rpt: {
      recomputePatientCohorts,
      getPatientCohortRecompute,
      getPatientCohortRebuildRange,
      listPatientCohortStatus,
    },
  }),
}))

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <ApiClientProvider baseUrl="http://localhost">
        <QueryClientProvider client={client}>{ui}</QueryClientProvider>
      </ApiClientProvider>
    </MemoryRouter>,
  )
}

describe('patient cohort recompute polling', () => {
  beforeEach(() => {
    recomputePatientCohorts.mockReset()
    getPatientCohortRecompute.mockReset()
    getPatientCohortRebuildRange.mockReset()
    listPatientCohortStatus.mockReset()
    getPatientCohortRebuildRange.mockResolvedValue({
      from: '2026-01',
      to: '2026-02',
      earliestDataMonth: '2026-01',
    })
    listPatientCohortStatus.mockResolvedValue({
      from: '2026-01',
      to: '2026-02',
      months: [],
    })
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    vi.mocked(toast).mockReset()
  })

  it('invalidates only after the derived status succeeds', async () => {
    const user = userEvent.setup()
    recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000001' })
    getPatientCohortRecompute.mockResolvedValue({
      slug: 'run-slug-000000000001',
      status: 'succeeded',
      outcome: 'completed',
      monthsVisited: 1,
      rowsDeleted: 0,
      rowsInserted: 0,
    })
    const onRefreshSucceeded = vi.fn()
    wrap(<RptPatientCohortRefreshCard onRefreshSucceeded={onRefreshSucceeded} />)
    const button = await screen.findByRole('button', { name: 'Refresh cohort data' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    await waitFor(() => expect(onRefreshSucceeded).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledWith(COHORT_RECOMPUTE_QUEUED)
    expect(toast.success).toHaveBeenCalledWith('Patient cohort data refreshed')
    await waitFor(() => expect(listPatientCohortStatus.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('does not report success when the run is interrupted', async () => {
    const user = userEvent.setup()
    recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000002' })
    getPatientCohortRecompute.mockResolvedValue({
      slug: 'run-slug-000000000002',
      status: 'interrupted',
      outcome: 'interrupted',
      monthsVisited: 1,
      rowsDeleted: 0,
      rowsInserted: 0,
    })
    const onRefreshSucceeded = vi.fn()
    wrap(<RptPatientCohortRefreshCard onRefreshSucceeded={onRefreshSucceeded} />)
    const button = await screen.findByRole('button', { name: 'Refresh cohort data' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Patient cohort recompute failed.'),
    )
    expect(onRefreshSucceeded).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('shows the conflict sentence on 409', async () => {
    const user = userEvent.setup()
    recomputePatientCohorts.mockRejectedValue(
      new ApiError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'A recompute is already running for this org.',
      }),
    )
    wrap(<RptPatientCohortRefreshCard />)
    const button = await screen.findByRole('button', { name: 'Refresh cohort data' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A recompute is already running for this org.'),
    )
    expect(getPatientCohortRecompute).not.toHaveBeenCalled()
  })

  it('renders month rows, a missing earliest month, and a status error', async () => {
    getPatientCohortRebuildRange.mockResolvedValue({
      from: '2026-01',
      to: '2026-02',
      earliestDataMonth: null,
    })
    listPatientCohortStatus.mockResolvedValue({
      from: '2026-01',
      to: '2026-02',
      months: [
        { year: 2026, month: 1, computedAt: null, newPatientCount: 2, repurchaseCount: 1 },
        { year: 2026, month: 13, computedAt: 'not-a-date', newPatientCount: 0, repurchaseCount: 0 },
      ],
    })
    wrap(<RptPatientCohortRefreshCard />)
    expect(await screen.findByText('13 2026')).toBeTruthy()
    expect(screen.getAllByText('Not computed').length).toBeGreaterThan(0)
    expect(screen.getByText(/No hearing-test data found yet/)).toBeTruthy()

    listPatientCohortStatus.mockRejectedValue(new Error('status down'))
    wrap(<RptPatientCohortRefreshCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load cohort status.')
  })

  it('waits through pending and running before a terminal status', async () => {
    vi.useFakeTimers()
    recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000003' })
    getPatientCohortRecompute
      .mockResolvedValueOnce({
        slug: 'run-slug-000000000003',
        status: 'pending',
        outcome: null,
        monthsVisited: null,
        rowsDeleted: null,
        rowsInserted: null,
      })
      .mockResolvedValueOnce({
        slug: 'run-slug-000000000003',
        status: 'running',
        outcome: null,
        monthsVisited: null,
        rowsDeleted: null,
        rowsInserted: null,
      })
      .mockResolvedValue({
        slug: 'run-slug-000000000003',
        status: 'failed',
        outcome: 'handler_failed',
        monthsVisited: 0,
        rowsDeleted: 0,
        rowsInserted: 0,
      })
    function Probe() {
      const recompute = useRecomputeRptPatientCohortsMutation()
      return (
        <button type="button" onClick={() => void recompute.run({})}>
          {recompute.phase}
        </button>
      )
    }
    wrap(<Probe />)
    screen.getByRole('button', { name: 'idle' }).click()
    await vi.advanceTimersByTimeAsync(100)
    await vi.waitFor(() => expect(screen.getByRole('button').textContent).toBe('pending'))
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.waitFor(() => expect(screen.getByRole('button').textContent).toBe('running'))
    await vi.advanceTimersByTimeAsync(2_000)
    await vi.waitFor(() => expect(screen.getByRole('button').textContent).toBe('failed'))
    vi.useRealTimers()
  })

  it('refreshes from the earliest month and reports conflict, failure, and a generic error', async () => {
    const onRefreshSucceeded = vi.fn()
    function Full() {
      const refresh = usePatientCohortFullRefresh({ onRefreshSucceeded })
      return (
        <button type="button" onClick={() => void refresh.refreshFromEarliestData()}>
          full
        </button>
      )
    }
    const user = userEvent.setup()
    recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000004' })
    getPatientCohortRecompute.mockResolvedValue({
      slug: 'run-slug-000000000004',
      status: 'succeeded',
      outcome: 'completed',
      monthsVisited: 1,
      rowsDeleted: 0,
      rowsInserted: 0,
    })
    wrap(<Full />)
    await user.click(screen.getByRole('button', { name: 'full' }))
    await waitFor(() => expect(onRefreshSucceeded).toHaveBeenCalledWith('earliest'))
    expect(toast.success).toHaveBeenCalledWith(
      'Patient cohort data refreshed from 2026-01 through 2026-02',
    )

    getPatientCohortRebuildRange.mockResolvedValue({
      from: '2026-06',
      to: '2026-06',
      earliestDataMonth: null,
    })
    onRefreshSucceeded.mockClear()
    wrap(<Full />)
    await user.click(screen.getAllByRole('button', { name: 'full' })[1]!)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Patient cohort data refreshed'))

    getPatientCohortRecompute.mockResolvedValue({
      slug: 'run-slug-000000000004',
      status: 'interrupted',
      outcome: 'interrupted',
      monthsVisited: 0,
      rowsDeleted: 0,
      rowsInserted: 0,
    })
    wrap(<Full />)
    await user.click(screen.getAllByRole('button', { name: 'full' })[2]!)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Patient cohort recompute failed.'),
    )

    recomputePatientCohorts.mockRejectedValue(
      new ApiError({ type: 'about:blank', title: 'Conflict', status: 409, detail: 'busy' }),
    )
    wrap(<Full />)
    await user.click(screen.getAllByRole('button', { name: 'full' })[3]!)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A recompute is already running for this org.'),
    )

    recomputePatientCohorts.mockRejectedValue(new Error('down'))
    wrap(<Full />)
    await user.click(screen.getAllByRole('button', { name: 'full' })[4]!)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Patient cohort recompute failed.'),
    )
  })

  it('loads a changed range and shows queued then running copy', async () => {
    recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000005' })
    getPatientCohortRecompute
      .mockResolvedValueOnce({
        slug: 'run-slug-000000000005',
        status: 'pending',
        outcome: null,
        monthsVisited: null,
        rowsDeleted: null,
        rowsInserted: null,
      })
      .mockResolvedValueOnce({
        slug: 'run-slug-000000000005',
        status: 'running',
        outcome: null,
        monthsVisited: null,
        rowsDeleted: null,
        rowsInserted: null,
      })
      .mockResolvedValue({
        slug: 'run-slug-000000000005',
        status: 'failed',
        outcome: 'handler_failed',
        monthsVisited: 0,
        rowsDeleted: 0,
        rowsInserted: 0,
      })
    wrap(<RptPatientCohortRefreshCard />)
    const from = await screen.findByLabelText('From')
    fireEvent.change(from, { target: { value: '2026-03' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-04' } })
    fireEvent.click(screen.getByRole('button', { name: 'Load status' }))
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh cohort data' }))
    await vi.advanceTimersByTimeAsync(100)
    await vi.waitFor(() => expect(screen.getByText(COHORT_RECOMPUTE_QUEUED)).toBeTruthy())
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.waitFor(() => expect(screen.getByText(COHORT_RECOMPUTE_RUNNING)).toBeTruthy())
    await vi.advanceTimersByTimeAsync(2_000)
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Patient cohort recompute failed.'),
    )
    vi.useRealTimers()
  })

  it('stops the poll when the screen unmounts and uses the generic failure sentence', async () => {
    vi.useFakeTimers()
    let releasePost: (value: { slug: string }) => void = () => {}
    recomputePatientCohorts.mockImplementation(
      () =>
        new Promise((resolve) => {
          releasePost = resolve
        }),
    )
    function Probe() {
      const recompute = useRecomputeRptPatientCohortsMutation()
      return (
        <button type="button" onClick={() => void recompute.run({})}>
          go
        </button>
      )
    }
    const view = wrap(<Probe />)
    screen.getByRole('button', { name: 'go' }).click()
    view.unmount()
    releasePost({ slug: 'run-slug-000000000006' })
    await vi.advanceTimersByTimeAsync(100)
    vi.useRealTimers()

    recomputePatientCohorts.mockRejectedValue(new Error('down'))
    const user = userEvent.setup()
    wrap(<RptPatientCohortRefreshCard />)
    const button = await screen.findByRole('button', { name: 'Refresh cohort data' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Patient cohort recompute failed.'),
    )
  })

  it('enables the status query by default and stops a poll that is already waiting', async () => {
    function StatusProbe() {
      const open = useRptPatientCohortStatusQuery({ from: '2026-01', to: '2026-02' })
      const closed = useRptPatientCohortStatusQuery({ from: '2026-01', to: 'nope' })
      return (
        <div>
          <span>{open.fetchStatus}</span>
          <span>{closed.fetchStatus}</span>
        </div>
      )
    }
    wrap(<StatusProbe />)
    await waitFor(() => expect(listPatientCohortStatus).toHaveBeenCalled())

    vi.useFakeTimers()
    try {
      recomputePatientCohorts.mockResolvedValue({ slug: 'run-slug-000000000007' })
      let releaseGet: (value: {
        slug: string
        status: 'pending'
        outcome: null
        monthsVisited: null
        rowsDeleted: null
        rowsInserted: null
      }) => void = () => {}
      getPatientCohortRecompute.mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseGet = resolve
          }),
      )
      const pending = {
        slug: 'run-slug-000000000007',
        status: 'pending' as const,
        outcome: null,
        monthsVisited: null,
        rowsDeleted: null,
        rowsInserted: null,
      }
      function Probe() {
        const recompute = useRecomputeRptPatientCohortsMutation()
        return (
          <button type="button" onClick={() => void recompute.run({})}>
            {recompute.phase}
          </button>
        )
      }
      const view = wrap(<Probe />)
      const button = screen.getByRole('button', { name: 'idle' })
      fireEvent.click(button)
      await vi.advanceTimersByTimeAsync(20)
      await vi.waitFor(() => expect(getPatientCohortRecompute).toHaveBeenCalledTimes(1))
      const releaseFirst = releaseGet
      fireEvent.click(button)
      await vi.waitFor(() => expect(getPatientCohortRecompute).toHaveBeenCalledTimes(2))
      const releaseSecond = releaseGet
      releaseFirst(pending)
      await vi.advanceTimersByTimeAsync(20)
      releaseSecond(pending)
      await vi.waitFor(() => expect(screen.getByRole('button').textContent).toBe('pending'))
      view.unmount()
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
  })
})
