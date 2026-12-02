import { EhrConnectionPanel } from '@/components/admin/orgs/EhrConnectionPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import type { CdrIngestionRunSummary, OrgEhrConnectionResponse, OrgResponse } from '@quiver/types'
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

const org: OrgResponse = {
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

const emptyCounts = {
  clinic: 0,
  ehr_user: 0,
  appointment_type: 0,
  tag: 0,
  managed_care_plan: 0,
  referral_source: 0,
  patient: 0,
  patient_policy: 0,
  visit: 0,
  device: 0,
  noah_clinical: 0,
  invoice: 0,
  line_item: 0,
  payment: 0,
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
      nextDueAt: '2026-08-23T20:00:00.000Z',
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

function runSummary(overrides: Partial<CdrIngestionRunSummary> = {}): CdrIngestionRunSummary {
  return {
    slug: 'run1',
    status: 'succeeded',
    startedAt: '2026-08-23T12:00:00.000Z',
    finishedAt: '2026-08-23T12:05:00.000Z',
    recordsSeen: 1,
    recordsWritten: 1,
    recordsSkipped: 0,
    importMechanismKey: 'api_harvest',
    sourceRef: 'suno-incremental-sync',
    countsByKind: emptyCounts,
    countsSeenByKind: emptyCounts,
    countsCreatedByKind: emptyCounts,
    countsUpdatedByKind: emptyCounts,
    kindErrors: [],
    appointmentWindows: null,
    patientMeasurePatients: [],
    noahKbImport: null,
    fatal: null,
    ...overrides,
  }
}

let connectionPayload = connection()
let runsPayload: CdrIngestionRunSummary[] = []

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme/ehr-connection`, () =>
    HttpResponse.json(connectionPayload),
  ),
  http.get(`${testApiBase}/api/orgs/acme/ehr-connection/runs`, () =>
    HttpResponse.json({ items: runsPayload }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  connectionPayload = connection()
  runsPayload = []
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.message).mockClear()
})
afterAll(() => server.close())

describe('EhrConnectionPanel scheduled sync UI', () => {
  it('shows paused and re-test banners; disables sync while ingestRunning', async () => {
    connectionPayload = connection({
      ingestRunning: true,
      autoSync: {
        enabled: true,
        intervalMinutes: 120,
        effectiveIntervalMinutes: 120,
        nextDueAt: null,
        pausedAt: '2026-08-22T00:00:00.000Z',
        pauseReason: 'consecutive_failures',
        lastScheduledSuccessAt: null,
        lastScheduledFinishedAt: '2026-08-22T00:00:00.000Z',
        retestRequired: true,
        pendingFullResyncAt: null,
        pendingFileImportAt: null,
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)

    await waitFor(() => {
      expect(screen.getByText(/re-test required/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/paused after consecutive scheduled failures/i)).toBeInTheDocument()
    expect(screen.getByText(/consecutive_failures/i)).toBeInTheDocument()

    const refresh = await screen.findByRole('button', { name: /refresh api data/i })
    expect(refresh).toBeDisabled()
    expect(screen.getByRole('button', { name: /hydrate metadata/i })).toBeDisabled()
  })

  it('clears ingest-running spinners after the connection poll sees the run finished', async () => {
    connectionPayload = connection({ ingestRunning: true })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const hydrate = await screen.findByRole('button', { name: /hydrate metadata/i })
    expect(hydrate).toBeDisabled()
    connectionPayload = connection({
      ingestRunning: false,
      metadataHydratedAt: '2026-08-31T18:00:00.000Z',
    })
    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /hydrate metadata/i })).toBeEnabled()
      },
      { timeout: 5000 },
    )
    expect(screen.getByText(/last metadata hydrate/i)).toBeInTheDocument()
  })

  it('shows Hydrate metadata after Test and last-hydrate readout when set', async () => {
    connectionPayload = connection({
      metadataHydratedAt: '2026-08-30T15:00:00.000Z',
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /test connection/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /hydrate metadata/i })).toBeInTheDocument()
    expect(screen.getByText(/last metadata hydrate/i)).toBeInTheDocument()
    expect(screen.getByText(/not patients/i)).toBeInTheDocument()
  })

  it('Save interval PATCHes a boolean enabled even when GET returned MySQL 1', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        enabled: 1 as unknown as true,
      },
    })
    let patchBody: { enabled: unknown; intervalMinutes: unknown } | undefined
    server.use(
      http.patch(`${testApiBase}/api/orgs/acme/ehr-connection/auto-sync`, async ({ request }) => {
        patchBody = (await request.json()) as { enabled: unknown; intervalMinutes: unknown }
        return HttpResponse.json(connectionPayload)
      }),
    )

    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save interval/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /save interval/i }))

    await waitFor(() => {
      expect(patchBody).toEqual({ enabled: true, intervalMinutes: null })
    })
    expect(typeof patchBody?.enabled).toBe('boolean')
  })

  it('labels scheduled, visit-window Tier 2 / Catch-up, and operator runs and shows interrupted status', async () => {
    runsPayload = [
      runSummary({
        slug: 'sched',
        status: 'interrupted',
        sourceRef: 'suno-scheduled-incremental',
      }),
      runSummary({
        slug: 'vw-tier2',
        status: 'succeeded',
        sourceRef: 'suno-visit-window-tier2',
      }),
      runSummary({
        slug: 'vw-catchup',
        status: 'succeeded',
        sourceRef: 'suno-visit-window-catch-up',
      }),
      runSummary({
        slug: 'op',
        status: 'succeeded',
        sourceRef: 'suno-incremental-sync',
      }),
    ]
    renderWithProviders(<EhrConnectionPanel org={org} />)

    await waitFor(() => {
      expect(screen.getByText('interrupted')).toBeInTheDocument()
    })
    expect(screen.getByText('Scheduled')).toBeInTheDocument()
    expect(screen.getByText('Visit window')).toBeInTheDocument()
    expect(screen.getByText('Visit window (catch-up)')).toBeInTheDocument()
    expect(screen.getByText('Operator')).toBeInTheDocument()
    expect(screen.getByText(/06:00–21:00 Chicago/i)).toBeInTheDocument()
    expect(screen.queryByText(/08:00–18:00/i)).not.toBeInTheDocument()
  })

  it('explains each on-demand sync action without squeezing copy beside the buttons', async () => {
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /refresh api data/i })).toBeInTheDocument()
    })
    expect(
      screen.getByText(/nightly practice files apply on the scheduled tick/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/does not import practice files/i)).toBeInTheDocument()
    expect(screen.getByText(/attended recovery for this practice/i)).toBeInTheDocument()
    expect(screen.getByText(/visits only, from a chosen date through today/i)).toBeInTheDocument()
    expect(screen.getByText(/noah sessions for every synced patient/i)).toBeInTheDocument()
    expect(screen.getByText(/it is not one of these buttons/i)).toBeInTheDocument()
    expect(screen.getByText(/some api kinds failed after writes/i)).toBeInTheDocument()
    expect(
      screen.queryByText(/refresh api data pulls watermarked api residual/i),
    ).not.toBeInTheDocument()
  })

  it('queues Import pending files now after confirm and PATCHes pendingFileImport true', async () => {
    let patchBody: { pendingFileImport?: boolean } | undefined
    server.use(
      http.patch(
        `${testApiBase}/api/orgs/acme/ehr-connection/pending-file-import`,
        async ({ request }) => {
          patchBody = (await request.json()) as { pendingFileImport?: boolean }
          connectionPayload = connection({
            autoSync: {
              ...connection().autoSync!,
              pendingFileImportAt: '2026-08-29T23:00:00.000Z',
              nextDueAt: '2026-08-29T23:00:00.000Z',
            },
          })
          return HttpResponse.json(connectionPayload)
        },
      ),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /import pending files now/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /import pending files now/i }))
    expect(screen.getByText(/does not import instantly/i)).toBeInTheDocument()
    expect(screen.getByText(/up to ~30 minutes/i)).toBeInTheDocument()
    expect(screen.getByText(/can run hours/i)).toBeInTheDocument()
    expect(screen.getByText(/on the next wake after a long one/i)).toBeInTheDocument()
    expect(screen.queryByText(/then refreshes API residual/i)).not.toBeInTheDocument()
    expect(screen.getByText(/enabling scheduled sync is not enough/i)).toBeInTheDocument()
    expect(screen.getByText(/does not abort an in-flight/i)).toBeInTheDocument()
    const confirms = screen.getAllByRole('button', { name: /import pending files now/i })
    await user.click(confirms[confirms.length - 1]!)
    await waitFor(() => {
      expect(patchBody).toEqual({ pendingFileImport: true })
    })
    expect(toast.success).toHaveBeenCalledWith('File import queued for the next harvest wake')
  })

  it('shows queued-but-paused and cancels the queued file import', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        pausedAt: '2026-08-22T00:00:00.000Z',
        pauseReason: 'consecutive_failures',
        pendingFileImportAt: '2026-08-23T17:55:00.000Z',
        nextDueAt: null,
      },
    })
    let patchBody: { pendingFileImport?: boolean } | undefined
    server.use(
      http.patch(
        `${testApiBase}/api/orgs/acme/ehr-connection/pending-file-import`,
        async ({ request }) => {
          patchBody = (await request.json()) as { pendingFileImport?: boolean }
          connectionPayload = connection({
            autoSync: {
              ...connection().autoSync!,
              pendingFileImportAt: null,
            },
          })
          return HttpResponse.json(connectionPayload)
        },
      ),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/queued, but auto-sync is paused/i)).toBeInTheDocument()
    })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /cancel file import queue/i }))
    expect(screen.getByText(/does not abort a drain that is already running/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /yes, cancel queue/i }))
    await waitFor(() => {
      expect(patchBody).toEqual({ pendingFileImport: false })
    })
  })

  it('break-glass dialog names the practice', async () => {
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /break-glass full harvest/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /break-glass full harvest/i }))
    expect(screen.getByText(/break-glass full harvest acme audiology/i)).toBeInTheDocument()
    expect(screen.getByText(/recovery for acme audiology/i)).toBeInTheDocument()
    expect(screen.getByText(/hours at ~200k/i)).toBeInTheDocument()
    expect(screen.getByText(/wait until the first patient csv/i)).toBeInTheDocument()
    expect(screen.getByText(/sale-item service-date sweep/i)).toBeInTheDocument()
  })

  it('removes Bring current and Queue full resync; Refresh is disabled while the gate is closed', async () => {
    connectionPayload = connection({ patientCsvImportedAt: null })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /refresh api data/i })).toBeDisabled()
    })
    expect(screen.getByText(/patient csv has not been imported yet/i)).toBeInTheDocument()
    expect(screen.getByText(/overnight \/ weekend \/ ungated interval/i)).toBeInTheDocument()
    expect(screen.getAllByText(/next job we expect/i).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /bring current/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /queue full resync/i })).not.toBeInTheDocument()
  })

  it('queued file-import copy says hours, harvest slot, and cancel does not abort in-flight', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        pendingFileImportAt: '2026-08-23T17:55:00.000Z',
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/file import queued/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/up to ~30 minutes to start/i)).toBeInTheDocument()
    expect(screen.getByText(/can run hours/i)).toBeInTheDocument()
    expect(screen.getByText(/holds a harvest slot/i)).toBeInTheDocument()
    expect(screen.getByText(/does not abort an in-flight drain/i)).toBeInTheDocument()
    expect(screen.queryByText(/ignore watermarks/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /refresh api data/i })).toBeDisabled()
  })

  it('pipeline empty copy is waiting on tonight’s drop; error copy is not that empty state', async () => {
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/no practice files yet — waiting on tonight/i)).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: /open file pipeline/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/file-pipeline',
    )
    connectionPayload = connection({
      pipeline: { files: [], error: 'Could not load practice files' },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText('Could not load practice files')).toBeInTheDocument()
    })
  })

  it('pipeline strip shows N of M latest files still pending and links to file pipeline', async () => {
    connectionPayload = connection({
      pipeline: {
        files: [
          {
            slug: 'fileha0012345678901234',
            kind: 'hearing_aid',
            status: 'ok',
            dropStatus: 'ok',
            importStatus: null,
            rowCount: 2,
            appliedRowCount: null,
            deferredRowCount: null,
            rowErrorCount: null,
            unattachedRowCount: null,
            importCursorRow: null,
            minSourceUpdatedAt: null,
            maxSourceUpdatedAt: null,
            importedAt: null,
            wait: 'patient_gate_closed',
          },
          {
            slug: 'filepat001234567890123',
            kind: 'patient',
            status: 'ok',
            dropStatus: 'ok',
            importStatus: 'consumed',
            rowCount: 10,
            appliedRowCount: 10,
            deferredRowCount: 0,
            rowErrorCount: 0,
            unattachedRowCount: 0,
            importCursorRow: null,
            minSourceUpdatedAt: null,
            maxSourceUpdatedAt: null,
            importedAt: '2026-09-15T08:00:00.000Z',
            wait: null,
          },
        ],
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/1 of 2 latest files not started/i)).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: /open file pipeline/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/file-pipeline',
    )
    expect(screen.queryByText('fileha0012345678901234')).not.toBeInTheDocument()
    expect(screen.queryByText(/phase 5b/i)).not.toBeInTheDocument()
  })

  it('toasts the 422 title when clinical measures sync is ungated', async () => {
    server.use(
      http.post(`${testApiBase}/api/orgs/acme/ehr-connection/sync-clinical-measures`, () =>
        HttpResponse.json(
          {
            type: '/problems/validation-failed',
            title: 'Patient CSV has not been imported',
            status: 422,
          },
          { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /sync all clinical measures/i })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: /sync all clinical measures/i }))
    await user.click(screen.getByRole('button', { name: /start sync/i }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Patient CSV has not been imported')
    })
    expect(screen.getByRole('button', { name: /start sync/i })).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('disables Import pending when auto-sync is off, paused, or re-test is required', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        enabled: false,
        retestRequired: true,
        pausedAt: '2026-08-22T00:00:00.000Z',
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /import pending files now/i })).toBeDisabled()
    })
  })
})

describe('EhrConnectionPanel last-test probes', () => {
  it('shows lastTest.error when the last test failed', async () => {
    connectionPayload = connection({
      lastTest: {
        at: '2026-08-20T00:00:00.000Z',
        status: 'failed',
        error: 'Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)',
      },
      autoSync: { ...connection().autoSync!, enabled: false, retestRequired: true },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(
        screen.getByText('Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)'),
      ).toBeInTheDocument()
    })
    expect(screen.getByText('failed')).toBeInTheDocument()
  })

  it('shows an unbound practice card and keeps enable auto-sync disabled', async () => {
    connectionPayload = connection({
      lastTest: {
        at: '2026-08-20T00:00:00.000Z',
        status: 'unbound',
        error:
          'Suno practice 1333 — Hub Hearing (us/central). Enter this id as the org EHR practice id, then Test connection again.',
        practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
      },
      autoSync: { ...connection().autoSync!, enabled: false, retestRequired: true },
    })
    renderWithProviders(<EhrConnectionPanel org={{ ...org, ehrPracticeId: null }} />)
    await waitFor(() => {
      expect(screen.getByText('1333')).toBeInTheDocument()
    })
    expect(screen.getByText('Name: Hub Hearing')).toBeInTheDocument()
    expect(screen.getByText('Timezone: us/central')).toBeInTheDocument()
    const badge = screen.getByText('unbound')
    expect(badge.className).toMatch(/bg-secondary/)
    expect(badge.className).not.toMatch(/bg-destructive/)
    expect(screen.getByRole('switch')).toBeDisabled()
  })

  it('toasts ApiError.detail on 502 and refreshes last test after settle', async () => {
    connectionPayload = connection({ lastTest: null })
    server.use(
      http.post(`${testApiBase}/api/orgs/acme/ehr-connection/test`, () => {
        connectionPayload = connection({
          lastTest: {
            at: '2026-08-29T00:00:00.000Z',
            status: 'failed',
            error: 'Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)',
          },
        })
        return HttpResponse.json(
          {
            type: '/problems/upstream-error',
            title: 'Connection test failed',
            status: 502,
            detail: 'Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)',
          },
          { status: 502, headers: { 'Content-Type': 'application/problem+json' } },
        )
      }),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /test connection/i })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: /test connection/i }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)',
      )
    })
    await waitFor(() => {
      expect(
        screen.getByText('Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)'),
      ).toBeInTheDocument()
    })
  })

  it('toasts the Suno practice card on unbound without treating it as an error', async () => {
    server.use(
      http.post(`${testApiBase}/api/orgs/acme/ehr-connection/test`, () =>
        HttpResponse.json({
          status: 'unbound',
          practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
          probes: { clinic: { ok: true }, staff: { ok: true }, patient: { ok: true } },
        }),
      ),
    )
    renderWithProviders(<EhrConnectionPanel org={{ ...org, ehrPracticeId: null }} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /test connection/i })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: /test connection/i }))
    await waitFor(() => {
      expect(toast.message).toHaveBeenCalledWith(expect.stringContaining('1333'))
    })
    expect(toast.error).not.toHaveBeenCalled()
  })
})
