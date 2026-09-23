import { clampViewMonths, type VcpPlanProjectResponse } from '@quiver/types'

/** Shorten a projection already in hand. Does not re-run the engine. */
export function sliceProjectView(
  projection: VcpPlanProjectResponse,
  months: 12 | 24 | 36 | 60,
): VcpPlanProjectResponse {
  const n = clampViewMonths(projection.projectionMonths, months)
  if (n === projection.projectionMonths) return projection
  return {
    ...projection,
    projectionMonths: n,
    units: projection.units.map((u) => ({
      ...u,
      sim: { ...u.sim, series: u.sim.series.slice(0, n) },
      baselineSim: { ...u.baselineSim, series: u.baselineSim.series.slice(0, n) },
    })),
  }
}
