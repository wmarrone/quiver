import { IsNull, type EntityManager } from 'typeorm'
import type { UserResponse, NonclinicalScopeKey } from '@quiver/types'
import {
  USER_PROVISIONING_STATUS_BY_CODE,
  USER_PROVISIONING_STATUS_BY_KEY,
  type UserProvisioningStatusKey,
} from '@quiver/types'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { seedMembershipForUser } from '../users/UserOrgMembershipService'

function splitEhrNames(ehr: CdrEhrUser): { firstName: string; lastName: string } {
  const given = ehr.givenName?.trim() ?? ''
  const family = ehr.familyName?.trim() ?? ''
  if (given.length > 0 || family.length > 0) {
    return {
      firstName: given.length > 0 ? given.slice(0, 100) : 'Unknown',
      lastName: family.length > 0 ? family.slice(0, 100) : 'Staff',
    }
  }
  const full = ehr.fullName?.trim() ?? ''
  if (full.length > 0) {
    const parts = full.split(/\s+/)
    if (parts.length === 1) {
      return { firstName: parts[0]!.slice(0, 100), lastName: 'Staff' }
    }
    return {
      firstName: parts[0]!.slice(0, 100),
      lastName: parts.slice(1).join(' ').slice(0, 100),
    }
  }
  return { firstName: 'Unknown', lastName: 'Staff' }
}

export function provisioningStatusKey(code: number): UserProvisioningStatusKey {
  return USER_PROVISIONING_STATUS_BY_CODE.get(code)?.key ?? 'active'
}

function ehrEmail(ehr: CdrEhrUser): string | null {
  const email = ehr.email?.trim().toLowerCase() ?? null
  return email != null && email.length > 0 ? email : null
}

async function maybePromoteToInvited(
  em: EntityManager,
  user: User,
  invite: boolean,
): Promise<User> {
  if (!invite) {
    return user
  }
  const invited = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code
  const ehrImported = USER_PROVISIONING_STATUS_BY_KEY.get('ehr_imported')!.code
  if (user.provisioningStatus === ehrImported) {
    user.provisioningStatus = invited
    return em.getRepository(User).save(user)
  }
  return user
}

/**
 * Ensure a platform User exists for an org-scoped EHR staff row.
 * Default: returns existing linked or email-matched user, or creates an ehr_imported user.
 * When `invite` is true: require an email, create/promote as invited.
 */
export async function ensurePlatformUserForEhrUser(
  em: EntityManager,
  orgId: number,
  ehrUserSlug: string,
  opts?: { invite?: boolean },
): Promise<{ user: User; ehrUserSlug: string } | { error: 'not_found' | 'no_email' }> {
  const invite = opts?.invite === true
  const ehr = await em.getRepository(CdrEhrUser).findOne({
    where: { orgId, slug: ehrUserSlug, deactivatedAt: IsNull() },
  })
  if (ehr == null) {
    return { error: 'not_found' }
  }

  const email = ehrEmail(ehr)
  if (invite && email == null) {
    return { error: 'no_email' }
  }

  const linkedMembership = await em.getRepository(UserOrgMembership).findOne({
    where: { orgId, cdrEhrUserId: ehr.id, deactivatedAt: IsNull() },
  })
  if (linkedMembership != null) {
    const linkedUser = await em.getRepository(User).findOne({
      where: { id: linkedMembership.userId, deactivatedAt: IsNull() },
    })
    if (linkedUser != null) {
      return { user: await maybePromoteToInvited(em, linkedUser, invite), ehrUserSlug: ehr.slug }
    }
  }

  if (email != null) {
    const byEmail = await em
      .getRepository(User)
      .createQueryBuilder('u')
      .innerJoin(
        UserOrgMembership,
        'm',
        'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
        { orgId },
      )
      .where('LOWER(u.email) = :email', { email })
      .andWhere('u.deactivatedAt IS NULL')
      .getOne()
    if (byEmail != null) {
      const membership = await em.getRepository(UserOrgMembership).findOne({
        where: { userId: byEmail.id, orgId, deactivatedAt: IsNull() },
      })
      if (membership != null && membership.cdrEhrUserId == null) {
        membership.cdrEhrUserId = ehr.id
        await em.save(membership)
      }
      return { user: await maybePromoteToInvited(em, byEmail, invite), ehrUserSlug: ehr.slug }
    }
  }

  const names = splitEhrNames(ehr)
  const provisioningStatus = USER_PROVISIONING_STATUS_BY_KEY.get(
    invite ? 'invited' : 'ehr_imported',
  )!.code
  const userRepo = em.getRepository(User)
  const created = userRepo.create({
    email,
    firstName: names.firstName,
    lastName: names.lastName,
    orgId,
    isAdmin: false,
    isProvider: ehr.isProvider === true,
    cognitoSub: null,
    provisioningStatus,
    deactivatedAt: null,
  })
  const saved = await userRepo.save(created)
  await seedMembershipForUser(em, saved)
  const membership = await em.getRepository(UserOrgMembership).findOne({
    where: { userId: saved.id, orgId, deactivatedAt: IsNull() },
  })
  if (membership != null) {
    membership.cdrEhrUserId = ehr.id
    await em.save(membership)
  }
  return { user: saved, ehrUserSlug: ehr.slug }
}

export function userToResponseWithMeta(
  u: User,
  locationIds: number[],
  ehrUserSlug: string | null,
  grant?: { nonclinicalScope: NonclinicalScopeKey; operatingUnitSlugs: string[] },
): UserResponse {
  return {
    id: u.id,
    slug: u.slug,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    orgId: u.orgId,
    isAdmin: u.isAdmin,
    isProvider: u.isProvider,
    cognitoSub: u.cognitoSub,
    provisioningStatus: provisioningStatusKey(u.provisioningStatus),
    ehrUserSlug,
    deactivatedAt: u.deactivatedAt != null ? u.deactivatedAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    locationIds,
    nonclinicalScope: grant?.nonclinicalScope ?? 'none',
    operatingUnitSlugs: grant?.operatingUnitSlugs ?? [],
  }
}
