import {
  contractMatchesOpsContext,
  equipmentMatchesOpsContext,
  licenseMatchesOpsContext,
  locationMatchesOpsContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { formatDate } from '@/lib/format'
import type {
  BillingFrequencyKey,
  EquipmentResponse,
  LocationResponse,
  OpsLicenseResponse,
  VendorContractResponse,
} from '@quiver/types'
import { CONTRACT_TYPE_BY_KEY, LICENSE_TYPE_BY_KEY } from '@quiver/types'

/** Overdue or due within this many days → critical. */
export const CRITICAL_DAYS = 14
/** Due within this many days (and not critical) → warning. */
export const WARNING_DAYS = 30
/** Due within this many days (and not warning) → info. */
export const INFO_DAYS = 90

export type Severity = 'critical' | 'warning' | 'info'

export type AttentionKind = 'license' | 'contract' | 'notice' | 'calibration' | 'warranty' | 'gap'

export type AttentionSection = 'contracts' | 'licenses' | 'equipment' | 'locations'

export type AttentionItem = {
  id: string
  kind: AttentionKind
  severity: Severity
  title: string
  detail: string
  dueDate: string | null
  daysUntil: number | null
  section: AttentionSection
}

/** One display row after collapsing same-type attention items. */
export type AttentionGroup = {
  key: string
  kind: AttentionKind
  severity: Severity
  section: AttentionSection
  title: string
  detail: string
  dueDate: string | null
  daysUntil: number | null
  count: number
  /** First item — used for section navigation. */
  primary: AttentionItem
}

/** Default character budget for joined entity names in a grouped detail line. */
export const ATTENTION_DETAIL_MAX_CHARS = 120

export type OpsSignals = {
  counts: {
    locations: number
    contracts: number
    licenses: number
    equipment: number
  }
  /** Signed integer USD cents (annualized recurring contract spend). */
  annualSpendCents: number
  /** Signed integer USD cents (one-time contract spend). */
  oneTimeSpendCents: number
  /** Signed integer USD cents (sum of equipment currentValueCents). */
  assetValueCents: number
  expiring: {
    licenses90: number
    contracts90: number
    noticeWindows30: number
  }
  equipmentReadiness: {
    calibrationOverdue: number
    calibrationDue30: number
    warranty90: number
  }
  attention: AttentionItem[]
  worst: Severity | null
}

export type OpsSignalsInput = {
  locations: LocationResponse[]
  contracts: VendorContractResponse[]
  licenses: OpsLicenseResponse[]
  equipment: EquipmentResponse[]
}

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
}

/** Calendar days from today (UTC date) until the ISO date string. Negative = overdue. */
export function daysUntil(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (iso == null || iso.length === 0) return null
  const due = parseIsoDateOnly(iso)
  if (due == null) return null
  const today = startOfUtcDay(now)
  return Math.round((due.getTime() - today.getTime()) / 86_400_000)
}

export function severityForDays(days: number | null): Severity | null {
  if (days == null) return null
  if (days <= CRITICAL_DAYS) return 'critical'
  if (days <= WARNING_DAYS) return 'warning'
  if (days <= INFO_DAYS) return 'info'
  return null
}

export function formatDueLabel(days: number | null, dueDate: string | null = null): string {
  if (days == null) {
    if (dueDate == null) return '—'
    return formatShortDate(dueDate)
  }
  if (days < 0) return `Overdue ${Math.abs(days)}d`
  if (days === 0) return 'Due today'
  if (days <= INFO_DAYS) return `Due in ${days}d`
  return dueDate != null ? formatShortDate(dueDate) : `Due in ${days}d`
}

/**
 * Annualize a contract amount (integer cents) by billing frequency.
 * `one_time` returns 0 (tracked separately as one-time spend).
 */
export function annualizedAmountCents(
  amountCents: string | number | null | undefined,
  billingFrequency: BillingFrequencyKey | string | null | undefined,
): number {
  const cents =
    typeof amountCents === 'number'
      ? amountCents
      : amountCents == null || amountCents === ''
        ? NaN
        : Number.parseInt(String(amountCents), 10)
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

/** Notice deadline = endDate − cancellationNoticeDays (ISO date). */
export function noticeDeadline(contract: {
  endDate: string | null
  cancellationNoticeDays: number | null
}): string | null {
  if (contract.endDate == null || contract.endDate.length === 0) return null
  const days = contract.cancellationNoticeDays
  if (days == null || !Number.isFinite(days) || days < 0) return null
  const end = parseIsoDateOnly(contract.endDate)
  if (end == null) return null
  end.setUTCDate(end.getUTCDate() - Math.floor(days))
  return end.toISOString().slice(0, 10)
}

function parseCents(value: string | null | undefined): number | null {
  if (value == null || value === '') return null
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) ? n : null
}

