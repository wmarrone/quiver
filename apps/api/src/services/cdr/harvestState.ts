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
} from '@quiver/types'

export function parseHarvestState(raw: unknown): HarvestState {
  const parsed = harvestStateSchema.safeParse(raw ?? {})
  if (!parsed.success) return {}
  return parsed.data as HarvestState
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
