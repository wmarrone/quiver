import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource } from 'typeorm'
import type {
  CreateDocumentResponse,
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
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_CODE,
  DOCUMENT_TYPE_BY_KEY,
  confirmDocumentRequestSchema,
  createDocumentRequestSchema,
  generateSlug,
  isViewableDocumentContentType,
  patchDocumentRequestSchema,
} from '@quiver/types'
import { Document } from '../entities/Document'
import { Equipment } from '../entities/Equipment'
import { Location } from '../entities/Location'
import { OpsLicense } from '../entities/OpsLicense'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { VendorContract } from '../entities/VendorContract'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'
import { resolveOpsScope, resolveOpsScopeOrgIds } from '../services/operational/resolveOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  buildStorageKey,
  type DocumentStorageService,
} from '../services/documents/DocumentStorageService'
import {
  documentCreateBodyLegacyKeys,
  documentPatchBodyLegacyKeys,
  parseBody,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'

export type ResolvedHost = {
  hostType: DocumentHostTypeKey
  hostId: number
  hostSlug: string
  hostLabel: string
  orgId: number
}

function hostFeatureKey(hostType: DocumentHostTypeKey): FeatureKey {
  return hostType === 'equipment' ? 'operational.equipment.manage' : 'operational.facilities.manage'
}

const FACILITIES_DOCUMENT_HOST_KEYS: readonly DocumentHostTypeKey[] = [
  'org',
  'location',
  'vendor_contract',
  'ops_license',
]

/** `null` means all host types (operators). Empty array means none. */
async function allowedDocumentHostTypeCodes(
  dataSource: DataSource,
  p: Principal,
): Promise<number[] | null> {
  if (isOperator(p)) return null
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

async function assertHostFeature(
  dataSource: DataSource,
  p: Principal,
  hostType: DocumentHostTypeKey,
  req: Request,
  res: Response,
): Promise<boolean> {
  if (isOperator(p)) {
    return true
  }
  const featureKey = hostFeatureKey(hostType)
  const resolver = new FeatureAccessResolver(dataSource, p)
  if (await resolver.isFeatureEnabled(featureKey)) {
    return true
  }
  const audit = req.audit
  if (audit) {
    await audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason: `feature_gate:host:${hostType}:${featureKey}` },
      },
      p,
    )
  }
  sendProblem(
    res,
    403,
    PROBLEM_TYPES.forbidden,
    'Access denied',
    'You do not have access to documents for this record type.',
  )
  return false
}

async function resolveHost(
  dataSource: DataSource,
  hostType: DocumentHostTypeKey,
  hostSlug: string,
  effectiveOrgId: number,
): Promise<ResolvedHost | null> {
  const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, effectiveOrgId)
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

async function findDocumentInOpsScope(
  dataSource: DataSource,
  slug: string,
  effectiveOrgId: number,
): Promise<Document | null> {
  const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, effectiveOrgId)
  return dataSource.getRepository(Document).findOne({
    where: { slug, orgId: In(scopeOrgIds) },
  })
}

async function resolveOwnerPracticeOrgIdForDocuments(
  dataSource: DataSource,
  principal: Principal,
  ownerPracticeSlug: string,
  res: Response,
): Promise<number | null> {
  const scope = await resolveOpsScope(dataSource, principal.effectiveOrgId)
  if (scope == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
    return null
  }
  if (scope.self.slug === ownerPracticeSlug) {
    return scope.self.id
  }
  const practice = scope.practices.find((p) => p.slug === ownerPracticeSlug)
  if (practice == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, `Practice not found: ${ownerPracticeSlug}`)
    return null
  }
  return practice.id
}

async function resolveHostById(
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
    default:
      return null
  }
}

function documentTypeKey(code: number): DocumentTypeKey {
  const def = DOCUMENT_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document type code ${code}`)
  return def.key as DocumentTypeKey
}

function hostTypeKey(code: number): DocumentHostTypeKey {
  const def = DOCUMENT_HOST_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document host type code ${code}`)
  return def.key as DocumentHostTypeKey
}

