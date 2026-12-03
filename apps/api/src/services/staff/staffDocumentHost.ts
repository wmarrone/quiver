import type { DataSource } from 'typeorm'
import { User } from '../../entities/User'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import type { ResolvedHost } from '../iwmsReads/documents'
import {
  assertStaffVisible,
  assertStaffVisibleById,
  assertStaffWritable,
  pickPreferredOrgId,
} from './staffVisibilityService'

function staffDisplayLabel(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  slug: string,
): string {
  const full = `${firstName ?? ''} ${lastName ?? ''}`.trim()
  return full.length > 0 ? full : slug
}

/**
 * Staff document-host resolver (Bob Blocker #1 & Fold-in #3).
 * Dispatched by `iwmsReads/documents.ts` before the non-staff facilities prelude.
 * `hostLabel` contains display name only (never license number or NPI).
 */
export async function resolveStaffDocumentHost(
  db: DataSource,
  principal: Principal,
  userSlug: string,
): Promise<ResolvedHost | null> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return null
  const { staff } = visRes
  return {
    hostType: 'staff',
    hostId: staff.userId,
    hostSlug: staff.userSlug,
    hostLabel: staffDisplayLabel(staff.firstName, staff.lastName, staff.userSlug),
    orgId: pickPreferredOrgId(staff.visibleMembershipOrgIds, principal.effectiveOrgId),
  }
}

export async function resolveStaffDocumentHostById(
  db: DataSource,
  userId: number,
  orgId: number,
): Promise<ResolvedHost | null> {
  const user = await db.getRepository(User).findOne({
    where: { id: userId },
    select: ['id', 'slug', 'firstName', 'lastName'],
  })
  if (user == null) return null
  return {
    hostType: 'staff',
    hostId: user.id,
    hostSlug: user.slug,
    hostLabel: staffDisplayLabel(user.firstName, user.lastName, user.slug),
    orgId,
  }
}

export async function listStaffDocumentScopeOrgIds(
  db: DataSource,
  principal: Principal,
): Promise<number[]> {
  return resolveReadableOpsScopeOrgIds(db, principal, {
    featureKeys: ['operational.staff.manage'],
  })
}

/**
 * By-slug staff document read check (`BH152P-3`): ensures departed, deactivated,
 * or out-of-unit providers return `404 Document not found` even if the caller holds the slug.
 */
export async function assertStaffDocumentReadable(
  db: DataSource,
  principal: Principal,
  userId: number,
): Promise<ProblemResult | null> {
  const visRes = await assertStaffVisibleById(db, principal, userId)
  if (visRes.kind === 'problem') {
    if (visRes.status === 404) {
      return problemResult(404, PROBLEM_TYPES.notFound, 'Document not found')
    }
    return visRes
  }
  return null
}

/**
 * Staff document write check (`BH152P-3`, `QVR-35`): enforces both staff visibility
 * (`404` on departed/deactivated/out-of-scope) and staff write admission (`403` on
 * view-only portfolio grants) across upload, confirm, update, and delete.
 */
export async function assertStaffDocumentWritable(
  db: DataSource,
  principal: Principal,
  userId: number,
): Promise<{ kind: 'ok'; preferredDocumentOrgId: number } | ProblemResult> {
  const visRes = await assertStaffVisibleById(db, principal, userId)
  if (visRes.kind === 'problem') {
    if (visRes.status === 404) {
      return problemResult(404, PROBLEM_TYPES.notFound, 'Document not found')
    }
    return visRes
  }
  const writeRes = await assertStaffWritable(db, principal, visRes.staff)
  if (writeRes.kind === 'problem') return writeRes
  return { kind: 'ok', preferredDocumentOrgId: writeRes.write.preferredDocumentOrgId }
}
