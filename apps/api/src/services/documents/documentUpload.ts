import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { CreateDocumentResponse, DocumentHostTypeKey, DocumentTypeKey } from '@quiver/types'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  createDocumentRequestSchema,
  generateSlug,
} from '@quiver/types'
import { Document } from '../../entities/Document'
import { Org } from '../../entities/Org'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../../middleware/problemJson'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../authz/nonclinicalHostScope'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../operational/opsScopeWriteTarget'
import { documentCreateBodyLegacyKeys, parseBody } from '../../util/zodBody'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import type { Principal } from '../../types/principal'
import { documentToResponse, resolveHost, type ResolvedHost } from '../iwmsReads/documents'
import { assertStaffDocumentWritable } from '../staff/staffDocumentHost'
import { assertHostFeature } from './documentAccess'
import { fileNameMatchesContentType } from './documentFilePolicy'
import { pendingCapAllows } from './documentPendingCap'
import { buildStorageKey, type DocumentStorageService } from './DocumentStorageService'

function grantIdOf(principal: Principal): number | null {
  const authn = principal.authn
  return authn?.method === 'assistant_bearer' ? authn.grantId : null
}

async function loadCreateHost(
  dataSource: DataSource,
  req: Request,
  res: Response,
  principal: Principal,
  hostType: DocumentHostTypeKey,
  hostSlug: string,
): Promise<ResolvedHost | null> {
  if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) {
    return null
  }
  if (!(await assertEffectiveOrgWriteAccess(dataSource, principal, res))) return null
  if (
    !(await assertHostFeature(dataSource, principal, hostType, req, res, {
      hostOrgId: hostType === 'org' && hostSlug === principal.orgSlug ? principal.orgId : undefined,
    }))
  ) {
    return null
  }
  const host = await resolveHost(dataSource, hostType, hostSlug, principal)
  if (host == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
    return null
  }
  if (
    !(await assertHostFeature(dataSource, principal, hostType, req, res, { hostOrgId: host.orgId }))
  ) {
    return null
  }
  if (!(await hostIsWritable(dataSource, req, res, principal, hostType, host))) return null
  return host
}

async function hostIsWritable(
  dataSource: DataSource,
  req: Request,
  res: Response,
  principal: Principal,
  hostType: DocumentHostTypeKey,
  host: ResolvedHost,
): Promise<boolean> {
  if (hostType === 'org') {
    return assertUnrestrictedNonclinical(principal.nonclinicalScope, res, { req, principal })
  }
  const visible = await hostVisibleInNonclinicalScope(
    dataSource,
    principal.nonclinicalScope,
    hostType,
    host.hostId,
    host.orgId,
  )
  if (!visible) {
    sendOutOfUnitScopeNotFound(res, 'Host not found')
    return false
  }
  if (hostType === 'staff') {
    const writable = await assertStaffDocumentWritable(dataSource, principal, host.hostId)
    if (writable.kind === 'problem') {
      sendProblemResult(res, writable)
      return false
    }
    host.orgId = writable.preferredDocumentOrgId
    return true
  }
  if (host.orgId === principal.effectiveOrgId) return true
  return assertCrossOrgWriteAccess(dataSource, principal, host.orgId, res)
}

type InsertResult = Document | 'capped' | 'conflict' | 'misconfigured'

async function insertPending(
  dataSource: DataSource,
  principal: Principal,
  orgSlug: string,
  host: ResolvedHost,
  body: {
    hostType: DocumentHostTypeKey
    documentType: string
    title: string
    fileName: string
    contentType: string
    byteSize: number
    notes?: string | null
  },
): Promise<InsertResult> {
  const documentType = DOCUMENT_TYPE_BY_KEY.get(body.documentType)
  const pending = DOCUMENT_STATUS_BY_KEY.get('pending')
  if (documentType == null || pending == null) return 'misconfigured'
  const documentSlug = generateSlug()
  const storageKey = buildStorageKey({
    orgSlug,
    documentType: body.documentType as DocumentTypeKey,
    hostType: body.hostType,
    hostSlug: host.hostSlug,
    documentSlug,
    fileName: body.fileName,
  })
  try {
    return await dataSource.transaction(async (manager) => {
      if (!(await pendingCapAllows(manager, principal.userId, host.orgId))) return 'capped'
      const row = manager.getRepository(Document).create({
        slug: documentSlug,
        orgId: host.orgId,
        hostType: DOCUMENT_HOST_TYPE_BY_KEY.get(body.hostType)!.code,
        hostId: host.hostId,
        documentType: documentType.code,
        title: body.title,
        fileName: body.fileName,
        contentType: body.contentType,
        byteSize: String(body.byteSize),
        storageKey,
        status: pending.code,
        uploadedByUserId: principal.userId,
        uploadedViaGrantId: grantIdOf(principal),
        notes: body.notes ?? null,
      })
      return manager.getRepository(Document).save(row)
    })
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) return 'conflict'
    throw err
  }
}

function sendInsertProblem(res: Response, result: Exclude<InsertResult, Document>): void {
  if (result === 'capped') {
    sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many pending uploads')
    return
  }
  if (result === 'conflict') {
    sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Document conflict')
    return
  }
  sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Vocabulary misconfigured')
}

async function presignCreated(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
  principal: Principal,
  saved: Document,
  host: ResolvedHost,
  documentType: string,
): Promise<void> {
  let upload
  try {
    upload = await storage.presignPost(saved.storageKey, saved.contentType, Number(saved.byteSize))
  } catch (err) {
    await dataSource.query(
      'UPDATE `document` SET deactivated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      [saved.id],
    )
    throw err
  }
  const body: CreateDocumentResponse = {
    document: documentToResponse(saved, host, null),
    upload: {
      url: upload.url,
      fields: upload.fields,
      expiresInSeconds: storage.getExpiresInSeconds(),
    },
  }
  await req.audit?.log(
    {
      action: 'DOCUMENT_CREATED',
      resourceType: 'document',
      resourceId: saved.id,
      details: {
        slug: saved.slug,
        hostType: host.hostType,
        hostSlug: host.hostSlug,
        documentType,
        uploadIssued: true,
        expiresInSeconds: storage.getExpiresInSeconds(),
      },
    },
    principal,
  )
  res.status(201).json(body)
}

export async function createDocument(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
): Promise<void> {
  const principal = req.principal
  if (principal == null) return
  const parsed = parseBody(req.body, createDocumentRequestSchema, {
    baseLegacyKeys: documentCreateBodyLegacyKeys,
  })
  if (!parsed.ok) {
    sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
    return
  }
  if (!fileNameMatchesContentType(parsed.value.fileName, parsed.value.contentType)) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'fileName extension does not match contentType',
    )
    return
  }
  const hostType = parsed.value.hostType as DocumentHostTypeKey
  if (hostType === 'staff' && parsed.value.documentType !== 'license') {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid request',
      'Only license documents may be attached to staff records.',
    )
    return
  }
  const host = await loadCreateHost(
    dataSource,
    req,
    res,
    principal,
    hostType,
    parsed.value.hostSlug,
  )
  if (host == null) return
  const org = await dataSource.getRepository(Org).findOne({ where: { id: host.orgId } })
  if (org == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
    return
  }
  const inserted = await insertPending(dataSource, principal, org.slug, host, {
    ...parsed.value,
    hostType,
  })
  if (!(inserted instanceof Object) || !('id' in inserted)) {
    sendInsertProblem(res, inserted)
    return
  }
  await presignCreated(
    dataSource,
    storage,
    req,
    res,
    principal,
    inserted,
    host,
    parsed.value.documentType,
  )
}
