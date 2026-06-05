const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

export { MONTH_LABELS }

export function monthlyHoursQueryRange(
  effectiveOpenedOn: string | null,
  asOf = new Date(),
): { from: string; to: string } {
  const endYear = asOf.getUTCFullYear()

  if (effectiveOpenedOn == null) {
    return { from: `${endYear}-01`, to: `${endYear}-12` }
  }

  const openedYear = parseInt(effectiveOpenedOn.slice(0, 4), 10)
  return { from: `${openedYear}-01`, to: `${endYear}-12` }
}

export function yearsForLocationOpening(
  effectiveOpenedOn: string | null,
  asOf = new Date(),
): number[] {
  const currentYear = asOf.getUTCFullYear()
  const startYear =
    effectiveOpenedOn != null ? parseInt(effectiveOpenedOn.slice(0, 4), 10) : currentYear
  const years: number[] = []
  for (let year = currentYear; year >= startYear; year--) {
    years.push(year)
  }
  return years
}

export function isMonthCellEditable(
  effectiveOpenedOn: string | null,
  year: number,
  month: number,
  asOf = new Date(),
): boolean {
  const currentYear = asOf.getUTCFullYear()
  const currentMonth = asOf.getUTCMonth() + 1

  if (year > currentYear || (year === currentYear && month > currentMonth)) {
    return false
  }

  if (effectiveOpenedOn == null) {
    return year === currentYear
  }

  const openedYear = parseInt(effectiveOpenedOn.slice(0, 4), 10)
  const openedMonth = parseInt(effectiveOpenedOn.slice(5, 7), 10)
  if (year < openedYear || (year === openedYear && month < openedMonth)) {
    return false
  }

  return true
}

export function openingDescription(context: {
  openedOn: string | null
  effectiveOpenedOn: string | null
}): string | null {
  if (context.effectiveOpenedOn == null) {
    return null
  }
  const monthLabel = formatMonthYear(context.effectiveOpenedOn)
  if (context.openedOn != null) {
    return `Opened ${monthLabel} (set on location)`
  }
  return `Opened ${monthLabel} (from first appointment)`
}

function formatMonthYear(isoMonthStart: string): string {
  const [year, month] = isoMonthStart.split('-')
  const date = new Date(`${year}-${month}-01T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}
