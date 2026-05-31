import { describe, expect, it } from 'vitest'
import {
  parseHarvestState,
  mergeAppointmentsState,
  mergePatientMeasuresState,
} from '../harvestState'

describe('harvestState', () => {
  it('parseHarvestState extracts appointments and preserves unknown sibling keys', () => {
    const parsed = parseHarvestState({
      appointments: {
        forwardThroughMoment: '2026-01-01T00:00:00.000Z',
        backfillFromMoment: '2025-07-01T00:00:00.000Z',
        backfillCompletedAt: null,
      },
      patients: { cursor: 'abc' },
    })
    expect(parsed.appointments?.forwardThroughMoment).toBe('2026-01-01T00:00:00.000Z')
    expect(parsed.patients).toEqual({ cursor: 'abc' })
  })

  it('parseHarvestState returns empty object for invalid input', () => {
    expect(parseHarvestState(null)).toEqual({})
    expect(parseHarvestState('bad')).toEqual({})
  })

  it('mergeAppointmentsState patches appointment cursors', () => {
    const merged = mergeAppointmentsState(
      {
        appointments: {
          forwardThroughMoment: '2026-01-01T00:00:00.000Z',
          backfillFromMoment: '2025-07-01T00:00:00.000Z',
          backfillCompletedAt: null,
        },
      },
      { forwardThroughMoment: '2026-02-01T00:00:00.000Z' },
    )
    expect(merged.appointments?.forwardThroughMoment).toBe('2026-02-01T00:00:00.000Z')
    expect(merged.appointments?.backfillFromMoment).toBe('2025-07-01T00:00:00.000Z')
  })

  it('mergeAppointmentsState preserves unknown sibling keys from current state', () => {
    const merged = mergeAppointmentsState(
      {
        appointments: {
          forwardThroughMoment: '2026-01-01T00:00:00.000Z',
          backfillFromMoment: null,
          backfillCompletedAt: null,
        },
        patients: { cursor: 'keep-me' },
      },
      { forwardThroughMoment: '2026-02-01T00:00:00.000Z' },
    )
    expect(merged.patients).toEqual({ cursor: 'keep-me' })
    expect(merged.appointments?.forwardThroughMoment).toBe('2026-02-01T00:00:00.000Z')
  })

  it('mergePatientMeasuresState patches NOAH batch cursor', () => {
    const merged = mergePatientMeasuresState(
      { patientMeasures: { nextPatientId: 10, fullPassCompletedAt: null } },
      { nextPatientId: 25 },
    )
    expect(merged.patientMeasures?.nextPatientId).toBe(25)
    expect(merged.patientMeasures?.fullPassCompletedAt).toBeNull()
  })
})
