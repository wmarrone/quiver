const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

export function formatUsd(n: number): string {
  return usd.format(n)
}

export function formatCellAmount(n: number | string): string {
  if (typeof n === 'string') return n
  return formatUsd(n)
}

export function formatCount(n: number): string {
  return String(Math.round(n))
}

/** Display-only rounding for modeled percentages (margins, rates in tables). */
export function formatPercentDisplay(n: number, fractionDigits = 2): string {
  if (!Number.isFinite(n)) return (0).toFixed(fractionDigits)
  return n.toFixed(fractionDigits)
}
