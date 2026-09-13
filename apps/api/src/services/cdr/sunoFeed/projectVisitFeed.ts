import type { CdrVisit } from '../../../entities/CdrVisit'
import {
  applyFeedEhrTimestamps,
  composeUtcAppointmentInstant,
} from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import { booleanCell, cellAt, headerIndex, nonemptyCell, numIdCell, setIfPresent } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'
import { visitStatusFromFeedLabel } from './visitStatusLabel'

export function projectCdrVisitFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrVisit> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const out: Partial<CdrVisit> = {}
  setIfPresent(out, 'ehrId', numIdCell(fields, index, 'appointment_id'))

  const date = cellAt(fields, index, 'appointment_date')
  const start = composeUtcAppointmentInstant(date, cellAt(fields, index, 'appointment_start_time'))
  const end = composeUtcAppointmentInstant(date, cellAt(fields, index, 'appointment_end_time'))
  if (start != null) out.scheduledAt = start
  if (end != null) out.scheduledEndAt = end

  setIfPresent(out, 'status', visitStatusFromFeedLabel(nonemptyCell(fields, index, 'appointment_status')))
  setIfPresent(out, 'outcome', nonemptyCell(fields, index, 'outcome'))
  setIfPresent(out, 'outcomeReason', nonemptyCell(fields, index, 'outcome_reason'))
  setIfPresent(out, 'outcomeNotes', nonemptyCell(fields, index, 'outcome_notes'))
  setIfPresent(out, 'isOpportunity', booleanCell(fields, index, 'is_opportunity'))
  setIfPresent(out, 'companionPresent', booleanCell(fields, index, 'companion_present'))
  setIfPresent(out, 'hearingAidDemoPerformed', booleanCell(fields, index, 'hearing_aid_demo_performed'))
  setIfPresent(out, 'companionType', nonemptyCell(fields, index, 'companion_type'))
  setIfPresent(out, 'companionName', nonemptyCell(fields, index, 'companion_name'))
  setIfPresent(out, 'patientFeedbackRating', nonemptyCell(fields, index, 'patient_feedback_rating'))
  setIfPresent(out, 'patientFeedbackText', nonemptyCell(fields, index, 'patient_feedback_text'))
  setIfPresent(out, 'referralSourceName', nonemptyCell(fields, index, 'referral_source'))
  setIfPresent(out, 'subReferralSourceName', nonemptyCell(fields, index, 'sub_referral_source'))
  setIfPresent(out, 'createdByName', nonemptyCell(fields, index, 'appointment_created_by'))
  setIfPresent(out, 'assignedTags', nonemptyCell(fields, index, 'appointment_assigned_tags'))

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
