export function fmt$(v: number): string {
  const sign = v < 0 ? '-$' : '$'
  return sign + Math.round(Math.abs(v)).toLocaleString()
}

export function fmt$k(v: number): string {
  const sign = v < 0 ? '-' : ''
  const abs = Math.abs(v)
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`
  return `${sign}$${Math.round(abs / 1000)}k`
}

export function pct(v: number): string {
  return `${Math.round(v * 100)}%`
}
