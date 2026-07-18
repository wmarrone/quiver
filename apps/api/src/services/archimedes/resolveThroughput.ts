import type { ArchimedesInputs, ArchimedesThroughputSource } from '@quiver/types'
import { simulateArchimedes } from './simulate'

const HOURS_EPS = 0.05

function scaleDemand(
  inputs: ArchimedesInputs,
  mixPriv: number,
  mixTpa: number,
  k: number,
): ArchimedesInputs {
  return {
    ...inputs,
    availNew: mixPriv * k,
    tpaNew: mixTpa * k,
  }
}

function usedHoursFromSim(inputs: ArchimedesInputs, horizon: number): number {
  const sim = simulateArchimedes(inputs, Math.max(1, Math.min(horizon, 1)))
  return sim.utilNow * Math.max(0, inputs.availableHours)
}

/**
 * Scale `availNew`/`tpaNew` (preserving mix) so simulated used hours match `usedHours`.
 * When `usedHours <= 0` or `throughputSource === 'demand'`, returns inputs unchanged.
 */
export function resolveThroughputInputs(
  inputs: ArchimedesInputs,
  horizon: number,
  throughputSource: ArchimedesThroughputSource = 'hours',
): ArchimedesInputs {
  if (throughputSource === 'demand' || !(inputs.usedHours > 0)) {
    return inputs
  }

  const targetHours = Math.min(inputs.usedHours, Math.max(0, inputs.availableHours))
  if (targetHours <= 0 || inputs.availableHours <= 0) {
    return inputs
  }

  const mixPriv = Math.max(0, inputs.availNew || 0)
  const mixTpa = inputs.tpaEnabled === false ? 0 : Math.max(0, inputs.tpaNew || 0)
  if (mixPriv + mixTpa <= 0) {
    return inputs
  }

  const currentUsed = usedHoursFromSim(inputs, horizon)
  if (Math.abs(currentUsed - targetHours) <= HOURS_EPS) {
    return inputs
  }

  // Zero demand: used hours from existing/repurchase only.
  const zeroDemand = scaleDemand(inputs, mixPriv, mixTpa, 0)
  const minUsed = usedHoursFromSim(zeroDemand, horizon)
  if (targetHours <= minUsed + HOURS_EPS) {
    return zeroDemand
  }

  let lo = 0
  let hi = 1
  for (let i = 0; i < 40; i++) {
    const scaled = scaleDemand(inputs, mixPriv, mixTpa, hi)
    const used = usedHoursFromSim(scaled, horizon)
    if (used >= targetHours - HOURS_EPS) break
    // Saturated: more demand cannot raise used hours.
    if (simulateArchimedes(scaled, 1).utilNow >= 0.999) {
      return scaled
    }
    hi *= 2
    if (hi > 1e6) break
  }

  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    const scaled = scaleDemand(inputs, mixPriv, mixTpa, mid)
    const used = usedHoursFromSim(scaled, horizon)
    if (used < targetHours) lo = mid
    else hi = mid
  }

  return scaleDemand(inputs, mixPriv, mixTpa, (lo + hi) / 2)
}
