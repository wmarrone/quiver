import type { MarketingSupportListCriteria } from '@quiver/types'

export function summarizeCriteria(
  criteria: MarketingSupportListCriteria,
  streamDedupe: boolean,
): string {
  const parts: string[] = []
  if (criteria.fitSignalAny != null && criteria.fitSignalAny.length > 0) {
    parts.push('a hearing-aid fit on file or a completed fitting')
  }
  for (const p of criteria.all) {
    switch (p.type) {
      case 'event_delay':
        parts.push(`wait ${p.delayDays} days after ${p.event.replaceAll('_', ' ')}`)
        break
      case 'appointment_status':
        parts.push(`a ${p.status} appointment`)
        break
      case 'appointment_types':
        if (p.mode === 'include') parts.push(`visit types ${p.quiverKeys.join(', ')}`)
        if (p.mode === 'exclude') parts.push(`excluding visit types ${p.quiverKeys.join(', ')}`)
        break
      case 'age_min':
        parts.push(`age ${p.years} or older`)
        break
      case 'has_hearing_aid_fit':
        parts.push('a hearing-aid fit on file')
        break
      case 'not_returned':
        parts.push('device not returned')
        break
      case 'no_future_appointment_within':
        parts.push(`no visit in the next ${p.months} months`)
        break
      default:
        break
    }
  }
  if (streamDedupe) parts.push('do not pull the same patient twice in this list')
  if (parts.length === 0) return 'No criteria yet.'
  return `Patients with ${parts.join(', ')}.`
}
