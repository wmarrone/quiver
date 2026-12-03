import { In, IsNull, type DataSource } from 'typeorm'
import {
  staffLicenseRenewalBucket,
  staffLicenseSignal,
  type LicenseSignalSeverity,
  type StaffFilterOptions,
  type StaffLicenseRenewalItem,
  type StaffLicenseRenewalsQuery,
  type StaffLicenseRenewalsResponse,
  type StaffLicenseRenewalsSummary,
  type StaffLicenseResponse,
  type StaffListQuery,
  type StaffListResponse,
  type StaffProviderDetailResponse,
  type StaffProviderSummary,
} from '@quiver/types'
import { StaffLicense } from '../../entities/StaffLicense'
import { StaffProfile } from '../../entities/StaffProfile'
import type { ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { licenseStatusKeyFromCode, staffLicenseToResponse, toIsoDateOnly } from './staffTxHelpers'
import {
  assertStaffVisible,
  loadVisibleProviders,
  resolveStaffScope,
  type ResolvedStaffScope,
  type VisibleProviderRecord,
} from './staffVisibilityService'

const SEVERITY_RANK: Readonly<Record<LicenseSignalSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
}

function severityRank(s: LicenseSignalSeverity | null): number {
  return s == null ? 3 : SEVERITY_RANK[s]
}

function scopeFilterOptions(scope: ResolvedStaffScope): StaffFilterOptions {
  return {
    practices: scope.practices,
    locations: scope.locations.map((l) => ({
      slug: l.slug,
      name: l.name,
      ownerOrgSlug: l.ownerOrgSlug,
    })),
  }
}

function summarizeProviderLicenses(
  provider: VisibleProviderRecord,
  licenses: readonly StaffLicense[],
  now: Date,
): StaffProviderSummary {
  let earliestDueDate: string | null = null
  let worstSeverity: LicenseSignalSeverity | null = null

  for (const lic of licenses) {
    const sig = staffLicenseSignal(
      {
        status: licenseStatusKeyFromCode(lic.status),
        renewsOn: toIsoDateOnly(lic.renewsOn),
        expiresOn: toIsoDateOnly(lic.expiresOn),
      },
      now,
    )
    if (sig.dueDate != null && (earliestDueDate == null || sig.dueDate < earliestDueDate)) {
      earliestDueDate = sig.dueDate
    }
    if (severityRank(sig.severity) < severityRank(worstSeverity)) {
      worstSeverity = sig.severity
    }
  }

  return {
    userSlug: provider.userSlug,
    firstName: provider.firstName,
    lastName: provider.lastName,
    practices: provider.practices,
    locations: provider.locations,
    activeLicenseCount: licenses.length,
    earliestDueDate,
    worstSeverity,
  }
}

function windowLimitDays(windowDays: StaffLicenseRenewalsQuery['windowDays']): number | null {
  if (windowDays === '30') return 30
  if (windowDays === '60') return 60
  if (windowDays === '90') return 90
  return null
}

function compareRenewalItems(a: StaffLicenseRenewalItem, b: StaffLicenseRenewalItem): number {
  const sevCmp = severityRank(a.severity) - severityRank(b.severity)
  if (sevCmp !== 0) return sevCmp
  if (a.dueDate != null && b.dueDate != null) {
    const dateCmp = a.dueDate.localeCompare(b.dueDate)
    if (dateCmp !== 0) return dateCmp
  } else if (a.dueDate != null) {
    return -1
  } else if (b.dueDate != null) {
    return 1
  }
  const lastCmp = (a.providerLastName ?? '').localeCompare(b.providerLastName ?? '')
  if (lastCmp !== 0) return lastCmp
  const firstCmp = (a.providerFirstName ?? '').localeCompare(b.providerFirstName ?? '')
  if (firstCmp !== 0) return firstCmp
  return a.slug.localeCompare(b.slug)
}

function buildRenewalItemsAndSummary(
  rows: readonly StaffLicense[],
  providerByUserId: ReadonlyMap<number, VisibleProviderRecord>,
  now: Date,
): { items: StaffLicenseRenewalItem[]; summary: StaffLicenseRenewalsSummary } {
  const counts = {
    expiredOrOverdue: 0,
    dueWithin14Days: 0,
    dueWithin30Days: 0,
    dueWithin90Days: 0,
  }
  const items: StaffLicenseRenewalItem[] = []

  for (const row of rows) {
    const provider = providerByUserId.get(row.userId)
    if (provider == null) continue
    const base = staffLicenseToResponse(row, provider.userSlug, now)
    const bucket = staffLicenseRenewalBucket(base.status, base.daysUntil)
    if (bucket != null) counts[bucket] += 1

    items.push({
      ...base,
      providerFirstName: provider.firstName,
      providerLastName: provider.lastName,
      practices: provider.practices,
      locations: provider.locations,
    })
  }

  return { items, summary: counts }
}

