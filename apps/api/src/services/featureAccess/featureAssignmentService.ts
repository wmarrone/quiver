import {
  generateSlug,
  type CreateFeatureAssignmentRequest,
  type FeatureAssignmentResponse,
  type MembershipFeatureAssignmentsResponse,
  type PatchFeatureAssignmentRequest,
} from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import type { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { isOperator } from '../authz/operatorAccess'
import {
  channelFromPrincipal,
  loadVisibleOrgForAccessAdmin,
  loadVisibleUserForAccessAdmin,
} from './accessVisibilityScope'
import {
  formatAssignments,
  loadEligiblePersonAssignedKeysForMembership,
  loadNetworkPractices,
  resolvePracticeSelection,
  type AssignmentServiceError,
  type AssignmentServiceResult,
} from './featureAssignmentHelpers'
import { personAssignmentDecision } from './networkAssignedCatalog'

export type {
  AssignmentServiceError,
  AssignmentServiceOk,
  AssignmentServiceResult,
} from './featureAssignmentHelpers'

export async function listMembershipFeatureAssignments(
  dataSource: DataSource,
  principal: Principal,
  userSlug: string,
  orgSlug: string,
  opts?: { includeRevoked?: boolean },
): Promise<AssignmentServiceResult<MembershipFeatureAssignmentsResponse>> {
  const user = await loadVisibleUserForAccessAdmin(dataSource, principal, userSlug)
  if (user == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'User not found' }
  }
  const org = await loadVisibleOrgForAccessAdmin(dataSource, principal, orgSlug)
  if (org == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Organization not found' }
  }
  const membership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
  })
  if (membership == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Membership not found' }
  }
  const [rows, networkPractices, eligibleFeatureKeys] = await Promise.all([
    dataSource.getRepository(UserFeatureAssignment).find({
      where:
        opts?.includeRevoked === true
          ? { userId: user.id, orgId: org.id }
          : { userId: user.id, orgId: org.id, revokedAt: IsNull() },
      order: { revokedAt: 'ASC', grantedAt: 'DESC', id: 'DESC' },
    }),
    personAssignmentDecision('vcp.calculator', org.type, org.isPracticeGroup).scope ===
    'practice-list'
      ? loadNetworkPractices(dataSource, org.id)
      : Promise.resolve([]),
    loadEligiblePersonAssignedKeysForMembership(dataSource, org, membership),
  ])

  const assignments = await formatAssignments(
    dataSource,
    rows,
    new Map([[user.id, user.slug]]),
    new Map([[org.id, org.slug]]),
  )

  return {
    ok: true,
    data: {
      userSlug: user.slug,
      orgSlug: org.slug,
      orgName: org.name,
      assignments,
      networkPractices: networkPractices.map((p) => ({ slug: p.slug, name: p.name })),
      eligibleFeatureKeys,
      assignmentScope: personAssignmentDecision('vcp.calculator', org.type, org.isPracticeGroup)
        .scope,
    },
  }
}