function statusKey(code: number): DocumentStatusKey {
  const def = DOCUMENT_STATUS_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown document status code ${code}`)
  return def.key as DocumentStatusKey
}

function documentToResponse(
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

async function loadUploaderSlugs(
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

async function loadHostsForDocuments(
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

function contentDispositionHeader(disposition: 'attachment' | 'inline', fileName: string): string {
  const safeName = fileName.replace(/["\r\n]/g, '')
  return `${disposition}; filename="${safeName}"`
}

function parseDispositionQuery(
  req: Request,
  res: Response,
  contentType: string,
): 'attachment' | 'inline' | null {
  const dispositionRaw =
    req.query.disposition != null ? String(req.query.disposition) : 'attachment'
  if (dispositionRaw !== 'attachment' && dispositionRaw !== 'inline') {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid disposition',
      'Use attachment or inline.',
    )
    return null
  }
  if (dispositionRaw === 'inline' && !isViewableDocumentContentType(contentType)) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Document cannot be viewed in the browser',
      'This file type is download-only.',
    )
    return null
  }
  return dispositionRaw
}

async function loadStoredDocumentForGet(
  dataSource: DataSource,
  req: Request,
  res: Response,
  slug: string,
): Promise<Document | null> {
  const p = req.principal
  if (p == null) return null
  const d = await findDocumentInOpsScope(dataSource, slug, p.effectiveOrgId)
  if (d == null || d.deactivatedAt != null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
    return null
  }
  const ht = hostTypeKey(d.hostType)
  if (!(await assertHostFeature(dataSource, p, ht, req, res))) return null
  if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
    sendOutOfUnitScopeNotFound(res, 'Document not found')
    return null
  }
  if (statusKey(d.status) !== 'stored') {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Document not ready',
      'Confirm the upload before downloading.',
    )
    return null
  }
  return d
}

export function createDocumentController(
  dataSource: DataSource,
  storage: DocumentStorageService,
): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  confirm: RequestHandler
  content: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const scope = req.query.scope != null ? String(req.query.scope) : null
      const hostTypeQ = req.query.hostType != null ? String(req.query.hostType) : null
      const hostSlugQ = req.query.hostSlug != null ? String(req.query.hostSlug) : null
      const ownerPracticeSlugRaw =
        req.query.ownerPracticeSlug != null ? String(req.query.ownerPracticeSlug).trim() : ''
      const ownerPracticeSlug = ownerPracticeSlugRaw.length > 0 ? ownerPracticeSlugRaw : null

      let listOrgId = p.effectiveOrgId
      if (ownerPracticeSlug != null) {
        const practiceOrgId = await resolveOwnerPracticeOrgIdForDocuments(
          dataSource,
          p,
          ownerPracticeSlug,
          res,
        )
        if (practiceOrgId == null) return
        listOrgId = practiceOrgId
      }

      const qb = dataSource
        .getRepository(Document)
        .createQueryBuilder('d')
        .where('d.orgId = :orgId', { orgId: listOrgId })
        .orderBy('d.updatedAt', 'DESC')
      if (!includeDeactivated) {
        qb.andWhere('d.deactivatedAt IS NULL')
      }

      if (
        scope === 'org' ||
        (hostTypeQ == null && hostSlugQ == null) ||
        ownerPracticeSlug != null
      ) {
        // Org-wide registry (self or portfolio practice via ownerPracticeSlug)
        if (scope === 'org' || ownerPracticeSlug != null) {
          if (
            !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
          ) {
            return
          }
        }
        if (!(await assertHostFeature(dataSource, p, 'org', req, res))) return
        if (ownerPracticeSlug != null) {
          const orgHost = DOCUMENT_HOST_TYPE_BY_KEY.get('org')
          if (orgHost != null) {
            qb.andWhere('d.hostType = :ht', { ht: orgHost.code })
            qb.andWhere('d.hostId = :hid', { hid: listOrgId })
          }
        } else {
          const allowed = await allowedDocumentHostTypeCodes(dataSource, p)
          if (allowed != null) {
            if (allowed.length === 0) {
              res.json([])
              return
            }
            qb.andWhere('d.hostType IN (:...allowedHostTypes)', { allowedHostTypes: allowed })
          }
        }
      } else {
        const hostDef = DOCUMENT_HOST_TYPE_BY_KEY.get(hostTypeQ ?? '')
        if (hostDef == null || hostSlugQ == null || hostSlugQ.length === 0) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'hostType and hostSlug are required (or scope=org)',
          )
          return
        }
        const hostType = hostDef.key as DocumentHostTypeKey
        if (!(await assertHostFeature(dataSource, p, hostType, req, res))) return
        const host = await resolveHost(dataSource, hostType, hostSlugQ, p.effectiveOrgId)
        if (host == null) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
          return
        }
        if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, hostType, host.hostId))) {
          sendOutOfUnitScopeNotFound(res, 'Host not found')
          return
        }
        qb.andWhere('d.hostType = :ht', { ht: hostDef.code })
        qb.andWhere('d.hostId = :hid', { hid: host.hostId })
      }

      const rows = await qb.getMany()
      const hostMap = await loadHostsForDocuments(dataSource, rows)
      const uploaderIds = rows
        .map((r) => r.uploadedByUserId)
        .filter((id): id is number => id != null)
      const uploaderMap = await loadUploaderSlugs(dataSource, uploaderIds)

      const out: DocumentResponse[] = []
      for (const d of rows) {
        const ht = hostTypeKey(d.hostType)
        if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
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
      res.json(out)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
      if (slug == null) return

      const d = await findDocumentInOpsScope(dataSource, slug, p.effectiveOrgId)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }
      const host = await resolveHostById(dataSource, ht, d.hostId, d.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document host not found')
        return
      }
      const uploaderMap = await loadUploaderSlugs(
        dataSource,
        d.uploadedByUserId != null ? [d.uploadedByUserId] : [],
      )
      res.json(
        documentToResponse(
          d,
          host,
          d.uploadedByUserId != null ? (uploaderMap.get(d.uploadedByUserId) ?? null) : null,
        ),
      )
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = parseBody(req.body, createDocumentRequestSchema, {
        baseLegacyKeys: documentCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const hostType = v.hostType as DocumentHostTypeKey
      if (!(await assertHostFeature(dataSource, p, hostType, req, res))) return

      const host = await resolveHost(dataSource, hostType, v.hostSlug, p.effectiveOrgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      if (hostType === 'org') {
        if (
          !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
        ) {
          return
        }
      } else if (
        !(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, hostType, host.hostId))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Host not found')
        return
      }

      const org = await dataSource.getRepository(Org).findOne({ where: { id: host.orgId } })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const documentTypeDef = DOCUMENT_TYPE_BY_KEY.get(v.documentType)
      const statusPending = DOCUMENT_STATUS_BY_KEY.get('pending')
      if (documentTypeDef == null || statusPending == null) {
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Vocabulary misconfigured')
        return
      }

      const documentSlug = generateSlug()
      const storageKey = buildStorageKey({
        orgSlug: org.slug,
        documentType: v.documentType as DocumentTypeKey,
        hostType,
        hostSlug: host.hostSlug,
        documentSlug,
        fileName: v.fileName,
      })

      const row = dataSource.getRepository(Document).create({
        slug: documentSlug,
        orgId: host.orgId,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get(hostType)!.code,
        hostId: host.hostId,
        documentType: documentTypeDef.code,
        title: v.title,
        fileName: v.fileName,
        contentType: v.contentType,
        byteSize: String(v.byteSize),
        storageKey,
        status: statusPending.code,
        uploadedByUserId: p.userId,
        notes: v.notes ?? null,
      })

      let saved: Document
      try {
        saved = await dataSource.getRepository(Document).save(row)
      } catch (err) {
        if (isMysqlDuplicateKeyError(err)) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Document conflict')
          return
        }
        throw err
      }

      const uploadUrl = await storage.presignPut(storageKey, v.contentType)
      const body: CreateDocumentResponse = {
        document: documentToResponse(saved, host, null),
        uploadUrl,
      }

      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'DOCUMENT_CREATED',
            resourceType: 'document',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              hostType,
              hostSlug: host.hostSlug,
              documentType: v.documentType,
            },
          },
          p,
        )
      }
      res.status(201).json(body)
    },

    confirm: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
      if (slug == null) return

      const parsed = parseBody(req.body ?? {}, confirmDocumentRequestSchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const d = await findDocumentInOpsScope(dataSource, slug, p.effectiveOrgId)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }

      if (statusKey(d.status) === 'stored') {
        const host = await resolveHostById(dataSource, ht, d.hostId, d.orgId)
        if (host == null) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document host not found')
          return
        }
        res.json(documentToResponse(d, host, null))
        return
      }

      const head = await storage.headObject(d.storageKey)
      if (!head.exists) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Object not found in storage',
          'Upload the file to the presigned URL before confirming.',
        )
        return
      }
      const expected = d.byteSize != null ? Number(d.byteSize) : null
      if (expected != null && head.contentLength != null && head.contentLength !== expected) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Object size mismatch',
          `Expected ${expected} bytes, found ${head.contentLength}.`,
        )
        return
      }
      const normalizeCt = (ct: string) => ct.trim().toLowerCase().split(';')[0]!.trim()
      if (
        d.contentType != null &&
        d.contentType.length > 0 &&
        head.contentType != null &&
        normalizeCt(head.contentType) !== normalizeCt(d.contentType)
      ) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Object content-type mismatch',
          `Expected ${d.contentType}, found ${head.contentType}.`,
        )
        return
      }

      const statusStored = DOCUMENT_STATUS_BY_KEY.get('stored')
      if (statusStored == null) {
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Vocabulary misconfigured')
        return
      }
      d.status = statusStored.code
      if (head.contentLength != null) {
        d.byteSize = String(head.contentLength)
      }
      const saved = await dataSource.getRepository(Document).save(d)
      const host = await resolveHostById(dataSource, ht, saved.hostId, saved.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document host not found')
        return
      }

      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'DOCUMENT_CONFIRMED',
            resourceType: 'document',
            resourceId: saved.id,
            details: { slug: saved.slug, byteSize: saved.byteSize },
          },
          p,
        )
      }
      res.json(documentToResponse(saved, host, null))
    },

    content: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
      if (slug == null) return

      const d = await loadStoredDocumentForGet(dataSource, req, res, slug)
      if (d == null) return

      const disposition = parseDispositionQuery(req, res, d.contentType)
      if (disposition == null) return

      const obj = await storage.getObjectBytes(d.storageKey)
      if (obj == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document object not found')
        return
      }

      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'DOCUMENT_CONTENT_READ',
            resourceType: 'document',
            resourceId: d.id,
            details: {
              slug: d.slug,
              disposition,
              hostType: hostTypeKey(d.hostType),
            },
          },
          p,
        )
      }

      const contentType =
        d.contentType.length > 0 ? d.contentType : (obj.contentType ?? 'application/octet-stream')
      res.status(200)
      res.setHeader('Content-Type', contentType)
      res.setHeader('Content-Disposition', contentDispositionHeader(disposition, d.fileName))
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Length', String(obj.bytes.byteLength))
      res.send(Buffer.from(obj.bytes))
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
      if (slug == null) return

      const parsed = parseBody(req.body, patchDocumentRequestSchema, {
        baseLegacyKeys: documentPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value

      const d = await findDocumentInOpsScope(dataSource, slug, p.effectiveOrgId)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }

      if (v.title !== undefined) d.title = v.title
      if (v.notes !== undefined) d.notes = v.notes
      if (v.documentType !== undefined) {
        const def = DOCUMENT_TYPE_BY_KEY.get(v.documentType)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid documentType')
          return
        }
        d.documentType = def.code
      }

      const saved = await dataSource.getRepository(Document).save(d)
      const host = await resolveHostById(dataSource, ht, saved.hostId, saved.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document host not found')
        return
      }

      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'DOCUMENT_UPDATED',
            resourceType: 'document',
            resourceId: saved.id,
            details: { slug: saved.slug, changed: Object.keys(v) },
          },
          p,
        )
      }
      res.json(documentToResponse(saved, host, null))
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
      if (slug == null) return

      const d = await findDocumentInOpsScope(dataSource, slug, p.effectiveOrgId)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, d.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }

      d.deactivatedAt = new Date()
      await dataSource.getRepository(Document).save(d)

      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'DOCUMENT_DELETED',
            resourceType: 'document',
            resourceId: d.id,
            details: { slug: d.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
