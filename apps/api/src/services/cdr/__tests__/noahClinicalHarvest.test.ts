import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import { harvestAllNoahClinicalPatients } from '../noahClinicalHarvest'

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
})
