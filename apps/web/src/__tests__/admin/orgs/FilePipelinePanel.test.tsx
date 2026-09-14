import {
  FilePipelinePanel,
  latestFilesStatusCopy,
} from '@/components/admin/orgs/FilePipelinePanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import type {
  OrgEhrConnectionResponse,
  OrgEhrInboundFileRow,
  OrgEhrInboundFilesResponse,
  OrgResponse,
} from '@quiver/types'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
  },
}))

const boundOrg: OrgResponse = {
  id: 2,
  slug: 'acme',
  name: 'Acme Audiology',
  type: 2,
  isHipaaCe: true,
  ehrSystem: 1,
  ehrPracticeId: 'practice-1',
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const unboundOrg: OrgResponse = { ...boundOrg, ehrPracticeId: null }
const counselEarOrg: OrgResponse = { ...boundOrg, ehrSystem: 2, ehrPracticeId: 'ce-1' }

function inboundFile(overrides: Partial<OrgEhrInboundFileRow> & Pick<OrgEhrInboundFileRow, 'slug' | 'kind'>): OrgEhrInboundFileRow {
  return {
    status: 'ok',
    dropStatus: 'ok',
    dropFailureReason: null,
    importStatus: null,
    rowCount: 4,
    appliedRowCount: null,
    deferredRowCount: null,
    rowErrorCount: null,
    unattachedRowCount: null,
    importCursorRow: null,
    minSourceUpdatedAt: null,
    maxSourceUpdatedAt: null,
    importedAt: null,
    receivedAt: '2026-09-15T02:00:00.000Z',
    deliveryId: '2026_09_15_02_00_00',
    nightKey: '2026-09-15',
    wait: null,
    ...overrides,
  }
}

function connection(overrides: Partial<OrgEhrConnectionResponse> = {}): OrgEhrConnectionResponse {
  return {
    bearerTokenConfigured: true,
    bearerTokenPreview: 'abcd…wxyz',
    bearerTokenRotatedAt: '2026-08-01T00:00:00.000Z',
    lastTest: { at: '2026-08-20T00:00:00.000Z', status: 'success' },
    lastSync: null,
    appointmentsHarvestState: null,
    patientMeasuresHarvestState: null,
    incrementalHarvestState: null,
    autoSync: {
      enabled: true,
      intervalMinutes: null,
      effectiveIntervalMinutes: 240,
      nextDueAt: '2026-09-15T20:00:00.000Z',
      pausedAt: null,
      pauseReason: null,
      lastScheduledSuccessAt: null,
      lastScheduledFinishedAt: null,
      retestRequired: false,
      pendingFullResyncAt: null,
      pendingFileImportAt: null,
    },
    ingestRunning: false,
    metadataHydratedAt: null,
    patientCsvImportedAt: '2026-08-20T00:00:00.000Z',
    pipeline: { files: [] },
    ...overrides,
  }
}

let connectionPayload = connection()
let filesPayload: OrgEhrInboundFilesResponse = { files: [], truncated: false, listedCount: 0 }
let pendingImportBodies: Array<{ pendingFileImport: boolean }> = []

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme/ehr-connection`, () =>
    HttpResponse.json(connectionPayload),
  ),
  http.get(`${testApiBase}/api/orgs/acme/ehr-connection/inbound-files`, () =>
    HttpResponse.json(filesPayload),
  ),
  http.patch(`${testApiBase}/api/orgs/acme/ehr-connection/pending-file-import`, async ({ request }) => {
    const body = (await request.json()) as { pendingFileImport: boolean }
    pendingImportBodies.push(body)
    return HttpResponse.json(
      connection({
        autoSync: {
          ...connection().autoSync!,
          pendingFileImportAt: body.pendingFileImport ? '2026-09-15T20:00:00.000Z' : null,
        },
      }),
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  connectionPayload = connection()
  filesPayload = { files: [], truncated: false, listedCount: 0 }
  pendingImportBodies = []
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
})
afterAll(() => server.close())

describe('FilePipelinePanel', () => {
  it('shows unbound copy when the org has no EHR practice id', async () => {
    renderWithProviders(<FilePipelinePanel org={unboundOrg} />)
    await waitFor(() => {
      expect(screen.getByText(/no suno practice bound/i)).toBeInTheDocument()
    })
    expect(screen.queryByText(/waiting on tonight/i)).not.toBeInTheDocument()
  })

  it('shows waiting-on-drop empty copy when Suno-bound and there are no files', async () => {
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    await waitFor(() => {
      expect(screen.getByText(/no practice files yet/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/waiting on tonight/i)).toBeInTheDocument()
  })

  it('does not use waiting-on-drop copy when the practice is bound to another EHR', async () => {
    renderWithProviders(<FilePipelinePanel org={counselEarOrg} />)
    await waitFor(() => {
      expect(screen.getByText(/suno nightly feed only/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/bound to CounselEAR, not Suno/i)).toBeInTheDocument()
    expect(screen.queryByText(/waiting on tonight/i)).not.toBeInTheDocument()
  })

  it('shows operator access required on 403', async () => {
    server.use(
      http.get(`${testApiBase}/api/orgs/acme/ehr-connection/inbound-files`, () =>
        HttpResponse.json(
          { type: '/problems/forbidden', title: 'Operator access required', status: 403 },
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    expect(await screen.findByText('Operator access required.')).toBeInTheDocument()
  })

  it('shows nights and same-night parent wait in the table without Upcoming buckets', async () => {
    filesPayload = {
      files: [
        inboundFile({
          slug: 'fileappt00123456789012',
          kind: 'appointment',
          wait: 'parent_not_consumed',
        }),
        inboundFile({ slug: 'filepat001234567890123', kind: 'patient' }),
        inboundFile({
          slug: 'filepatlastweek12345678',
          kind: 'patient',
          importStatus: 'consumed',
          importedAt: '2026-09-08T08:00:00.000Z',
          receivedAt: '2026-09-08T02:00:00.000Z',
          deliveryId: '2026_09_08_02_00_00',
          nightKey: '2026-09-08',
        }),
      ],
      truncated: false,
      listedCount: 1,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    await waitFor(() => {
      expect(screen.getAllByText('2026-09-15').length).toBeGreaterThan(0)
    })
    expect(
      screen.getByText(/same-night parent file is not consumed yet/i),
    ).toBeInTheDocument()
    expect(screen.getByText('fileappt00123456789012')).toBeInTheDocument()
    expect(screen.getAllByText('2026_09_15_02_00_00').length).toBeGreaterThan(0)
    expect(screen.queryByText('Upcoming')).not.toBeInTheDocument()
    expect(screen.queryByText('Imported')).not.toBeInTheDocument()
    expect(screen.queryByText('filepatlastweek12345678')).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Phase' }))
    await user.click(screen.getByRole('option', { name: 'All phases' }))
    expect(await screen.findByText('filepatlastweek12345678')).toBeInTheDocument()
    expect(screen.getByText('2026-09-08')).toBeInTheDocument()
  })

  it('shows Held copy, already imported, and no patient without calling leftovers errors', async () => {
    filesPayload = {
      files: [
        inboundFile({
          slug: 'fileappheld123456789012',
          kind: 'appointment',
          importStatus: 'importing',
          importCursorRow: null,
          rowCount: 34939,
          appliedRowCount: 0,
          deferredRowCount: 0,
          rowErrorCount: 0,
          unattachedRowCount: 17,
        }),
      ],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    await waitFor(() => {
      expect(screen.getByText('fileappheld123456789012')).toBeInTheDocument()
    })
    expect(screen.getByText('Held')).toBeInTheDocument()
    expect(screen.getByText(/leftovers or an older night/i)).toBeInTheDocument()
    expect(screen.getByText('No patient')).toBeInTheDocument()
    expect(screen.getByText('17')).toBeInTheDocument()
    expect(screen.getByText('34922')).toBeInTheDocument()
    expect(screen.getByText('Already imported')).toBeInTheDocument()
    expect(screen.queryByText(/17 row errors/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/no patient error/i)).not.toBeInTheDocument()
  })

  it('shows older_window_pending copy', async () => {
    filesPayload = {
      files: [
        inboundFile({
          slug: 'fileapptnewer1234567890',
          kind: 'appointment',
          wait: 'older_window_pending',
        }),
      ],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    expect(
      await screen.findByText(/older same-kind night is still importing/i),
    ).toBeInTheDocument()
  })

  it('Import pending files now calls the existing client method', async () => {
    filesPayload = {
      files: [inboundFile({ slug: 'filepat001234567890123', kind: 'patient' })],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /import pending files now/i })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: /import pending files now/i }))
    expect(await screen.findByRole('heading', { name: /import pending files now/i })).toBeInTheDocument()
    const confirmButtons = screen.getAllByRole('button', { name: /import pending files now/i })
    await user.click(confirmButtons[confirmButtons.length - 1]!)
    await waitFor(() => {
      expect(pendingImportBodies).toEqual([{ pendingFileImport: true }])
    })
    expect(toast.success).toHaveBeenCalledWith('File import queued for the next harvest wake')
  })

  it('shows drop_not_ok copy and a Gap section', async () => {
    filesPayload = {
      files: [
        inboundFile({
          slug: 'filesaleblocked12345678',
          kind: 'sale',
          dropStatus: 'failed',
          dropFailureReason: 'count_mismatch',
          wait: 'drop_not_ok',
        }),
        inboundFile({
          slug: 'filegap001234567890123',
          kind: 'refund',
          importStatus: 'gap',
        }),
      ],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    await waitFor(() => {
      expect(screen.getByText(/this slice is not an import candidate/i)).toBeInTheDocument()
    })
    expect(screen.queryByText('filegap001234567890123')).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Phase' }))
    await user.click(screen.getByRole('option', { name: 'Gap' }))
    expect(await screen.findByText('filegap001234567890123')).toBeInTheDocument()
    expect(screen.getAllByText('Gap').length).toBeGreaterThan(0)
  })

  it('filters the tables by kind', async () => {
    filesPayload = {
      files: [
        inboundFile({ slug: 'filepat001234567890123', kind: 'patient' }),
        inboundFile({ slug: 'fileha0012345678901234', kind: 'hearing_aid' }),
      ],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByText('filepat001234567890123')).toBeInTheDocument()
    })
    expect(screen.getByText('fileha0012345678901234')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Kind' }))
    await user.click(screen.getByRole('option', { name: 'Hearing aid' }))
    await waitFor(() => {
      expect(screen.queryByText('filepat001234567890123')).not.toBeInTheDocument()
    })
    expect(screen.getByText('fileha0012345678901234')).toBeInTheDocument()
  })

  it('shows a connection error without inventing a closed gate', async () => {
    filesPayload = {
      files: [inboundFile({ slug: 'filepat001234567890123', kind: 'patient' })],
      truncated: false,
      listedCount: 0,
    }
    server.use(
      http.get(`${testApiBase}/api/orgs/acme/ehr-connection`, () =>
        HttpResponse.json(
          { type: '/problems/internal', title: 'Internal error', status: 500 },
          { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    expect(await screen.findByText('Could not load the connection.')).toBeInTheDocument()
    expect(screen.getByText('filepat001234567890123')).toBeInTheDocument()
    expect(screen.queryByText(/closed — waiting on a patient file/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /import pending files now/i })).toBeDisabled()
  })

  it('shows the harvest-slot sentence and queued-but-paused warning', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        pendingFileImportAt: '2026-09-15T20:00:00.000Z',
        pausedAt: '2026-09-15T19:00:00.000Z',
      },
    })
    filesPayload = {
      files: [inboundFile({ slug: 'filepat001234567890123', kind: 'patient' })],
      truncated: false,
      listedCount: 0,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    expect(await screen.findByText(/holds a harvest slot/i)).toBeInTheDocument()
    expect(screen.getByText(/queued, but auto-sync is paused/i)).toBeInTheDocument()
  })

  it('shows a consumed-history truncation banner without dropping upcoming copy', async () => {
    filesPayload = {
      files: [
        inboundFile({ slug: 'fileoldimporting1234567', kind: 'patient', importStatus: 'importing' }),
      ],
      truncated: true,
      listedCount: 812,
    }
    renderWithProviders(<FilePipelinePanel org={boundOrg} />)
    await waitFor(() => {
      expect(screen.getByText(/consumed history is truncated/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/812 consumed files/i)).toBeInTheDocument()
    expect(screen.getByText('fileoldimporting1234567')).toBeInTheDocument()
  })
})

describe('latestFilesStatusCopy', () => {
  it('says held leftovers only when the cursor is null', () => {
    expect(
      latestFilesStatusCopy([
        {
          importStatus: 'importing',
          importCursorRow: null,
          unattachedRowCount: 17,
        },
      ]),
    ).toMatch(/held \(leftovers\)/)
    expect(
      latestFilesStatusCopy([
        {
          importStatus: 'importing',
          importCursorRow: 10,
          unattachedRowCount: 0,
        },
      ]),
    ).toMatch(/still open/)
    expect(
      latestFilesStatusCopy([
        {
          importStatus: 'importing',
          importCursorRow: 10,
          unattachedRowCount: 0,
        },
      ]),
    ).not.toMatch(/held/)
  })
})
