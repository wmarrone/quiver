/**
 * Equilibrium reward model from basic_eq_formula.md
 *
 * Notation mapping:
 *   ν  availableNew      available new customers per period
 *   κ  capacity           time capacity per period
 *   τ_N timeNew           time spent per new customer
 *   τ_E timeExisting      time spent per period per existing customer
 *   ρ_N conversionRate    fraction of new customers converted per period
 *   ρ_E lossRate          fraction of existing customers lost per period
 *   r_N rewardNew         reward for each new customer converted
 *   r_E rewardExisting    reward for each existing customer per period
 *   ν̃  criticalAvailableNew
 *   R* reward             equilibrium reward
 */

export interface EquilibriumParams {
  /** ν — available new customers per period */
  availableNew: number
  /** κ — time capacity per period */
  capacity: number
  /** τ_N — time spent per new customer */
  timeNew: number
  /** τ_E — time spent per period per existing customer */
  timeExisting: number
  /** ρ_N — fraction of new customers converted per period */
  conversionRate: number
  /** ρ_E — fraction of existing customers lost per period */
  lossRate: number
  /** r_N — reward for each new customer converted */
  rewardNew: number
  /** r_E — reward for each existing customer per period */
  rewardExisting: number
}

export type EquilibriumRegime = 'at-or-above-critical' | 'below-critical'

export interface EquilibriumResult {
  /** R* — equilibrium reward */
  reward: number
  /** ν̃ — critical available new customers threshold */
  criticalAvailableNew: number
  /** Which branch of the piecewise formula was used */
  regime: EquilibriumRegime
}

export type EquilibriumTraceStep = {
  label: string
  expression: string
  value: number | string | null
}

export type EquilibriumTraceResult = {
  result: EquilibriumResult
  steps: EquilibriumTraceStep[]
}

type CriticalParams = Pick<
  EquilibriumParams,
  'capacity' | 'timeNew' | 'timeExisting' | 'conversionRate' | 'lossRate'
>

function fmt(n: number): string {
  if (Number.isInteger(n)) {
    return String(n)
  }
  const rounded = Math.round(n * 1_000_000) / 1_000_000
  return String(rounded)
}

/**
 * ν̃ = (ρ_E · κ) / (ρ_E · τ_N + ρ_N · τ_E)
 */
export function criticalAvailableNew(params: CriticalParams): number {
  const { capacity, timeNew, timeExisting, conversionRate, lossRate } = params
  const denominator = lossRate * timeNew + conversionRate * timeExisting

  if (denominator === 0) {
    throw new Error(
      'Cannot compute critical available new: lossRate * timeNew + conversionRate * timeExisting is zero',
    )
  }

  return (lossRate * capacity) / denominator
}

/**
 * Computes equilibrium reward R* using the piecewise formula:
 *
 *   R* = (ρ_N · κ · (r_N · ρ_E + r_E)) / (ρ_E · τ_N + ρ_N · τ_E)   if ν ≥ ν̃
 *   R* = ρ_N · ν · (r_N + r_E / ρ_E)                                 if ν < ν̃
 */
export function traceEquilibriumReward(params: EquilibriumParams): EquilibriumTraceResult {
  const {
    availableNew: nu,
    capacity: kappa,
    timeNew: tauN,
    timeExisting: tauE,
    conversionRate: rhoN,
    lossRate: rhoE,
    rewardNew: rN,
    rewardExisting: rE,
  } = params

  const steps: EquilibriumTraceStep[] = []
  const denominator = rhoE * tauN + rhoN * tauE

  steps.push({
    label: 'Shared denominator',
    expression: `ρ_E·τ_N + ρ_N·τ_E = ${fmt(rhoE)}·${fmt(tauN)} + ${fmt(rhoN)}·${fmt(tauE)}`,
    value: denominator,
  })

  if (denominator === 0) {
    throw new Error(
      'Cannot compute critical available new: lossRate * timeNew + conversionRate * timeExisting is zero',
    )
  }

  const nuTilde = (rhoE * kappa) / denominator

  steps.push({
    label: 'Critical threshold (ν̃)',
    expression: `(ρ_E·κ) / (ρ_E·τ_N + ρ_N·τ_E) = (${fmt(rhoE)}·${fmt(kappa)}) / ${fmt(denominator)}`,
    value: nuTilde,
  })

  steps.push({
    label: 'Regime branch',
    expression: `ν (${fmt(nu)}) ${nu >= nuTilde ? '≥' : '<'} ν̃ (${fmt(nuTilde)})`,
    value:
      nu >= nuTilde ? 'capacity-bound (at-or-above-critical)' : 'demand-bound (below-critical)',
  })

  if (nu >= nuTilde) {
    const rewardNumerator = rhoN * kappa * (rN * rhoE + rE)
    const reward = rewardNumerator / denominator

    steps.push({
      label: 'Monthly equilibrium (R*)',
      expression: `(ρ_N·κ·(r_N·ρ_E + r_E)) / (ρ_E·τ_N + ρ_N·τ_E) = (${fmt(rhoN)}·${fmt(kappa)}·(${fmt(rN)}·${fmt(rhoE)} + ${fmt(rE)})) / ${fmt(denominator)}`,
      value: reward,
    })

    return {
      result: {
        reward,
        criticalAvailableNew: nuTilde,
        regime: 'at-or-above-critical',
      },
      steps,
    }
  }

  if (rhoE === 0) {
    throw new Error('Cannot compute equilibrium reward below critical threshold: lossRate is zero')
  }

  const reward = rhoN * nu * (rN + rE / rhoE)

  steps.push({
    label: 'Monthly equilibrium (R*)',
    expression: `ρ_N·ν·(r_N + r_E/ρ_E) = ${fmt(rhoN)}·${fmt(nu)}·(${fmt(rN)} + ${fmt(rE)}/${fmt(rhoE)})`,
    value: reward,
  })

  return {
    result: {
      reward,
      criticalAvailableNew: nuTilde,
      regime: 'below-critical',
    },
    steps,
  }
}

export function equilibriumReward(params: EquilibriumParams): EquilibriumResult {
  return traceEquilibriumReward(params).result
}
