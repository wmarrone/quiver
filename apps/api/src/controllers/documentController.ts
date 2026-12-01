import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { DOCUMENT_TYPE_BY_KEY, patchDocumentRequestSchema } from '@quiver/types'
import { Document } from '../entities/Document'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../middleware/problemJson'
import {
  assertNonclinicalAccess,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../services/operational/opsScopeWriteTarget'
import type { DocumentStorageService } from '../services/documents/DocumentStorageService'
import { assertHostFeature, logHostFeatureDenial } from '../services/documents/documentAccess'
import { assertStaffDocumentWritable } from '../services/staff/staffDocumentHost'
import { createDocument } from '../services/documents/documentUpload'
import { confirmDocument } from '../services/documents/documentConfirm'
import { issueDownloadUrl, streamDocumentContent } from '../services/documents/documentContent'
import {
  documentToResponse,
  findDocumentInOpsScope,
  getDocument,
  hostTypeKey,
  isHostFeatureProblem,
  listDocuments,
  resolveHostById,
} from '../services/iwmsReads/documents'
import type { IwmsReadResult } from '../services/iwmsReads/readResult'
import { documentPatchBodyLegacyKeys, parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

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

export function createDocumentController(
  dataSource: DataSource,
  storage: DocumentStorageService,
): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  confirm: RequestHandler
  content: RequestHandler
  downloadUrl: RequestHandler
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
      await createDocument(dataSource, storage, req, res)
    },

    confirm: async (req: Request, res: Response) => {
      await confirmDocument(dataSource, storage, req, res)
    },

    content: async (req: Request, res: Response) => {
      await streamDocumentContent(dataSource, storage, req, res)
    },

    downloadUrl: async (req: Request, res: Response) => {
      await issueDownloadUrl(dataSource, storage, req, res)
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

      const d = await findDocumentInOpsScope(dataSource, slug, p)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res, { hostOrgId: d.orgId }))) return
      if (
        !(await hostVisibleInNonclinicalScope(
          dataSource,
          p.nonclinicalScope,
          ht,
          d.hostId,
          d.orgId,
        ))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }
      if (ht === 'staff') {
        const writable = await assertStaffDocumentWritable(dataSource, p, d.hostId)
        if (writable.kind === 'problem') {
          sendProblemResult(res, writable)
          return
        }
        if (v.documentType !== undefined && v.documentType !== 'license') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Only license documents may be attached to staff records.',
          )
          return
        }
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

      const d = await findDocumentInOpsScope(dataSource, slug, p)
      if (d == null || d.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
        return
      }
      const ht = hostTypeKey(d.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res, { hostOrgId: d.orgId }))) return
      if (
        !(await hostVisibleInNonclinicalScope(
          dataSource,
          p.nonclinicalScope,
          ht,
          d.hostId,
          d.orgId,
        ))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Document not found')
        return
      }
      if (ht === 'staff') {
        const writable = await assertStaffDocumentWritable(dataSource, p, d.hostId)
        if (writable.kind === 'problem') {
          sendProblemResult(res, writable)
          return
        }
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
