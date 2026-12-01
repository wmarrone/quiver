import { In, type DataSource } from 'typeorm'
import type {
  DocumentHostTypeKey,
  DocumentResponse,
  DocumentStatusKey,
  DocumentTypeKey,
  FeatureKey,
} from '@quiver/types'
import {
  DOCUMENT_HOST_TYPE_BY_CODE,
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_CODE,
  DOCUMENT_TYPE_BY_CODE,
} from '@quiver/types'
import { Document } from '../../entities/Document'
import { Equipment } from '../../entities/Equipment'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { VendorContract } from '../../entities/VendorContract'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import { hostVisibleInNonclinicalScope } from '../authz/nonclinicalHostScope'
import {
  nonclinicalAccessProblem,
  outOfUnitScopeNotFoundProblem,
  unrestrictedNonclinicalProblem,
} from '../authz/resolveNonclinicalScope'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'
import {
  isRegularNetworkPrincipal,
  resolveAssignedPractices,
  type AssignedPracticeScope,
} from '../featureAccess/resolveAssignedPractices'
import { readableOpsScope, resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import {
  assertStaffDocumentReadable,
  listStaffDocumentScopeOrgIds,
  resolveStaffDocumentHost,
  resolveStaffDocumentHostById,
} from '../staff/staffDocumentHost'
import { readOk, type IwmsReadResult } from './readResult'

export type ListDocumentsQuery = {
  includeDeactivated: boolean
  scope: string | null
  hostType: string | null
  hostSlug: string | null
  ownerPracticeSlug: string | null
}
export type GetDocumentQuery = { slug: string | string[] | undefined }

export type ResolvedHost = {
  hostType: DocumentHostTypeKey
  hostId: number
  hostSlug: string
  hostLabel: string
  orgId: number
}

/** 403 from the host feature gate. The caller logs `AUTHZ_FORBIDDEN` with `featureGateReason`. */
export type HostFeatureProblem = ProblemResult & { featureGateReason: string }

export function isHostFeatureProblem(result: { kind: string }): result is HostFeatureProblem {
  return result.kind === 'problem' && 'featureGateReason' in result
}

export function hostFeatureKey(hostType: DocumentHostTypeKey): FeatureKey {
  switch (hostType) {
    case 'equipment':
      return 'operational.equipment.manage'
    case 'staff':
      return 'operational.staff.manage'
    case 'org':
    case 'location':
    case 'vendor_contract':
    case 'ops_license':
      return 'operational.facilities.manage'
    default: {
      const _exhaustive: never = hostType
      throw new Error(`Unknown document host type: ${String(_exhaustive)}`)
    }
  }
}

const FACILITIES_DOCUMENT_HOST_KEYS: readonly DocumentHostTypeKey[] = [
  'org',
  'location',
  'vendor_contract',
  'ops_license',
]

/** Empty array means none. */
async function allowedDocumentHostTypeCodes(
  dataSource: DataSource,
  p: Principal,
): Promise<number[]> {
  const resolver = new FeatureAccessResolver(dataSource, p)
  const codes: number[] = []
  if (await resolver.isFeatureEnabled('operational.facilities.manage')) {
    for (const key of FACILITIES_DOCUMENT_HOST_KEYS) {
      const def = DOCUMENT_HOST_TYPE_BY_KEY.get(key)
      if (def != null) codes.push(def.code)
    }
  }
  if (await resolver.isFeatureEnabled('operational.equipment.manage')) {
    const def = DOCUMENT_HOST_TYPE_BY_KEY.get('equipment')
    if (def != null) codes.push(def.code)
  }
  return codes
}

/** Pure twin of `assertHostFeature`. Null when the host feature and practice scope allow access. */
export async function hostFeatureProblem(
  dataSource: DataSource,
  p: Principal,
  hostType: DocumentHostTypeKey,
  opts?: { hostOrgId?: number },
): Promise<HostFeatureProblem | null> {
  if (hostType === 'staff' && p.authn?.method === 'assistant_bearer') {
    return {
      ...problemResult(
        403,
        PROBLEM_TYPES.forbidden,
        'Access denied',
        'Staff documents are not accessible via assistant tokens.',
      ),
      featureGateReason: 'feature_gate:host:staff:assistant_bearer_forbidden',
    }
  }
  const featureKey = hostFeatureKey(hostType)
  const resolver = new FeatureAccessResolver(dataSource, p)
  const evalResult = await resolver.evaluateFeatureGrant(featureKey)
  if (!evalResult.granted) {
    return {
      ...problemResult(
        403,
        PROBLEM_TYPES.forbidden,
        'Access denied',
        'You do not have access to documents for this record type.',
      ),
      featureGateReason: `feature_gate:host:${hostType}:${featureKey}`,
    }
  }
  if (opts?.hostOrgId != null && isRegularNetworkPrincipal(p)) {
    const assigned = await resolveAssignedPractices(dataSource, p, featureKey)
    if (assigned.kind === 'practices' && opts.hostOrgId === p.orgId) {
      return {
        ...problemResult(
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'Network-level documents require an all-practices assignment.',
        ),
        featureGateReason: `feature_gate:host:${hostType}:${featureKey}:network_org_subset`,
      }
    }
  }
  return null
}

function docOrgAllowedForAssignedScope(
  principal: Principal,
  docOrgId: number,
  assigned: AssignedPracticeScope,
): boolean {
  if (assigned.kind === 'unrestricted') return true
  if (assigned.kind === 'none') return false
  if (docOrgId === principal.orgId) return false
  return assigned.practiceOrgIds.includes(docOrgId)
}

export async function resolveHost(
  dataSource: DataSource,
  hostType: DocumentHostTypeKey,
  hostSlug: string,
  principal: Principal,
): Promise<ResolvedHost | null> {
  if (hostType === 'staff') {
    return resolveStaffDocumentHost(dataSource, principal, hostSlug)
  }
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: [hostFeatureKey(hostType)],
  })
  if (scopeOrgIds.length === 0) return null
  switch (hostType) {
    case 'org': {
      // Self org, or a practice in IWMS ops scope (portfolio drill-in).
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: hostSlug, id: In(scopeOrgIds) },
      })
      if (org == null || org.deactivatedAt != null) return null
      return {
        hostType,
        hostId: org.id,
        hostSlug: org.slug,
        hostLabel: org.name,
        orgId: org.id,
      }
    }
    case 'location': {
      const loc = await dataSource.getRepository(Location).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (loc == null || loc.deactivatedAt != null) return null
      return {
        hostType,
        hostId: loc.id,
        hostSlug: loc.slug,
        hostLabel: loc.name,
        orgId: loc.orgId,
      }
    }
    case 'equipment': {
      const e = await dataSource.getRepository(Equipment).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (e == null || e.deactivatedAt != null) return null
      const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
      const hostLabel = parts.length > 0 ? parts.join(' ') : e.slug
      return {
        hostType,
        hostId: e.id,
        hostSlug: e.slug,
        hostLabel,
        orgId: e.orgId,
      }
    }
    case 'vendor_contract': {
      const vc = await dataSource.getRepository(VendorContract).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (vc == null || vc.deactivatedAt != null) return null
      const hostLabel =
        vc.description != null && vc.description.trim().length > 0
          ? vc.description.trim().slice(0, 120)
          : vc.slug
      return {
        hostType,
        hostId: vc.id,
        hostSlug: vc.slug,
        hostLabel,
        orgId: vc.orgId,
      }
    }
    case 'ops_license': {
      const lic = await dataSource.getRepository(OpsLicense).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (lic == null || lic.deactivatedAt != null) return null
      const hostLabel =
        lic.issuingAuthority != null && lic.issuingAuthority.trim().length > 0
          ? `${lic.issuingAuthority} — ${lic.licenseNumber}`
          : lic.licenseNumber
      return {
        hostType,
        hostId: lic.id,
        hostSlug: lic.slug,
        hostLabel,
        orgId: lic.orgId,
      }
    }
    default:
      return null
  }
}

