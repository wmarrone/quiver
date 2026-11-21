import { NOT_YET_REFLECTED } from './sharedSentences.js'

export const VISIT_DATE = 'visit date (visit_anchor_date)'
export const CENTRAL_MONTH = 'America/Chicago completed month'
export const ISSUED_AT = 'service date (issued_at)'
export const LOCATION_AS_OF = 'location time zone through as-of'
export const PAID_AT = 'payment date (paid_at)'
export const NONE = 'none'
export const DELIVERED_DAY =
  'delivery date (delivered_at) for a device, the visit date (visit_anchor_date) for a service on a completed visit, or the service date (issued_at) for a line with no visit'
export const SERVICE_DELIVERED_DAY =
  'the visit date (visit_anchor_date) for a completed visit, or the service date (issued_at) for a line with no visit'
export const HAID_DELIVERED_DAY = 'delivery date (delivered_at) of the hearing-aid line'
export const ADJUSTED_AT = 'adjustment date (adjusted_at)'
export const RETURNED_AT = 'return date (returned_at)'
export const NET_DELIVERED_DAY =
  'the Delivered date for delivered lines, and the adjustment date (adjusted_at) for adjustments'

export const DATE_READING =
  'Every bucket date is a calendar date, not a time of day. The service, delivery, payment, adjustment, and return dates are the dates Suno records, read as UTC calendar dates. The visit date is the Suno appointment day when the nightly file set the appointment time, otherwise the clinic-local day of the appointment time from the live connection. A location with no time zone uses Central.'

/** Appended while a definition's reported numbers still follow the old rule. */
export { NOT_YET_REFLECTED }

export function pendingLanguage(text: string): string {
  return `${text} ${NOT_YET_REFLECTED}`
}
