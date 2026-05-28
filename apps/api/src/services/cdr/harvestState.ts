import type {
  AppointmentsHarvestState,
  HarvestState,
  PatientMeasuresHarvestState,
} from '@quiver/types'
import {
  appointmentsHarvestStateSchema,
  harvestStateSchema,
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