async function loadProviderLicenses(
  db: DataSource,
  userId: number,
  userSlug: string,
  opts: { includeDeactivated?: boolean } = {},
  now: Date = new Date(),
): Promise<StaffLicenseResponse[]> {
  const where = opts.includeDeactivated ? { userId } : { userId, deactivatedAt: IsNull() }
  const rows = await db.getRepository(StaffLicense).find({
    where,
    order: { state: 'ASC', licenseType: 'ASC', createdAt: 'DESC', id: 'DESC' },
  })
  return rows.map((r) => staffLicenseToResponse(r, userSlug, now))
}

export async function listStaffProviders(
  db: DataSource,
  principal: Principal,
  query: StaffListQuery,
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffListResponse } | ProblemResult> {
  const scopeRes = await resolveStaffScope(db, principal)
  if (scopeRes.kind === 'problem') return scopeRes
  const { scope } = scopeRes

  const providers = await loadVisibleProviders(db, scope, {
    practiceSlug: query.practiceSlug,
    locationSlug: query.locationSlug,
    q: query.q,
  })
  const userIds = providers.map((p) => p.userId)
  const licensesByUserId = new Map<number, StaffLicense[]>()
  if (userIds.length > 0) {
    const activeLicenses = await db.getRepository(StaffLicense).find({
      where: { userId: In(userIds), deactivatedAt: IsNull() },
    })
    for (const lic of activeLicenses) {
      const list = licensesByUserId.get(lic.userId) ?? []
      list.push(lic)
      licensesByUserId.set(lic.userId, list)
    }
  }

  const items = providers.map((p) =>
    summarizeProviderLicenses(p, licensesByUserId.get(p.userId) ?? [], now),
  )
  return { kind: 'ok', data: { items, filterOptions: scopeFilterOptions(scope) } }
}

export async function getStaffProviderDetail(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  opts: { includeDeactivated?: boolean } = {},
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffProviderDetailResponse } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const [profile, licenses] = await Promise.all([
    db.getRepository(StaffProfile).findOne({
      where: { userId: staff.userId },
      select: ['id', 'userId', 'npiNumber'],
    }),
    loadProviderLicenses(db, staff.userId, staff.userSlug, opts, now),
  ])

  return {
    kind: 'ok',
    data: {
      userSlug: staff.userSlug,
      firstName: staff.firstName,
      lastName: staff.lastName,
      npiNumber: profile?.npiNumber ?? null,
      practices: staff.practices,
      locations: staff.locations,
      licenses,
    },
  }
}

export async function listStaffProviderLicenses(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  opts: { includeDeactivated?: boolean } = {},
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffLicenseResponse[] } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const licenses = await loadProviderLicenses(db, staff.userId, staff.userSlug, opts, now)
  return { kind: 'ok', data: licenses }
}

export async function listStaffLicenseRenewals(
  db: DataSource,
  principal: Principal,
  query: StaffLicenseRenewalsQuery,
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffLicenseRenewalsResponse } | ProblemResult> {
  const scopeRes = await resolveStaffScope(db, principal)
  if (scopeRes.kind === 'problem') return scopeRes
  const { scope } = scopeRes

  const providers = await loadVisibleProviders(db, scope, {
    practiceSlug: query.practiceSlug,
    locationSlug: query.locationSlug,
    q: query.q,
  })
  const providerByUserId = new Map(providers.map((p) => [p.userId, p]))
  const userIds = [...providerByUserId.keys()]
  const allActive =
    userIds.length > 0
      ? await db.getRepository(StaffLicense).find({
          where: { userId: In(userIds), deactivatedAt: IsNull() },
        })
      : []

  const availableStates = [...new Set(allActive.map((r) => r.state))].sort((a, b) =>
    a.localeCompare(b),
  )
  const matching =
    query.state != null ? allActive.filter((r) => r.state === query.state) : allActive
  const { items: allItems, summary } = buildRenewalItemsAndSummary(matching, providerByUserId, now)

  const limit = windowLimitDays(query.windowDays)
  const filtered =
    limit == null
      ? allItems
      : allItems.filter(
          (item) =>
            item.status === 'expired' || (item.daysUntil != null && item.daysUntil <= limit),
        )
  filtered.sort(compareRenewalItems)

  return {
    kind: 'ok',
    data: {
      items: filtered,
      summary,
      filterOptions: { ...scopeFilterOptions(scope), states: availableStates },
    },
  }
}
