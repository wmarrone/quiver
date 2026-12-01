import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { DOCUMENT_STATUS_BY_KEY, confirmDocumentRequestSchema } from '@quiver/types'
import { Document } from '../../entities/Document'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../../middleware/problemJson'
import {
  assertNonclinicalAccess,
  sendOutOfUnitScopeNotFound,
} from '../authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../authz/nonclinicalHostScope'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../operational/opsScopeWriteTarget'
import { parseBody } from '../../util/zodBody'
import { requireSlugParam } from '../../util/resourceSlug'
import type { Principal } from '../../types/principal'
import {
  documentToResponse,
  findDocumentInOpsScope,
  hostTypeKey,
  resolveHostById,
  statusKey,
} from '../iwmsReads/documents'
import { assertHostFeature, sendDocumentNotFound } from './documentAccess'
import { assertStaffDocumentWritable } from '../staff/staffDocumentHost'
import { leadingBytesMatch } from './documentLeadingBytes'
import type { DocumentStorageService } from './DocumentStorageService'

function sessionCaller(principal: Principal): boolean {
  const authn = principal.authn
  return authn == null || authn.method === 'session'
}

export function uploaderMayConfirm(row: Document, principal: Principal): boolean {
  if (row.uploadedByUserId !== principal.userId) return false
  if (row.uploadedViaGrantId != null) {
    const authn = principal.authn
    return authn?.method === 'assistant_bearer' && authn.grantId === row.uploadedViaGrantId
  }
  return sessionCaller(principal)
}

async function rejectUploader(
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
): Promise<void> {
  await req.audit?.log(
    {
      action: 'DOCUMENT_CONFIRM_REJECTED',
      resourceType: 'document',
      resourceId: row.id,
      details: { slug: row.slug, reason: 'not_uploader' },
    },
    principal,
  )
  sendDocumentNotFound(res)
}

function normalizeType(value: string): string {
  return value.trim().toLowerCase().split(';')[0]!.trim()
}

function confirmHeadProblem(
  row: Document,
  head: { exists: boolean; contentLength: number | null; contentType: string | null },
): 'missing' | 'size' | 'type' | null {
  if (!head.exists) return 'missing'
  if (row.byteSize == null || head.contentLength == null) return 'size'
  if (Number(row.byteSize) !== head.contentLength) return 'size'
  if (row.contentType.length === 0 || head.contentType == null) return 'type'
  if (normalizeType(head.contentType) !== normalizeType(row.contentType)) return 'type'
  return null
}

async function rejectHead(
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
  reason: 'missing' | 'size' | 'type' | 'leading_bytes',
  title: string,
  detail?: string,
): Promise<void> {
  await req.audit?.log(
    {
      action: 'DOCUMENT_CONFIRM_REJECTED',
      resourceType: 'document',
      resourceId: row.id,
      details: { slug: row.slug, reason },
    },
    principal,
  )
  sendProblem(res, 409, PROBLEM_TYPES.conflict, title, detail)
}

function affectedRows(raw: unknown): number {
  if (raw != null && typeof raw === 'object' && 'affectedRows' in raw) {
    return Number((raw as { affectedRows: number }).affectedRows)
  }
  return 0
}

async function flipPending(
  dataSource: DataSource,
  row: Document,
  byteSize: string,
  versionId: string | null,
  etag: string | null,
): Promise<number> {
  const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
  const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
  const raw = await dataSource.query(
    `UPDATE \`document\`
     SET status = ?, byte_size = ?, storage_version_id = ?, etag = ?, confirmed_at = ?, updated_at = CURRENT_TIMESTAMP(3)
     WHERE id = ? AND status = ? AND deactivated_at IS NULL`,
    [stored, byteSize, versionId, etag, new Date(), row.id, pending],
  )
  return affectedRows(raw)
}

