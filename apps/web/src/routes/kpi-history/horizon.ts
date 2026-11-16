/** Completed months from `earliestMonth` through the last completed Central month, capped at 240. */
export function monthsCoveringEarliest(earliest: string | null, asOf = new Date()): number {
  if (earliest == null) return 84
  const match = /^(\d{4})-(\d{2})$/.exec(earliest)
  if (match == null) return 84
  const start = Number(match[1]) * 12 + (Number(match[2]) - 1)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(asOf)
  const year = Number(parts.find((part) => part.type === 'year')?.value)
  const month = Number(parts.find((part) => part.type === 'month')?.value)
  if (!Number.isInteger(year) || !Number.isInteger(month)) return 84
  const count = year * 12 + (month - 1) - 1 - start + 1
  if (!Number.isInteger(count) || count < 1) return 1
  return Math.min(240, count)
}
