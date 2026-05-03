import type { AssumptionCode } from './assumptions.js'
import type { LineItemCode } from './lineItems.js'
import type { PnlSummaryState } from './pnlSummary.js'
import type { RoleCode, RoleCompensation } from './roles.js'

export type Overrides = {
  assumptions?: Partial<Record<AssumptionCode, number>>
  rates?: Partial<Record<LineItemCode, number>>
  fixed?: Partial<Record<LineItemCode, number>>
  roles?: Partial<Record<RoleCode, Partial<RoleCompensation>>>
}

export type ValuationStorageSnapshotV2 = {
  valuation_overrides_small: Overrides | null
  valuation_overrides_large: Overrides | null
  valuation_overrides_multi: Overrides | null
  valuation_pnl_small: PnlSummaryState | null
  valuation_pnl_large: PnlSummaryState | null
  valuation_pnl_multi: PnlSummaryState | null
  valuation_epa_multipliers: number[] | null
}
