import { Transform, Writable, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { DownloadUrlResponse } from '@quiver/types'
import { isDocumentContentType, isViewableDocumentContentType } from '@quiver/types'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../../middleware/problemJson'
import { assertNonclinicalAccess } from '../authz/resolveNonclinicalScope'
import { contentDisposition, sanitizedContentFilename } from '../../http/contentDisposition'
import { requireSlugParam } from '../../util/resourceSlug'
import type { Principal } from '../../types/principal'
import { hostTypeKey } from '../iwmsReads/documents'
import { loadDocumentForGet } from './documentAccess'
import { canonicalDownloadFileName } from './documentFilePolicy'
import type { Document } from '../../entities/Document'
import type { DocumentStorageService } from './DocumentStorageService'
import { getDocumentsDownloadTtlSeconds } from '../../config/env'

function parseDisposition(
  req: Request,
  res: Response,
  contentType: string,
): 'attachment' | 'inline' | null {
  const raw = req.query.disposition != null ? String(req.query.disposition) : 'attachment'
  if (raw !== 'attachment' && raw !== 'inline') {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid disposition',
      'Use attachment or inline.',
    )
    return null
  }
  if (raw === 'inline' && !isViewableDocumentContentType(contentType)) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Document cannot be viewed in the browser',
      'This file type is download-only.',
    )
    return null
  }
  return raw
}

async function refuseSize(
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
  versionId: string | null,
): Promise<void> {
  await req.audit?.log(
    {
      action: 'DOCUMENT_CONTENT_REJECTED',
      resourceType: 'document',
      resourceId: row.id,
      details: { slug: row.slug, reason: 'size', versionId },
    },
    principal,
  )
  sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Object size mismatch')
}

function responseType(row: Document): { contentType: string; forceAttachment: boolean } {
  if (isDocumentContentType(row.contentType)) {
    return { contentType: row.contentType, forceAttachment: false }
  }
  return { contentType: 'application/octet-stream', forceAttachment: true }
}

class DocumentStreamLengthError extends Error {
  constructor() {
    super('Document stream length')
    this.name = 'DocumentStreamLengthError'
  }
}

/** Pass-through that fails when the stream does not match the declared length. */
class DeclaredLength extends Transform {
  private seen = 0

  constructor(private readonly expected: number) {
    super()
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null, data?: Buffer) => void,
  ): void {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    this.seen += buf.length
    if (this.seen > this.expected) {
      callback(new DocumentStreamLengthError())
      return
    }
    callback(null, buf)
  }

  override _flush(callback: (error?: Error | null) => void): void {
    if (this.seen !== this.expected) {
      callback(new DocumentStreamLengthError())
      return
    }
    callback()
  }
}

function logStreamFailure(err: unknown): void {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(JSON.stringify({ event: 'document_content_stream', error: name }))
}

function setContentHeaders(
  res: Response,
  contentType: string,
  disposition: 'attachment' | 'inline',
  fileName: string,
  declared: number | null,
): void {
  res.status(200)
  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', contentDisposition(disposition, fileName))
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  if (declared != null) res.setHeader('Content-Length', String(declared))
}

/** Headers are set on the first byte, so an earlier failure can still send a problem. */
function openContentResponse(
  res: Response,
  contentType: string,
  disposition: 'attachment' | 'inline',
  fileName: string,
  declared: number | null,
): { stream: Writable; started: () => boolean } {
  let opened = false
  function open(): void {
    if (opened) return
    opened = true
    setContentHeaders(res, contentType, disposition, fileName, declared)
  }
  const stream = new Writable({
    write(chunk, encoding, callback) {
      open()
      res.write(chunk, encoding, callback)
    },
    final(callback) {
      open()
      res.end(callback)
    },
  })
  return { stream, started: () => opened }
}

/**
 * Audit, then the body. Headers go out with the first byte. A failed audit,
 * or a source that errors before that byte, sends 500 and no file bytes.
 */
