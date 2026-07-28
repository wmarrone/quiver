import type { ArchimedesInputs, ArchimedesMonthPoint, ArchimedesSimResult } from '@quiver/types'

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

/**
 * Port of the Archimedes prototype `simulate(p, months)` engine.
 * Do not change the algorithm without intentional product review.
 */
export function simulateArchimedes(inputs: ArchimedesInputs, months: number): ArchimedesSimResult {
  const p = inputs
  const declineMonthly = p.declineIsAnnual
    ? 1 - Math.pow(1 - clamp(p.declineRate / 100, 0, 0.999), 1 / 12)
    : clamp(p.declineRate / 100, 0, 0.999)
  const repMonthly = clamp(p.repurchaseRate / 100, 0, 1)
  const close = clamp(p.closeRate / 100, 0, 1)
  const oppTpaIn = p.tpaEnabled === false ? 0 : p.tpaNew || 0
  const totalNewIn = (p.availNew || 0) + oppTpaIn
  const tpaShare = totalNewIn > 0 ? oppTpaIn / totalNewIn : 0
  const tpaClose = clamp((p.tpaCloseRate || 0) / 100, 0, 1)
  const minutesAvail = p.availableHours * 60
  // Existing-visit-load calibration: only the share of the active database that is
  // actually seen consumes maintenance time. Defaults to 1 (legacy: whole DB seen
  // once/year). The Planner hydrates this from measured actuals so the base line
  // reconciles to real used hours instead of over-saturating on the 18-month DB.
  const existSeenRate = p.existingSeenRate == null ? 1 : clamp(p.existingSeenRate, 0, 24)
  const existPerMo = (p.timeOnExisting / 12) * existSeenRate
  const tHelpedPriv = p.timeNewHelped
  const tHelpedTpa = p.tpaTimeHelped != null ? p.tpaTimeHelped : p.timeNewHelped
  const tNot = p.timeNewNotHelped
  const blendPriv = close * tHelpedPriv + (1 - close) * tNot
  const blendTpa = tpaClose * tHelpedTpa + (1 - tpaClose) * tNot
  const valPriv = p.atp
  const valTpa = (p.tpaFitFee || 0) + (p.tpaAddlRevenue || 0)

  let DB = p.activeDatabase
  const series: ArchimedesMonthPoint[] = []
  let cumRev = 0
  let totalWasted = 0
  for (let m = 1; m <= months; m++) {
    const existMin = DB * existPerMo
    let remaining = Math.max(0, minutesAvail - existMin)

    const repWant = DB * repMonthly
    const repPrivW = repWant * (1 - tpaShare)
    const repTpaW = repWant * tpaShare
    const repDemand = repPrivW * tHelpedPriv + repTpaW * tHelpedTpa
    const repF = repDemand > 0 ? Math.min(1, remaining / repDemand) : 1
    const repPriv = repPrivW * repF
    const repTpa = repTpaW * repF
    remaining = Math.max(0, remaining - (repPriv * tHelpedPriv + repTpa * tHelpedTpa))

    const oppPriv = p.availNew || 0
    const oppTpa = oppTpaIn
    const newDemand = oppPriv * blendPriv + oppTpa * blendTpa
    const newF = newDemand > 0 ? Math.min(1, remaining / newDemand) : 1
    const seenPriv = oppPriv * newF
    const seenTpa = oppTpa * newF
    const usedNew = seenPriv * blendPriv + seenTpa * blendTpa
    const buyersPriv = seenPriv * close
    const fitsTpa = seenTpa * tpaClose
    const haidPriv = buyersPriv + repPriv
    const haidTpa = fitsTpa + repTpa
    const wastedPriv = oppPriv * (1 - newF)
    const wastedTpa = oppTpa * (1 - newF)
    const wasted = wastedPriv + wastedTpa

    const usedMin = existMin + repPriv * tHelpedPriv + repTpa * tHelpedTpa + usedNew
    const util = minutesAvail > 0 ? usedMin / minutesAvail : 0
    const revPriv = haidPriv * valPriv
    const revTpa = haidTpa * valTpa
    const revenue = revPriv + revTpa
    cumRev += revenue
    totalWasted += wasted
    series.push({
      month: m,
      DB: Math.round(DB),
      revenue,
      cumRev,
      revPriv,
      revTpa,
      newBuyers: buyersPriv + fitsTpa,
      fitsTpa,
      buyersPriv,
      repurchasers: repPriv + repTpa,
      haidPriv,
      haidTpa,
      wasted,
      wastedPriv,
      wastedTpa,
      util,
    })
    DB = DB * (1 - declineMonthly) + buyersPriv + fitsTpa
  }

  const first = series[0]!
  const last = series[series.length - 1]!
  const safeHrs = p.availableHours > 0 ? p.availableHours : 1
  return {
    series,
    cumRev,
    monthlyNow: first.revenue,
    annualNow: first.revenue * 12,
    finalMonthly: last.revenue,
    finalAnnual: last.revenue * 12,
    finalDB: last.DB,
    utilNow: first.util,
    finalUtil: last.util,
    wastedNow: first.wasted,
    totalWasted,
    wastedPrivNow: first.wastedPriv,
    wastedTpaNow: first.wastedTpa,
    haidPrivNow: first.haidPriv,
    haidTpaNow: first.haidTpa,
    haidPrivFinal: last.haidPriv,
    haidTpaFinal: last.haidTpa,
    revPerHourNow: first.revenue / safeHrs,
    tpaRevShareNow: first.revenue > 0 ? first.revTpa / first.revenue : 0,
    // Echo demand / derived hours (throughput resolution happens in runSimulate).
    availNewResolved: p.availNew || 0,
    tpaNewResolved: oppTpaIn,
    usedHoursResolved: first.util * Math.max(0, p.availableHours),
  }
}
