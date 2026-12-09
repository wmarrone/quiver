import { unmatchedIntakeListResponseSchema } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnmatchedIntakePage } from '@/components/clinicalReview/UnmatchedIntakePage'
import { unmatchedIntakeListKey } from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { formatDateTime } from '@/lib/format'
import { resetAllQueries } from '@/lib/resetAppState'

const mockListUnmatchedIntakes = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    cdr: {
      listUnmatchedIntakes: (...args: unknown[]) => mockListUnmatchedIntakes(...args),
    },
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: 'org-waterloo' }),
}))

vi.mock('@/hooks/useActiveOrgSlug', () => ({
  useActiveOrgSlug: () => 'org-waterloo',
}))

vi.mock('@/hooks/useClinicalPhiQueryEnabled', () => ({
  useClinicalPhiQueryEnabled: () => true,
  useClinicalPracticeKey: () => 'practice-waterloo',
}))

function renderPage(nowMs = Date.parse('2026-12-01T12:00:00.000Z')) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <UnmatchedIntakePage nowMs={nowMs} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('UnmatchedIntakePage (QVR-221-AC6, FLO221P-1, FLO221P-6, FLO221P2-1)', () => {
  beforeEach(() => {
    mockListUnmatchedIntakes.mockReset()
  })

  it('renders exact view-only banner, column order, originalSubmittedAt with revision line, wait duration, reason copy, and hints with zero write controls (FLO221C-1, FLO221C-2)', async () => {
    const revisedOriginalAt = '2026-11-29T12:00:00.000Z'
    const revisedUpdatedAt = '2026-12-01T10:00:00.000Z'
    const unrevisedAt = '2026-10-15T12:00:00.000Z'

    // FLO221C-1: validate mock response against the shared contract schema so field names can never drift.
    mockListUnmatchedIntakes.mockResolvedValue(
      unmatchedIntakeListResponseSchema.parse({
        status: 'connected',
        assignmentActive: true,
        items: [
          {
            snapshotSlug: 'snap_unmatched_1',
            sunoSubmissionId: 'sub_9001',
            sunoPatientId: 'pat_ext_9001',
            sunoFormId: 'syn_form_1',
            snapshotVersion: 2,
            submittedName: 'Synthetic First',
            submittedEmail: 'first@example.test',
            originalSubmittedAt: revisedOriginalAt,
            submittedAt: revisedUpdatedAt,
            importedAt: '2026-12-01T10:05:00.000Z',
            unmatchedReason: 'patient_not_synced',
            retryExpired: false,
          },
          {
            snapshotSlug: 'snap_unmatched_2',
            sunoSubmissionId: 'sub_9002',
            sunoPatientId: null,
            sunoFormId: 'syn_form_1',
            snapshotVersion: 1,
            submittedName: 'Synthetic Second',
            submittedEmail: null,
            originalSubmittedAt: unrevisedAt,
            submittedAt: unrevisedAt,
            importedAt: '2026-10-15T12:05:00.000Z',
            unmatchedReason: 'missing_patient_id',
            retryExpired: true,
          },
        ],
        page: 1,
        pageSize: 25,
        total: 2,
      }),
    )

    renderPage(Date.parse('2026-12-01T12:00:00.000Z'))

    expect(await screen.findByText('Synthetic First')).toBeInTheDocument()
    expect(
      screen.getByText(
        'View only. Fix the patient link in Suno. The intake attaches to the chart on the next sync.',
      ),
    ).toBeInTheDocument()

    // Exact column order per Q221-F2
    const headers = screen.getAllByRole('columnheader').map((el) => el.textContent?.trim())
    expect(headers).toEqual([
      'Submitted name',
      'Submitted date',
      'Waiting time',
      'Reason',
      'Suno submission ID',
      'Suno patient ID',
    ])

    // Row 1 (FLO221C-2): Submitted date shows originalSubmittedAt + second line "Updated in Suno <date>"
    expect(screen.getByText(formatDateTime(revisedOriginalAt))).toBeInTheDocument()
    expect(
      screen.getByText(`Updated in Suno ${formatDateTime(revisedUpdatedAt)}`),
    ).toBeInTheDocument()

    // Row 1: wait counted from originalSubmittedAt (2d), NOT submittedAt (2h)
    expect(screen.getByText('first@example.test')).toBeInTheDocument()
    expect(screen.getByText('Waiting 2d')).toBeInTheDocument()
    expect(screen.getByText('Patient not synced yet')).toBeInTheDocument()
    expect(screen.getByText('sub_9001')).toBeInTheDocument()
    expect(screen.getByText('pat_ext_9001')).toBeInTheDocument()

    // Row 2: unrevised submission shows originalSubmittedAt with NO "Updated in Suno" line
    expect(screen.getByText(formatDateTime(unrevisedAt))).toBeInTheDocument()
    expect(screen.getAllByText(/Updated in Suno/i)).toHaveLength(1)

    // Row 2 (FLO221C-1): missing_patient_id exact label + exact hint + retryExpired hint + em-dash patient ID
    expect(screen.getByText('No patient link on the submission')).toBeInTheDocument()
    expect(
      screen.getByText("Suno can't link this one automatically. Tell your Arrow Care admin."),
    ).toBeInTheDocument()
    expect(
      screen.getByText('No longer retried automatically. Tell your Arrow Care admin.'),
    ).toBeInTheDocument()
    expect(screen.getByText('sub_9002')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()

    // Strict view-only guarantee: zero attach/link/dismiss/resolve buttons
    expect(screen.queryByRole('button', { name: /attach|link|dismiss|resolve/i })).toBeNull()
  })

  it('renders loading, not_connected, empty, and error states cleanly', async () => {
    // Loading
    mockListUnmatchedIntakes.mockReturnValueOnce(new Promise(() => undefined))
    const loading = renderPage()
    expect(screen.getByLabelText('Loading unmatched intake')).toBeInTheDocument()
    loading.unmount()

    // Not connected
    mockListUnmatchedIntakes.mockResolvedValueOnce(
      unmatchedIntakeListResponseSchema.parse({
        status: 'not_connected',
        assignmentActive: false,
        items: [],
        page: 1,
        pageSize: 25,
        total: 0,
      }),
    )
    const notConn = renderPage()
    expect(await screen.findByText('Intake not connected')).toBeInTheDocument()
    notConn.unmount()

    // Empty connected
    mockListUnmatchedIntakes.mockResolvedValueOnce(
      unmatchedIntakeListResponseSchema.parse({
        status: 'connected',
        assignmentActive: true,
        items: [],
        page: 1,
        pageSize: 25,
        total: 0,
      }),
    )
    const empty = renderPage()
    expect(await screen.findByText('No unmatched intakes')).toBeInTheDocument()
    empty.unmount()

    // Error state
    mockListUnmatchedIntakes.mockRejectedValueOnce(new Error('network error'))
    const err = renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load unmatched intakes.')
    err.unmount()
  })

  it('clears cached unmatched intake queries on resetAllQueries', async () => {
    const qc = new QueryClient()
    const key = unmatchedIntakeListKey({
      orgSlug: 'org-waterloo',
      xOrgContext: 'org-waterloo',
      practiceKey: 'practice-waterloo',
      page: 1,
      limit: 25,
      sort: 'originalSubmittedAt',
      order: 'asc',
    })
    qc.setQueryData(key, { status: 'connected', items: [], page: 1, pageSize: 25, total: 0 })
    expect(qc.getQueryData(key)).toBeDefined()

    await resetAllQueries(qc)
    await waitFor(() => expect(qc.getQueryData(key)).toBeUndefined())
  })
})
