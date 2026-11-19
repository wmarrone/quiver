import type { DocumentHostTypeKey } from '../documentHostTypes.js'
import type { DocumentStatusKey } from '../documentStatuses.js'
import type { DocumentTypeKey } from '../documentTypes.js'

/** HTTP API DTOs for `/api/documents`. */
export type DocumentResponse = {
  id: number
  slug: string
  orgId: number
  hostType: DocumentHostTypeKey
  hostSlug: string
  hostLabel: string
  documentType: DocumentTypeKey
  title: string
  fileName: string
  contentType: string
  byteSize: number | null
  status: DocumentStatusKey
  notes: string | null
  uploadedByUserSlug: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateDocumentRequest = {
  hostType: DocumentHostTypeKey
  hostSlug: string
  documentType: DocumentTypeKey
  title: string
  fileName: string
  contentType: string
  byteSize: number
  notes?: string | null
  orgId?: never
}

export type DocumentUploadCredential = {
  url: string
  fields: Record<string, string>
  expiresInSeconds: number
}

export type CreateDocumentResponse = {
  document: DocumentResponse
  upload: DocumentUploadCredential
}

export type PatchDocumentRequest = {
  documentType?: DocumentTypeKey
  title?: string
  notes?: string | null
  orgId?: never
}

export type DownloadUrlResponse = {
  downloadUrl: string
  fileName: string
  contentType: string
  expiresInSeconds: number
}
