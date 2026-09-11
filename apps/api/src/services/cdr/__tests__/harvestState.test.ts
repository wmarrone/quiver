import { describe, expect, it } from 'vitest'
import {
  parseHarvestState,
  readHarvestState,
  mergeAppointmentsState,
  mergePatientMeasuresState,
  mergeIncrementalState,
  mergePendingNestedPolicyPatientEhrIds,
  getIncrementalUpdatedThrough,
  getPendingNestedPolicyPatientEhrIds,
  ensurePolicyCatchUpAfterCsvGate,
  ensurePracticeWidePolicyListWatermark,
  ensureDualWrittenWatermarksOnGateOpen,
  shouldSkipDualWriteNullWatermark,
  shouldSkipUntilPatientCsvGate,
} from '../harvestState'
import { POLICY_CATCH_UP_AFTER_CSV_GATE, POLICY_LIST_SOURCE_PRACTICE_WIDE } from '@quiver/types'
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
    expect(
      parseHarvestState({
        appointments: { backfillFromMoment: 123 },
        incremental: { visit: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
      }),
    ).toEqual({})
  })

  it('readHarvestState preserves siblings when the document fails schema', () => {
    const read = readHarvestState({
      appointments: { backfillFromMoment: 123 },
      patients: { cursor: 'keep' },
      incremental: { visit: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
    })
    expect(read).not.toEqual({})
    expect(read.patients).toEqual({ cursor: 'keep' })
    expect(getIncrementalUpdatedThrough(read, 'visit')).toBe('2026-08-01T00:00:00.000Z')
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

  it('parseHarvestState keeps policyListSource on the typed object', () => {
    const parsed = parseHarvestState({
      policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
      incremental: { patient_policy: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
    })
    expect(parsed.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(parsed, 'patient_policy')).toBe(
      '2026-08-01T00:00:00.000Z',
    )
  })

  it('parseHarvestState strips an unknown policyListSource without wiping watermarks', () => {
    const parsed = parseHarvestState({
      policyListSource: 'nope',
      incremental: { patient: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
    })
    expect(parsed).not.toEqual({})
    expect(parsed.policyListSource).toBeUndefined()
    expect(getIncrementalUpdatedThrough(parsed, 'patient')).toBe('2026-08-01T00:00:00.000Z')
  })

  it('ensurePracticeWidePolicyListWatermark one-shots after an unknown policyListSource', () => {
    const next = ensurePracticeWidePolicyListWatermark({
      policyListSource: 'nope',
      incremental: {
        patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
        patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' },
      },
    })
    expect(next.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(next, 'patient_policy')).toBeNull()
    expect(getIncrementalUpdatedThrough(next, 'patient')).toBe('2026-08-01T00:00:00.000Z')
  })

  it('ensurePracticeWidePolicyListWatermark preserves siblings when appointments schema fails', () => {
    const next = ensurePracticeWidePolicyListWatermark({
      appointments: { backfillFromMoment: 123 },
      patients: { cursor: 'keep' },
      incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
    })
    expect(next.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(next.patients).toEqual({ cursor: 'keep' })
    expect(getIncrementalUpdatedThrough(next, 'patient_policy')).toBeNull()
  })

  it('mergePendingNestedPolicyPatientEhrIds stores unique ids and omits the key when empty', () => {
    const withIds = mergePendingNestedPolicyPatientEhrIds(
      { incremental: { patient: { updatedThrough: '2026-08-01T00:00:00.000Z' } } },
      ['9', '9', '12'],
    )
    expect(getPendingNestedPolicyPatientEhrIds(withIds)).toEqual(['12', '9'])
    const cleared = mergePendingNestedPolicyPatientEhrIds(withIds, [])
    expect(cleared.pendingNestedPolicyPatientEhrIds).toBeUndefined()
    expect(getIncrementalUpdatedThrough(cleared, 'patient')).toBe('2026-08-01T00:00:00.000Z')
  })

  it('ensurePracticeWidePolicyListWatermark nulls the stale policy watermark once', () => {
    const first = ensurePracticeWidePolicyListWatermark({
      incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
      patients: { cursor: 'keep' },
    })
    expect(first.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(first, 'patient_policy')).toBeNull()
    expect(first.patients).toEqual({ cursor: 'keep' })

    const again = ensurePracticeWidePolicyListWatermark({
      ...first,
      incremental: { patient_policy: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
    })
    expect(again.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(again, 'patient_policy')).toBe(
      '2026-08-01T00:00:00.000Z',
    )
  })

  it('parseHarvestState strips an unknown policyCatchUpAfterCsvGate without wiping watermarks', () => {
    const parsed = parseHarvestState({
      policyCatchUpAfterCsvGate: 'nope',
      incremental: { patient: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
    })
    expect(parsed).not.toEqual({})
    expect(parsed.policyCatchUpAfterCsvGate).toBeUndefined()
    expect(getIncrementalUpdatedThrough(parsed, 'patient')).toBe('2026-08-01T00:00:00.000Z')
  })

  it('ensurePolicyCatchUpAfterCsvGate nulls the policy watermark once when the gate is open', () => {
    const first = ensurePolicyCatchUpAfterCsvGate(
      {
        policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
        incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
        patients: { cursor: 'keep' },
      },
      new Date('2026-09-09T00:00:00.000Z'),
    )
    expect(first.policyCatchUpAfterCsvGate).toBe(POLICY_CATCH_UP_AFTER_CSV_GATE)
    expect(first.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(first, 'patient_policy')).toBeNull()
    expect(first.patients).toEqual({ cursor: 'keep' })
  })

  it('ensurePolicyCatchUpAfterCsvGate is a no-op when the stamp is already set', () => {
    const again = ensurePolicyCatchUpAfterCsvGate(
      {
        policyCatchUpAfterCsvGate: POLICY_CATCH_UP_AFTER_CSV_GATE,
        policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
        incremental: { patient_policy: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
      },
      new Date('2026-09-09T00:00:00.000Z'),
    )
    expect(again.policyCatchUpAfterCsvGate).toBe(POLICY_CATCH_UP_AFTER_CSV_GATE)
    expect(getIncrementalUpdatedThrough(again, 'patient_policy')).toBe(
      '2026-08-01T00:00:00.000Z',
    )
  })

  it('ensurePolicyCatchUpAfterCsvGate is a no-op when the CSV gate is closed', () => {
    const closed = ensurePolicyCatchUpAfterCsvGate(
      {
        policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
        incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
      },
      null,
    )
    expect(closed.policyCatchUpAfterCsvGate).toBeUndefined()
    expect(getIncrementalUpdatedThrough(closed, 'patient_policy')).toBe(
      '2026-07-01T00:00:00.000Z',
    )
  })

  it('mergeIncrementalState preserves policyListSource', () => {
    const merged = mergeIncrementalState(
      {
        policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
        incremental: { patient_policy: { updatedThrough: null } },
      },
      'patient_policy',
      '2026-08-29T00:00:00.000Z',
    )
    expect(merged.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(getIncrementalUpdatedThrough(merged, 'patient_policy')).toBe(
      '2026-08-29T00:00:00.000Z',
    )
  })

  it('ensureDualWrittenWatermarksOnGateOpen is a no-op while the gate is closed', () => {
    const closed = ensureDualWrittenWatermarksOnGateOpen(
      { incremental: { clinic: { updatedThrough: '2026-08-01T00:00:00.000Z' } } },
      null,
      '2026-09-10T00:00:00.000Z',
    )
    expect(getIncrementalUpdatedThrough(closed, 'patient')).toBeNull()
    expect(getIncrementalUpdatedThrough(closed, 'visit')).toBeNull()
    expect(getIncrementalUpdatedThrough(closed, 'line_item')).toBeNull()
    expect(getIncrementalUpdatedThrough(closed, 'clinic')).toBe('2026-08-01T00:00:00.000Z')
  })

  it('ensureDualWrittenWatermarksOnGateOpen stamps null dual-write watermarks and does not overwrite', () => {
    const next = ensureDualWrittenWatermarksOnGateOpen(
      {
        incremental: {
          patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
          clinic: { updatedThrough: '2026-07-01T00:00:00.000Z' },
        },
        patients: { cursor: 'keep' },
      },
      new Date('2026-09-09T00:00:00.000Z'),
      '2026-09-10T12:00:00.000Z',
    )
    expect(getIncrementalUpdatedThrough(next, 'patient')).toBe('2026-08-01T00:00:00.000Z')
    expect(getIncrementalUpdatedThrough(next, 'visit')).toBe('2026-09-10T12:00:00.000Z')
    expect(getIncrementalUpdatedThrough(next, 'line_item')).toBe('2026-09-10T12:00:00.000Z')
    expect(getIncrementalUpdatedThrough(next, 'clinic')).toBe('2026-07-01T00:00:00.000Z')
    expect(next.patients).toEqual({ cursor: 'keep' })
  })

  it('shouldSkipDualWriteNullWatermark is incremental-only on the dual-write three', () => {
    expect(shouldSkipDualWriteNullWatermark('incremental', 'patient', {})).toBe(true)
    expect(shouldSkipDualWriteNullWatermark('incremental', 'visit', {})).toBe(true)
    expect(shouldSkipDualWriteNullWatermark('incremental', 'line_item', {})).toBe(true)
    expect(shouldSkipDualWriteNullWatermark('full', 'patient', {})).toBe(false)
    expect(shouldSkipDualWriteNullWatermark('incremental', 'patient_policy', {})).toBe(false)
    expect(
      shouldSkipDualWriteNullWatermark('incremental', 'patient', {
        incremental: { patient: { updatedThrough: '2026-08-01T00:00:00.000Z' } },
      }),
    ).toBe(false)
  })

  it('shouldSkipUntilPatientCsvGate skips policy/device/line_item while ungated', () => {
    expect(shouldSkipUntilPatientCsvGate('patient_policy', null)).toBe(true)
    expect(shouldSkipUntilPatientCsvGate('device', null)).toBe(true)
    expect(shouldSkipUntilPatientCsvGate('line_item', null)).toBe(true)
    expect(shouldSkipUntilPatientCsvGate('patient', null)).toBe(false)
    expect(shouldSkipUntilPatientCsvGate('visit', null)).toBe(false)
    expect(shouldSkipUntilPatientCsvGate('patient_policy', new Date('2026-09-09T00:00:00.000Z'))).toBe(
      false,
    )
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
