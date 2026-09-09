import type {
  AppointmentsHarvestState,
  HarvestState,
  IncrementalHarvestKind,
  PatientMeasuresHarvestState,
} from '@quiver/types'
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
