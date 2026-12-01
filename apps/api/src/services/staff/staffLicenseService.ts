import {
  In,
  IsNull,
  type DataSource,
  type EntityManager,
  type QueryDeepPartialEntity,
} from 'typeorm'
import {
  LICENSE_STATUS_BY_CODE,
  LICENSE_STATUS_BY_KEY,
  STAFF_LICENSE_TYPE_BY_CODE,
  STAFF_LICENSE_TYPE_BY_KEY,
  generateSlug,
  readCatalogCode,
  staffLicenseSignal,
  type CreateStaffLicenseRequest,
  type LicenseSignalSeverity,
  type LicenseStatusKey,
  type PatchStaffLicenseRequest,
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
import type { AuditLog } from '../../entities/AuditLog'
import { StaffLicense } from '../../entities/StaffLicense'
import { StaffProfile } from '../../entities/StaffProfile'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { insertAuditLogRowTx, type AuditLogEvent } from '../audit/AuditLogWriter'
import {
  assertStaffVisible,
  assertStaffWritable,
  loadVisibleProviders,
  resolveStaffScope,
} from './staffVisibilityService'

export type StaffAuditRowBuilder = (event: AuditLogEvent) => QueryDeepPartialEntity<AuditLog>

const SEVERITY_RANK: Readonly<Record<LicenseSignalSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
}

function severityRank(s: LicenseSignalSeverity | null): number {
  return s == null ? 3 : SEVERITY_RANK[s]
}

function licenseStatusKeyFromCode(code: number): LicenseStatusKey {
  const def = LICENSE_STATUS_BY_CODE.get(code)
  if (def == null) return 'active'
  return def.key as LicenseStatusKey
}

function toIsoDateOnly(val: string | Date | null): string | null {
  if (val == null) return null
  if (typeof val === 'string') return val.slice(0, 10)
  return val.toISOString().slice(0, 10)
}

