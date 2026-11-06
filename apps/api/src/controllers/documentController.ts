import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { CreateDocumentResponse, DocumentHostTypeKey, DocumentTypeKey } from '@quiver/types'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  confirmDocumentRequestSchema,
  createDocumentRequestSchema,
  generateSlug,
  isViewableDocumentContentType,
  patchDocumentRequestSchema,
} from '@quiver/types'
import { contentDisposition } from '../http/contentDisposition.js'
import { Document } from '../entities/Document'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../middleware/problemJson'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../services/operational/opsScopeWriteTarget'
import {
  buildStorageKey,
  type DocumentStorageService,
} from '../services/documents/DocumentStorageService'
import {
  documentToResponse,
  findDocumentInOpsScope,
  getDocument,
  hostFeatureProblem,
  hostTypeKey,
  isHostFeatureProblem,
  listDocuments,
  resolveHost,
  resolveHostById,
  statusKey,
} from '../services/iwmsReads/documents'
import type { IwmsReadResult } from '../services/iwmsReads/readResult'
import {
  documentCreateBodyLegacyKeys,
  documentPatchBodyLegacyKeys,
  parseBody,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

async function logHostFeatureDenial(req: Request, p: Principal, reason: string): Promise<void> {
  const audit = req.audit
  if (audit) {
    await audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason },
      },
      p,
    )
  }
}

async function assertHostFeature(
  dataSource: DataSource,
  p: Principal,
  hostType: DocumentHostTypeKey,
  req: Request,
  res: Response,
): Promise<boolean> {
  const denied = await hostFeatureProblem(dataSource, p, hostType)
  if (denied == null) {
    return true
  }
  await logHostFeatureDenial(req, p, denied.featureGateReason)
  sendProblemResult(res, denied)
  return false
}

/** `sendIwmsRead` plus the host feature-gate `AUTHZ_FORBIDDEN` row. */
async function sendDocumentRead<T>(
  req: Request,
  res: Response,
  p: Principal,
  result: IwmsReadResult<T>,
): Promise<void> {
  if (isHostFeatureProblem(result)) {
    await logHostFeatureDenial(req, p, result.featureGateReason)
  }
  await sendIwmsRead(req, res, p, result)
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
      const ownerPracticeSlugRaw =
        req.query.ownerPracticeSlug != null ? String(req.query.ownerPracticeSlug).trim() : ''
      const result = await listDocuments(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
        scope: req.query.scope != null ? String(req.query.scope) : null,
        hostType: req.query.hostType != null ? String(req.query.hostType) : null,
        hostSlug: req.query.hostSlug != null ? String(req.query.hostSlug) : null,
        ownerPracticeSlug: ownerPracticeSlugRaw.length > 0 ? ownerPracticeSlugRaw : null,
      })
      await sendDocumentRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const result = await getDocument(dataSource, p, { slug: req.params['slug'] })
      await sendDocumentRead(req, res, p, result)
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) return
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
        !(await hostVisibleInNonclinicalScope(
          dataSource,
          p.nonclinicalScope,
          hostType,
          host.hostId,
        ))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Host not found')
        return
      }
      if (
        host.orgId !== p.effectiveOrgId &&
        !(await assertCrossOrgWriteAccess(dataSource, p, host.orgId, res))
      ) {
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

      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) return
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
      if (
        d.orgId !== p.effectiveOrgId &&
        !(await assertCrossOrgWriteAccess(dataSource, p, d.orgId, res))
      ) {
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
      res.setHeader('Content-Disposition', contentDisposition(disposition, d.fileName))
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

      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) return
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
      if (
        d.orgId !== p.effectiveOrgId &&
        !(await assertCrossOrgWriteAccess(dataSource, p, d.orgId, res))
      ) {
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
      if (!(await assertEffectiveOrgWriteAccess(dataSource, p, res))) return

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
      if (
        d.orgId !== p.effectiveOrgId &&
        !(await assertCrossOrgWriteAccess(dataSource, p, d.orgId, res))
      ) {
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
