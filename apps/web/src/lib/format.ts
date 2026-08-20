/**
 * Shared date / currency / percent formatting for apps/web (Intl only — not date-fns).
 *
 * Timezone policy:
 * - Clinical timestamps (visits, measures, admin "updated at"): browser-local via default Intl
 * - Reporting / trend period axes keyed as UTC calendar dates: pin `timeZone: 'UTC'`
 *   (see {@link formatMonthYear})
 * - DOB / date-only fields stored as YYYY-MM-DD: prefer the UTC calendar date so local
 *   midnight shifts do not move the day (see {@link formatDate} date-only detection)
 */

export type DateInput = string | number | Date | null | undefined

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function invalid(): string {
  return '—'
}

/** Parse a YYYY-MM-DD (or full ISO) value into a Date, or null if unusable. */
export function parseDateInput(value: DateInput): Date | null {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (typeof value === 'number') {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (DATE_ONLY_RE.test(trimmed)) {
    const d = new Date(`${trimmed}T00:00:00.000Z`)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const d = new Date(trimmed)
  return Number.isNaN(d.getTime()) ? null : d
}

function isDateOnlyString(value: DateInput): boolean {
  return typeof value === 'string' && DATE_ONLY_RE.test(value.trim())
}

export type FormatDateOptions = Intl.DateTimeFormatOptions & {
  /** Override locale (default: runtime default). */
  locale?: string
}

function hasDateFieldOptions(opts: Intl.DateTimeFormatOptions): boolean {
  return (
    opts.dateStyle != null ||
    opts.year != null ||
    opts.month != null ||
    opts.day != null ||
    opts.weekday != null
  )
}

/**
 * Locale short/medium date. YYYY-MM-DD inputs use `timeZone: 'UTC'` unless overridden.
 */
export function formatDate(value: DateInput, options?: FormatDateOptions): string {
  const d = parseDateInput(value)
  if (d == null) return invalid()
  const { locale, ...intl } = options ?? {}
  const opts: Intl.DateTimeFormatOptions = { ...intl }
  if (opts.timeZone == null && isDateOnlyString(value)) {
    opts.timeZone = 'UTC'
  }
  if (!hasDateFieldOptions(opts)) {
    opts.dateStyle = 'short'
  }
  return d.toLocaleDateString(locale, opts)
}

/**
 * Date + time in the browser-local zone (clinical / admin timestamps).
 */
export function formatDateTime(value: DateInput, options?: FormatDateOptions): string {
  const d = parseDateInput(value)
  if (d == null) return invalid()
  const { locale, ...intl } = options ?? {}
  const opts: Intl.DateTimeFormatOptions = { ...intl }
  if (!hasDateFieldOptions(opts) && opts.timeStyle == null && opts.hour == null) {
    opts.dateStyle = 'short'
    opts.timeStyle = 'short'
  }
  return d.toLocaleString(locale, opts)
}

/**
 * Month + year for reporting / trend axes. Always UTC calendar months.
 */
export function formatMonthYear(value: DateInput): string {
  let d: Date | null = null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const day = trimmed.slice(0, 10)
    if (DATE_ONLY_RE.test(day)) {
      d = new Date(`${day}T00:00:00.000Z`)
    }
  }
  if (d == null) d = parseDateInput(value)
  if (d == null || Number.isNaN(d.getTime())) return invalid()
  return d.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export type FormatUsdOptions = {
  locale?: string
  maximumFractionDigits?: number
  minimumFractionDigits?: number
}

/** Currency USD (full). Amount is whole/fractional dollars. */
export function formatUsd(amount: number, options?: FormatUsdOptions): string {
  if (!Number.isFinite(amount)) return invalid()
  return new Intl.NumberFormat(options?.locale ?? 'en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: options?.maximumFractionDigits,
    minimumFractionDigits: options?.minimumFractionDigits,
  }).format(amount)
}

/**
 * Compact USD for charts / KPI strips: `$1.2M` / `$45k` / `$850`.
 * Amount is whole/fractional dollars.
 */
export function formatUsdCompact(amount: number): string {
  if (!Number.isFinite(amount)) return invalid()
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1000)}k`
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`
}

/**
 * Format integer USD cents (string or number) as currency.
 * Canonical helper for CDR and operational money columns.
 * Negatives keep their sign (credits / refunds / write-downs).
 */
export function formatUsdFromCents(
  cents: string | number | null | undefined,
  options?: FormatUsdOptions,
): string {
  if (cents == null || cents === '') return invalid()
  const value = typeof cents === 'number' ? cents : Number.parseInt(cents, 10)
  if (!Number.isFinite(value)) return invalid()
  return formatUsd(value / 100, options)
}

/**
 * Compact USD from integer cents for KPI strips / charts.
 */
export function formatUsdCompactFromCents(cents: string | number | null | undefined): string {
  if (cents == null || cents === '') return invalid()
  const value = typeof cents === 'number' ? cents : Number.parseInt(cents, 10)
  if (!Number.isFinite(value)) return invalid()
  return formatUsdCompact(value / 100)
}

export type FormatPercentOptions = {
  /** When true, treat `value` as a 0–1 fraction (0.15 → 15%). Default: already a percent number. */
  fraction?: boolean
  maximumFractionDigits?: number
  minimumFractionDigits?: number
  locale?: string
}

/** Percent display; default assumes `value` is already in percent units (15 → 15%). */
export function formatPercent(value: number, options?: FormatPercentOptions): string {
  if (!Number.isFinite(value)) return invalid()
  const n = options?.fraction === true ? value * 100 : value
  const digits = options?.maximumFractionDigits
  const min = options?.minimumFractionDigits
  if (digits == null && min == null) {
    return `${Math.round(n)}%`
  }
  return `${n.toLocaleString(options?.locale ?? 'en-US', {
    maximumFractionDigits: digits ?? 0,
    minimumFractionDigits: min ?? 0,
  })}%`
}

/** Relative change from baseline → plan. Positive when plan > baseline. Null when baseline is ~0. */
export function relativeChange(baseline: number, plan: number): number | null {
  if (!(baseline > 0)) return null
  return (plan - baseline) / baseline
}

/** Format relative change (`+20%`, `−12%`, `0%`). */
export function formatRelativeChangePct(change: number): string {
  const pct = Math.round(change * 100)
  if (pct === 0) return '0%'
  const sign = pct > 0 ? '+' : '−'
  return `${sign}${Math.abs(pct)}%`
}

export function relativeChangeTone(change: number): 'up' | 'down' | 'flat' {
  const pct = Math.round(change * 100)
  if (pct === 0) return 'flat'
  return pct > 0 ? 'up' : 'down'
}