async function pipeDocumentBody(
  req: Request,
  res: Response,
  principal: Principal,
  row: Document,
  body: Readable,
  disposition: 'attachment' | 'inline',
  pinnedVersion: string | null,
  declared: number | null,
  contentType: string,
  fileName: string,
): Promise<void> {
  try {
    await req.audit?.log(
      {
        action: 'DOCUMENT_CONTENT_READ',
        resourceType: 'document',
        resourceId: row.id,
        details: {
          slug: row.slug,
          disposition,
          hostType: hostTypeKey(row.hostType),
          delivery: 'stream',
          versionId: pinnedVersion,
          byteSize: declared,
        },
      },
      principal,
    )
  } catch (err) {
    body.destroy()
    logStreamFailure(err)
    if (!res.headersSent) sendInternalProblem(res, 'Document content failed')
    else res.destroy()
    return
  }
  const out = openContentResponse(res, contentType, disposition, fileName, declared)
  try {
    if (declared != null) {
      await pipeline(body, new DeclaredLength(declared), out.stream)
    } else {
      await pipeline(body, out.stream)
    }
  } catch (err) {
    logStreamFailure(err)
    if (!body.destroyed) body.destroy()
    if (!out.started()) {
      if (!res.headersSent && !res.destroyed) sendInternalProblem(res, 'Document content failed')
      return
    }
    if (!res.destroyed) res.destroy()
  }
}

export async function streamDocumentContent(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
): Promise<void> {
  const principal = req.principal
  if (principal == null) return
  if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) return
  const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
  if (slug == null) return
  const row = await loadDocumentForGet(dataSource, req, res, slug, 409)
  if (row == null) return
  const typed = responseType(row)
  const disposition = typed.forceAttachment
    ? 'attachment'
    : parseDisposition(req, res, typed.contentType)
  if (disposition == null) return
  const versionId = row.storageVersionId
  const head = await storage.headObject(row.storageKey, versionId)
  const expected = row.byteSize != null ? Number(row.byteSize) : null
  if (!head.exists || (expected != null && head.contentLength !== expected)) {
    await refuseSize(req, res, principal, row, versionId)
    return
  }
  const opened = await storage.openObjectRead(row.storageKey, versionId)
  if (opened == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document object not found')
    return
  }
  if (expected != null && opened.contentLength != null && opened.contentLength !== expected) {
    opened.body.destroy()
    await refuseSize(req, res, principal, row, versionId)
    return
  }
  const fileName = sanitizedContentFilename(
    canonicalDownloadFileName(row.fileName, row.contentType),
  )
  await pipeDocumentBody(
    req,
    res,
    principal,
    row,
    opened.body,
    disposition,
    head.versionId ?? versionId,
    head.contentLength,
    typed.contentType,
    fileName,
  )
}

export async function issueDownloadUrl(
  dataSource: DataSource,
  storage: DocumentStorageService,
  req: Request,
  res: Response,
): Promise<void> {
  const principal = req.principal
  if (principal == null) return
  if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) return
  const slug = requireSlugParam(req, res, 'Document', 'format-or-missing')
  if (slug == null) return
  const row = await loadDocumentForGet(dataSource, req, res, slug, 404)
  if (row == null) return
  const versionId = row.storageVersionId
  const head = await storage.headObject(row.storageKey, versionId)
  const expected = row.byteSize != null ? Number(row.byteSize) : null
  if (!head.exists || (expected != null && head.contentLength !== expected)) {
    await refuseSize(req, res, principal, row, versionId)
    return
  }
  const typed = responseType(row)
  const fileName = sanitizedContentFilename(
    canonicalDownloadFileName(row.fileName, row.contentType),
  )
  const expiresInSeconds = getDocumentsDownloadTtlSeconds()
  const downloadUrl = await storage.presignGet(row.storageKey, fileName, {
    disposition: 'attachment',
    contentType: typed.contentType,
    versionId: head.versionId ?? versionId,
    expiresIn: expiresInSeconds,
  })
  await req.audit?.log(
    {
      action: 'DOCUMENT_CONTENT_READ',
      resourceType: 'document',
      resourceId: row.id,
      details: {
        slug: row.slug,
        hostType: hostTypeKey(row.hostType),
        delivery: 'presigned_link',
        versionId: head.versionId ?? versionId,
        byteSize: expected,
      },
    },
    principal,
  )
  const body: DownloadUrlResponse = {
    downloadUrl,
    fileName,
    contentType: typed.contentType,
    expiresInSeconds,
  }
  res.json(body)
}
