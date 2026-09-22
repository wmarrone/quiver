import { describe, expect, it } from 'vitest'
import {
  capPatientMeasurePatientsForSummary,
  estimateNoahResponseBytes,
  flattenNoahActions,
  PATIENT_MEASURE_PATIENTS_CAP,
  selectNoahClinicalPatientBatch,
} from '../noahClinicalHarvest'
import type { CdrPatient } from '../../../entities/CdrPatient'

describe('flattenNoahActions', () => {
  it('reads noah_actions', () => {
    const flat = flattenNoahActions([
      { id: 1, noah_actions: [{ id: 10, data_type: 1, action_date: '2026-01-01T00:00:00Z' }] },
    ])
    expect(flat).toHaveLength(1)
    expect(flat[0]?.action).toMatchObject({ id: 10 })
  })

  it('reads noahActions camelCase', () => {
    const flat = flattenNoahActions([
      { id: 1, noahActions: [{ id: 11, data_type: 3, action_date: '2026-01-02T00:00:00Z' }] },
    ])
    expect(flat).toHaveLength(1)
    expect(flat[0]?.action).toMatchObject({ id: 11 })
  })
})

describe('estimateNoahResponseBytes', () => {
  it('scales with action count', () => {
    const small = estimateNoahResponseBytes([{ noah_actions: [{ id: 1 }] }])
    const large = estimateNoahResponseBytes([
      { noah_actions: Array.from({ length: 100 }, (_, i) => ({ id: i })) },
    ])
    expect(large).toBeGreaterThan(small)
  })
})

describe('selectNoahClinicalPatientBatch', () => {
  const eligible = [
    { id: 1, ehrId: 'a' },
    { id: 50, ehrId: 'b' },
    { id: 100, ehrId: 'c' },
  ] as CdrPatient[]

  it('batches the filtered set and wraps nextPatientId on that set', () => {
    const first = selectNoahClinicalPatientBatch(eligible, { nextPatientId: null, fullPassCompletedAt: null }, 2)
    expect(first.patients.map((p) => p.id)).toEqual([1, 50])
    expect(first.nextState.nextPatientId).toBe(100)
    const second = selectNoahClinicalPatientBatch(eligible, first.nextState, 2)
    expect(second.patients.map((p) => p.id)).toEqual([100])
    expect(second.nextState.nextPatientId).toBeNull()
  })
})

describe('capPatientMeasurePatientsForSummary', () => {
  it('keeps the first 50 and reports omitted', () => {
    const stats = Array.from({ length: PATIENT_MEASURE_PATIENTS_CAP + 3 }, (_, i) => i)
    const capped = capPatientMeasurePatientsForSummary(stats)
    expect(capped.patients).toHaveLength(50)
    expect(capped.omitted).toBe(3)
  })
})