export async function findDocumentInOpsScope(
  dataSource: DataSource,
  slug: string,
  principal: Principal,
): Promise<Document | null> {
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal)
  if (scopeOrgIds.length === 0) return null
  const doc = await dataSource.getRepository(Document).findOne({
    where: { slug, orgId: In(scopeOrgIds) },
  })
  if (doc == null) return null

  const ht = hostTypeKey(doc.hostType)
  const assigned = await resolveAssignedPractices(dataSource, principal, hostFeatureKey(ht))
  if (assigned.kind === 'unrestricted') return doc
  // When feature is unassigned, return doc so the caller's hostFeatureProblem emits 403.
  if (assigned.kind === 'none') return doc
  // Network-org host under selected-practices assignment returns doc so hostFeatureProblem emits 403.
  if (doc.orgId === principal.orgId) return doc
  // Practice-owned host must be in the assignment for this host type's own feature key; otherwise 404.
  return assigned.practiceOrgIds.includes(doc.orgId) ? doc : null
}

async function ownerPracticeOrgIdForDocuments(
  dataSource: DataSource,
  principal: Principal,
  ownerPracticeSlug: string,
): Promise<{ kind: 'org'; orgId: number } | ProblemResult> {
  const scope = await readableOpsScope(dataSource, principal, {
    featureKeys: ['operational.facilities.manage', 'operational.equipment.manage'],
  })
  if (scope == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Organization not found')
  }
  if (scope.self.slug === ownerPracticeSlug) {
    return { kind: 'org', orgId: scope.self.id }
  }
  const practice = scope.practices.find((p) => p.slug === ownerPracticeSlug)
  if (practice == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, `Practice not found: ${ownerPracticeSlug}`)
  }
  return { kind: 'org', orgId: practice.id }
}

