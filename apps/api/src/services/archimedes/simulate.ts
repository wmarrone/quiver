import type {
  ArchimedesInputs,
  ArchimedesMonthPoint,
  ArchimedesSimResult,
  VcpMonthlyDriverKey,
} from '@quiver/types'

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

export type SimulateMonthlyDrivers = Array<
  Partial<Record<VcpMonthlyDriverKey, number | boolean>> | undefined
>

type MonthConstants = {
  declineMonthly: number
  repMonthly: number
  close: number
  oppTpaIn: number
  tpaShare: number
  tpaClose: number
  minutesAvail: number
  existSeenRate: number
  existPerMo: number
  tHelpedPriv: number
  tHelpedTpa: number
  tNot: number
  blendPriv: number
  blendTpa: number
  valPriv: number
  valTpa: number
  availNew: number
  availableHours: number
}

function monthConstants(p: ArchimedesInputs): MonthConstants {
  const declineMonthly = p.declineIsAnnual
    ? 1 - Math.pow(1 - clamp(p.declineRate / 100, 0, 0.999), 1 / 12)
    : clamp(p.declineRate / 100, 0, 0.999)
  const close = clamp(p.closeRate / 100, 0, 1)
  const oppTpaIn = p.tpaEnabled === false ? 0 : p.tpaNew || 0
  const availNew = p.availNew || 0
  const totalNewIn = availNew + oppTpaIn
  const tHelpedPriv = p.timeNewHelped
  const tHelpedTpa = p.tpaTimeHelped != null ? p.tpaTimeHelped : p.timeNewHelped
  const tNot = p.timeNewNotHelped
  const tpaClose = clamp((p.tpaCloseRate || 0) / 100, 0, 1)
  const existSeenRate = p.existingSeenRate == null ? 1 : clamp(p.existingSeenRate, 0, 24)
  return {
    declineMonthly,
    repMonthly: clamp(p.repurchaseRate / 100, 0, 1),
    close,
    oppTpaIn,
    tpaShare: totalNewIn > 0 ? oppTpaIn / totalNewIn : 0,
    tpaClose,
    minutesAvail: p.availableHours * 60,
    existSeenRate,
    existPerMo: (p.timeOnExisting / 12) * existSeenRate,
    tHelpedPriv,
    tHelpedTpa,
    tNot,
    blendPriv: close * tHelpedPriv + (1 - close) * tNot,
    blendTpa: tpaClose * tHelpedTpa + (1 - tpaClose) * tNot,
    valPriv: p.atp,
    valTpa: (p.tpaFitFee || 0) + (p.tpaAddlRevenue || 0),
    availNew,
    availableHours: p.availableHours,
  }
}

function mergeMonthInputs(
  base: ArchimedesInputs,
  override: Partial<Record<VcpMonthlyDriverKey, number | boolean>> | undefined,
): ArchimedesInputs {
  if (override == null) return base
  return { ...base, ...override } as ArchimedesInputs
}

/**
 * Port of the Archimedes prototype `simulate(p, months)` engine.
 * Optional `monthlyDrivers` (index 0 = month 1) recomputes month-local constants
 * from `base ⊕ that month`. Starting database is never taken from a monthly override.
 * Do not change the algorithm without intentional product review. See ADR-0012.
 */
export function simulateArchimedes(
  inputs: ArchimedesInputs,
  months: number,
  monthlyDrivers?: SimulateMonthlyDrivers,
): ArchimedesSimResult {
  let DB = inputs.activeDatabase
  const series: ArchimedesMonthPoint[] = []
  let cumRev = 0
  let totalWasted = 0
  let firstHours = inputs.availableHours
  let firstAvailNew = inputs.availNew || 0
  let firstOppTpa = inputs.tpaEnabled === false ? 0 : inputs.tpaNew || 0

  for (let m = 1; m <= months; m++) {
    const p = mergeMonthInputs(inputs, monthlyDrivers?.[m - 1])
    const c = monthConstants(p)
    if (m === 1) {
      firstHours = c.availableHours
      firstAvailNew = c.availNew
      firstOppTpa = c.oppTpaIn
    }

    const existMin = DB * c.existPerMo
    let remaining = Math.max(0, c.minutesAvail - existMin)

    const repWant = DB * c.repMonthly
    const repPrivW = repWant * (1 - c.tpaShare)
    const repTpaW = repWant * c.tpaShare
    const repDemand = repPrivW * c.tHelpedPriv + repTpaW * c.tHelpedTpa
    const repF = repDemand > 0 ? Math.min(1, remaining / repDemand) : 1
    const repPriv = repPrivW * repF
    const repTpa = repTpaW * repF
    remaining = Math.max(0, remaining - (repPriv * c.tHelpedPriv + repTpa * c.tHelpedTpa))

    const oppPriv = c.availNew
    const oppTpa = c.oppTpaIn
    const newDemand = oppPriv * c.blendPriv + oppTpa * c.blendTpa
    const newF = newDemand > 0 ? Math.min(1, remaining / newDemand) : 1
    const seenPriv = oppPriv * newF
    const seenTpa = oppTpa * newF
    const usedNew = seenPriv * c.blendPriv + seenTpa * c.blendTpa
    const buyersPriv = seenPriv * c.close
    const fitsTpa = seenTpa * c.tpaClose
    const haidPriv = buyersPriv + repPriv
    const haidTpa = fitsTpa + repTpa
    const wastedPriv = oppPriv * (1 - newF)
    const wastedTpa = oppTpa * (1 - newF)
    const wasted = wastedPriv + wastedTpa

    const usedMin = existMin + repPriv * c.tHelpedPriv + repTpa * c.tHelpedTpa + usedNew
    const util = c.minutesAvail > 0 ? usedMin / c.minutesAvail : 0
    const revPriv = haidPriv * c.valPriv
    const revTpa = haidTpa * c.valTpa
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
    DB = DB * (1 - c.declineMonthly) + buyersPriv + fitsTpa
  }

  const first = series[0]!
  const last = series[series.length - 1]!
  const safeHrs = firstHours > 0 ? firstHours : 1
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
    availNewResolved: firstAvailNew,
    tpaNewResolved: firstOppTpa,
    usedHoursResolved: first.util * Math.max(0, firstHours),
  }
}
