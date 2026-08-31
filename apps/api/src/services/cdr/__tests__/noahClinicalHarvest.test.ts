import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import { harvestAllNoahClinicalPatients, harvestNoahClinicalBatch } from '../noahClinicalHarvest'
import { LostOrgIngestLeaseError } from '../orgIngestLease'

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
