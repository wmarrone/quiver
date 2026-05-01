import type { AssumptionCode, LineItemCode, Overrides } from '@quiver/types'
import {
  LINE_ITEMS_BY_CODE,
  isPnlSummaryTriggerAssumption,
  isPnlSummaryTriggerLineItem,
} from '@quiver/types'

export function isOverridesEmpty(o: Overrides): boolean {
  return (
    (o.assumptions == null || Object.keys(o.assumptions).length === 0) &&
    (o.rates == null || Object.keys(o.rates).length === 0) &&
    (o.fixed == null || Object.keys(o.fixed).length === 0) &&
    (o.roles == null || Object.keys(o.roles).length === 0)
  )
}

/**
 * Returns true when the given overrides mutate a Revenue/COGS line item or a
 * revenue / cogs improvement assumption, in which case the P&L Summary derived
 * defaults should be recomputed. Other edits (payroll, marketing, salaries, etc.)
 * don't require regenerating the P&L Summary.
 */
export function overridesTriggerPnlRegeneration(o: Overrides): boolean {
  if (o.assumptions != null) {
    for (const code of Object.keys(o.assumptions) as AssumptionCode[]) {
      if (o.assumptions[code] !== undefined && isPnlSummaryTriggerAssumption(code)) return true
    }
  }
  if (o.rates != null) {
    for (const code of Object.keys(o.rates) as LineItemCode[]) {
      const def = LINE_ITEMS_BY_CODE[code]
      if (def != null && isPnlSummaryTriggerLineItem(def)) return true
    }
  }
  if (o.fixed != null) {
    for (const code of Object.keys(o.fixed) as LineItemCode[]) {
      const def = LINE_ITEMS_BY_CODE[code]
      if (def != null && isPnlSummaryTriggerLineItem(def)) return true
    }
  }
  return false
}
