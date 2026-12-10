import { daysUntilIsoDate } from './licensureSignals.js'

/** Active rent step as the API returns it. No id, org, or deactivated timestamp. */
export type RentStepView = {
  slug: string
  effectiveDate: string
  amountCents: string
  note: string | null
}

export type RentContractView = {
  contractType: string | null
  amountCents: string | null
  billingFrequency: string | null
  steps?: readonly RentStepView[] | null
}

export type CurrentRent = {
  amountCents: string | null
  source: 'step' | 'base'
  since: string | null
}

const DAY_MS = 86_400_000

/** The only old-API tolerance for a missing `steps` list. Callers do not write `steps ?? []`. */
export function stepsOf(contract: { steps?: readonly RentStepView[] | null }): RentStepView[] {
  return Array.isArray(contract.steps) ? [...contract.steps] : []
}

/** UTC calendar day, the same day `daysUntilIsoDate` uses. */
export function utcTodayIso(now: Date): string {
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const day = String(now.getUTCDate()).padStart(2, '0')
  return `${now.getUTCFullYear()}-${month}-${day}`
}

function utcMidnight(iso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (match == null) return Number.NaN
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function plusOneCalendarYear(startMs: number): number {
  const start = new Date(startMs)
  return Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate())
}

function parseCents(amountCents: string | number | null | undefined): number {
  if (typeof amountCents === 'number')
    return Number.isFinite(amountCents) ? amountCents : Number.NaN
  if (amountCents == null || amountCents === '') return Number.NaN
  const parsed = Number.parseInt(String(amountCents), 10)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

function activeSteps(contract: RentContractView): RentStepView[] {
  return stepsOf(contract)
    .filter((step) => step.effectiveDate.length > 0)
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.slug.localeCompare(b.slug))
}

function rentOn(
  steps: readonly RentStepView[],
  dayIso: string,
  base: string | null,
): string | null {
  let chosen: RentStepView | null = null
  for (const step of steps) {
    if (step.effectiveDate <= dayIso) chosen = step
  }
  return chosen != null ? chosen.amountCents : base
}

function onOrBeforeToday(effectiveDate: string, now: Date): boolean {
  const days = daysUntilIsoDate(effectiveDate, now)
  return days != null && days <= 0
}

/** Latest active step on or before today, otherwise the base. A step replaces the base. */
export function currentRent(contract: RentContractView, now: Date): CurrentRent {
  let chosen: RentStepView | null = null
  for (const step of activeSteps(contract)) {
    if (onOrBeforeToday(step.effectiveDate, now)) chosen = step
  }
  if (chosen != null) {
    return { amountCents: chosen.amountCents, source: 'step', since: chosen.effectiveDate }
  }
  return { amountCents: contract.amountCents, source: 'base', since: null }
}

/** Earliest active step strictly after today. A step dated today is current, not next. */
export function nextRentStepDate(contract: RentContractView, now: Date): string | null {
  for (const step of activeSteps(contract)) {
    const days = daysUntilIsoDate(step.effectiveDate, now)
    if (days != null && days > 0) return step.effectiveDate
  }
  return null
}

/**
 * Annualize integer cents by billing frequency.
 * `one_time`, empty, and a non-numeric amount return 0.
 */
export function annualizedAmountCents(
  amountCents: string | number | null | undefined,
  billingFrequency: string | null | undefined,
): number {
  const cents = parseCents(amountCents)
  if (!Number.isFinite(cents)) return 0
  switch (billingFrequency) {
    case 'monthly':
      return cents * 12
    case 'quarterly':
      return cents * 4
    case 'annual':
      return cents
    case 'one_time':
      return 0
    default:
      return 0
  }
}

function halfUp(rate: number, stretchDays: number, windowDays: number): number {
  if (windowDays <= 0 || stretchDays <= 0) return 0
  const product = rate * stretchDays
  const whole = Math.floor(product / windowDays)
  const remainder = product % windowDays
  return 2 * remainder >= windowDays ? whole + 1 : whole
}

function isoFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function projectedFromSteps(contract: RentContractView, now: Date): number {
  const today = utcTodayIso(now)
  const start = utcMidnight(today)
  const end = plusOneCalendarYear(start)
  const windowDays = Math.round((end - start) / DAY_MS)
  const steps = activeSteps(contract)
  const splits = steps
    .map((step) => utcMidnight(step.effectiveDate))
    .filter((ms) => ms > start && ms < end)
    .sort((a, b) => a - b)
  const bounds = [start, ...splits, end]
  let total = 0
  for (let i = 0; i < bounds.length - 1; i += 1) {
    const from = bounds[i]!
    const to = bounds[i + 1]!
    const rate = annualizedAmountCents(
      rentOn(steps, isoFromMs(from), contract.amountCents),
      contract.billingFrequency,
    )
    total += halfUp(rate, Math.round((to - from) / DAY_MS), windowDays)
  }
  return total
}

/** One contract's contribution to the 12-month run-rate. End date is not an input. */
export function projectedAnnualSpendCents(contract: RentContractView, now: Date): number {
  if (contract.contractType !== 'rent' || activeSteps(contract).length === 0) {
    return annualizedAmountCents(contract.amountCents, contract.billingFrequency)
  }
  return projectedFromSteps(contract, now)
}
