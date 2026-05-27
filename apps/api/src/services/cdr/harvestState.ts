import type { AppointmentsHarvestState, HarvestState } from '@quiver/types'
import { appointmentsHarvestStateSchema, harvestStateSchema } from '@quiver/types'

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
