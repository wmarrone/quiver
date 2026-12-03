import {
  FEATURES,
  FEATURE_KEYS,
  formatMembershipRoleLabel,
  orgUsesAssignmentPracticePortfolio,
  orgUsesNonclinicalGrants,
  requiresPersonAssignment,
  roleKeysForUser,
  type AccessVisibilityPlainReason,
  type FeatureDenyReason,
  type FeatureKey,
  type NamedSlugRef,
  type OrgFeatureHolderItem,
  type OrgFeatureHoldersResponse,
  type OrgMemberFeatureSummaryItem,
  type UserAccessFeatureEntry,
  type UserAccessHatEntry,
  type UserAccessResponse,
} from '@quiver/types'
import { In, IsNull, type DataSource } from 'typeorm'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { Principal } from '../../types/principal'
import { isOperator } from '../authz/operatorAccess'
import {
  loadGrantDisplay,
  loadGrantDisplayMap,
  subjectIsVisibleToCaller,
} from '../authz/nonclinicalGrantService'
import { resolveOpsScope, type OpsScopeOrg } from '../operational/resolveOpsScope'
import {
  ACCESS_HISTORY_ACTIONS,
  getUserAccessHistoryReport,
  type VisibilityServiceError,
  type VisibilityServiceOk,
  type VisibilityServiceResult,
} from './accessHistoryService'
import {
  buildPrincipalForMembership,
  isRegularNetworkOrg,
  loadVisibleOrgForAccessAdmin,
  loadVisibleUserForAccessAdmin,
  visibleOrgIdsForAccessAdmin,
} from './accessVisibilityScope'
import { displayNameForUser } from './featureAssignmentHelpers'
import { isNetworkAssignedCatalogFeature } from './networkAssignedCatalog'
import { loadActiveFeatureAssignments, resolveAssignedPractices } from './resolveAssignedPractices'
import { resolveEffectiveFeatures } from './resolveEffectiveFeatures'

export {
  ACCESS_HISTORY_ACTIONS,
  getUserAccessHistoryReport,
  type VisibilityServiceError,
  type VisibilityServiceOk,
  type VisibilityServiceResult,
}

function formatScopeLabel(allPractices: boolean, practices: readonly NamedSlugRef[]): string {
  if (allPractices) return 'All practices'
  if (practices.length === 0) return 'No practices'
  if (practices.length === 1) return practices[0]!.name
  return `${practices.length} practices`
}

function plainReasonForDecision(args: {
  granted: boolean
  reason?: FeatureDenyReason
  personAssigned: boolean
}): AccessVisibilityPlainReason {
  if (args.granted) {
    return args.personAssigned ? 'granted by assignment' : 'granted by role'
  }
  switch (args.reason) {
    case 'practice-not-assigned':
      return 'practice not assigned'
    case 'not-assigned':
      return 'not assigned'
    case 'phi-restricted':
      return 'PHI restricted'
    case 'org-type-not-applicable':
      return 'not applicable to this org type'
    case 'not-granted':
    default:
      return args.personAssigned ? 'role not eligible' : 'not granted to the role'
  }
}

