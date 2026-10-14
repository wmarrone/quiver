export const ZERO_CENTS = '0'

export function parseCents(value: string | number | null | undefined): number {
  if (value == null || value === '') return 0
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(n) ? n : 0
}

export function centsString(value: number): string {
  if (!Number.isFinite(value)) return ZERO_CENTS
  return String(Math.trunc(value))
}

export function addCents(left: string, right: string): string {
  return centsString(parseCents(left) + parseCents(right))
}
