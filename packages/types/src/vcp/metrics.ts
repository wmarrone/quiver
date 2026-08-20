/** Trailing-month window for planner actuals (extensible registry). */
export const VCP_ACTUALS_HORIZONS = ['T3', 'T12'] as const
export type VcpActualsHorizon = (typeof VCP_ACTUALS_HORIZONS)[number]
