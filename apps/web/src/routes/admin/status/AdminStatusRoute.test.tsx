import AdminStatusRoute from '@/routes/admin/status'
import type { PlatformStatusResponse, SecurityEventsSummaryResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getStatus = vi.fn()
const getSecurityEventsSummary = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    operator: {
      getStatus,
      getSecurityEventsSummary,
    },
  }),
}))

function healthyStatus(overrides: Partial<PlatformStatusResponse> = {}): PlatformStatusResponse {
  return {
    checkedAt: '2026-11-28T12:00:00.000Z',
    release: {
      version: '1.2.3',
      env: 'test',
      dbOk: true,
      latestMigration: '1745645100142-OperatorAgentPlatformTables',
    },
    assistant: {
      mcpEnabled: true,
      mcpWriteEnabled: true,
      mcpOperatorEnabled: true,
      activeGrantsByScope: { read: 2, read_write: 1 },
    },
    jobs: [
      {
        key: 'cdr_harvest',
        label: 'CDR harvest',
        expectedIntervalMinutes: 30,
        lastRunSlug: 'run1',
        lastStartedAt: '2026-11-28T11:50:00.000Z',
        lastFinishedAt: '2026-11-28T11:52:00.000Z',
        lastOutcome: 'ok',
        lastCounts: { processed: 12 },
        lastErrorCode: null,
        overdue: false,
      },
    ],
    backgroundWork: {
      pendingCount: 0,
      runningCount: 0,
      failedLast24hCount: 0,
      oldestPendingAt: null,
    },
    sunoInbound: {
      dropsLast7d: 7,
      failedDropsLast7d: 0,
      mismatchDropsLast7d: 0,
      missingTypeWarningsCount: 0,
      inboxObjectCount: 0,
      inboxOldestObjectAt: null,
      latestSagePublishStatus: 'succeeded',
      latestSagePublishDate: '2026-11-28',
    },
    findings: [],
    ...overrides,
  }
}

function emptySecurity(window: '1h' | '24h' | '7d' = '24h'): SecurityEventsSummaryResponse {
  return {
    window,
    since: '2026-11-27T12:00:00.000Z',
    until: '2026-11-28T12:00:00.000Z',
    loginFailures: [],
    accessDenied: [],
    assistantDenials: [],
    impersonationStarted: [],
    assistantWrites: [],
    phiAccessByOrgAndDay: [],
  }
}

function renderStatusPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={['/admin/status']}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    )
  }
  return render(<AdminStatusRoute />, { wrapper: Wrapper })
}

describe('AdminStatusRoute (/admin/status, AC22)', () => {
  beforeEach(() => {
    getStatus.mockReset()
    getSecurityEventsSummary.mockReset()
  })

  it('shows empty findings message when platform is healthy', async () => {
    getStatus.mockResolvedValue(healthyStatus())
    getSecurityEventsSummary.mockResolvedValue(emptySecurity('24h'))

    renderStatusPage()

    expect(await screen.findByText('Platform status')).toBeInTheDocument()
    expect(await screen.findByText('No open platform findings.')).toBeInTheDocument()
    expect(screen.getByText('CDR harvest')).toBeInTheDocument()
    expect(screen.getByText(/Operator on/i)).toBeInTheDocument()
  })

  it('groups findings by severity and links each finding to its adminPath', async () => {
    getStatus.mockResolvedValue(
      healthyStatus({
        findings: [
          {
            code: 'inbound_drop_failed',
            severity: 'critical',
            since: '2026-11-28T11:00:00.000Z',
            count: 2,
            summary: '2 Suno inbound drop(s) failed in the last 7 days.',
            adminPath: '/admin/suno-inbound',
          },
          {
            code: 'org_without_admin',
            severity: 'warning',
            orgSlug: 'prac1',
            since: '2026-11-28T10:00:00.000Z',
            count: 1,
            summary: 'Organization prac1 has no active org admin.',
            adminPath: '/admin/orgs/prac1',
          },
          {
            code: 'assistant_access_path_change',
            severity: 'info',
            since: '2026-11-28T11:30:00.000Z',
            count: 1,
            summary: '1 assistant access-path change(s) in the last 24h.',
            adminPath: '/admin/status',
          },
        ],
      }),
    )
    getSecurityEventsSummary.mockResolvedValue(emptySecurity('24h'))

    renderStatusPage()

    expect(
      await screen.findByText('2 Suno inbound drop(s) failed in the last 7 days.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Organization prac1 has no active org admin.')).toBeInTheDocument()
    expect(
      screen.getByText('1 assistant access-path change(s) in the last 24h.'),
    ).toBeInTheDocument()

    const links = screen.getAllByRole('link', { name: 'Open' })
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/admin/suno-inbound',
      '/admin/orgs/prac1',
      '/admin/status',
    ])
  })

  it('switches the security events window between 1h, 24h, and 7d', async () => {
    const user = userEvent.setup()
    getStatus.mockResolvedValue(healthyStatus())
    getSecurityEventsSummary.mockImplementation(async (params: { window: '1h' | '24h' | '7d' }) =>
      emptySecurity(params.window),
    )

    renderStatusPage()

    await waitFor(() => expect(getSecurityEventsSummary).toHaveBeenCalledWith({ window: '24h' }))

    await user.click(screen.getByRole('button', { name: '1h' }))
    await waitFor(() => expect(getSecurityEventsSummary).toHaveBeenCalledWith({ window: '1h' }))

    await user.click(screen.getByRole('button', { name: '7d' }))
    await waitFor(() => expect(getSecurityEventsSummary).toHaveBeenCalledWith({ window: '7d' }))
  })

  it('shows an error card and retries on click when status fails to load', async () => {
    const user = userEvent.setup()
    getStatus.mockRejectedValueOnce(new Error('Network down'))
    getStatus.mockResolvedValueOnce(healthyStatus())
    getSecurityEventsSummary.mockResolvedValue(emptySecurity('24h'))

    renderStatusPage()

    expect(await screen.findByText('Could not load platform status.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('No open platform findings.')).toBeInTheDocument()
  })
})