export async function createMembershipFeatureAssignment(
  dataSource: DataSource,
  principal: Principal,
  userSlug: string,
  orgSlug: string,
  input: CreateFeatureAssignmentRequest,
): Promise<AssignmentServiceResult<FeatureAssignmentResponse>> {
  const user = await loadVisibleUserForAccessAdmin(dataSource, principal, userSlug)
  if (user == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'User not found' }
  }
  if (user.id === principal.userId || user.id === principal.homeUserId) {
    return {
      ok: false,
      status: 403,
      title: 'Self-assignment prohibited',
      detail: 'You cannot assign features to yourself.',
      auditDenial: {
        reason: 'self_assignment_forbidden',
        resourceId: user.id,
        details: { userSlug: user.slug, networkSlug: orgSlug, featureKey: input.featureKey },
      },
    }
  }
  const org = await loadVisibleOrgForAccessAdmin(dataSource, principal, orgSlug)
  if (org == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Organization not found' }
  }
  const membership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { userId: user.id, orgId: org.id, deactivatedAt: IsNull() },
  })
  if (membership == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Membership not found' }
  }
  const decision = personAssignmentDecision(input.featureKey, org.type, org.isPracticeGroup)
  if (!decision.applies) {
    return {
      ok: false,
      status: 400,
      title: 'Invalid feature',
      detail: `Feature "${input.featureKey}" does not apply to this organization.`,
    }
  }
  if (!decision.required) {
    return {
      ok: false,
      status: 400,
      title: 'Invalid feature',
      detail: `Feature "${input.featureKey}" is role-based and does not use per-person assignment.`,
    }
  }

  const eligibleKeys = await loadEligiblePersonAssignedKeysForMembership(
    dataSource,
    org,
    membership,
  )
  if (!eligibleKeys.includes(input.featureKey)) {
    return {
      ok: false,
      status: 400,
      title: 'Role not eligible',
      detail: 'The user’s role in this organization is not eligible for this feature.',
    }
  }

  if (decision.scope !== 'practice-list' && input.practices !== 'all') {
    return {
      ok: false,
      status: 400,
      title: 'Invalid practices',
      detail: 'This organization assigns the feature for the whole organization.',
    }
  }

  const networkPractices =
    decision.scope === 'practice-list' ? await loadNetworkPractices(dataSource, org.id) : []
  const selection = resolvePracticeSelection(input.practices, networkPractices)
  if (!selection.ok) return selection

  const formatExisting = async (row: UserFeatureAssignment) => {
    const [formatted] = await formatAssignments(
      dataSource,
      [row],
      new Map([[user.id, user.slug]]),
      new Map([[org.id, org.slug]]),
    )
    return { ok: true as const, statusCode: 200 as const, data: formatted! }
  }

  const existing = await dataSource.getRepository(UserFeatureAssignment).findOne({
    where: {
      userId: user.id,
      orgId: org.id,
      featureKey: input.featureKey,
      revokedAt: IsNull(),
    },
  })
  if (existing != null) {
    return formatExisting(existing)
  }

  const channel = channelFromPrincipal(principal)
  const note = input.note != null && input.note.trim().length > 0 ? input.note.trim() : null
  const now = new Date()

  let saved: UserFeatureAssignment
  try {
    saved = await dataSource.transaction(async (em) => {
      const repo = em.getRepository(UserFeatureAssignment)
      const row = repo.create({
        slug: generateSlug(),
        userId: user.id,
        orgId: org.id,
        featureKey: input.featureKey,
        allPractices: selection.allPractices,
        reasonCode: input.reasonCode,
        note,
        grantedByUserId: principal.homeUserId,
        grantedAt: now,
        grantedVia: channel,
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      })
      const persisted = await repo.save(row)
      if (!selection.allPractices && selection.selectedPractices.length > 0) {
        const pRepo = em.getRepository(UserFeatureAssignmentPractice)
        await pRepo.save(
          selection.selectedPractices.map((pr) =>
            pRepo.create({
              assignmentId: persisted.id,
              practiceOrgId: pr.id,
            }),
          ),
        )
      }
      return persisted
    })
  } catch (e) {
    if (isMysqlDuplicateKeyError(e)) {
      const raced = await dataSource.getRepository(UserFeatureAssignment).findOne({
        where: {
          userId: user.id,
          orgId: org.id,
          featureKey: input.featureKey,
          revokedAt: IsNull(),
        },
      })
      if (raced != null) return formatExisting(raced)
    }
    throw e
  }

  const [formatted] = await formatAssignments(
    dataSource,
    [saved],
    new Map([[user.id, user.slug]]),
    new Map([[org.id, org.slug]]),
  )

  const practicesDetail: 'all' | string[] = saved.allPractices
    ? 'all'
    : selection.selectedPractices.map((p) => p.slug).sort()

  return {
    ok: true,
    statusCode: 201,
    data: formatted!,
    audit: {
      action: 'FEATURE_ASSIGNMENT_GRANTED',
      userId: user.id,
      networkOrgId: org.id,
      details: {
        assignmentSlug: saved.slug,
        userSlug: user.slug,
        networkSlug: org.slug,
        featureKey: saved.featureKey,
        practices: practicesDetail,
        reasonCode: saved.reasonCode,
        grantedVia: channel,
        hasNote: saved.note != null,
        channel,
      },
    },
  }
}

async function loadAssignmentForMutation(
  dataSource: DataSource,
  principal: Principal,
  assignmentSlug: string,
): Promise<
  { ok: true; row: UserFeatureAssignment; user: User; org: Org } | AssignmentServiceError
> {
  const row = await dataSource.getRepository(UserFeatureAssignment).findOne({
    where: { slug: assignmentSlug },
  })
  if (row == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Feature assignment not found' }
  }
  const org = await loadVisibleOrgForAccessAdmin(dataSource, principal, row.orgId)
  if (org == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Feature assignment not found' }
  }
  const user = await dataSource.getRepository(User).findOne({ where: { id: row.userId } })
  if (user == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Feature assignment not found' }
  }
  if (!isOperator(principal)) {
    const visible = await loadVisibleUserForAccessAdmin(dataSource, principal, user.slug)
    if (visible == null) {
      return { ok: false, status: 404, title: 'Not found', detail: 'Feature assignment not found' }
    }
  }
  return { ok: true, row, user, org }
}