export async function getUserAccessReport(
  dataSource: DataSource,
  principal: Principal,
  userSlug: string,
  opts?: { orgSlug?: string; canAccessPhi?: boolean },
): Promise<VisibilityServiceResult<UserAccessResponse>> {
  const user = await loadVisibleUserForAccessAdmin(dataSource, principal, userSlug, {
    allowDeactivatedForOperator: true,
  })
  if (user == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'User not found' }
  }

  let allowedOrgIds = await visibleOrgIdsForAccessAdmin(dataSource, principal)
  if (opts?.orgSlug != null && opts.orgSlug.length > 0) {
    const filterOrg = await loadVisibleOrgForAccessAdmin(dataSource, principal, opts.orgSlug)
    if (filterOrg == null) {
      if (allowedOrgIds != null) {
        return {
          ok: false,
          status: 403,
          title: 'Access denied',
          detail: 'You do not have access to view access for this organization.',
        }
      }
      return { ok: false, status: 404, title: 'Not found', detail: 'Organization not found' }
    }
    allowedOrgIds = [filterOrg.id]
  }

  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where:
      allowedOrgIds == null
        ? { userId: user.id, deactivatedAt: IsNull() }
        : { userId: user.id, orgId: In(allowedOrgIds), deactivatedAt: IsNull() },
    order: { createdAt: 'ASC' },
  })

  const orgIds = [...new Set(memberships.map((m) => m.orgId))]
  const orgs =
    orgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(orgIds), deactivatedAt: IsNull() },
        })
  const orgById = new Map(orgs.map((o) => [o.id, o]))

  const hats: UserAccessHatEntry[] = []

  // Sort home org hat first, then alphabetically by org name.
  const orderedMemberships = memberships
    .filter((m) => orgById.has(m.orgId))
    .sort((a, b) => {
      if (a.orgId === user.orgId && b.orgId !== user.orgId) return -1
      if (b.orgId === user.orgId && a.orgId !== user.orgId) return 1
      return orgById.get(a.orgId)!.name.localeCompare(orgById.get(b.orgId)!.name)
    })

  for (const m of orderedMemberships) {
    const org = orgById.get(m.orgId)!
    const roleKeys = roleKeysForUser(org.type, org.isPracticeGroup, m.isAdmin, m.isProvider)
    const roleLabel = formatMembershipRoleLabel(
      org.type,
      org.isPracticeGroup,
      m.isAdmin,
      m.isProvider,
    )
    const regularNetwork = isRegularNetworkOrg(org)
    const portfolio = orgUsesAssignmentPracticePortfolio(org.type)
    const hatPrincipal = buildPrincipalForMembership(user, org, m, {
      canAccessPhi: opts?.canAccessPhi ?? true,
    })

    const [resolved, grantDisplay, activeAssignments, scope] = await Promise.all([
      resolveEffectiveFeatures(dataSource, hatPrincipal),
      loadGrantDisplay(dataSource, user.id, org.id),
      loadActiveFeatureAssignments(dataSource, user.id, org.id),
      portfolio ? resolveOpsScope(dataSource, org.id) : null,
    ])

    let operatingUnits: NamedSlugRef[] = []
    if (grantDisplay.operatingUnitSlugs.length > 0) {
      const units = await dataSource.getRepository(OperatingUnit).find({
        where: { slug: In(grantDisplay.operatingUnitSlugs), deactivatedAt: IsNull() },
        select: ['slug', 'name'],
      })
      operatingUnits = units
        .map((u) => ({ slug: u.slug, name: u.name }))
        .sort((a, b) => a.name.localeCompare(b.name))
    }

    const networkPractices: OpsScopeOrg[] = scope?.practices ?? []
    const practiceById = new Map(networkPractices.map((p) => [p.id, p]))

    const actorIds =
      activeAssignments == null
        ? []
        : [
            ...new Set(
              [...activeAssignments.values()]
                .map((e) => e.assignment.grantedByUserId)
                .filter((id): id is number => id != null),
            ),
          ]
    const actors =
      actorIds.length === 0
        ? []
        : await dataSource.getRepository(User).find({
            where: { id: In(actorIds) },
            select: ['id', 'slug', 'firstName', 'lastName', 'email'],
          })
    const actorById = new Map(
      actors.map((u) => [u.id, { slug: u.slug, name: displayNameForUser(u) }]),
    )

    const features: UserAccessFeatureEntry[] = []
    for (const def of FEATURES) {
      const key = def.key
      const personAssigned =
        requiresPersonAssignment(key, org.type, org.isPracticeGroup) ||
        (regularNetwork && isNetworkAssignedCatalogFeature(key))
      const decision = resolved.decisions?.[key] ?? {
        granted: false,
        reason: 'not-granted' as const,
      }

      if (!decision.granted) {
        features.push({
          featureKey: key,
          label: def.label,
          granted: false,
          reason: decision.reason,
          plainReason: plainReasonForDecision({
            granted: false,
            reason: decision.reason,
            personAssigned,
          }),
        })
        continue
      }

      if (personAssigned) {
        const entry = activeAssignments?.get(key)
        const assignedPractices: NamedSlugRef[] =
          entry == null || entry.assignment.allPractices
            ? []
            : [...entry.practiceOrgIds]
                .map((pid) => practiceById.get(pid))
                .filter((p): p is OpsScopeOrg => p != null)
                .map((p) => ({ slug: p.slug, name: p.name }))
                .sort((a, b) => a.name.localeCompare(b.name))

        features.push({
          featureKey: key,
          label: def.label,
          granted: true,
          plainReason: 'granted by assignment',
          ...(entry != null
            ? {
                assignment: {
                  slug: entry.assignment.slug,
                  allPractices: entry.assignment.allPractices,
                  practices: assignedPractices,
                  scopeLabel: formatScopeLabel(entry.assignment.allPractices, assignedPractices),
                  reasonCode: entry.assignment.reasonCode as NonNullable<
                    UserAccessFeatureEntry['assignment']
                  >['reasonCode'],
                  grantedBy:
                    entry.assignment.grantedByUserId != null
                      ? (actorById.get(entry.assignment.grantedByUserId) ?? null)
                      : null,
                  grantedAt: entry.assignment.grantedAt.toISOString(),
                  grantedVia: entry.assignment.grantedVia as 'web' | 'assistant',
                },
              }
            : {}),
        })
        continue
      }

      features.push({
        featureKey: key,
        label: def.label,
        granted: true,
        plainReason: 'granted by role',
      })
    }

    hats.push({
      org: {
        slug: org.slug,
        name: org.name,
        type: org.type,
        isPracticeGroup: org.isPracticeGroup,
      },
      isHomeOrg: org.id === user.orgId,
      isAdmin: m.isAdmin,
      isProvider: m.isProvider,
      roleKeys: [...roleKeys],
      roleLabel,
      nonclinicalScope: {
        scope: orgUsesNonclinicalGrants(org.type, org.isPracticeGroup)
          ? grantDisplay.nonclinicalScope
          : 'unrestricted',
        operatingUnits,
      },
      features,
    })
  }

  return {
    ok: true,
    targetId: user.id,
    data: {
      userSlug: user.slug,
      displayName: displayNameForUser(user),
      email: user.email ?? '',
      hats,
    },
  }
}

