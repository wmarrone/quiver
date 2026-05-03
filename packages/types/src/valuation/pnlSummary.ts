/** P&L Summary persisted state (replaces legacy spreadsheet row keys 1,2,4,5,6,7,10,12). */
export type PnlSummaryState = {
  improvement: {
    revenueDelta: number
    payrollSavings: number
    marketingSavings: number
    rentSavings: number
    otherOpexSavings: number
    revenueImprovementPct: number
  }
  proForma: {
    cogs: number
    cogsPct: number
  }
}

export function emptyPnlSummaryState(): PnlSummaryState {
  return {
    improvement: {
      revenueDelta: 0,
      payrollSavings: 0,
      marketingSavings: 0,
      rentSavings: 0,
      otherOpexSavings: 0,
      revenueImprovementPct: 0,
    },
    proForma: { cogs: 0, cogsPct: 0 },
  }
}
