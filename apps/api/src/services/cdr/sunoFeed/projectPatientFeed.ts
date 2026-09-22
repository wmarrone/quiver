import type { CdrPatient } from '../../../entities/CdrPatient'
import { applyFeedEhrTimestamps } from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import { applyFeedColumnMap } from './applyFeedColumnMap'
import { PATIENT_FEED_COLUMN_MAP } from './columnMaps'
import { cellAt, headerIndex } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'

export function projectCdrPatientFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrPatient> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const out: Partial<CdrPatient> = {}
  applyFeedColumnMap(out, fields, index, PATIENT_FEED_COLUMN_MAP)

  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'patient_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value

  applyFeedEhrTimestamps(
    {
      patient_created_at: cellAt(fields, index, 'patient_created_at'),
      patient_updated_at: cellAt(fields, index, 'patient_updated_at'),
    },
    out,
  )

  return out
}
