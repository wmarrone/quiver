import { In, Not, type DataSource } from 'typeorm'
import type { PatchStaffProfileRequest, StaffProfilePatchResponse } from '@quiver/types'
import { StaffProfile } from '../../entities/StaffProfile'
import type { ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { insertAuditLogRowTx } from '../audit/AuditLogWriter'
import { lockUserRowTx, type StaffAuditRowBuilder } from './staffTxHelpers'
import {
  assertStaffVisible,
  assertStaffWritable,
  loadVisibleProviders,
} from './staffVisibilityService'

/**
 * Updates `staff_profile` (currently `npiNumber`) atomically with its `audit_log` row.
 * `patchStaffProfileRequestSchema` strictly requires `npiNumber` (`string | null`); if an internal
 * caller passes `npiNumber === undefined`, no write or audit row is emitted.
 * Duplicate NPI warning is strictly scoped to the caller's visible providers (`R-C6` / `BH152R-4`).
 */
export async function updateStaffProfile(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  body: PatchStaffProfileRequest,
  buildAuditRow: StaffAuditRowBuilder,
): Promise<{ kind: 'ok'; data: StaffProfilePatchResponse } | ProblemResult> {
  const visRes = await assertStaffVisible(db, principal, userSlug)
  if (visRes.kind === 'problem') return visRes
  const { staff } = visRes

  const writeRes = await assertStaffWritable(db, principal, staff)
  if (writeRes.kind === 'problem') return writeRes

  if (body.npiNumber === undefined) {
    const existing = await db.getRepository(StaffProfile).findOne({
      where: { userId: staff.userId },
    })
    return {
      kind: 'ok',
      data: {
        userSlug: staff.userSlug,
        npiNumber: existing?.npiNumber ?? null,
        duplicateNpiWarning: false,
        updatedAt: (existing?.updatedAt ?? new Date()).toISOString(),
      },
    }
  }

  const nextNpi = body.npiNumber
  const saved = await db.transaction(async (em) => {
    await lockUserRowTx(em, staff.userId)
    const repo = em.getRepository(StaffProfile)
    let profile = await repo.findOne({ where: { userId: staff.userId } })
    if (profile == null) {
      profile = repo.create({ userId: staff.userId, npiNumber: nextNpi })
    } else {
      profile.npiNumber = nextNpi
    }
    const persisted = await repo.save(profile)

    const auditRow = buildAuditRow({
      action: 'STAFF_PROFILE_UPDATED',
      resourceType: 'staff_profile',
      resourceId: persisted.id,
      details: { userSlug: staff.userSlug, changed: ['npi'] },
    })
    await insertAuditLogRowTx(em, auditRow)

    return persisted
  })

  let duplicateNpiWarning = false
  if (saved.npiNumber != null) {
    const visibleProviders = await loadVisibleProviders(db, staff.scope)
    const otherVisibleUserIds = visibleProviders
      .map((p) => p.userId)
      .filter((id) => id !== staff.userId)
    if (otherVisibleUserIds.length > 0) {
      const dupCount = await db.getRepository(StaffProfile).count({
        where: {
          userId: In(otherVisibleUserIds),
          npiNumber: saved.npiNumber,
          id: Not(saved.id),
        },
      })
      duplicateNpiWarning = dupCount > 0
    }
  }

  return {
    kind: 'ok',
    data: {
      userSlug: staff.userSlug,
      npiNumber: saved.npiNumber,
      duplicateNpiWarning,
      updatedAt: saved.updatedAt.toISOString(),
    },
  }
}
