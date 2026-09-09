import { describe, expect, it, vi } from 'vitest'
import { CdrPatient } from '../../../../entities/CdrPatient'
import { applyFeedRow } from '../applyFeedRow'

const upsert = vi.fn()
const applyDual = vi.fn()

vi.mock('../../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: (...args: unknown[]) => upsert(...args),
}))

vi.mock('../../ingestGraph/applyDualWrittenFact', () => ({
  applyDualWrittenFact: (...args: unknown[]) => applyDual(...args),
}))

function manager(existing: { deactivatedAt: Date | null } | null) {
  return {
    getRepository: () => ({
      findOne: async () => existing,
    }),
  }
}

describe('applyFeedRow hash replay', () => {
  it('same-hash replay is a no-op; a later discarded_at hash still applies', async () => {
    upsert.mockReset()
    applyDual.mockReset()
    upsert.mockResolvedValueOnce({ captureId: '1', wasNew: false })

    const replay = await applyFeedRow({
      manager: manager({ deactivatedAt: null }) as never,
      entity: CdrPatient,
      dual: 'patient',
      captureKind: 'patient_feed',
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      ehrId: '522376',
      hash: { hex: 'aaa', hashVersion: 1 },
      rawPayload: { patient_id: '522376' },
      incoming: { ehrId: '522376', givenName: 'Ada', deactivatedAt: null },
    })
    expect(replay).toEqual({ wasNewCapture: false, applied: false })
    expect(applyDual).not.toHaveBeenCalled()

    upsert.mockResolvedValueOnce({ captureId: '2', wasNew: true })
    applyDual.mockResolvedValueOnce(undefined)
    const tombstone = new Date('2026-09-07T04:01:55.000Z')
    const later = await applyFeedRow({
      manager: manager({ deactivatedAt: null }) as never,
      entity: CdrPatient,
      dual: 'patient',
      captureKind: 'patient_feed',
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      ehrId: '522376',
      hash: { hex: 'bbb', hashVersion: 1 },
      rawPayload: { patient_id: '522376', patient_discarded_at: '2026-09-07 04:01:55.000000+00:00' },
      incoming: { ehrId: '522376', givenName: 'Ada', deactivatedAt: tombstone },
    })
    expect(later).toEqual({ wasNewCapture: true, applied: true })
    expect(applyDual).toHaveBeenCalledTimes(1)
    expect(applyDual.mock.calls[0]![0]!.incoming.deactivatedAt).toEqual(tombstone)
  })
})
