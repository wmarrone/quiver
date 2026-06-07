import { describe, expect, it } from 'vitest'
import {
  parseHarvestState,
  mergeAppointmentsState,
  mergePatientMeasuresState,
  mergeIncrementalState,
  getIncrementalUpdatedThrough,
} from '../harvestState'
import type { HarvestState, IncrementalHarvestKind } from '@quiver/types'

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

  it('mergeIncrementalState sets per-kind updatedThrough watermark', () => {
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    const merged = mergeIncrementalState(null, 'line_item', runStartedAt)
    expect(getIncrementalUpdatedThrough(merged, 'line_item')).toBe(runStartedAt)
    expect(getIncrementalUpdatedThrough(merged, 'clinic')).toBeNull()
  })

  it('mergeIncrementalState sets per-kind updatedThrough watermark for patient', () => {
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    const merged = mergeIncrementalState(null, 'patient', runStartedAt)
    expect(getIncrementalUpdatedThrough(merged, 'patient')).toBe(runStartedAt)
    expect(getIncrementalUpdatedThrough(merged, 'clinic')).toBeNull()
  })

  it('mergeIncrementalState preserves sibling kinds and unknown keys', () => {
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    const merged = mergeIncrementalState(
      {
        incremental: { clinic: { updatedThrough: '2026-01-01T00:00:00.000Z' } },
        patients: { cursor: 'keep' },
      },
      'patient',
      runStartedAt,
    )
    expect(getIncrementalUpdatedThrough(merged, 'clinic')).toBe('2026-01-01T00:00:00.000Z')
    expect(getIncrementalUpdatedThrough(merged, 'patient')).toBe(runStartedAt)
    expect(merged.patients).toEqual({ cursor: 'keep' })
  })

  it('only advances watermarks for kinds recorded as succeeded', () => {
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    const kindsSucceeded = new Set<IncrementalHarvestKind>(['patient', 'visit'])
    let state: HarvestState | null = null
    for (const kind of kindsSucceeded) {
      state = mergeIncrementalState(state, kind, runStartedAt)
    }
    expect(getIncrementalUpdatedThrough(state, 'patient')).toBe(runStartedAt)
    expect(getIncrementalUpdatedThrough(state, 'visit')).toBe(runStartedAt)
    expect(getIncrementalUpdatedThrough(state, 'clinic')).toBeNull()
  })
})
