import type { LicenseStatusKey } from './licenseStatuses.js'

/** Shared due-soon thresholds (days) for operational and staff licensure signals. */
export const LICENSE_CRITICAL_DAYS = 14
export const LICENSE_WARNING_DAYS = 30
export const LICENSE_INFO_DAYS = 90

export type LicenseSignalSeverity = 'critical' | 'warning' | 'info'

export interface LicenseDueDatesInput {
  readonly renewsOn?: string | null
  readonly expiresOn?: string | null
}

/**
 * Effective due date for a license: the earlier of `renewsOn` and `expiresOn`
 * among non-null `YYYY-MM-DD` strings, or `null` when neither is set.
 */
export function effectiveLicenseDueDate(dates: LicenseDueDatesInput): string | null {
  const r = dates.renewsOn && dates.renewsOn.length > 0 ? dates.renewsOn : null
  const e = dates.expiresOn && dates.expiresOn.length > 0 ? dates.expiresOn : null
  if (r != null && e != null) return r <= e ? r : e
  return r ?? e
}

/**
 * Whole UTC calendar days from `now` until `iso` (leading `YYYY-MM-DD`, accepting
 * date-only strings or ISO timestamps with a leading date prefix).
 * Negative when overdue; `null` when `iso` is absent or malformed.
 * Uses UTC calendar days to match `opsSignals.ts`.
 */
export function daysUntilIsoDate(
  iso: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return null
  const target = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.round((target - today) / 86_400_000)
}

export function severityForLicenseDays(days: number | null): LicenseSignalSeverity | null {
  if (days == null) return null
  if (days <= LICENSE_CRITICAL_DAYS) return 'critical'
  if (days <= LICENSE_WARNING_DAYS) return 'warning'
  if (days <= LICENSE_INFO_DAYS) return 'info'
  return null
}

/** Mutually exclusive renewals summary bucket derived from the shared thresholds. */
export type StaffLicenseRenewalBucket =
  | 'expiredOrOverdue'
  | 'dueWithin14Days'
  | 'dueWithin30Days'
  | 'dueWithin90Days'

/**
 * Classifies an active license into its mutually exclusive renewals KPI bucket
 * using the shared `LICENSE_CRITICAL_DAYS` / `LICENSE_WARNING_DAYS` / `LICENSE_INFO_DAYS`
 * thresholds, or `null` when more than `LICENSE_INFO_DAYS` remain (or no due date is set).
 */
export function staffLicenseRenewalBucket(
  status: LicenseStatusKey,
  daysUntil: number | null,
): StaffLicenseRenewalBucket | null {
  if (status === 'expired' || (daysUntil != null && daysUntil < 0)) {
    return 'expiredOrOverdue'
  }
  if (daysUntil == null) return null
  if (daysUntil <= LICENSE_CRITICAL_DAYS) return 'dueWithin14Days'
  if (daysUntil <= LICENSE_WARNING_DAYS) return 'dueWithin30Days'
  if (daysUntil <= LICENSE_INFO_DAYS) return 'dueWithin90Days'
  return null
}

export interface StaffLicenseSignalInput {
  readonly status: LicenseStatusKey
  readonly renewsOn: string | null
  readonly expiresOn: string | null
}

export interface StaffLicenseSignal {
  readonly dueDate: string | null
  readonly daysUntil: number | null
  readonly severity: LicenseSignalSeverity | null
}

/**
 * Computes the effective due date, days remaining, and severity for a staff license.
 * A license whose status is `'expired'` is always `'critical'` regardless of dates.
 */
export function staffLicenseSignal(
  input: StaffLicenseSignalInput,
  now: Date = new Date(),
): StaffLicenseSignal {
  const dueDate = effectiveLicenseDueDate({
    renewsOn: input.renewsOn,
    expiresOn: input.expiresOn,
  })
  const daysUntil = daysUntilIsoDate(dueDate, now)
  const severity: LicenseSignalSeverity | null =
    input.status === 'expired' ? 'critical' : severityForLicenseDays(daysUntil)
  return { dueDate, daysUntil, severity }
}
