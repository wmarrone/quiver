/** Reason codes for a quarantined value. The description is fixed text, never the stored value. */
export const REASON_CODES = [
  'dob_unreadable',
  'dob_year_out_of_range',
  'datetime_unreadable',
  'json_value_unreadable',
] as const

export type ReasonCode = (typeof REASON_CODES)[number]

export const REASON_DESCRIPTION: Record<ReasonCode, string> = {
  dob_unreadable: 'date of birth was not a calendar date and was blanked',
  dob_year_out_of_range: 'date of birth year was out of range and was blanked',
  datetime_unreadable: 'date or time value was unreadable and was blanked',
  json_value_unreadable: 'json value was unreadable and was blanked or the key was dropped',
}

export function reasonDescription(code: ReasonCode): string {
  return REASON_DESCRIPTION[code]
}
