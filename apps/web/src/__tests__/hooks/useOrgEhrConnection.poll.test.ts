import { describe, expect, it } from 'vitest'
import type { OrgEhrConnectionResponse } from '@quiver/types'
import {
  orgEhrConnectionRefetchInterval,
  orgEhrConnectionRunsRefetchInterval,
  shouldInvalidateOrgEhrInboundFiles,
} from '@/hooks/useOrgEhrConnection'

function connection(
  overrides: Partial<OrgEhrConnectionResponse> = {},
): OrgEhrConnectionResponse {
  return {
    bearerTokenConfigured: true,
    bearerTokenPreview: null,
    bearerTokenRotatedAt: null,
    lastTest: null,
    lastSync: null,
    appointmentsHarvestState: null,
    patientMeasuresHarvestState: null,
    incrementalHarvestState: null,
    autoSync: {
      enabled: true,
      intervalMinutes: null,
      effectiveIntervalMinutes: 240,
      nextDueAt: null,
      pausedAt: null,
      pauseReason: null,
      lastScheduledSuccessAt: null,
      lastScheduledFinishedAt: null,
      retestRequired: false,
      pendingFullResyncAt: null,
      pendingFileImportAt: '2026-08-23T17:55:00.000Z',
    },
    ingestRunning: false,
    metadataHydratedAt: null,
    patientCsvImportedAt: null,
    pipeline: { files: [] },
    ...overrides,
  }
}

describe('org EHR poll intervals', () => {
  it('polls the connection every 15s while the file-import flag is set and not running', () => {
    expect(orgEhrConnectionRefetchInterval(connection())).toBe(15_000)
    expect(orgEhrConnectionRefetchInterval(connection({ ingestRunning: true }))).toBe(2000)
    expect(
      orgEhrConnectionRefetchInterval(
        connection({
          autoSync: { ...connection().autoSync!, pendingFileImportAt: null },
        }),
      ),
    ).toBe(false)
  })

  it('polls runs every 15s while the file-import flag is set, even when no run is running', () => {
    expect(orgEhrConnectionRunsRefetchInterval([], connection())).toBe(15_000)
    expect(
      orgEhrConnectionRunsRefetchInterval([{ status: 'running' }], connection()),
    ).toBe(2000)
    expect(
      orgEhrConnectionRunsRefetchInterval(
        [{ status: 'succeeded' }],
        connection({
          autoSync: { ...connection().autoSync!, pendingFileImportAt: null },
        }),
      ),
    ).toBe(false)
  })

  it('invalidates inbound files when ingest starts, goes idle, or the due-now flag clears', () => {
    const idle = connection({
      ingestRunning: false,
      autoSync: { ...connection().autoSync!, pendingFileImportAt: null },
    })
    const queued = connection()
    const running = connection({ ingestRunning: true })
    expect(shouldInvalidateOrgEhrInboundFiles(undefined, running)).toBe(false)
    expect(shouldInvalidateOrgEhrInboundFiles(idle, running)).toBe(true)
    expect(shouldInvalidateOrgEhrInboundFiles(running, idle)).toBe(true)
    expect(shouldInvalidateOrgEhrInboundFiles(queued, idle)).toBe(true)
    expect(shouldInvalidateOrgEhrInboundFiles(idle, idle)).toBe(false)
  })
})