async function loadPendingTarget(
  dataSource: DataSource,
  req: Request,
  res: Response,
  principal: Principal,
): Promise<Document | null> {
  if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) {
    return null
  }
  const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
  if (slug == null) return null
  if (!(await assertEffectiveOrgWriteAccess(dataSource, principal, res))) return null
  const parsed = parseBody(req.body ?? {}, confirmDocumentRequestSchema, {})
  if (!parsed.ok) {
    sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
    return null
  }
  const row = await findDocumentInOpsScope(dataSource, slug, principal)
  if (row == null || row.deactivatedAt != null) {
    sendDocumentNotFound(res)
    return null
  }
  const hostType = hostTypeKey(row.hostType)
  if (
    !(await assertHostFeature(dataSource, principal, hostType, req, res, { hostOrgId: row.orgId }))
  ) {
    return null
  }
  const visible = await hostVisibleInNonclinicalScope(
    dataSource,
    principal.nonclinicalScope,
    hostType,
    row.hostId,
    row.orgId,
  )
  if (!visible) {
    sendOutOfUnitScopeNotFound(res, 'Document not found')
    return null
  }
  if (hostType === 'staff') {
    const writable = await assertStaffDocumentWritable(dataSource, principal, row.hostId)
    if (writable.kind === 'problem') {
      sendProblemResult(res, writable)
      return null
    }
  }
  if (
    row.orgId !== principal.effectiveOrgId &&
    !(await assertCrossOrgWriteAccess(dataSource, principal, row.orgId, res))
  ) {
    return null
  }
  return row
}

async function sendStored(dataSource: DataSource, res: Response, row: Document): Promise<void> {
  const hostType = hostTypeKey(row.hostType)
  const host = await resolveHostById(dataSource, hostType, row.hostId, row.orgId)
  if (host == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document host not found')
    return
  }
  res.json(documentToResponse(row, host, null))
}

async function confirmBytes(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
): Promise<void> {
  const head = await storage.headObject(row.storageKey)
  const problem = confirmHeadProblem(row, head)
  if (problem === 'missing') {
    await rejectHead(
      req,
      res,
      principal,
      row,
      'missing',
      'Object not found in storage',
      'Upload the file to the presigned URL before confirming.',
    )
    return
  }
  if (problem === 'size') {
    await rejectHead(req, res, principal, row, 'size', 'Object size mismatch')
    return
  }
  if (problem === 'type') {
    await rejectHead(req, res, principal, row, 'type', 'Object content-type mismatch')
    return
  }
  const prefix = await storage.getObjectPrefix(row.storageKey, head.versionId, 8)
  if (prefix == null || !leadingBytesMatch(row.contentType, prefix)) {
    await rejectHead(
      req,
      res,
      principal,
      row,
      'leading_bytes',
      'Object content does not match the declared type',
    )
    return
  }
  await storeConfirmed(dataSource, req, res, principal, row, head)
}

async function storeConfirmed(
  dataSource: DataSource,
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
  head: { contentLength: number | null; versionId: string | null; etag: string | null },
): Promise<void> {
  const byteSize = head.contentLength != null ? String(head.contentLength) : (row.byteSize ?? '0')
  const flipped = await flipPending(dataSource, row, byteSize, head.versionId, head.etag)
  if (flipped === 0) {
    const current = await dataSource.getRepository(Document).findOne({ where: { id: row.id } })
    if (current?.deactivatedAt != null) {
      sendDocumentNotFound(res)
      return
    }
    if (current != null && statusKey(current.status) === 'stored') {
      await sendStored(dataSource, res, current)
      return
    }
    sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Document conflict')
    return
  }
  row.status = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
  row.byteSize = byteSize
  row.storageVersionId = head.versionId
  row.etag = head.etag
  row.confirmedAt = new Date()
  await req.audit?.log(
    {
      action: 'DOCUMENT_CONFIRMED',
      resourceType: 'document',
      resourceId: row.id,
      details: { slug: row.slug, byteSize, versionId: head.versionId },
    },
    principal,
  )
  await sendStored(dataSource, res, row)
}

export async function confirmDocument(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
): Promise<void> {
  const principal = req.principal
  if (principal == null) return
  const row = await loadPendingTarget(dataSource, req, res, principal)
  if (row == null) return
  if (!uploaderMayConfirm(row, principal)) {
    await rejectUploader(req, res, principal, row)
    return
  }
  if (statusKey(row.status) === 'stored') {
    await sendStored(dataSource, res, row)
    return
  }
  await confirmBytes(dataSource, storage, req, res, principal, row)
}
