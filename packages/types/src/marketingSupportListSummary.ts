import type { MarketingSupportListCriteria } from './api/marketingSupportLists.js'

export function summarizeCriteria(
  criteria: MarketingSupportListCriteria,
  streamDedupe: boolean,
): string {
  const parts: string[] = []
  for (const p of criteria.all) {
    switch (p.type) {
      case 'event_delay': {
        const event = p.event.replaceAll('_', ' ')
        parts.push(
          p.maxDelayDays == null
            ? `wait ${p.delayDays} days after ${event}`
            : `wait ${p.delayDays} days after ${event}, and not more than ${p.maxDelayDays} days`,
        )
        break
      }
      case 'appointment_status':
        parts.push(`a ${p.status} appointment`)
        break
      case 'appointment_types':
        if (p.mode === 'include') parts.push(`visit types ${p.quiverKeys.join(', ')}`)
        else if (p.mode === 'exclude')
          parts.push(`excluding visit types ${p.quiverKeys.join(', ')}`)
        else parts.push('all visit types')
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
      case 'exclude_email_domains': {
        const bits: string[] = []
        if (p.domains.length > 0) bits.push(`email not at ${p.domains.join(' or ')}`)
        if (p.excludeMissingEmail) bits.push('an email is required')
        if (bits.length > 0) parts.push(bits.join(', and '))
        break
      }
      default:
        break
    }
  }
  if (streamDedupe) parts.push('do not pull the same patient twice in this list')
  if (parts.length === 0) return 'No criteria yet.'
  return `Patients with ${parts.join(', ')}.`
}

export const MARKETING_SUPPORT_LIST_A_CRITERIA: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
    { type: 'not_returned' },
    { type: 'no_future_appointment_within', months: 3 },
  ],
}

export const MARKETING_SUPPORT_LIST_B_CRITERIA: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'appointment_status', status: 'completed' },
    { type: 'event_delay', event: 'appointment_completed', delayDays: 5 },
    { type: 'appointment_types', mode: 'all', quiverKeys: [] },
    { type: 'age_min', years: 18 },
  ],
}
