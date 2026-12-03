import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import {
  LICENSE_STATUS_BY_KEY,
  STAFF_LICENSE_TYPE_BY_KEY,
  generateSlug,
  type CreateStaffLicenseRequest,
  type PatchStaffLicenseRequest,
  type StaffLicenseResponse,
} from '@quiver/types'
import { StaffLicense } from '../../entities/StaffLicense'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { insertAuditLogRowTx } from '../audit/AuditLogWriter'
import {
  duplicateLicenseProblem,
  lockUserRowTx,
  staffLicenseToResponse,
  toIsoDateOnly,
  type StaffAuditRowBuilder,
} from './staffTxHelpers'
import { assertStaffVisible, assertStaffWritable } from './staffVisibilityService'

export type { StaffAuditRowBuilder } from './staffTxHelpers'

function resolvePatchedLicenseFields(
  row: StaffLicense,
  body: PatchStaffLicenseRequest,
): { kind: 'ok'; nextState: string; nextTypeCode: number; nextStatusCode: number } | ProblemResult {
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
  const nextExpiresOn = body.expiresOn !== undefined ? body.expiresOn : toIsoDateOnly(row.expiresOn)
  if (nextIssuedOn != null && nextExpiresOn != null && nextIssuedOn > nextExpiresOn) {
    return problemResult(
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'Expiration date must be on or after issued date',
    )
  }

  return { kind: 'ok', nextState, nextTypeCode, nextStatusCode }
}

function applyLicensePatch(
  row: StaffLicense,
  body: PatchStaffLicenseRequest,
  next: { nextState: string; nextTypeCode: number; nextStatusCode: number },
): void {
  row.state = next.nextState
  row.licenseType = next.nextTypeCode
  if (body.licenseNumber !== undefined) row.licenseNumber = body.licenseNumber
  if (body.issuingAuthority !== undefined) row.issuingAuthority = body.issuingAuthority
  if (body.issuedOn !== undefined) row.issuedOn = body.issuedOn
  if (body.expiresOn !== undefined) row.expiresOn = body.expiresOn
  if (body.renewsOn !== undefined) row.renewsOn = body.renewsOn
  row.status = next.nextStatusCode
  if (body.notes !== undefined) row.notes = body.notes
}

async function hasActiveLicenseCollisionTx(
  em: EntityManager,
  userId: number,
  state: string,
  licenseType: number,
  excludeId?: number,
): Promise<boolean> {
  const existing = await em.getRepository(StaffLicense).findOne({
    where: { userId, state, licenseType, deactivatedAt: IsNull() },
    select: ['id'],
  })
  return existing != null && (excludeId == null || existing.id !== excludeId)
}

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
    return await db.transaction(async (em) => {
      await lockUserRowTx(em, staff.userId)
      if (await hasActiveLicenseCollisionTx(em, staff.userId, body.state, typeDef.code)) {
        return duplicateLicenseProblem()
      }

      const repo = em.getRepository(StaffLicense)
      const saved = await repo.save(
        repo.create({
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
        }),
      )

      const auditRow = buildAuditRow({
        action: 'STAFF_LICENSE_CREATED',
        resourceType: 'staff_license',
        resourceId: saved.id,
        details: { slug: saved.slug, userSlug: staff.userSlug, fields: Object.keys(body).sort() },
      })
      await insertAuditLogRowTx(em, auditRow)

      return { kind: 'ok' as const, data: staffLicenseToResponse(saved, staff.userSlug, now) }
    })
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) return duplicateLicenseProblem()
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
    return await db.transaction(async (em) => {
      await lockUserRowTx(em, staff.userId)
      const repo = em.getRepository(StaffLicense)
      // Re-read active row inside lock to prevent overlapping PATCH + DELETE reactivation race.
      const row = await repo.findOne({
        where: { slug: licenseSlug, userId: staff.userId, deactivatedAt: IsNull() },
      })
      if (row == null) return problemResult(404, PROBLEM_TYPES.notFound, 'License not found')

      const next = resolvePatchedLicenseFields(row, body)
      if (next.kind === 'problem') return next

      if (
        (next.nextState !== row.state || next.nextTypeCode !== row.licenseType) &&
        (await hasActiveLicenseCollisionTx(
          em,
          staff.userId,
          next.nextState,
          next.nextTypeCode,
          row.id,
        ))
      ) {
        return duplicateLicenseProblem()
      }

      applyLicensePatch(row, body, next)
      const saved = await repo.save(row)

      const auditRow = buildAuditRow({
        action: 'STAFF_LICENSE_UPDATED',
        resourceType: 'staff_license',
        resourceId: saved.id,
        details: { slug: saved.slug, userSlug: staff.userSlug, changed: Object.keys(body).sort() },
      })
      await insertAuditLogRowTx(em, auditRow)

      return { kind: 'ok' as const, data: staffLicenseToResponse(saved, staff.userSlug, now) }
    })
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) return duplicateLicenseProblem()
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
    if (row == null) return problemResult(404, PROBLEM_TYPES.notFound, 'License not found')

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
