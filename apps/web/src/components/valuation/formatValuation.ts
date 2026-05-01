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
