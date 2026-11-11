import type { FinancialForecastResponse } from '@quiver/types'
import { StrictCentsError, parseCentsStrict } from '../financial/financialCents'
import type { KpiHistoryCell } from './evaluateMonthlyKpis'

const VISITS = 'financial.upcoming-opportunity-visits'
const INVOICED = 'financial.upcoming-invoiced'
const BILLING = 'financial.billing-queue'

function safeCount(value: number): number | null {
  if (!Number.isSafeInteger(value) || value < 0) return null
  return value
}

function centsOf(rows: readonly { invoicedCents: string }[]): number | null {
  let total = 0
  for (const row of rows) {
    try {
      total += parseCentsStrict(row.invoicedCents)
    } catch (err) {
      if (err instanceof StrictCentsError) return null
      throw err
    }
  }
  return total
}

/** Replace the three open-month queue cells. A bad cents string becomes no_data. */
export function overlayLiveQueue(
  cells: Record<string, KpiHistoryCell>,
  forecasts: readonly FinancialForecastResponse[],
): Record<string, KpiHistoryCell> {
  const next = { ...cells }
  let visits = 0
  const invoicedRows: { invoicedCents: string }[] = []
  const billingRows: { invoicedCents: string }[] = []
  for (const forecast of forecasts) {
    for (const row of forecast.opportunityVisits) {
      const count = safeCount(row.visitCount)
      if (count == null) {
        next[VISITS] = { value: null, nullReason: 'no_data' }
        visits = -1
        break
      }
      if (visits >= 0) visits += count
    }
    invoicedRows.push(...forecast.upcomingInvoiced)
    billingRows.push(...forecast.billingQueue)
  }
  if (visits >= 0) next[VISITS] = { value: visits }
  const invoiced = centsOf(invoicedRows)
  const billing = centsOf(billingRows)
  next[INVOICED] = invoiced == null ? { value: null, nullReason: 'no_data' } : { value: invoiced }
  next[BILLING] = billing == null ? { value: null, nullReason: 'no_data' } : { value: billing }
  return next
}