export function staffLicenseToResponse(
  row: StaffLicense,
  userSlug: string,
  now: Date = new Date(),
): StaffLicenseResponse {
  const typeRead = readCatalogCode(row.licenseType, STAFF_LICENSE_TYPE_BY_CODE)
  const status = licenseStatusKeyFromCode(row.status)
  const issuedOn = toIsoDateOnly(row.issuedOn)
  const expiresOn = toIsoDateOnly(row.expiresOn)
  const renewsOn = toIsoDateOnly(row.renewsOn)
  const signal = staffLicenseSignal({ status, renewsOn, expiresOn }, now)

  return {
    slug: row.slug,
    userSlug,
    state: row.state,
    licenseType: typeRead.key,
    licenseTypeUnknown: typeRead.unknownLabel,
    licenseNumber: row.licenseNumber,
    issuingAuthority: row.issuingAuthority,
    issuedOn,
    expiresOn,
    renewsOn,
    status,
    notes: row.notes,
    dueDate: signal.dueDate,
    daysUntil: signal.daysUntil,
    severity: signal.severity,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Single shared provider-licenses loader & projection (Bob Fold-in #5) used by both
 * `GET /api/staff/:userSlug` and `GET /api/staff/:userSlug/licenses`.
 */
export async function loadProviderLicenses(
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

  const items: StaffProviderSummary[] = providers.map((p) => {
    const lics = licensesByUserId.get(p.userId) ?? []
    let earliestDueDate: string | null = null
    let worstSeverity: LicenseSignalSeverity | null = null

    for (const lic of lics) {
      const status = licenseStatusKeyFromCode(lic.status)
      const sig = staffLicenseSignal(
        {
          status,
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
      userSlug: p.userSlug,
      firstName: p.firstName,
      lastName: p.lastName,
      practices: p.practices,
      locations: p.locations,
      activeLicenseCount: lics.length,
      earliestDueDate,
      worstSeverity,
    }
  })

  return {
    kind: 'ok',
    data: {
      items,
      filterOptions: {
        practices: scope.practices,
        locations: scope.locations.map((l) => ({
          slug: l.slug,
          name: l.name,
          ownerOrgSlug: l.ownerOrgSlug,
        })),
      },
    },
  }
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

  let allActiveForProviders: StaffLicense[] = []
  if (userIds.length > 0) {
    allActiveForProviders = await db.getRepository(StaffLicense).find({
      where: {
        userId: In(userIds),
        deactivatedAt: IsNull(),
      },
    })
  }
  const availableStates = [...new Set(allActiveForProviders.map((r) => r.state))].sort((a, b) =>
    a.localeCompare(b),
  )
  const rawLicenses =
    query.state != null
      ? allActiveForProviders.filter((r) => r.state === query.state)
      : allActiveForProviders

  let expiredOrOverdue = 0
  let dueWithin14Days = 0
  let dueWithin30Days = 0
  let dueWithin90Days = 0

  const allItems: StaffLicenseRenewalItem[] = []
  for (const row of rawLicenses) {
    const provider = providerByUserId.get(row.userId)
    if (provider == null) continue
    const base = staffLicenseToResponse(row, provider.userSlug, now)

    // Mutually exclusive KPI buckets computed across ALL matching active licenses
    // independent of `windowDays`.
    if (base.status === 'expired' || (base.daysUntil != null && base.daysUntil < 0)) {
      expiredOrOverdue += 1
    } else if (base.daysUntil != null && base.daysUntil >= 0 && base.daysUntil <= 14) {
      dueWithin14Days += 1
    } else if (base.daysUntil != null && base.daysUntil > 14 && base.daysUntil <= 30) {
      dueWithin30Days += 1
    } else if (base.daysUntil != null && base.daysUntil > 30 && base.daysUntil <= 90) {
      dueWithin90Days += 1
    }

    allItems.push({
      ...base,
      providerFirstName: provider.firstName,
      providerLastName: provider.lastName,
      practices: provider.practices,
      locations: provider.locations,
    })
  }

  const windowLimit =
    query.windowDays === '30'
      ? 30
      : query.windowDays === '60'
        ? 60
        : query.windowDays === '90'
          ? 90
          : null

  const filtered =
    windowLimit == null
      ? allItems
      : allItems.filter(
          (item) =>
            item.status === 'expired' || (item.daysUntil != null && item.daysUntil <= windowLimit),
        )

  filtered.sort((a, b) => {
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
  })

  const summary: StaffLicenseRenewalsSummary = {
    expiredOrOverdue,
    dueWithin14Days,
    dueWithin30Days,
    dueWithin90Days,
  }

  return {
    kind: 'ok',
    data: {
      items: filtered,
      summary,
      filterOptions: {
        practices: scope.practices,
        locations: scope.locations.map((l) => ({
          slug: l.slug,
          name: l.name,
          ownerOrgSlug: l.ownerOrgSlug,
        })),
        states: availableStates,
      },
    },
  }
}

async function lockUserRowTx(em: EntityManager, userId: number): Promise<void> {
  await em.query('SELECT id FROM `user` WHERE id = ? FOR UPDATE', [userId])
}

const DUPLICATE_ACTIVE_LICENSE_MESSAGE =
  'An active license already exists for this provider, state, and license type.'

export async function createStaffLicense(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  body: CreateStaffLicenseRequest,
  buildAuditRow: StaffAuditRowBuilder,
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffLicenseResponse } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const writeRes = await assertStaffWritable(db, principal, staff)
  if (writeRes.kind === 'problem') return writeRes

  const typeDef = STAFF_LICENSE_TYPE_BY_KEY.get(body.licenseType)
  const statusDef = LICENSE_STATUS_BY_KEY.get(body.status ?? 'active')
  if (typeDef == null || statusDef == null) {
    return problemResult(500, PROBLEM_TYPES.internalError, 'Vocabulary misconfigured')
  }

  try {
    const result = await db.transaction(async (em) => {
      await lockUserRowTx(em, staff.userId)
      const repo = em.getRepository(StaffLicense)
      const existing = await repo.findOne({
        where: {
          userId: staff.userId,
          state: body.state,
          licenseType: typeDef.code,
          deactivatedAt: IsNull(),
        },
        select: ['id'],
      })
      if (existing != null) {
        return problemResult(
          409,
          PROBLEM_TYPES.conflict,
          'License already exists',
          DUPLICATE_ACTIVE_LICENSE_MESSAGE,
        )
      }

      const entity = repo.create({
        slug: generateSlug(),
        userId: staff.userId,
        state: body.state,
        licenseType: typeDef.code,
        licenseNumber: body.licenseNumber,
        issuingAuthority: body.issuingAuthority ?? null,
        issuedOn: body.issuedOn ?? null,
        expiresOn: body.expiresOn ?? null,
        renewsOn: body.renewsOn ?? null,
        status: statusDef.code,
        notes: body.notes ?? null,
        deactivatedAt: null,
      })
      const saved = await repo.save(entity)

      const fields = Object.keys(body).sort()
      const auditRow = buildAuditRow({
        action: 'STAFF_LICENSE_CREATED',
        resourceType: 'staff_license',
        resourceId: saved.id,
        details: { slug: saved.slug, userSlug: staff.userSlug, fields },
      })
      await insertAuditLogRowTx(em, auditRow)

      return { kind: 'ok' as const, data: staffLicenseToResponse(saved, staff.userSlug, now) }
    })
    return result
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) {
      return problemResult(
        409,
        PROBLEM_TYPES.conflict,
        'License already exists',
        DUPLICATE_ACTIVE_LICENSE_MESSAGE,
      )
    }
    throw err
  }
}

export async function updateStaffLicense(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  licenseSlug: string,
  body: PatchStaffLicenseRequest,
  buildAuditRow: StaffAuditRowBuilder,
  now: Date = new Date(),
): Promise<{ kind: 'ok'; data: StaffLicenseResponse } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const writeRes = await assertStaffWritable(db, principal, staff)
  if (writeRes.kind === 'problem') return writeRes

  try {
    const result = await db.transaction(async (em) => {
      await lockUserRowTx(em, staff.userId)
      const repo = em.getRepository(StaffLicense)
      // Re-read active row inside lock to prevent overlapping PATCH + DELETE reactivation race.
      const row = await repo.findOne({
        where: { slug: licenseSlug, userId: staff.userId, deactivatedAt: IsNull() },
      })
      if (row == null) {
        return problemResult(404, PROBLEM_TYPES.notFound, 'License not found')
      }

      const nextState = body.state !== undefined ? body.state : row.state
      const nextTypeCode =
        body.licenseType !== undefined
          ? STAFF_LICENSE_TYPE_BY_KEY.get(body.licenseType)?.code
          : row.licenseType
      const nextStatusCode =
        body.status !== undefined ? LICENSE_STATUS_BY_KEY.get(body.status)?.code : row.status

      if (nextTypeCode == null || nextStatusCode == null) {
        return problemResult(500, PROBLEM_TYPES.internalError, 'Vocabulary misconfigured')
      }

      const nextIssuedOn = body.issuedOn !== undefined ? body.issuedOn : toIsoDateOnly(row.issuedOn)
      const nextExpiresOn =
        body.expiresOn !== undefined ? body.expiresOn : toIsoDateOnly(row.expiresOn)
      if (nextIssuedOn != null && nextExpiresOn != null && nextIssuedOn > nextExpiresOn) {
        return problemResult(
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Expiration date must be on or after issued date',
        )
      }

      if (nextState !== row.state || nextTypeCode !== row.licenseType) {
        const collision = await repo.findOne({
          where: {
            userId: staff.userId,
            state: nextState,
            licenseType: nextTypeCode,
            deactivatedAt: IsNull(),
          },
          select: ['id'],
        })
        if (collision != null && collision.id !== row.id) {
          return problemResult(
            409,
            PROBLEM_TYPES.conflict,
            'License already exists',
            DUPLICATE_ACTIVE_LICENSE_MESSAGE,
          )
        }
      }

      row.state = nextState
      row.licenseType = nextTypeCode
      if (body.licenseNumber !== undefined) row.licenseNumber = body.licenseNumber
      if (body.issuingAuthority !== undefined) row.issuingAuthority = body.issuingAuthority
      if (body.issuedOn !== undefined) row.issuedOn = body.issuedOn
      if (body.expiresOn !== undefined) row.expiresOn = body.expiresOn
      if (body.renewsOn !== undefined) row.renewsOn = body.renewsOn
      row.status = nextStatusCode
      if (body.notes !== undefined) row.notes = body.notes

      const saved = await repo.save(row)

      const changed = Object.keys(body).sort()
      const auditRow = buildAuditRow({
        action: 'STAFF_LICENSE_UPDATED',
        resourceType: 'staff_license',
        resourceId: saved.id,
        details: { slug: saved.slug, userSlug: staff.userSlug, changed },
      })
      await insertAuditLogRowTx(em, auditRow)

      return { kind: 'ok' as const, data: staffLicenseToResponse(saved, staff.userSlug, now) }
    })
    return result
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) {
      return problemResult(
        409,
        PROBLEM_TYPES.conflict,
        'License already exists',
        DUPLICATE_ACTIVE_LICENSE_MESSAGE,
      )
    }
    throw err
  }
}

export async function deactivateStaffLicense(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  licenseSlug: string,
  buildAuditRow: StaffAuditRowBuilder,
): Promise<{ kind: 'ok' } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const writeRes = await assertStaffWritable(db, principal, staff)
  if (writeRes.kind === 'problem') return writeRes

  return db.transaction(async (em) => {
    await lockUserRowTx(em, staff.userId)
    const repo = em.getRepository(StaffLicense)
    // Re-read active row inside lock to prevent overlapping PATCH + DELETE reactivation race.
    const row = await repo.findOne({
      where: { slug: licenseSlug, userId: staff.userId, deactivatedAt: IsNull() },
    })
    if (row == null) {
      return problemResult(404, PROBLEM_TYPES.notFound, 'License not found')
    }

    row.deactivatedAt = new Date()
    await repo.save(row)

    const auditRow = buildAuditRow({
      action: 'STAFF_LICENSE_DEACTIVATED',
      resourceType: 'staff_license',
      resourceId: row.id,
      details: { slug: row.slug, userSlug: staff.userSlug },
    })
    await insertAuditLogRowTx(em, auditRow)

    return { kind: 'ok' as const }
  })
}
