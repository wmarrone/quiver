import type { EntityManager, QueryDeepPartialEntity } from 'typeorm'
import {
  LICENSE_STATUS_BY_CODE,
  STAFF_LICENSE_TYPE_BY_CODE,
  readCatalogCode,
  staffLicenseSignal,
  type LicenseStatusKey,
  type StaffLicenseResponse,
} from '@quiver/types'
import type { AuditLog } from '../../entities/AuditLog'
import type { StaffLicense } from '../../entities/StaffLicense'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { AuditLogEvent } from '../audit/AuditLogWriter'

export type StaffAuditRowBuilder = (event: AuditLogEvent) => QueryDeepPartialEntity<AuditLog>

const DUPLICATE_ACTIVE_LICENSE_MESSAGE =
  'An active license already exists for this provider, state, and license type.'

export function duplicateLicenseProblem(): ProblemResult {
  return problemResult(
    409,
    PROBLEM_TYPES.conflict,
    'License already exists',
    DUPLICATE_ACTIVE_LICENSE_MESSAGE,
  )
}

export async function lockUserRowTx(em: EntityManager, userId: number): Promise<void> {
  await em.query('SELECT id FROM `user` WHERE id = ? FOR UPDATE', [userId])
}

export function licenseStatusKeyFromCode(code: number): LicenseStatusKey {
  const def = LICENSE_STATUS_BY_CODE.get(code)
  if (def == null) return 'active'
  return def.key as LicenseStatusKey
}

export function toIsoDateOnly(val: string | Date | null): string | null {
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
