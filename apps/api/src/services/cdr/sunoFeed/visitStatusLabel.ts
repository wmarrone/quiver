import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_STATUS_BY_KEY,
  type AppointmentStatusKey,
} from '@quiver/types'
import { SUNO_APPOINTMENT_STATUSES } from '../../../cdr/adapters/suno/sunoCodeSets'

const LABEL_TO_KEY = new Map<string, AppointmentStatusKey>()

function indexLabel(label: string, key: AppointmentStatusKey): void {
  LABEL_TO_KEY.set(label.trim().toLowerCase(), key)
}

for (const row of SUNO_APPOINTMENT_STATUSES) {
  indexLabel(row.label, row.quiverKey)
}
for (const row of APPOINTMENT_STATUSES) {
  indexLabel(row.name, row.key)
}
indexLabel('Noshow', 'no_show')
indexLabel('No Show', 'no_show')

export function visitStatusFromFeedLabel(raw: string | undefined): AppointmentStatusKey | undefined {
  if (raw == null || raw.trim().length === 0) return undefined
  const trimmed = raw.trim()
  if (APPOINTMENT_STATUS_BY_KEY.has(trimmed)) {
    return trimmed as AppointmentStatusKey
  }
  return LABEL_TO_KEY.get(trimmed.toLowerCase())
}
