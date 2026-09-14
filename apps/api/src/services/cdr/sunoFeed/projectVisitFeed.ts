import type { CdrVisit } from '../../../entities/CdrVisit'
import {
  applyFeedEhrTimestamps,
  composeUtcAppointmentInstant,
} from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import { applyFeedColumnMap } from './applyFeedColumnMap'
import { VISIT_FEED_COLUMN_MAP } from './columnMaps'
import { cellAt, headerIndex, nonemptyCell, setIfPresent } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'
import { visitStatusFromFeedLabel } from './visitStatusLabel'

export function projectCdrVisitFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrVisit> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const out: Partial<CdrVisit> = {}
  applyFeedColumnMap(out, fields, index, VISIT_FEED_COLUMN_MAP)

  const date = cellAt(fields, index, 'appointment_date')
  const start = composeUtcAppointmentInstant(date, cellAt(fields, index, 'appointment_start_time'))
  const end = composeUtcAppointmentInstant(date, cellAt(fields, index, 'appointment_end_time'))
  if (start != null) out.scheduledAt = start
  if (end != null) out.scheduledEndAt = end

  setIfPresent(out, 'status', visitStatusFromFeedLabel(nonemptyCell(fields, index, 'appointment_status')))

  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'appointment_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value

  applyFeedEhrTimestamps(
    {
      appointment_created_at: cellAt(fields, index, 'appointment_created_at'),
      appointment_updated_at: cellAt(fields, index, 'appointment_updated_at'),
    },
    out,
  )
  return out
}
