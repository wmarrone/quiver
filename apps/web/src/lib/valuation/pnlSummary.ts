import type { PnlSummaryState } from '@quiver/types'
import { emptyPnlSummaryState } from '@quiver/types'
import { round2, type ValuationEngine } from './engine'

/** Initial P&L Summary when nothing is in localStorage (matches legacy acquisitionSummary defaults). */
export function defaultPnlSummaryState(e: ValuationEngine): PnlSummaryState {
  const annualRev = e.getTotalRevenue() * 12
  if (annualRev <= 0) {
    return emptyPnlSummaryState()
  }
  const revenueImprovePercent = e.assumption('revenue_improvement_pct')
  const cogsImprovePercent = e.assumption('cogs_improvement_pct')
  const improveRev = (annualRev * revenueImprovePercent) / 100
  return {
    improvement: {
      revenueDelta: improveRev,
      payrollSavings: 0,
      marketingSavings: 0,
      rentSavings: 0,
      otherOpexSavings: 0,
      revenueImprovementPct: revenueImprovePercent,
    },
    proForma: {
      cogs: round2((cogsImprovePercent * (annualRev + improveRev)) / 100),
      cogsPct: cogsImprovePercent,
    },
  }
}

export function onEditProFormaCogs(
  state: PnlSummaryState,
  newCogs: number,
  annualRevenue: number,
): PnlSummaryState {
  const revenueDelta = state.improvement.revenueDelta
  const cogsPct =
    annualRevenue + revenueDelta === 0
      ? 0
      : round2((newCogs / (annualRevenue + revenueDelta)) * 100)
  return {
    ...state,
    proForma: { ...state.proForma, cogs: newCogs, cogsPct },
  }
}

export function onEditRevenueDelta(
  state: PnlSummaryState,
  newDelta: number,
  annualRevenue: number,
): PnlSummaryState {
  const pct = annualRevenue === 0 ? 0 : round2((newDelta / annualRevenue) * 100)
  const newCogs = round2((state.proForma.cogsPct * (annualRevenue + newDelta)) / 100)
  return {
    ...state,
    improvement: { ...state.improvement, revenueDelta: newDelta, revenueImprovementPct: pct },
    proForma: { ...state.proForma, cogs: newCogs },
  }
}

export function onEditRevenueImprovementPct(
  state: PnlSummaryState,
  pct: number,
  annualRevenue: number,
): PnlSummaryState {
  const revenueDelta = annualRevenue === 0 ? 0 : round2((pct * annualRevenue) / 100)
  const newCogs = round2((state.proForma.cogsPct * (annualRevenue + revenueDelta)) / 100)
  return {
    ...state,
    improvement: { ...state.improvement, revenueImprovementPct: pct, revenueDelta },
    proForma: { ...state.proForma, cogs: newCogs },
  }
}

export function onEditCogsPct(
  state: PnlSummaryState,
  pct: number,
  annualRevenue: number,
): PnlSummaryState {
  const revenueDelta = state.improvement.revenueDelta
  const newCogs = round2((pct * (annualRevenue + revenueDelta)) / 100)
  return {
    ...state,
    proForma: { ...state.proForma, cogsPct: pct, cogs: newCogs },
  }
}

/** Rows on the P&L Summary table that can be edited. */
export type PnlSummaryEditableKind =
  | 'revenue_delta'
  | 'pro_forma_cogs'
  | 'payroll_savings'
  | 'marketing_savings'
  | 'rent_savings'
  | 'other_opex_savings'
  | 'revenue_improvement_pct'
  | 'cogs_pct'

/** Apply a cell edit by named kind. Replaces the legacy numeric-row dispatch. */
export function applyPnlSummaryEdit(
  prev: PnlSummaryState,
  kind: PnlSummaryEditableKind,
  newValue: number,
  annualRevenue: number,
): PnlSummaryState {
  switch (kind) {
    case 'revenue_delta':
      return onEditRevenueDelta(prev, newValue, annualRevenue)
    case 'pro_forma_cogs':
      return onEditProFormaCogs(prev, newValue, annualRevenue)
    case 'revenue_improvement_pct':
      return onEditRevenueImprovementPct(prev, newValue, annualRevenue)
    case 'cogs_pct':
      return onEditCogsPct(prev, newValue, annualRevenue)
    case 'payroll_savings':
      return {
        ...prev,
        improvement: { ...prev.improvement, payrollSavings: newValue },
      }
    case 'marketing_savings':
      return {
        ...prev,
        improvement: { ...prev.improvement, marketingSavings: newValue },
      }
    case 'rent_savings':
      return {
        ...prev,
        improvement: { ...prev.improvement, rentSavings: newValue },
      }
    case 'other_opex_savings':
      return {
        ...prev,
        improvement: { ...prev.improvement, otherOpexSavings: newValue },
      }
  }
}
