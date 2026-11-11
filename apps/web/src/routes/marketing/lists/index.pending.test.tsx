import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarketingSupportListSummary } from '@quiver/types'
import { useMarketingSupportListRuns } from '@/hooks/useMarketingSupportLists'
import MarketingSupportListsRoute from '@/routes/marketing/lists/index'

const list = vi.hoisted(() => vi.fn())
const run = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
const duplicate = vi.hoisted(() => vi.fn())
const listRuns = vi.hoisted(() => vi.fn())
const currentSession = vi.hoisted(() => vi.fn())

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    auth: { currentSession },
    marketingSupportLists: { list, run, update, duplicate, listRuns },
  }),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}))

type Deferred = {
  promise: Promise<unknown>
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

function deferred(): Deferred {
  let resolve: (value: unknown) => void = () => undefined
  let reject: (reason?: unknown) => void = () => undefined
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function summary(
  overrides: Pick<MarketingSupportListSummary, 'slug' | 'name' | 'memberCount'> &
    Partial<MarketingSupportListSummary>,
): MarketingSupportListSummary {
  return {
    description: null,
    status: 'active',
    streamDedupe: false,
    hitCount: 0,
    activatedCount: 0,
    lastRunAt: null,
    lastRunSlug: null,
    webhookConfigured: false,
    openDownloadGrantCount: 0,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const listA = summary({ slug: 'lista', name: 'List A', memberCount: 1 })
const listB = summary({ slug: 'listb', name: 'List B', memberCount: 2 })

function RunsProbe({ slug }: { slug: string }) {
  useMarketingSupportListRuns(slug)
  return null
}

let queryClient: QueryClient | null = null

function mountIndex() {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  queryClient.setQueryData(['session', null], { principal: { orgSlug: 'practiceorg' } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/marketing/lists']}>
        <Routes>
          <Route path="/marketing/lists" element={<MarketingSupportListsRoute />} />
        </Routes>
        <RunsProbe slug="lista" />
        <RunsProbe slug="listb" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function row(name: string): HTMLElement {
  const item = screen.getByRole('link', { name }).closest('li')
  if (item == null) throw new Error(`no row for ${name}`)
  return item
}

function button(name: string, label: string): HTMLElement {
  return within(row(name)).getByRole('button', { name: label })
}

function runsFor(slug: string): number {
  return listRuns.mock.calls.filter((call) => call[0] === slug).length
}

describe('marketing support list index pending state', () => {
  beforeEach(() => {
    list.mockReset()
    run.mockReset()
    update.mockReset()
    duplicate.mockReset()
    listRuns.mockReset()
    currentSession.mockReset()
    listRuns.mockResolvedValue({ items: [] })
    currentSession.mockResolvedValue({ principal: { orgSlug: 'practiceorg' } })
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
  })

  afterEach(() => {
    cleanup()
    queryClient?.clear()
    queryClient = null
  })

  async function openIndex(items: MarketingSupportListSummary[] = [listA, listB]) {
    list.mockResolvedValue({ items })
    mountIndex()
    await screen.findByRole('link', { name: 'List A' })
  }

  function hold(fn: ReturnType<typeof vi.fn>): Deferred[] {
    const pending: Deferred[] = []
    fn.mockImplementation(() => {
      const gate = deferred()
      pending.push(gate)
      return gate.promise
    })
    return pending
  }

  it('QVR-120-AC1 disables only list A Run now while that run is open', async () => {
    const user = userEvent.setup()
    const pending = hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    expect(button('List B', 'Run now')).toBeEnabled()
    expect(button('List A', 'Pause')).toBeEnabled()
    expect(button('List A', 'Duplicate')).toBeEnabled()
    expect(pending).toHaveLength(1)
  })

  it('QVR-120-AC2 refreshes list A row and run history, and toasts once', async () => {
    const user = userEvent.setup()
    const pending = hold(run)
    let listed = 0
    list.mockImplementation(async () => {
      listed += 1
      const memberCount = listed >= 2 ? 4 : 1
      return { items: [{ ...listA, memberCount }, listB] }
    })
    mountIndex()
    await screen.findByRole('link', { name: 'List A' })
    const listaBefore = runsFor('lista')
    const listbBefore = runsFor('listb')
    expect(listaBefore).toBeGreaterThan(0)
    expect(listbBefore).toBeGreaterThan(0)

    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    pending[0]?.resolve({})

    await waitFor(() => expect(button('List A', 'Run now')).toBeEnabled())
    expect(within(row('List A')).getByText(/4 members/)).toBeTruthy()
    expect(within(row('List B')).getByText(/2 members/)).toBeTruthy()
    expect(runsFor('lista')).toBe(listaBefore + 1)
    expect(runsFor('listb')).toBe(listbBefore)
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('Run finished')
  })

  it('QVR-120-AC2 shows one error toast and re-enables list A', async () => {
    const user = userEvent.setup()
    const pending = hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    pending[0]?.reject(new Error('run failed'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeEnabled())
    expect(button('List B', 'Run now')).toBeEnabled()
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith('run failed')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('QVR-120-AC3 shows Pause pending only on the clicked row', async () => {
    const user = userEvent.setup()
    const pending = hold(update)
    await openIndex()
    await user.click(button('List A', 'Pause'))
    await waitFor(() => expect(button('List A', 'Pause')).toBeDisabled())
    expect(button('List B', 'Pause')).toBeEnabled()
    expect(button('List A', 'Run now')).toBeEnabled()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]?.[0]).toBe('lista')
    expect(update.mock.calls[0]?.[1]).toEqual({ status: 'paused' })
    pending[0]?.resolve({})
    await waitFor(() => expect(button('List A', 'Pause')).toBeEnabled())
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('Paused')
  })

  it('QVR-120-AC3 shows Duplicate pending only on the clicked row', async () => {
    const user = userEvent.setup()
    const pending = hold(duplicate)
    await openIndex()
    await user.click(button('List A', 'Duplicate'))
    await waitFor(() => expect(button('List A', 'Duplicate')).toBeDisabled())
    expect(button('List B', 'Duplicate')).toBeEnabled()
    expect(duplicate).toHaveBeenCalledTimes(1)
    expect(duplicate.mock.calls[0]?.[0]).toBe('lista')
    pending[0]?.resolve({})
    await waitFor(() => expect(button('List A', 'Duplicate')).toBeEnabled())
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('Duplicated as a draft')
  })

  it('QVR-120-AC4 sends one run request, for list A', async () => {
    const user = userEvent.setup()
    hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    expect(run.mock.calls[0]?.[0]).toBe('lista')
    expect(run.mock.calls.some((call) => call[0] === 'listb')).toBe(false)
  })

  it('QVR-120-AC6 does not disable other buttons from list A run pending', async () => {
    const user = userEvent.setup()
    hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    expect(button('List A', 'Pause')).toBeEnabled()
    expect(button('List A', 'Duplicate')).toBeEnabled()
    expect(button('List B', 'Run now')).toBeEnabled()
    expect(button('List B', 'Pause')).toBeEnabled()
    expect(button('List B', 'Duplicate')).toBeEnabled()
  })

  it('QVR-120 Bob F1 keeps list B disabled until its own run settles', async () => {
    const user = userEvent.setup()
    const pending = hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    await user.click(button('List B', 'Run now'))
    await waitFor(() => expect(button('List B', 'Run now')).toBeDisabled())
    expect(button('List A', 'Run now')).toBeDisabled()
    expect(run.mock.calls.map((call) => call[0])).toEqual(['lista', 'listb'])

    pending[0]?.resolve({})
    await waitFor(() => expect(button('List A', 'Run now')).toBeEnabled())
    expect(button('List B', 'Run now')).toBeDisabled()

    pending[1]?.resolve({})
    await waitFor(() => expect(button('List B', 'Run now')).toBeEnabled())
    expect(button('List A', 'Run now')).toBeEnabled()
  })

  it('QVR-120-BH120P-1 re-enables B first and then shows one error toast for A', async () => {
    const user = userEvent.setup()
    const pending = hold(run)
    await openIndex()
    await user.click(button('List A', 'Run now'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeDisabled())
    await user.click(button('List B', 'Run now'))
    await waitFor(() => expect(button('List B', 'Run now')).toBeDisabled())
    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls.map((call) => call[0])).toEqual(['lista', 'listb'])

    pending[1]?.resolve({})
    await waitFor(() => expect(button('List B', 'Run now')).toBeEnabled())
    expect(button('List A', 'Run now')).toBeDisabled()

    pending[0]?.reject(new Error('run failed'))
    await waitFor(() => expect(button('List A', 'Run now')).toBeEnabled())
    expect(button('List B', 'Run now')).toBeEnabled()
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith('run failed')
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('Run finished')
  })

  it('QVR-120-BH120P-2 sends one run when Run now is clicked again while pending', async () => {
    const user = userEvent.setup()
    hold(run)
    await openIndex()
    const runNow = button('List A', 'Run now')
    await user.click(runNow)
    await waitFor(() => expect(runNow).toBeDisabled())
    runNow.click()
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0]?.[0]).toBe('lista')
  })

  it('QVR-120-BH120P-3 re-enables Pause after an error without a success toast', async () => {
    const user = userEvent.setup()
    const pending = hold(update)
    await openIndex()
    await user.click(button('List A', 'Pause'))
    await waitFor(() => expect(button('List A', 'Pause')).toBeDisabled())
    pending[0]?.reject(new Error('pause failed'))
    await waitFor(() => expect(button('List A', 'Pause')).toBeEnabled())
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith('pause failed')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('QVR-120-BH120P-3 re-enables Duplicate after an error without a success toast', async () => {
    const user = userEvent.setup()
    const pending = hold(duplicate)
    await openIndex()
    await user.click(button('List A', 'Duplicate'))
    await waitFor(() => expect(button('List A', 'Duplicate')).toBeDisabled())
    pending[0]?.reject(new Error('duplicate failed'))
    await waitFor(() => expect(button('List A', 'Duplicate')).toBeEnabled())
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith('duplicate failed')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('keeps Run now disabled on a paused list before any click', async () => {
    await openIndex([
      listA,
      summary({ slug: 'listc', name: 'List C', memberCount: 0, status: 'paused' }),
    ])
    expect(button('List C', 'Run now')).toBeDisabled()
    expect(button('List A', 'Run now')).toBeEnabled()
    expect(run).not.toHaveBeenCalled()
  })
})
