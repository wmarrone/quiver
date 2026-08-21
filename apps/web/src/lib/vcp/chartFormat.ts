import { formatPercent, formatUsd, formatUsdCompact } from '@/lib/format'

/** Full USD with sign; wraps {@link formatUsd}. */
export function fmt$(v: number): string {
  return formatUsd(Math.round(v), { maximumFractionDigits: 0 })
}

/**
 * Compact USD for Archimedes/VCP charts.
 * Uses {@link formatUsdCompact} at ≥$10k; below that keeps the historical always-`k` scale.
 */
export function fmt$k(v: number): string {
  if (!Number.isFinite(v)) return '—'
  const abs = Math.abs(v)
  if (abs >= 10_000) return formatUsdCompact(v)
  const sign = v < 0 ? '-' : ''
  return `${sign}$${Math.round(abs / 1000)}k`
}

/** Fraction (0–1) → percent string. */
export function pct(v: number): string {
  return formatPercent(v, { fraction: true })
}