export async function resolveHostById(
  dataSource: DataSource,
  hostType: DocumentHostTypeKey,
  hostId: number,
  orgId: number,
): Promise<ResolvedHost | null> {
  switch (hostType) {
    case 'org': {
      const org = await dataSource.getRepository(Org).findOne({ where: { id: hostId } })
      if (org == null || org.id !== orgId) return null
      return {
        hostType,
        hostId: org.id,
        hostSlug: org.slug,
        hostLabel: org.name,
        orgId: org.id,
      }
    }
    case 'location': {
      const loc = await dataSource.getRepository(Location).findOne({ where: { id: hostId, orgId } })
      if (loc == null) return null
      return {
        hostType,
        hostId: loc.id,
        hostSlug: loc.slug,
        hostLabel: loc.name,
        orgId: loc.orgId,
      }
    }
    case 'equipment': {
      const e = await dataSource.getRepository(Equipment).findOne({ where: { id: hostId, orgId } })
      if (e == null) return null
      const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
      return {
        hostType,
        hostId: e.id,
        hostSlug: e.slug,
        hostLabel: parts.length > 0 ? parts.join(' ') : e.slug,
        orgId: e.orgId,
      }
    }
    case 'vendor_contract': {
      const vc = await dataSource
        .getRepository(VendorContract)
        .findOne({ where: { id: hostId, orgId } })
      if (vc == null) return null
      return {
        hostType,
        hostId: vc.id,
        hostSlug: vc.slug,
        hostLabel:
          vc.description != null && vc.description.trim().length > 0
            ? vc.description.trim().slice(0, 120)
            : vc.slug,
        orgId: vc.orgId,
      }
    }
    case 'ops_license': {
      const lic = await dataSource
        .getRepository(OpsLicense)
        .findOne({ where: { id: hostId, orgId } })
      if (lic == null) return null
      return {
        hostType,
        hostId: lic.id,
        hostSlug: lic.slug,
        hostLabel:
          lic.issuingAuthority != null && lic.issuingAuthority.trim().length > 0
            ? `${lic.issuingAuthority} — ${lic.licenseNumber}`
            : lic.licenseNumber,
        orgId: lic.orgId,
      }
    }
    case 'staff':
      return resolveStaffDocumentHostById(dataSource, hostId, orgId)
    default:
      return null
  }
}

function documentTypeKey(code: number): DocumentTypeKey {
  const def = DOCUMENT_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document type code ${code}`)
  return def.key as DocumentTypeKey
}

export function hostTypeKey(code: number): DocumentHostTypeKey {
  const def = DOCUMENT_HOST_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document host type code ${code}`)
  return def.key as DocumentHostTypeKey
}

