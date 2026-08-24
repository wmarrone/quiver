import { EhrConnectionPanel } from '@/components/admin/orgs/EhrConnectionPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import type { CdrIngestionRunSummary, OrgEhrConnectionResponse, OrgResponse } from '@quiver/types'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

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
    },
    ingestRunning: false,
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
})