export function worstSeverity(items: AttentionItem[]): Severity | null {
  let worst: Severity | null = null
  for (const item of items) {
    if (worst == null || SEVERITY_RANK[item.severity] < SEVERITY_RANK[worst]) {
      worst = item.severity
    }
  }
  return worst
}

function groupKey(item: AttentionItem): string {
  return `${item.severity}|${item.kind}|${item.title}|${item.section}`
}

/**
 * Join entity labels with commas; stop before exceeding `maxChars` and append an ellipsis.
 */
export function formatGroupedDetail(
  details: string[],
  maxChars: number = ATTENTION_DETAIL_MAX_CHARS,
): string {
  const labels = details.map((d) => d.trim()).filter((d) => d.length > 0 && d !== '—')
  if (labels.length === 0) return '—'

  let out = ''
  for (const label of labels) {
    const next = out.length === 0 ? label : `${out}, ${label}`
    if (next.length <= maxChars) {
      out = next
      continue
    }
    if (out.length === 0) {
      const room = Math.max(1, maxChars - 1)
      return `${label.slice(0, room)}…`
    }
    return `${out}…`
  }
  return out
}

function formatGroupedTitle(item: AttentionItem, count: number): string {
  if (count <= 1) return item.title

  switch (item.title) {
    case 'No insurance contract':
      return `${count} locations need an insurance contract`
    case 'Missing lease contract':
      return `${count} locations need a lease contract`
    case 'Needs operating unit':
      return `${count} locations need an operating unit`
    case 'No licenses on file':
      return item.title
    case 'Calibration due':
      return `${count} calibrations due`
    case 'Warranty expiring':
      return `${count} warranties expiring`
    default:
      break
  }

  if (item.kind === 'notice' && item.title.endsWith(' notice window')) {
    const stem = item.title.slice(0, -' notice window'.length)
    return `${count} ${stem} notice windows`
  }
  if (item.kind === 'contract' && item.title.endsWith(' contract')) {
    const stem = item.title.slice(0, -' contract'.length)
    return `${count} ${stem} contracts`
  }
  if (item.kind === 'license' && item.title.endsWith(' license')) {
    const stem = item.title.slice(0, -' license'.length)
    return `${count} ${stem} licenses`
  }
  return `${count}× ${item.title}`
}

/**
 * Collapse same-type attention rows (same severity, kind, title, section) into one display
 * group with a count and a truncated list of entity names.
 */
export function groupAttentionItems(items: AttentionItem[]): AttentionGroup[] {
  const buckets = new Map<string, AttentionItem[]>()
  for (const item of items) {
    const key = groupKey(item)
    const bucket = buckets.get(key)
    if (bucket != null) bucket.push(item)
    else buckets.set(key, [item])
  }

  const groups: AttentionGroup[] = []
  for (const [key, bucket] of buckets) {
    const primary = bucket[0]!
    let daysUntil: number | null = null
    let dueDate: string | null = null
    for (const item of bucket) {
      if (item.daysUntil == null) continue
      if (daysUntil == null || item.daysUntil < daysUntil) {
        daysUntil = item.daysUntil
        dueDate = item.dueDate
      }
    }
    groups.push({
      key,
      kind: primary.kind,
      severity: primary.severity,
      section: primary.section,
      title: formatGroupedTitle(primary, bucket.length),
      detail: formatGroupedDetail(bucket.map((i) => i.detail)),
      dueDate,
      daysUntil,
      count: bucket.length,
      primary,
    })
  }

  groups.sort((a, b) => {
    const sr = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    if (sr !== 0) return sr
    const ad = a.daysUntil ?? Number.POSITIVE_INFINITY
    const bd = b.daysUntil ?? Number.POSITIVE_INFINITY
    if (ad !== bd) return ad - bd
    return a.title.localeCompare(b.title)
  })

  return groups
}

