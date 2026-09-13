import type {
  AppointmentsHarvestState,
  HarvestState,
  IncrementalHarvestKind,
  PatientMeasuresHarvestState,
} from '@quiver/types'
import { isPatientCsvGateOpen } from './ingestGraph/fileWaits'
import {
  appointmentsHarvestStateSchema,
  harvestStateSchema,
  incrementalKindStateSchema,
  patientMeasuresHarvestStateSchema,
  POLICY_CATCH_UP_AFTER_CSV_GATE,
  POLICY_LIST_SOURCE_PRACTICE_WIDE,
} from '@quiver/types'

export function parseHarvestState(raw: unknown): HarvestState {
  const parsed = harvestStateSchema.safeParse(raw ?? {})
  if (!parsed.success) return {}
  return parsed.data as HarvestState
}

/** Harvest persist path: keep siblings when the document fails schema, unlike parseHarvestState. */
export function readHarvestState(raw: unknown): HarvestState {
  const parsed = harvestStateSchema.safeParse(raw ?? {})
  if (parsed.success) return parsed.data as HarvestState
  if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as HarvestState) }
  }
  return {}
}

export function getPendingNestedPolicyPatientEhrIds(
  state: HarvestState | null | undefined,
): string[] {
  const raw = state?.pendingNestedPolicyPatientEhrIds
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
}

export function mergePendingNestedPolicyPatientEhrIds(
  current: HarvestState | null | undefined,
  ids: string[],
): HarvestState {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0))].sort()
  const base = current ?? {}
  if (unique.length === 0) {
    if (base.pendingNestedPolicyPatientEhrIds == null) return base
    const { pendingNestedPolicyPatientEhrIds: _dropped, ...rest } = base
    return rest
  }
  return { ...base, pendingNestedPolicyPatientEhrIds: unique }
}

export function mergeAppointmentsState(
  current: HarvestState | null,
  patch: Partial<AppointmentsHarvestState>,
): HarvestState {
  const existing = current?.appointments ?? {
    backfillFromMoment: null,
    forwardThroughMoment: null,
    backfillCompletedAt: null,
  }
  const merged = appointmentsHarvestStateSchema.parse({
    ...existing,
    ...patch,
  })
  return { ...current, appointments: merged }
}

export function mergePatientMeasuresState(
  current: HarvestState | null,
  patch: Partial<PatientMeasuresHarvestState>,
): HarvestState {
  const existing = current?.patientMeasures ?? {
    nextPatientId: null,
    fullPassCompletedAt: null,
  }
  const merged = patientMeasuresHarvestStateSchema.parse({
    ...existing,
    ...patch,
  })
  return { ...current, patientMeasures: merged }
}

export function getIncrementalUpdatedThrough(
  state: HarvestState | null | undefined,
  kind: IncrementalHarvestKind,
): string | null {
  return state?.incremental?.[kind]?.updatedThrough ?? null
}

export function mergeIncrementalState(
  current: HarvestState | null,
  kind: IncrementalHarvestKind,
  updatedThrough: string,
): HarvestState {
  const existingKind = current?.incremental?.[kind]
  const mergedKind = incrementalKindStateSchema.parse({
    ...existingKind,
    updatedThrough,
  })
  return {
    ...current,
    incremental: {
      ...current?.incremental,
      [kind]: mergedKind,
    },
  }
}

/**
 * Nested harvest advanced `patient_policy.updatedThrough` from patient success.
 * The practice-wide list must not send `updated_at__gte` past that window.
 * Null the watermark and stamp the channel in one object; callers persist both together.
 */
export function ensurePracticeWidePolicyListWatermark(current: unknown): HarvestState {
  const base = readHarvestState(current)
  if (base.policyListSource === POLICY_LIST_SOURCE_PRACTICE_WIDE) {
    return base
  }
  const incremental = { ...(base.incremental ?? {}) }
  incremental.patient_policy = { updatedThrough: null }
  return {
    ...base,
    policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
    incremental,
  }
}

/** Dual-written kinds whose incremental walk requires a non-null watermark. */
export const DUAL_WRITE_INCREMENTAL_KINDS = ['patient', 'visit', 'line_item'] as const

export type DualWriteIncrementalKind = (typeof DUAL_WRITE_INCREMENTAL_KINDS)[number]

export function isDualWriteIncrementalKind(kind: string): kind is DualWriteIncrementalKind {
  return (DUAL_WRITE_INCREMENTAL_KINDS as readonly string[]).includes(kind)
}

/**
 * After the patient-CSV gate is open, fill null dual-write watermarks so the
 * next incremental tick is scoped. Never overwrites a non-null watermark.
 * No-op while the gate is closed. Hydrate metadata must not call this.
 */
export function ensureDualWrittenWatermarksOnGateOpen(
  current: unknown,
  patientCsvImportedAt: Date | null | undefined,
  instant: string,
): HarvestState {
  const base = readHarvestState(current)
  if (patientCsvImportedAt == null) return base
  const incremental = { ...(base.incremental ?? {}) }
  let changed = false
  for (const kind of DUAL_WRITE_INCREMENTAL_KINDS) {
    if (incremental[kind]?.updatedThrough == null) {
      incremental[kind] = { updatedThrough: instant }
      changed = true
    }
  }
  if (!changed) return base
  return { ...base, incremental }
}

/** Incremental + null watermark on patient / visit / line_item — skip at the runner. */
export function shouldSkipDualWriteNullWatermark(
  mode: 'incremental' | 'full',
  kind: string,
  harvestState: HarvestState | null | undefined,
): boolean {
  if (mode !== 'incremental') return false
  if (!isDualWriteIncrementalKind(kind)) return false
  return getIncrementalUpdatedThrough(harvestState, kind) == null
}

/** Policy / device / sale-item wait on the first applied patient CSV. */
export function shouldSkipUntilPatientCsvGate(
  kind: string,
  patientCsvImportedAt: Date | null | undefined,
): boolean {
  if (isPatientCsvGateOpen(patientCsvImportedAt)) return false
  return kind === 'patient_policy' || kind === 'device' || kind === 'line_item'
}

/**
 * First patient-CSV gate open must re-list the unscoped policy catalog.
 * `policyListSource` is already practice_wide after API harvest, so that one-shot
 * will not null the watermark. In-memory: stamp + nulled watermark. A successful
 * finishing write then advances the watermark to run start. Lost-lease / fatal
 * skip `harvest_state`, so crash retries while the stamp is missing. No-op when
 * the stamp is already set.
 */
export function ensurePolicyCatchUpAfterCsvGate(
  current: unknown,
  patientCsvImportedAt: Date | null | undefined,
): HarvestState {
  const base = readHarvestState(current)
  if (patientCsvImportedAt == null) return base
  if (base.policyCatchUpAfterCsvGate === POLICY_CATCH_UP_AFTER_CSV_GATE) {
    return base
  }
  const incremental = { ...(base.incremental ?? {}) }
  incremental.patient_policy = { updatedThrough: null }
  return {
    ...base,
    policyCatchUpAfterCsvGate: POLICY_CATCH_UP_AFTER_CSV_GATE,
    incremental,
  }
}