export async function patchFeatureAssignment(
  dataSource: DataSource,
  principal: Principal,
  assignmentSlug: string,
  input: PatchFeatureAssignmentRequest,
): Promise<AssignmentServiceResult<FeatureAssignmentResponse>> {
  const loaded = await loadAssignmentForMutation(dataSource, principal, assignmentSlug)
  if (!loaded.ok) return loaded
  const { row, user, org } = loaded

  if (user.id === principal.userId || user.id === principal.homeUserId) {
    return {
      ok: false,
      status: 403,
      title: 'Self-assignment prohibited',
      detail: 'You cannot modify your own feature assignment.',
      auditDenial: {
        reason: 'self_assignment_forbidden',
        resourceId: user.id,
        details: {
          assignmentSlug: row.slug,
          userSlug: user.slug,
          networkSlug: org.slug,
          featureKey: row.featureKey,
        },
      },
    }
  }

  if (row.revokedAt != null) {
    return {
      ok: false,
      status: 409,
      title: 'Conflict',
      detail: 'Revoked feature assignments cannot be edited. Create a new assignment instead.',
    }
  }

  const patchDecision = personAssignmentDecision(
    row.featureKey as CreateFeatureAssignmentRequest['featureKey'],
    org.type,
    org.isPracticeGroup,
  )
  if (patchDecision.scope !== 'practice-list' && input.practices !== 'all') {
    return {
      ok: false,
      status: 400,
      title: 'Invalid practices',
      detail: 'This organization assigns the feature for the whole organization.',
    }
  }

  const networkPractices =
    patchDecision.scope === 'practice-list' ? await loadNetworkPractices(dataSource, org.id) : []
  const selection = resolvePracticeSelection(input.practices, networkPractices)
  if (!selection.ok) return selection

  const beforePracticeRows = await dataSource.getRepository(UserFeatureAssignmentPractice).find({
    where: { assignmentId: row.id },
  })
  const beforeOrgMap = new Map(networkPractices.map((p) => [p.id, p.slug]))
  const beforePractices: 'all' | string[] = row.allPractices
    ? 'all'
    : beforePracticeRows
        .map((p) => beforeOrgMap.get(p.practiceOrgId))
        .filter((s): s is string => s != null)
        .sort()
  const afterPractices: 'all' | string[] = selection.allPractices
    ? 'all'
    : selection.selectedPractices.map((p) => p.slug).sort()

  await dataSource.transaction(async (em) => {
    row.allPractices = selection.allPractices
    await em.getRepository(UserFeatureAssignment).save(row)
    await em.getRepository(UserFeatureAssignmentPractice).delete({ assignmentId: row.id })
    if (!selection.allPractices && selection.selectedPractices.length > 0) {
      const pRepo = em.getRepository(UserFeatureAssignmentPractice)
      await pRepo.save(
        selection.selectedPractices.map((pr) =>
          pRepo.create({
            assignmentId: row.id,
            practiceOrgId: pr.id,
          }),
        ),
      )
    }
  })

  const [formatted] = await formatAssignments(
    dataSource,
    [row],
    new Map([[user.id, user.slug]]),
    new Map([[org.id, org.slug]]),
  )
  const channel = channelFromPrincipal(principal)

  return {
    ok: true,
    data: formatted!,
    audit: {
      action: 'FEATURE_ASSIGNMENT_UPDATED',
      userId: user.id,
      networkOrgId: org.id,
      details: {
        assignmentSlug: row.slug,
        userSlug: user.slug,
        networkSlug: org.slug,
        featureKey: row.featureKey,
        beforePractices,
        afterPractices,
        channel,
      },
    },
  }
}

export async function revokeFeatureAssignment(
  dataSource: DataSource,
  principal: Principal,
  assignmentSlug: string,
): Promise<AssignmentServiceResult<FeatureAssignmentResponse>> {
  const loaded = await loadAssignmentForMutation(dataSource, principal, assignmentSlug)
  if (!loaded.ok) return loaded
  const { row, user, org } = loaded

  if (row.revokedAt != null) {
    const [formatted] = await formatAssignments(
      dataSource,
      [row],
      new Map([[user.id, user.slug]]),
      new Map([[org.id, org.slug]]),
    )
    return { ok: true, data: formatted! }
  }

  const networkPractices = await loadNetworkPractices(dataSource, org.id)
  const practiceRows = row.allPractices
    ? []
    : await dataSource.getRepository(UserFeatureAssignmentPractice).find({
        where: { assignmentId: row.id },
      })
  const practiceSlugById = new Map(networkPractices.map((p) => [p.id, p.slug]))
  const practicesDetail: 'all' | string[] = row.allPractices
    ? 'all'
    : practiceRows
        .map((p) => practiceSlugById.get(p.practiceOrgId))
        .filter((s): s is string => s != null)
        .sort()

  const channel = channelFromPrincipal(principal)
  row.revokedAt = new Date()
  row.revokedByUserId = principal.homeUserId
  row.revokedVia = channel
  await dataSource.getRepository(UserFeatureAssignment).save(row)

  const [formatted] = await formatAssignments(
    dataSource,
    [row],
    new Map([[user.id, user.slug]]),
    new Map([[org.id, org.slug]]),
  )

  return {
    ok: true,
    data: formatted!,
    audit: {
      action: 'FEATURE_ASSIGNMENT_REVOKED',
      userId: user.id,
      networkOrgId: org.id,
      details: {
        assignmentSlug: row.slug,
        userSlug: user.slug,
        networkSlug: org.slug,
        featureKey: row.featureKey,
        practices: practicesDetail,
        reasonCode: row.reasonCode,
        revokedVia: channel,
        channel,
      },
    },
  }
}