export async function getOrgFeatureHoldersReport(
  dataSource: DataSource,
  principal: Principal,
  orgSlug: string,
  opts?: { featureKey?: string; practiceSlug?: string },
): Promise<VisibilityServiceResult<OrgFeatureHoldersResponse>> {
  const org = await loadVisibleOrgForAccessAdmin(dataSource, principal, orgSlug)
  if (org == null) {
    return { ok: false, status: 404, title: 'Not found', detail: 'Organization not found' }
  }

  let featureKey: FeatureKey | null = null
  if (opts?.featureKey != null && opts.featureKey.length > 0) {
    if (!(FEATURE_KEYS as readonly string[]).includes(opts.featureKey)) {
      return {
        ok: false,
        status: 400,
        title: 'Invalid featureKey',
        detail: `Unknown feature key "${opts.featureKey}".`,
      }
    }
    featureKey = opts.featureKey as FeatureKey
  }

  const regularNetwork = isRegularNetworkOrg(org)
  const portfolio = orgUsesAssignmentPracticePortfolio(org.type)
  const networkPractices: OpsScopeOrg[] = portfolio
    ? ((await resolveOpsScope(dataSource, org.id))?.practices ?? [])
    : []
  const practiceById = new Map(networkPractices.map((p) => [p.id, p]))
  const practiceBySlug = new Map(networkPractices.map((p) => [p.slug, p]))

  let practiceFilterId: number | null = null
  const practiceSlug =
    opts?.practiceSlug != null && opts.practiceSlug.length > 0 ? opts.practiceSlug : null
  if (practiceSlug != null) {
    const matched = practiceBySlug.get(practiceSlug)
    if (matched == null) {
      return {
        ok: false,
        status: 404,
        title: 'Not found',
        detail: `Practice "${practiceSlug}" not found in this organization.`,
      }
    }
    practiceFilterId = matched.id
  }

  const memberships = await dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoinAndSelect('m.user', 'u', 'u.deactivatedAt IS NULL')
    .where('m.orgId = :orgId', { orgId: org.id })
    .andWhere('m.deactivatedAt IS NULL')
    .getMany()

  const applyUnitVisibility =
    !isOperator(principal) &&
    org.id === principal.effectiveOrgId &&
    principal.nonclinicalScope.kind === 'units'
  const visibleMemberships = applyUnitVisibility
    ? await (async () => {
        const grants = await loadGrantDisplayMap(
          dataSource,
          org.id,
          memberships.map((m) => m.userId),
        )
        return memberships.filter((m) =>
          subjectIsVisibleToCaller(
            principal,
            grants.get(m.userId) ?? { nonclinicalScope: 'none' as const, operatingUnitSlugs: [] },
          ),
        )
      })()
    : memberships

  const assignmentsByUserFeature = new Map<
    string,
    { assignment: UserFeatureAssignment; practiceIds: Set<number> }
  >()
  {
    const activeAssignments = await dataSource.getRepository(UserFeatureAssignment).find({
      where: { orgId: org.id, revokedAt: IsNull() },
    })
    const subsetIds = activeAssignments.filter((a) => !a.allPractices).map((a) => a.id)
    const practiceRows =
      subsetIds.length === 0
        ? []
        : await dataSource.getRepository(UserFeatureAssignmentPractice).find({
            where: { assignmentId: In(subsetIds) },
          })
    const pMap = new Map<number, Set<number>>()
    for (const pr of practiceRows) {
      let set = pMap.get(pr.assignmentId)
      if (set == null) {
        set = new Set<number>()
        pMap.set(pr.assignmentId, set)
      }
      set.add(pr.practiceOrgId)
    }
    for (const a of activeAssignments) {
      assignmentsByUserFeature.set(`${a.userId}:${a.featureKey}`, {
        assignment: a,
        practiceIds: pMap.get(a.id) ?? new Set<number>(),
      })
    }
  }

  const countsByFeature: Record<string, number> = {}
  for (const k of FEATURE_KEYS) {
    countsByFeature[k] = 0
  }

  const holders: OrgFeatureHolderItem[] = []
  const members: OrgMemberFeatureSummaryItem[] = []

  const sortedMemberships = visibleMemberships.sort((a, b) =>
    displayNameForUser(a.user).localeCompare(displayNameForUser(b.user)),
  )

  for (const m of sortedMemberships) {
    const u = m.user
    const roleKeys = roleKeysForUser(org.type, org.isPracticeGroup, m.isAdmin, m.isProvider)
    const roleLabel = formatMembershipRoleLabel(
      org.type,
      org.isPracticeGroup,
      m.isAdmin,
      m.isProvider,
    )
    const memberPrincipal = buildPrincipalForMembership(u, org, m)
    const resolved = await resolveEffectiveFeatures(dataSource, memberPrincipal)
    const grantedForMember: OrgMemberFeatureSummaryItem['grantedFeatures'] = []

    for (const key of FEATURE_KEYS) {
      const decision = resolved.decisions?.[key]
      if (decision == null || !decision.granted) continue

      const personAssigned =
        requiresPersonAssignment(key, org.type, org.isPracticeGroup) ||
        (regularNetwork && isNetworkAssignedCatalogFeature(key))
      if (personAssigned) {
        const entry = assignmentsByUserFeature.get(`${u.id}:${key}`)
        if (entry == null) continue
        const assignedScope = await resolveAssignedPractices(dataSource, memberPrincipal, key)
        if (assignedScope.kind === 'none') continue

        const assignedPractices: NamedSlugRef[] =
          assignedScope.kind === 'unrestricted'
            ? []
            : assignedScope.practiceOrgIds
                .map((pid) => practiceById.get(pid))
                .filter((p): p is OpsScopeOrg => p != null)
                .map((p) => ({ slug: p.slug, name: p.name }))
                .sort((a, b) => a.name.localeCompare(b.name))

        countsByFeature[key] = (countsByFeature[key] ?? 0) + 1
        const matchesPractice =
          practiceFilterId == null ||
          assignedScope.kind === 'unrestricted' ||
          assignedScope.practiceOrgIds.includes(practiceFilterId)

        if (matchesPractice) {
          grantedForMember.push({
            featureKey: key,
            source: 'assignment',
            allPractices: entry.assignment.allPractices,
            practices: assignedPractices,
          })
          if (featureKey === key) {
            holders.push({
              userSlug: u.slug,
              displayName: displayNameForUser(u),
              email: u.email ?? '',
              roleKeys: [...roleKeys],
              roleLabel,
              source: 'assignment',
              allPractices: entry.assignment.allPractices,
              practices: assignedPractices,
              assignmentSlug: entry.assignment.slug,
            })
          }
        }
      } else {
        countsByFeature[key] = (countsByFeature[key] ?? 0) + 1
        grantedForMember.push({
          featureKey: key,
          source: 'role',
          allPractices: true,
          practices: [],
        })
        if (featureKey === key) {
          holders.push({
            userSlug: u.slug,
            displayName: displayNameForUser(u),
            email: u.email ?? '',
            roleKeys: [...roleKeys],
            roleLabel,
            source: 'role',
            allPractices: true,
            practices: [],
            assignmentSlug: null,
          })
        }
      }
    }

    if (featureKey == null) {
      members.push({
        userSlug: u.slug,
        displayName: displayNameForUser(u),
        email: u.email ?? '',
        roleKeys: [...roleKeys],
        roleLabel,
        grantedFeatures: grantedForMember,
      })
    }
  }

  return {
    ok: true,
    targetId: org.id,
    data: {
      orgSlug: org.slug,
      orgName: org.name,
      orgType: org.type,
      isPracticeGroup: org.isPracticeGroup,
      featureKey,
      practiceSlug,
      holders,
      ...(featureKey == null ? { members } : {}),
      countsByFeature,
      ...(regularNetwork
        ? {
            networkPractices: networkPractices
              .map((p) => ({ slug: p.slug, name: p.name }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          }
        : {}),
    },
  }
}