export function buildOpsSignals(
  input: OpsSignalsInput,
  ctx: OpsListContext = {},
  now: Date = new Date(),
): OpsSignals {
  const locations = input.locations.filter((r) => locationMatchesOpsContext(r, ctx))
  const contracts = input.contracts.filter((r) =>
    contractMatchesOpsContext(r, ctx, input.locations),
  )
  const licenses = input.licenses.filter((r) => licenseMatchesOpsContext(r, ctx, input.locations))
  const equipment = input.equipment.filter((r) =>
    equipmentMatchesOpsContext(r, ctx, input.locations),
  )

  const attention: AttentionItem[] = []
  let annualSpendCents = 0
  let oneTimeSpendCents = 0
  let licenses90 = 0
  let contracts90 = 0
  let noticeWindows30 = 0
  let calibrationOverdue = 0
  let calibrationDue30 = 0
  let warranty90 = 0
  let assetValueCents = 0

  for (const lic of licenses) {
    if (lic.deactivatedAt != null) continue
    const days = daysUntil(lic.expirationDate, now)
    const sev = lic.status === 'expired' ? ('critical' as const) : severityForDays(days)
    if (days != null && days <= INFO_DAYS) licenses90 += 1
    if (sev != null) {
      const typeName = LICENSE_TYPE_BY_KEY.get(lic.licenseType)?.name ?? lic.licenseType
      attention.push({
        id: `license:${lic.slug}`,
        kind: 'license',
        severity: sev,
        title: `${typeName} license`,
        detail: lic.licenseNumber,
        dueDate: lic.expirationDate,
        daysUntil: days,
        section: 'licenses',
      })
    }
  }

  for (const c of contracts) {
    if (c.deactivatedAt != null) continue
    if (c.status === 'expired') {
      // Still count toward spend? No — expired contracts don't contribute to run-rate.
    } else {
      const cents = parseCents(c.amountCents)
      if (cents != null) {
        if (c.billingFrequency === 'one_time') {
          oneTimeSpendCents += cents
        } else {
          annualSpendCents += annualizedAmountCents(cents, c.billingFrequency)
        }
      }
    }

    const endDays = daysUntil(c.endDate, now)
    const endSev = c.status === 'expired' ? ('critical' as const) : severityForDays(endDays)
    if (endDays != null && endDays <= INFO_DAYS) contracts90 += 1
    if (endSev != null) {
      const typeName = CONTRACT_TYPE_BY_KEY.get(c.contractType)?.name ?? c.contractType
      attention.push({
        id: `contract:${c.slug}`,
        kind: 'contract',
        severity: endSev,
        title: `${typeName} contract`,
        detail: c.description?.trim() || '—',
        dueDate: c.endDate,
        daysUntil: endDays,
        section: 'contracts',
      })
    }

    const noticeIso = noticeDeadline(c)
    const noticeDays = daysUntil(noticeIso, now)
    const noticeSev = severityForDays(noticeDays)
    if (noticeDays != null && noticeDays <= WARNING_DAYS) noticeWindows30 += 1
    // Surface notice windows that are closing (or past) when the contract still auto-renews
    // or has a notice requirement — even if end date itself is farther out.
    if (
      noticeSev != null &&
      (c.autoRenew || (c.cancellationNoticeDays != null && c.cancellationNoticeDays > 0))
    ) {
      // Avoid duplicate critical noise when end date itself is already flagged nearby
      const alreadyCriticalEnd =
        endSev === 'critical' && endDays != null && Math.abs((endDays ?? 0) - (noticeDays ?? 0)) < 2
      if (!alreadyCriticalEnd) {
        const typeName = CONTRACT_TYPE_BY_KEY.get(c.contractType)?.name ?? c.contractType
        attention.push({
          id: `notice:${c.slug}`,
          kind: 'notice',
          severity: noticeSev,
          title: `${typeName} notice window`,
          detail: c.autoRenew
            ? 'Auto-renew — cancel before notice deadline'
            : 'Cancellation notice deadline',
          dueDate: noticeIso,
          daysUntil: noticeDays,
          section: 'contracts',
        })
      }
    }
  }

  for (const eq of equipment) {
    if (eq.deactivatedAt != null) continue
    const valueCents = parseCents(eq.currentValueCents)
    if (valueCents != null) {
      assetValueCents += valueCents
    }

    const calDays = daysUntil(eq.calibrationDueDate, now)
    if (calDays != null) {
      if (calDays < 0) calibrationOverdue += 1
      else if (calDays <= WARNING_DAYS) calibrationDue30 += 1
      const calSev = severityForDays(calDays)
      if (calSev != null) {
        const label = [eq.make, eq.model].filter(Boolean).join(' ') || eq.equipmentType
        attention.push({
          id: `calibration:${eq.slug}`,
          kind: 'calibration',
          severity: calSev,
          title: 'Calibration due',
          detail: label,
          dueDate: eq.calibrationDueDate,
          daysUntil: calDays,
          section: 'equipment',
        })
      }
    }

    const warDays = daysUntil(eq.warrantyExpiration, now)
    if (warDays != null && warDays <= INFO_DAYS) warranty90 += 1
    const warSev = severityForDays(warDays)
    if (warSev != null) {
      const label = [eq.make, eq.model].filter(Boolean).join(' ') || eq.equipmentType
      attention.push({
        id: `warranty:${eq.slug}`,
        kind: 'warranty',
        severity: warSev,
        title: 'Warranty expiring',
        detail: label,
        dueDate: eq.warrantyExpiration,
        daysUntil: warDays,
        section: 'equipment',
      })
    }
  }

  const activeLocations = locations.filter((l) => l.deactivatedAt == null)

  // Harvest / import can create locations with no operating unit — surface assignment gaps
  // wherever the lens includes those sites (portfolio, practice, or unit dashboards).
  for (const loc of activeLocations) {
    if (loc.operatingUnitSlug != null) continue
    attention.push({
      id: `gap:operating-unit:${loc.slug}`,
      kind: 'gap',
      severity: 'warning',
      title: 'Needs operating unit',
      detail: loc.name,
      dueDate: null,
      daysUntil: null,
      section: 'locations',
    })
  }

  // Coverage gaps — only when scoped to a practice or location (portfolio-wide gaps are noisy).
  const scoped =
    (ctx.practiceSlug != null && ctx.practiceSlug.length > 0) ||
    (ctx.locationSlug != null && ctx.locationSlug.length > 0)

  if (scoped) {
    const activeContracts = contracts.filter(
      (c) => c.deactivatedAt == null && c.status !== 'expired',
    )
    const activeLicenses = licenses.filter((l) => l.deactivatedAt == null && l.status !== 'expired')

    for (const loc of activeLocations) {
      const locContracts = activeContracts.filter(
        (c) =>
          c.locationSlug === loc.slug ||
          c.appliesToLocationSlugs.includes(loc.slug) ||
          (c.scope !== 'location' &&
            c.appliesToLocationSlugs.length === 0 &&
            (c.ownerOrgSlug === loc.ownerOrgSlug || c.scope === 'network')),
      )
      const hasRent = locContracts.some((c) => c.contractType === 'rent')
      const hasInsurance = locContracts.some((c) => c.contractType === 'insurance')

      if (loc.tenure === 'leased' && !hasRent) {
        attention.push({
          id: `gap:rent:${loc.slug}`,
          kind: 'gap',
          severity: 'warning',
          title: 'Missing lease contract',
          detail: loc.name,
          dueDate: null,
          daysUntil: null,
          section: 'contracts',
        })
      }
      if (!hasInsurance) {
        attention.push({
          id: `gap:insurance:${loc.slug}`,
          kind: 'gap',
          severity: 'info',
          title: 'No insurance contract',
          detail: loc.name,
          dueDate: null,
          daysUntil: null,
          section: 'contracts',
        })
      }
    }

    if (activeLicenses.length === 0 && (activeLocations.length > 0 || scoped)) {
      attention.push({
        id: `gap:licenses:${ctx.locationSlug ?? ctx.practiceSlug ?? 'scope'}`,
        kind: 'gap',
        severity: 'warning',
        title: 'No licenses on file',
        detail: ctx.locationSlug != null ? 'This location' : 'This practice',
        dueDate: null,
        daysUntil: null,
        section: 'licenses',
      })
    }
  }

  attention.sort((a, b) => {
    const sr = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    if (sr !== 0) return sr
    const ad = a.daysUntil ?? Number.POSITIVE_INFINITY
    const bd = b.daysUntil ?? Number.POSITIVE_INFINITY
    if (ad !== bd) return ad - bd
    return a.title.localeCompare(b.title)
  })

  return {
    counts: {
      locations: locations.filter((l) => l.deactivatedAt == null).length,
      contracts: contracts.filter((c) => c.deactivatedAt == null).length,
      licenses: licenses.filter((l) => l.deactivatedAt == null).length,
      equipment: equipment.filter((e) => e.deactivatedAt == null).length,
    },
    annualSpendCents,
    oneTimeSpendCents,
    assetValueCents,
    expiring: { licenses90, contracts90, noticeWindows30 },
    equipmentReadiness: { calibrationOverdue, calibrationDue30, warranty90 },
    attention,
    worst: worstSeverity(attention),
  }
}

function parseIsoDateOnly(iso: string): Date | null {
  // Prefer YYYY-MM-DD as UTC midnight so day math is stable across timezones.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (m == null) {
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? null : startOfUtcDay(d)
  }
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

function formatShortDate(iso: string): string {
  const d = parseIsoDateOnly(iso)
  if (d == null) return iso
  return formatDate(d, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
    locale: 'en-US',
  })
}
