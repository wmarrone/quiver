import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import { harvestAllNoahClinicalPatients, harvestNoahClinicalBatch } from '../noahClinicalHarvest'
import { LostOrgIngestLeaseError } from '../orgIngestLease'

function patientLookup(find: ReturnType<typeof vi.fn>) {
  return {
    find,
    createQueryBuilder() {
      const qb = {
        where() {
          return qb
        },
        andWhere() {
          return qb
        },
        orderBy() {
          return qb
        },
        getMany: () => find(),
      }
      return qb
    },
  }
}

describe('harvestAllNoahClinicalPatients', () => {
  it('loops patient batches until the round-robin cursor wraps', async () => {
    const patientsBatch1 = [
      { id: 1, ehrId: '100' },
      { id: 2, ehrId: '200' },
    ] as CdrPatient[]
    const patientsBatch2 = [{ id: 3, ehrId: '300' }] as CdrPatient[]

    const selectBatch = vi
      .fn()
      .mockResolvedValueOnce({
        patients: patientsBatch1,
        nextState: { nextPatientId: 3, fullPassCompletedAt: null },
      })
      .mockResolvedValueOnce({
        patients: patientsBatch2,
        nextState: { nextPatientId: null, fullPassCompletedAt: '2026-05-27T12:00:00.000Z' },
      })

    const harvestBatch = vi.fn().mockResolvedValue({
      stats: [],
      decodeFailures: 0,
    })

    const counts = { seen: 0, written: 0, skipped: 0 }
    const result = await harvestAllNoahClinicalPatients({
      dataSource: {} as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: {} as never,
      counts,
      actorUserId: null,
      batchSize: 2,
      selectBatch,
      harvestBatch,
    })

    expect(selectBatch).toHaveBeenCalledTimes(2)
    expect(harvestBatch).toHaveBeenCalledTimes(2)
    expect(result.patientsProcessed).toBe(3)
    expect(result.batchCount).toBe(2)
    expect(result.nextState.fullPassCompletedAt).toBe('2026-05-27T12:00:00.000Z')
  })

  it('stops the walk when onAbort throws LostOrgIngestLeaseError', async () => {
    const selectBatch = vi
      .fn()
      .mockResolvedValueOnce({
        patients: [{ id: 1, ehrId: '100' }] as CdrPatient[],
        nextState: { nextPatientId: 2, fullPassCompletedAt: null },
      })
      .mockResolvedValueOnce({
        patients: [{ id: 2, ehrId: '200' }] as CdrPatient[],
        nextState: { nextPatientId: null, fullPassCompletedAt: '2026-05-27T12:00:00.000Z' },
      })
    const harvestBatch = vi.fn().mockResolvedValue({ stats: [], decodeFailures: 0 })
    let ticks = 0
    const onAbort = () => {
      ticks++
      if (ticks > 1) throw new LostOrgIngestLeaseError(1, 'api-1')
    }

    await expect(
      harvestAllNoahClinicalPatients({
        dataSource: {} as DataSource,
        org: { id: 1 } as Org,
        run: { id: '1', actorUserId: null } as CdrIngestionRun,
        client: {} as never,
        counts: { seen: 0, written: 0, skipped: 0 },
        actorUserId: null,
        batchSize: 1,
        selectBatch,
        harvestBatch,
        onAbort,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    expect(harvestBatch).toHaveBeenCalledTimes(1)
  })

  it('fetches has_noah_data ids first, then batches the local intersection', async () => {
    const listPatients = vi.fn(async function* (opts?: { hasNoahData?: boolean }) {
      expect(opts?.hasNoahData).toBe(true)
      yield { id: 200 }
      yield { id: 300 }
    })
    const listNoahSessionsForPatient = vi.fn(() => {
      throw new Error('sessions must not run for patients absent from the filter set')
    })
    const find = vi.fn().mockResolvedValue([
      { id: 2, ehrId: '200' },
      { id: 3, ehrId: '300' },
    ])
    const harvestBatch = vi.fn().mockResolvedValue({ stats: [], decodeFailures: 0 })

    const result = await harvestAllNoahClinicalPatients({
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === CdrPatient) return patientLookup(find)
          return { find: vi.fn() }
        },
      } as unknown as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: { listPatients, listNoahSessionsForPatient } as never,
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      batchSize: 50,
      harvestBatch,
    })

    expect(listPatients).toHaveBeenCalledWith({ hasNoahData: true })
    expect(harvestBatch).toHaveBeenCalledTimes(1)
    expect(harvestBatch.mock.calls[0]![0].patients.map((p: { ehrId: string }) => p.ehrId)).toEqual([
      '200',
      '300',
    ])
    expect(listNoahSessionsForPatient).not.toHaveBeenCalled()
    expect(result.patientsProcessed).toBe(2)
    expect(result.nextState.nextPatientId).toBeNull()
  })

  it('progresses when a batchSize window of local patients has zero has_noah_data matches', async () => {
    const listPatients = vi.fn(async function* () {
      yield { id: 999 }
    })
    const harvestBatch = vi.fn()
    const find = vi.fn().mockResolvedValue([])

    const result = await harvestAllNoahClinicalPatients({
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === CdrPatient) return patientLookup(find)
          return { find: vi.fn() }
        },
      } as unknown as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: { listPatients, listNoahSessionsForPatient: vi.fn() } as never,
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      batchSize: 50,
      harvestBatch,
    })

    expect(find).toHaveBeenCalled()
    expect(harvestBatch).not.toHaveBeenCalled()
    expect(result.patientsProcessed).toBe(0)
    expect(result.batchCount).toBe(0)
    expect(result.nextState.nextPatientId).toBeNull()
    expect(result.nextState.fullPassCompletedAt).toEqual(expect.any(String))
  })
})

describe('harvestNoahClinicalBatch', () => {
  it('does not swallow LostOrgIngestLeaseError as a per-patient failure', async () => {
    let ticks = 0
    const onAbort = () => {
      ticks++
      if (ticks > 1) throw new LostOrgIngestLeaseError(1, 'api-1')
    }

    await expect(
      harvestNoahClinicalBatch({
        dataSource: {} as DataSource,
        org: { id: 1 } as Org,
        run: { id: '1', actorUserId: null } as CdrIngestionRun,
        client: {} as never,
        patients: [
          { id: 1, ehrId: null },
          { id: 2, ehrId: '200' },
        ] as CdrPatient[],
        counts: { seen: 0, written: 0, skipped: 0 },
        actorUserId: null,
        onAbort,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })
})
