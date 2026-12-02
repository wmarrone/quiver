import type { StagedDocument } from '@/components/operational/DocumentsStager'
import { documentFileRejection } from '@/components/operational/documentFileSelect'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { DocumentsApi, DocumentListQuery } from '@quiver/api-client'
import type {
  CreateDocumentRequest,
  DocumentHostTypeKey,
  DocumentResponse,
  PatchDocumentRequest,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

export function useDocumentsList(query: DocumentListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['documents', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.documents.list(query, xOrgContext),
  })
}

export function useDocumentsForHost(hostType: DocumentHostTypeKey, hostSlug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = hostSlug != null && hostSlug.length > 0
  return useQuery({
    queryKey: [
      'documents',
      { hostType, hostSlug: hostSlug ?? null, xOrgContext: xOrgContext ?? null },
    ],
    queryFn: () => client.documents.list({ hostType, hostSlug: hostSlug! }, xOrgContext),
    enabled,
  })
}

export function useOrgDocuments(includeDeactivated = false) {
  return useDocumentsList({ scope: 'org', includeDeactivated })
}

/** Org-hosted documents for a portfolio practice (IWMS practice detail). */
export function usePracticeDocuments(
  ownerPracticeSlug: string | undefined,
  includeDeactivated = false,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = ownerPracticeSlug != null && ownerPracticeSlug.length > 0
  return useQuery({
    queryKey: [
      'documents',
      {
        ownerPracticeSlug: ownerPracticeSlug ?? null,
        includeDeactivated,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    queryFn: () =>
      client.documents.list(
        { ownerPracticeSlug: ownerPracticeSlug!, includeDeactivated },
        xOrgContext,
      ),
    enabled,
  })
}

type UploadBody = Omit<CreateDocumentRequest, 'fileName' | 'contentType' | 'byteSize'> & {
  fileName?: string
  contentType?: string
  byteSize?: number
}

export class DocumentUploadRejected extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DocumentUploadRejected'
  }
}

/**
 * Single-file create → presigned POST → confirm. Shared by the mutation hook and staged uploads.
 */
export async function performDocumentUpload(
  documents: DocumentsApi,
  xOrgContext: string | undefined,
  body: UploadBody,
  file: File,
): Promise<DocumentResponse> {
  const rejection = documentFileRejection(file)
  if (rejection != null) throw new DocumentUploadRejected(rejection)
  const createBody: CreateDocumentRequest = {
    hostType: body.hostType,
    hostSlug: body.hostSlug,
    documentType: body.documentType,
    title: body.title,
    fileName: body.fileName ?? file.name,
    contentType: body.contentType ?? file.type,
    byteSize: body.byteSize ?? file.size,
    notes: body.notes ?? null,
  }
  const created = await documents.create(createBody, xOrgContext)
  const upload = (created as { upload?: { url: string; fields: Record<string, string> } }).upload
  if (upload == null) {
    throw new Error('Upload failed (missing credential)')
  }
  const form = new FormData()
  for (const [name, value] of Object.entries(upload.fields)) {
    form.append(name, value)
  }
  form.append('file', file)
  const postRes = await fetch(upload.url, { method: 'POST', body: form })
  if (!postRes.ok) throw new Error(`Upload failed (${postRes.status})`)
  return documents.confirm(created.document.slug, xOrgContext)
}

export function useUploadDocumentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: async ({ body, file }: { body: UploadBody; file: File }) => {
      return performDocumentUpload(client.documents, xOrgContext, body, file)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['documents'] })
    },
  })
}

export type StagedUploadResult = {
  uploaded: number
  failures: number
}

/**
 * Upload staged files against a newly created host. Per-file errors are caught;
 * the host record is never rolled back.
 */
export function useUploadStagedDocuments() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()

  return useCallback(
    async (
      hostType: DocumentHostTypeKey,
      hostSlug: string,
      staged: StagedDocument[],
    ): Promise<StagedUploadResult> => {
      let uploaded = 0
      let failures = 0
      for (const row of staged) {
        try {
          const title = row.title.trim().length > 0 ? row.title.trim() : row.file.name
          await performDocumentUpload(
            client.documents,
            xOrgContext,
            {
              hostType,
              hostSlug,
              documentType: row.documentType,
              title,
              notes: row.notes.trim().length > 0 ? row.notes.trim() : null,
            },
            row.file,
          )
          uploaded += 1
        } catch {
          failures += 1
        }
      }
      void qc.invalidateQueries({ queryKey: ['documents'] })
      return { uploaded, failures }
    },
    [client.documents, qc, xOrgContext],
  )
}

export function useUpdateDocumentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchDocumentRequest }) =>
      client.documents.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['documents'] })
    },
  })
}

export function useDeactivateDocumentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.documents.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['documents'] })
    },
  })
}

export function useDownloadDocument() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return async (doc: DocumentResponse) => {
    const { blob, filename } = await client.documents.content(doc.slug, xOrgContext)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }
}

/**
 * Open a browser-viewable document (PDF, JPEG, PNG) in a new tab via a
 * same-origin blob URL. Bytes are fetched through the authenticated API so
 * the browser never sees an S3 presigned URL.
 */
export function useViewDocument() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return async (doc: DocumentResponse) => {
    const tab = window.open('about:blank', '_blank')
    if (tab == null) {
      throw new Error('Could not open document. Allow pop-ups for this site.')
    }
    tab.opener = null
    try {
      const { blob, filename } = await client.documents.content(doc.slug, xOrgContext, {
        disposition: 'inline',
      })
      const file = new File([blob], filename, { type: blob.type || doc.contentType })
      const url = URL.createObjectURL(file)
      tab.location.replace(url)
      window.setTimeout(() => URL.revokeObjectURL(url), 120_000)
    } catch (err) {
      tab.close()
      throw err
    }
  }
}
