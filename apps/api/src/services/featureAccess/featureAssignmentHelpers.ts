import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  requiresPersonAssignment,
  roleKeysForUser,
  type FeatureAssignmentResponse,
  type FeatureKey,
  type NamedSlugRef,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import type { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import type { UserOrgMembership } from '../../entities/UserOrgMembership'
import { resolveOpsScope, type OpsScopeOrg } from '../operational/resolveOpsScope'
import { isNetworkAssignedCatalogFeature } from './networkAssignedCatalog'

export type AssignmentServiceError = {
  ok: false
  status: 400 | 403 | 404 | 409
  title: string
  detail: string
  /** Optional AUTHZ_FORBIDDEN audit payload emitted by the controller before sending 403. */
  auditDenial?: {
    reason: string
    resourceId: number | null
    details?: Record<string, unknown>
  }
}

export type AssignmentServiceOk<T> = {
  ok: true
  statusCode?: 200 | 201
  data: T
  audit?: {
    action:
      | 'FEATURE_ASSIGNMENT_GRANTED'
      | 'FEATURE_ASSIGNMENT_UPDATED'
      | 'FEATURE_ASSIGNMENT_REVOKED'
    userId: number
    networkOrgId: number
    details: Record<string, unknown>
  }
}

export type AssignmentServiceResult<T> = AssignmentServiceOk<T> | AssignmentServiceError

export function displayNameForUser(
  u: Pick<User, 'firstName' | 'lastName' | 'email' | 'slug'>,
): string {
  const full = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()
  return full.length > 0 ? full : (u.email ?? u.slug)
}

export async function loadNetworkPractices(
  dataSource: DataSource,
  networkOrgId: number,
): Promise<OpsScopeOrg[]> {
  const scope = await resolveOpsScope(dataSource, networkOrgId)
  return scope?.practices ?? []
}

export async function loadEligibleNetworkAssignedKeysForMembership(
  dataSource: DataSource,
  org: Org,
  membership: UserOrgMembership,
): Promise<FeatureKey[]> {
  const regularNetwork =
    org.type === ORG_TYPE_BY_KEY.get('network')!.code && org.isPracticeGroup !== true
  const networkAssigned = FEATURE_KEYS.filter(
    (k) =>
      requiresPersonAssignment(k, org.type, org.isPracticeGroup) ||
      (regularNetwork && isNetworkAssignedCatalogFeature(k)),
  )
  if (networkAssigned.length === 0) return []
  const roleKeys = roleKeysForUser(
    org.type,
    org.isPracticeGroup,
    membership.isAdmin,
    membership.isProvider,
  )
  const grants = await dataSource.getRepository(OrgFeatureGrant).find({
    where: {
      orgId: org.id,
      roleKey: In([...roleKeys]),
      featureKey: In(networkAssigned),
      enabled: true,
    },
  })
  const enabled = new Set(grants.map((g) => g.featureKey))
  return networkAssigned.filter((k) => enabled.has(k))
}

export async function formatAssignments(
  dataSource: DataSource,
  rows: readonly UserFeatureAssignment[],
  userSlugById: Map<number, string>,
  orgSlugById: Map<number, string>,
): Promise<FeatureAssignmentResponse[]> {
  if (rows.length === 0) return []

  const assignmentIds = rows.map((r) => r.id)
  const practiceRows = await dataSource.getRepository(UserFeatureAssignmentPractice).find({
    where: { assignmentId: In(assignmentIds) },
  })
  const practiceOrgIds = [...new Set(practiceRows.map((p) => p.practiceOrgId))]
  const practiceOrgs =
    practiceOrgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(practiceOrgIds) },
          select: ['id', 'slug', 'name'],
        })
  const practiceOrgById = new Map(practiceOrgs.map((o) => [o.id, o]))

  const actorIds = [
    ...new Set(
      rows
        .flatMap((r) => [r.grantedByUserId, r.revokedByUserId])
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

  const practicesByAssignment = new Map<number, NamedSlugRef[]>()
  for (const pr of practiceRows) {
    const pOrg = practiceOrgById.get(pr.practiceOrgId)
    if (pOrg == null) continue
    const list = practicesByAssignment.get(pr.assignmentId) ?? []
    list.push({ slug: pOrg.slug, name: pOrg.name })
    practicesByAssignment.set(pr.assignmentId, list)
  }
  for (const list of practicesByAssignment.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name))
  }

  return rows.map((r) => ({
    slug: r.slug,
    userSlug: userSlugById.get(r.userId) ?? '',
    orgSlug: orgSlugById.get(r.orgId) ?? '',
    featureKey: r.featureKey as FeatureKey,
    allPractices: r.allPractices,
    practices: r.allPractices ? [] : (practicesByAssignment.get(r.id) ?? []),
    reasonCode: r.reasonCode as FeatureAssignmentResponse['reasonCode'],
    note: r.note,
    grantedBy: r.grantedByUserId != null ? (actorById.get(r.grantedByUserId) ?? null) : null,
    grantedAt: r.grantedAt.toISOString(),
    grantedVia: r.grantedVia as FeatureAssignmentResponse['grantedVia'],
    revokedAt: r.revokedAt != null ? r.revokedAt.toISOString() : null,
    revokedBy: r.revokedByUserId != null ? (actorById.get(r.revokedByUserId) ?? null) : null,
    revokedVia:
      r.revokedVia != null
        ? (r.revokedVia as NonNullable<FeatureAssignmentResponse['revokedVia']>)
        : null,
  }))
}

export function resolvePracticeSelection(
  input: 'all' | string[],
  networkPractices: readonly OpsScopeOrg[],
): { ok: true; allPractices: boolean; selectedPractices: OpsScopeOrg[] } | AssignmentServiceError {
  if (input === 'all') {
    return { ok: true, allPractices: true, selectedPractices: [] }
  }
  const bySlug = new Map(networkPractices.map((p) => [p.slug, p]))
  const selected: OpsScopeOrg[] = []
  for (const slug of input) {
    const match = bySlug.get(slug)
    if (match == null) {
      return {
        ok: false,
        status: 400,
        title: 'Invalid practices',
        detail: `Practice "${slug}" is not an active practice in this network.`,
      }
    }
    selected.push(match)
  }
  if (selected.length === 0) {
    return {
      ok: false,
      status: 400,
      title: 'Invalid practices',
      detail: 'Select at least one active practice or choose "all".',
    }
  }
  return { ok: true, allPractices: false, selectedPractices: selected }
}