export function statusKey(code: number): DocumentStatusKey {
  const def = DOCUMENT_STATUS_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document status code ${code}`)
  return def.key as DocumentStatusKey
}

export function documentToResponse(
  d: Document,
  host: ResolvedHost,
  uploadedByUserSlug: string | null,
): DocumentResponse {
  return {
    id: d.id,
    slug: d.slug,
    orgId: d.orgId,
    hostType: host.hostType,
    hostSlug: host.hostSlug,
    hostLabel: host.hostLabel,
    documentType: documentTypeKey(d.documentType),
    title: d.title,
    fileName: d.fileName,
    contentType: d.contentType,
    byteSize: d.byteSize != null ? Number(d.byteSize) : null,
    status: statusKey(d.status),
    notes: d.notes,
    uploadedByUserSlug,
    deactivatedAt: d.deactivatedAt != null ? d.deactivatedAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  }
}

export async function loadUploaderSlugs(
  dataSource: DataSource,
  userIds: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (userIds.length === 0) return map
  const users = await dataSource.getRepository(User).find({
    where: { id: In([...new Set(userIds)]) },
    select: ['id', 'slug'],
  })
  for (const u of users) {
    map.set(u.id, u.slug)
  }
  return map
}

export async function loadHostsForDocuments(
  dataSource: DataSource,
  docs: Document[],
): Promise<Map<string, ResolvedHost>> {
  const map = new Map<string, ResolvedHost>()
  const byType = new Map<DocumentHostTypeKey, Set<number>>()
  for (const d of docs) {
    const ht = hostTypeKey(d.hostType)
    let set = byType.get(ht)
    if (set == null) {
      set = new Set()
      byType.set(ht, set)
    }
    set.add(d.hostId)
  }
  for (const [ht, ids] of byType) {
    for (const id of ids) {
      // orgId on document is authoritative for lookup scope
      const sample = docs.find((d) => hostTypeKey(d.hostType) === ht && d.hostId === id)
      if (sample == null) continue
      const host = await resolveHostById(dataSource, ht, id, sample.orgId)
      if (host != null) {
        map.set(`${ht}:${id}`, host)
      }
    }
  }
  return map
}

export async function listDocuments(
  dataSource: DataSource,
  principal: Principal,
  query: ListDocumentsQuery,
): Promise<IwmsReadResult<DocumentResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied

  const { scope, hostType: hostTypeQ, hostSlug: hostSlugQ, ownerPracticeSlug } = query

  let listOrgId = principal.effectiveOrgId
  if (ownerPracticeSlug != null) {
    const practiceOrg = await ownerPracticeOrgIdForDocuments(
      dataSource,
      principal,
      ownerPracticeSlug,
    )
    if (practiceOrg.kind === 'problem') return practiceOrg
    listOrgId = practiceOrg.orgId
  }

  const qb = dataSource
    .getRepository(Document)
    .createQueryBuilder('d')
    .where('d.orgId = :orgId', { orgId: listOrgId })
    .orderBy('d.updatedAt', 'DESC')
  if (!query.includeDeactivated) {
    qb.andWhere('d.deactivatedAt IS NULL')
  }

  if (scope === 'org' || (hostTypeQ == null && hostSlugQ == null) || ownerPracticeSlug != null) {
    // Org-wide registry (self or portfolio practice via ownerPracticeSlug)
    if (scope === 'org' || ownerPracticeSlug != null) {
      const restricted = unrestrictedNonclinicalProblem(principal.nonclinicalScope)
      if (restricted != null) return restricted
    }
    const featureDenied = await hostFeatureProblem(dataSource, principal, 'org', {
      hostOrgId: scope === 'org' ? listOrgId : undefined,
    })
    if (featureDenied != null) return featureDenied
    if (ownerPracticeSlug != null) {
      const orgHost = DOCUMENT_HOST_TYPE_BY_KEY.get('org')
      if (orgHost != null) {
        qb.andWhere('d.hostType = :ht', { ht: orgHost.code })
        qb.andWhere('d.hostId = :hid', { hid: listOrgId })
      }
    } else {
      const allowed = await allowedDocumentHostTypeCodes(dataSource, principal)
      if (allowed.length === 0) {
        return readOk([])
      }
      qb.andWhere('d.hostType IN (:...allowedHostTypes)', { allowedHostTypes: allowed })
    }
  } else {
    const hostDef = DOCUMENT_HOST_TYPE_BY_KEY.get(hostTypeQ ?? '')
    if (hostDef == null || hostSlugQ == null || hostSlugQ.length === 0) {
      return problemResult(
        400,
        PROBLEM_TYPES.badRequest,
        'hostType and hostSlug are required (or scope=org)',
      )
    }
    const hostType = hostDef.key as DocumentHostTypeKey
    const featureDenied = await hostFeatureProblem(dataSource, principal, hostType, {
      hostOrgId:
        hostType === 'org' && hostSlugQ === principal.orgSlug ? principal.orgId : undefined,
    })
    if (featureDenied != null) return featureDenied
    const host = await resolveHost(dataSource, hostType, hostSlugQ, principal)
    if (host == null) {
      return problemResult(404, PROBLEM_TYPES.notFound, 'Host not found')
    }
    const hostOrgDenied = await hostFeatureProblem(dataSource, principal, hostType, {
      hostOrgId: host.orgId,
    })
    if (hostOrgDenied != null) return hostOrgDenied
    if (
      !(await hostVisibleInNonclinicalScope(
        dataSource,
        principal.nonclinicalScope,
        hostType,
        host.hostId,
        host.orgId,
      ))
    ) {
      return outOfUnitScopeNotFoundProblem('Host not found')
    }
    if (hostType === 'staff') {
      const staffScopeOrgIds = await listStaffDocumentScopeOrgIds(dataSource, principal)
      if (staffScopeOrgIds.length === 0) {
        return readOk([])
      }
      qb.where('d.orgId IN (:...staffScopeOrgIds)', { staffScopeOrgIds })
      if (!query.includeDeactivated) {
        qb.andWhere('d.deactivatedAt IS NULL')
      }
    }
    qb.andWhere('d.hostType = :ht', { ht: hostDef.code })
    qb.andWhere('d.hostId = :hid', { hid: host.hostId })
  }

  const rows = await qb.getMany()
  const assignedCache = new Map<FeatureKey, AssignedPracticeScope>()
  const getAssigned = async (key: FeatureKey): Promise<AssignedPracticeScope> => {
    const hit = assignedCache.get(key)
    if (hit != null) return hit
    const resolved = await resolveAssignedPractices(dataSource, principal, key)
    assignedCache.set(key, resolved)
    return resolved
  }

  const permittedRows: Document[] = []
  for (const d of rows) {
    const ht = hostTypeKey(d.hostType)
    const assigned = await getAssigned(hostFeatureKey(ht))
    if (!docOrgAllowedForAssignedScope(principal, d.orgId, assigned)) {
      continue
    }
    permittedRows.push(d)
  }

  const hostMap = await loadHostsForDocuments(dataSource, permittedRows)
  const uploaderIds = permittedRows
    .map((r) => r.uploadedByUserId)
    .filter((id): id is number => id != null)
  const uploaderMap = await loadUploaderSlugs(dataSource, uploaderIds)

  const out: DocumentResponse[] = []
  for (const d of permittedRows) {
    const ht = hostTypeKey(d.hostType)
    if (
      !(await hostVisibleInNonclinicalScope(
        dataSource,
        principal.nonclinicalScope,
        ht,
        d.hostId,
        d.orgId,
      ))
    ) {
      continue
    }
    const host = hostMap.get(`${ht}:${d.hostId}`)
    if (host == null) continue
    out.push(
      documentToResponse(
        d,
        host,
        d.uploadedByUserId != null ? (uploaderMap.get(d.uploadedByUserId) ?? null) : null,
      ),
    )
  }
  return readOk(out)
}

export async function getDocument(
  dataSource: DataSource,
  principal: Principal,
  query: GetDocumentQuery,
): Promise<IwmsReadResult<DocumentResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Document', 'format-or-missing')
  if (slug.kind === 'problem') return slug

  const d = await findDocumentInOpsScope(dataSource, slug.slug, principal)
  if (d == null || d.deactivatedAt != null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Document not found')
  }
  const ht = hostTypeKey(d.hostType)
  const featureDenied = await hostFeatureProblem(dataSource, principal, ht, { hostOrgId: d.orgId })
  if (featureDenied != null) return featureDenied
  if (
    !(await hostVisibleInNonclinicalScope(
      dataSource,
      principal.nonclinicalScope,
      ht,
      d.hostId,
      d.orgId,
    ))
  ) {
    return outOfUnitScopeNotFoundProblem('Document not found')
  }
  if (ht === 'staff') {
    const staffDenied = await assertStaffDocumentReadable(dataSource, principal, d.hostId)
    if (staffDenied != null) return staffDenied
  }
  const host = await resolveHostById(dataSource, ht, d.hostId, d.orgId)
  if (host == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Document host not found')
  }
  const uploaderMap = await loadUploaderSlugs(
    dataSource,
    d.uploadedByUserId != null ? [d.uploadedByUserId] : [],
  )
  return readOk(
    documentToResponse(
      d,
      host,
      d.uploadedByUserId != null ? (uploaderMap.get(d.uploadedByUserId) ?? null) : null,
    ),
  )
}
