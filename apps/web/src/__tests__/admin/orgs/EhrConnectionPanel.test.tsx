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
    },
    ingestRunning: false,
    metadataHydratedAt: null,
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
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)

    await waitFor(() => {
      expect(screen.getByText(/re-test required/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/paused/i)).toBeInTheDocument()
    expect(screen.getByText(/consecutive_failures/i)).toBeInTheDocument()

    const bringCurrent = await screen.findByRole('button', { name: /bring current/i })
    expect(bringCurrent).toBeDisabled()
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

  it('labels scheduled vs operator runs and shows interrupted status', async () => {
    runsPayload = [
      runSummary({
        slug: 'sched',
        status: 'interrupted',
        sourceRef: 'suno-scheduled-incremental',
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
    expect(screen.getByText('Operator')).toBeInTheDocument()
  })

  it('queues a full resync after confirm and PATCHes pendingFullResync true', async () => {
    let patchBody: { pendingFullResync?: boolean } | undefined
    server.use(
      http.patch(`${testApiBase}/api/orgs/acme/ehr-connection/full-resync`, async ({ request }) => {
        patchBody = (await request.json()) as { pendingFullResync?: boolean }
        connectionPayload = connection({
          autoSync: {
            ...connection().autoSync!,
            pendingFullResyncAt: '2026-08-29T23:00:00.000Z',
            nextDueAt: '2026-08-29T23:00:00.000Z',
          },
        })
        return HttpResponse.json(connectionPayload)
      }),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /queue full resync on next scheduled run/i }),
      ).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /queue full resync on next scheduled run/i }))
    expect(screen.getByText(/does not run on the API/i)).toBeInTheDocument()
    expect(screen.getByText(/due now/i)).toBeInTheDocument()
    expect(screen.getByText(/watermarked residual patient and visit/i)).toBeInTheDocument()
    expect(screen.getByText(/policy, device, and sale-item still wait/i)).toBeInTheDocument()
    expect(screen.getByText(/cancel if you are not waiting on a file/i)).toBeInTheDocument()
    expect(screen.queryByText(/patient, visit, and sale-item/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/ignore watermarks/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/walk every patient/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/many hours/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/block other orgs/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^queue full resync$/i }))
    await waitFor(() => {
      expect(patchBody).toEqual({ pendingFullResync: true })
    })
    expect(toast.success).toHaveBeenCalledWith('Full resync queued for the next scheduled harvest')
  })

  it('shows queued-but-paused and cancels the queued full resync', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        pausedAt: '2026-08-22T00:00:00.000Z',
        pauseReason: 'consecutive_failures',
        pendingFullResyncAt: '2026-08-23T17:55:00.000Z',
        nextDueAt: null,
      },
    })
    let patchBody: { pendingFullResync?: boolean } | undefined
    server.use(
      http.patch(`${testApiBase}/api/orgs/acme/ehr-connection/full-resync`, async ({ request }) => {
        patchBody = (await request.json()) as { pendingFullResync?: boolean }
        connectionPayload = connection({
          autoSync: {
            ...connection().autoSync!,
            pendingFullResyncAt: null,
          },
        })
        return HttpResponse.json(connectionPayload)
      }),
    )
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/queued, but auto-sync is paused/i)).toBeInTheDocument()
    })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /cancel queued full resync/i }))
    expect(screen.getByText(/stops the due-now loop/i)).toBeInTheDocument()
    expect(screen.getByText(/ordinary interval/i)).toBeInTheDocument()
    expect(screen.queryByText(/patients not yet walked/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /yes, cancel queue/i }))
    await waitFor(() => {
      expect(patchBody).toEqual({ pendingFullResync: false })
    })
  })

  it('attended Full names the practice and does not promise an ungated sale-item sweep', async () => {
    renderWithProviders(<EhrConnectionPanel org={org} />)
    const user = userEvent.setup()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^full resync$/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /^full resync$/i }))
    expect(screen.getByText(/full resync acme audiology/i)).toBeInTheDocument()
    expect(screen.getByText(/recovery for acme audiology/i)).toBeInTheDocument()
    expect(screen.getByText(/hours at ~200k/i)).toBeInTheDocument()
    expect(screen.getByText(/wait until the first patient csv/i)).toBeInTheDocument()
    expect(screen.getByText(/sale-item service-date sweep/i)).toBeInTheDocument()
  })

  it('card blurb says Bring current is watermarked residual and queued work is not a 6-hour walk', async () => {
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/watermarked residual \(not a roster walk\)/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/not a 6-hour walk/i)).toBeInTheDocument()
  })

  it('queued status line does not describe a multi-hour unwatermarked walk', async () => {
    connectionPayload = connection({
      autoSync: {
        ...connection().autoSync!,
        pendingFullResyncAt: '2026-08-23T17:55:00.000Z',
      },
    })
    renderWithProviders(<EhrConnectionPanel org={org} />)
    await waitFor(() => {
      expect(screen.getByText(/full resync queued/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/minutes, not a multi-hour roster walk/i)).toBeInTheDocument()
    expect(screen.getByText(/cancel if you are not waiting on a patient csv/i)).toBeInTheDocument()
    expect(screen.queryByText(/ignore watermarks/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/many hours/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/other orgs wait/i)).not.toBeInTheDocument()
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

  it('disables queue when auto-sync is off, paused, or re-test is required', async () => {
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
      expect(
        screen.getByRole('button', { name: /queue full resync on next scheduled run/i }),
      ).toBeDisabled()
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
