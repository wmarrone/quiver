import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import type { AuthDomainEligibleOrgResponse, AuthDomainUserResponse } from '@quiver/types'
import { USER_PROVISIONING_STATUS_BY_CODE } from '@quiver/types'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { Principal } from '../../types/principal'
import { isOperator } from '../authz/operatorAccess'
import { emailDomain } from '../users/DomainMatchValidator'

export type JitTargetResolution =
  | { ok: true; orgId: number; orgSlug: string }
  | { ok: false; reason: 'jit_ambiguous' | 'jit_no_primary' | 'org_inactive' }

export async function seedOwnerMembership(
  em: EntityManager,
  authDomain: AuthDomain,
): Promise<void> {
  const repo = em.getRepository(AuthDomainOrgMembership)
  await repo.save(
    repo.create({
      authDomainId: authDomain.id,
      orgId: authDomain.orgId,
      isOwner: true,
      jitEnabled: authDomain.allowJitProvisioning,
      isPrimaryForJit: authDomain.allowJitProvisioning,
    }),
  )
}

export async function syncOwnerMembershipJitFlags(
  em: EntityManager,
  authDomainId: number,
  allowJitProvisioning: boolean,
): Promise<void> {
  const repo = em.getRepository(AuthDomainOrgMembership)
  const owner = await repo.findOne({ where: { authDomainId, isOwner: true } })
  if (owner == null) {
    return
  }
  owner.jitEnabled = allowJitProvisioning
  if (allowJitProvisioning) {
    const existingPrimary = await repo.findOne({
      where: { authDomainId, isPrimaryForJit: true },
    })
    if (existingPrimary == null) {
      owner.isPrimaryForJit = true
    }
  } else if (owner.isPrimaryForJit) {
    owner.isPrimaryForJit = false
  }
  await repo.save(owner)
}

export async function clearPrimaryForJit(
  em: EntityManager,
  authDomainId: number,
  exceptOrgId?: number,
): Promise<void> {
  const qb = em
    .getRepository(AuthDomainOrgMembership)
    .createQueryBuilder()
    .update()
    .set({ isPrimaryForJit: false })
    .where('auth_domain_id = :authDomainId', { authDomainId })
    .andWhere('is_primary_for_jit = 1')
  if (exceptOrgId != null) {
    qb.andWhere('org_id != :exceptOrgId', { exceptOrgId })
  }
  await qb.execute()
}

export async function resolveJitTargetOrg(
  dataSource: DataSource,
  authDomain: AuthDomain,
): Promise<JitTargetResolution> {
  const memberships = await dataSource.getRepository(AuthDomainOrgMembership).find({
    where: { authDomainId: authDomain.id, jitEnabled: true },
  })
  if (memberships.length === 0) {
    return { ok: false, reason: 'jit_no_primary' }
  }

  const primaries = memberships.filter((m) => m.isPrimaryForJit)
  let targetOrgId: number | null = null
  if (primaries.length === 1) {
    targetOrgId = primaries[0]!.orgId
  } else if (primaries.length === 0 && memberships.length > 1) {
    return { ok: false, reason: 'jit_ambiguous' }
  } else if (primaries.length === 0 && memberships.length === 1) {
    targetOrgId = memberships[0]!.orgId
  } else if (primaries.length > 1) {
    return { ok: false, reason: 'jit_ambiguous' }
  }

  if (targetOrgId == null) {
    return { ok: false, reason: 'jit_no_primary' }
  }

  const org = await dataSource.getRepository(Org).findOne({ where: { id: targetOrgId } })
  if (org == null || org.deactivatedAt != null) {
    return { ok: false, reason: 'org_inactive' }
  }

  return { ok: true, orgId: org.id, orgSlug: org.slug }
}

export async function findActiveAuthDomainByEmailDomain(
  dataSource: DataSource,
  domain: string,
): Promise<AuthDomain | null> {
  return dataSource.getRepository(AuthDomain).findOne({
    where: { domain, deactivatedAt: IsNull(), syncStatus: 'active' },
  })
}

export async function listEligibleOrgsForInviteEmail(
  dataSource: DataSource,
  email: string,
  principal: Principal,
): Promise<AuthDomainEligibleOrgResponse[]> {
  const domain = emailDomain(email.trim().toLowerCase())
  if (domain.length === 0) {
    return []
  }
  const ad = await findActiveAuthDomainByEmailDomain(dataSource, domain)
  if (ad == null) {
    return []
  }
  const memberships = await dataSource.getRepository(AuthDomainOrgMembership).find({
    where: { authDomainId: ad.id },
  })
  const orgIds = memberships.map((m) => m.orgId)
  if (orgIds.length === 0) {
    return []
  }
  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In(orgIds), deactivatedAt: IsNull() },
  })
  const orgById = new Map(orgs.map((o) => [o.id, o]))
  const operator = isOperator(principal)
  return memberships
    .map((m) => {
      const org = orgById.get(m.orgId)
      if (org == null) {
        return null
      }
      if (!operator && org.id !== principal.effectiveOrgId) {
        return null
      }
      return {
        orgId: org.id,
        orgSlug: org.slug,
        orgName: org.name,
        isOwner: m.isOwner,
        isPrimaryForJit: m.isPrimaryForJit,
      }
    })
    .filter((r): r is AuthDomainEligibleOrgResponse => r != null)
}

