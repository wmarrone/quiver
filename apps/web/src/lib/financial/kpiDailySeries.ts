export type FinancialKpiDailyPoint = {
  date: string
  dayCents: number
  runningCents: number
}

/** Running total is UI-only — do not persist a second series on the API. */
export function withRunningTotal(
  days: ReadonlyArray<{ date: string; cents: string }>,
): FinancialKpiDailyPoint[] {
  let running = 0
  return days.map((row) => {
    const dayCents = Number.parseInt(row.cents, 10)
    const safe = Number.isFinite(dayCents) ? dayCents : 0
    running += safe
    return { date: row.date, dayCents: safe, runningCents: running }
  })
}
