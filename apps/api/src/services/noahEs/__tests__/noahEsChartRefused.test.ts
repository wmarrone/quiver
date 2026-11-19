import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import { NoahKbExportPatientResolver } from '../../../cdr/adapters/suno/noahKbExportPatientResolve'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../../cdr/adapters/noahEs/noahEsLimits'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import { NoahEsHarvestService } from '../NoahEsHarvestService'
import { emptyNoahEsHarvestCounts, runNoahEsBackfill } from '../noahEsHarvestLoop'

const upsertCapture = vi.hoisted(() =>
  vi.fn(async (_manager: unknown, _input: unknown) => ({
    captureId: '9',
    wasNew: true as boolean,
    slug: 'chartslug0123456789ab',
  })),
)

vi.mock('../../cdr/CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: (manager: unknown, input: unknown) => upsertCapture(manager, input),
  supersedePriorNoahEsCaptures: async () => undefined,
}))

const GUID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const NAME_MARKER = 'CHART_NAME_MARKER_DO_NOT_LOG'

/** Three strings at the per-string cap: each is kept, the whole chart is over the 16 MiB total. */
function oversizedChart(): Record<string, unknown> {
  const chunk = 'h'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES)
  return {
    patientId: GUID,
    firstName: NAME_MARKER,
    lastName: NAME_MARKER,
    a: chunk,
    b: chunk,
    c: chunk,
  }
}

function setup() {
  const saved: unknown[] = []
  const manager = {
    query: async () => [],
    getRepository: () => ({
      findOne: async () => null,
      create: (value: Record<string, unknown>) => Object.assign(new CdrPatient(), value),
      save: async (value: unknown) => {
        saved.push(value)
        return value
      },
      update: async () => undefined,
    }),
  } as unknown as EntityManager
  const dataSource = {
    query: async () => [],
    transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => fn(manager),
  } as unknown as DataSource
  const harvest = new NoahEsHarvestService({
    dataSource,
    connections: {} as never,
    api: {} as never,
  })
  return { saved, harvest }
}

async function persist(chart: unknown, resolver = new NoahKbExportPatientResolver([])) {
  const { saved, harvest } = setup()
  const counts = emptyNoahEsHarvestCounts()
  const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    const handling = await harvest.persistPatient({
      org: { id: 3 } as Org,
      run: { id: '11' } as CdrIngestionRun,
      resolver,
      noahEs: 1,
      chart,
      counts,
      patients: new Map(),
    })
    return { handling, saved, counts, logged: JSON.stringify(spy.mock.calls) }
  } finally {
    spy.mockRestore()
  }
}

describe('a refused chart for a brand-new patient guid', () => {
  it('records the rejection on the capture and creates no patient record', async () => {
    upsertCapture.mockClear()
    const { handling, saved, counts, logged } = await persist(oversizedChart())

    expect(handling).toEqual({ kind: 'refused' })
    expect(saved).toHaveLength(0)

    expect(upsertCapture).toHaveBeenCalledTimes(1)
    const stored = upsertCapture.mock.calls[0]?.[1] as {
      rawPayload: unknown
      parseRejections?: Array<{ reason: string }>
    }
    expect(stored.rawPayload).toBeNull()
    expect(stored.parseRejections?.some((row) => row.reason === 'over_capture_total_cap')).toBe(
      true,
    )
    expect(counts.parseRejected.over_capture_total_cap).toBe(1)
    expect(logged).toContain('over_capture_total_cap')
    expect(logged).not.toContain(NAME_MARKER)
  })

  it('still creates the patient when the same chart is within the cap', async () => {
    upsertCapture.mockClear()
    const { handling, saved } = await persist({
      patientId: GUID,
      firstName: 'Ada',
      lastName: 'Lovelace',
      birthDate: '1973-10-04T00:00:00',
    })
    expect(handling).toEqual({ kind: 'actions', match: 'created' })
    expect(saved).toHaveLength(1)
  })

  it('does not create a patient for an existing guid either, and keeps reading its actions', async () => {
    upsertCapture.mockClear()
    const existing = Object.assign(new CdrPatient(), {
      id: 7,
      orgId: 3,
      ehrSystem: 1,
      noahPatientGuid: GUID,
      givenName: 'Ada',
      familyName: 'Lovelace',
    })
    const { handling, saved } = await persist(
      oversizedChart(),
      new NoahKbExportPatientResolver([existing]),
    )
    expect(handling).toEqual({ kind: 'actions', match: 'guid' })
    expect(saved).toHaveLength(0)
  })

  it('counts a refused chart as a failed patient and reads no actions for it', async () => {
    const listSessions = vi.fn(async () => ({ kind: 'ok' as const, items: [] }))
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'run',
      grantedDataTypes: new Set([1]),
      idempotencyKey: () => 'refused-chart-key-0000000',
      searchPatients: async () => [{ patientId: GUID }],
      listSessions,
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'refused' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(listSessions).not.toHaveBeenCalled()
    expect(result.counts.patientsFailed).toBe(1)
    expect(result.counts.patientsCreated).toBe(0)
    expect(result.status).toBe('failed')
  })
})