export async function orgHasAuthDomainMembership(
  dataSource: DataSource,
  orgId: number,
  domain: string,
): Promise<boolean> {
  const row = await dataSource
    .getRepository(AuthDomainOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(AuthDomain, 'ad', 'ad.id = m.authDomainId')
    .where('m.orgId = :orgId', { orgId })
    .andWhere('ad.domain = :domain', { domain })
    .andWhere('ad.syncStatus = :syncStatus', { syncStatus: 'active' })
    .andWhere('ad.deactivatedAt IS NULL')
    .getOne()
  return row != null
}

/**
 * Every user whose email domain matches this auth domain, whatever org they call home.
 *
 * `homeOrgAffiliated` is false when the home org has no membership row on this domain —
 * the drift an operator has to correct with `PUT /api/users/:slug/home-org`.
 */
export async function listUsersForAuthDomain(
  dataSource: DataSource,
  authDomain: AuthDomain,
  includeDeactivated: boolean,
): Promise<AuthDomainUserResponse[]> {
  const domain = authDomain.domain.toLowerCase()
  const qb = dataSource
    .getRepository(User)
    .createQueryBuilder('u')
    .where('u.email IS NOT NULL')
    .andWhere("LOWER(SUBSTRING_INDEX(u.email, '@', -1)) = :domain", { domain })
    .orderBy('u.email', 'ASC')
  if (!includeDeactivated) {
    qb.andWhere('u.deactivatedAt IS NULL')
  }
  const users = await qb.getMany()
  if (users.length === 0) {
    return []
  }
  const affiliateRows = await dataSource.getRepository(AuthDomainOrgMembership).find({
    where: { authDomainId: authDomain.id },
  })
  const affiliatedOrgIds = new Set(affiliateRows.map((m) => m.orgId))
  const userIds = users.map((u) => u.id)
  const homeOrgIds = [...new Set(users.map((u) => u.orgId))]
  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In(homeOrgIds) },
  })
  const orgById = new Map(orgs.map((o) => [o.id, o]))
  const membershipRows = await dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(Org, 'o', 'o.id = m.orgId AND o.deactivatedAt IS NULL')
    .select('m.userId', 'userId')
    .addSelect('o.slug', 'orgSlug')
    .addSelect('o.name', 'orgName')
    .where('m.userId IN (:...userIds)', { userIds })
    .andWhere('m.deactivatedAt IS NULL')
    .orderBy('o.name', 'ASC')
    .getRawMany<{ userId: number; orgSlug: string; orgName: string }>()
  const membershipsByUser = new Map<number, { orgSlug: string; orgName: string }[]>()
  for (const row of membershipRows) {
    const list = membershipsByUser.get(row.userId) ?? []
    list.push({ orgSlug: row.orgSlug, orgName: row.orgName })
    membershipsByUser.set(row.userId, list)
  }
  return users.map((u) => {
    const home = orgById.get(u.orgId)
    return {
      slug: u.slug,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      provisioningStatus:
        USER_PROVISIONING_STATUS_BY_CODE.get(u.provisioningStatus)?.key ?? 'active',
      deactivatedAt: u.deactivatedAt != null ? u.deactivatedAt.toISOString() : null,
      homeOrgSlug: home?.slug ?? null,
      homeOrgName: home?.name ?? null,
      homeOrgAffiliated: affiliatedOrgIds.has(u.orgId),
      memberships: membershipsByUser.get(u.id) ?? [],
    }
  })
}

/**
 * Active auth domains the org may invite users onto (owner or co-tenant membership).
 */
export async function listInviteDomainsForOrg(
  dataSource: DataSource,
  orgId: number,
): Promise<{ domain: string }[]> {
  const rows = await dataSource
    .getRepository(AuthDomainOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(AuthDomain, 'ad', 'ad.id = m.authDomainId')
    .select('ad.domain', 'domain')
    .where('m.orgId = :orgId', { orgId })
    .andWhere('ad.syncStatus = :syncStatus', { syncStatus: 'active' })
    .andWhere('ad.deactivatedAt IS NULL')
    .orderBy('ad.domain', 'ASC')
    .getRawMany<{ domain: string }>()
  return rows.map((r) => ({ domain: r.domain }))
}
