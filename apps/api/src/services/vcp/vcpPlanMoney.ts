/** Public VCP money is whole USD. Persistence is integer cents. Convert once. */

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100)
}

export function centsToDollars(cents: number): number {
  return Math.round(cents / 100)
}
