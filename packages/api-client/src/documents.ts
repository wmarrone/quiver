import type {
  CreateDocumentRequest,
  CreateDocumentResponse,
  DocumentResponse,
  DownloadUrlResponse,
  PatchDocumentRequest,
} from '@quiver/types'
import { fetchBinaryDownload, type BinaryDownload } from './binaryDownload.js'
import type { ApiRequester } from './client.js'

export type DocumentListQuery = {
  includeDeactivated?: boolean
  /** Org-wide registry listing. */
  scope?: 'org'
  hostType?: string
  hostSlug?: string
  /** Portfolio: list org-hosted documents for a practice in ops scope. */
  ownerPracticeSlug?: string
}

export type DocumentGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type DocumentDownloadUrlQuery = {
  /** `inline` for browser-viewable types (PDF, JPEG, PNG). Default `attachment`. */
  disposition?: 'attachment' | 'inline'
}

export type DocumentsApi = {
  list(query?: DocumentListQuery, xOrgContext?: string): Promise<DocumentResponse[]>
  create(body: CreateDocumentRequest, xOrgContext?: string): Promise<CreateDocumentResponse>
  confirm(slug: string, xOrgContext?: string): Promise<DocumentResponse>
  get(slug: string, query?: DocumentGetQuery, xOrgContext?: string): Promise<DocumentResponse>
  downloadUrl(
    slug: string,
    xOrgContext?: string,
    query?: DocumentDownloadUrlQuery,
  ): Promise<DownloadUrlResponse>
  /** Authenticated bytes (session cookie). Use for view/download instead of presigned S3 URLs. */
  content(
    slug: string,
    xOrgContext?: string,
    query?: DocumentDownloadUrlQuery,
  ): Promise<BinaryDownload>
  update(slug: string, body: PatchDocumentRequest, xOrgContext?: string): Promise<DocumentResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createDocumentsApi(client: ApiRequester): DocumentsApi {
  return {
    list(query, xOrgContext) {
      return client.request<DocumentResponse[]>('GET', '/api/documents', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.scope != null ? { scope: query.scope } : {}),
          ...(query?.hostType != null ? { hostType: query.hostType } : {}),
          ...(query?.hostSlug != null ? { hostSlug: query.hostSlug } : {}),
          ...(query?.ownerPracticeSlug != null
            ? { ownerPracticeSlug: query.ownerPracticeSlug }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<CreateDocumentResponse>('POST', '/api/documents', {
        ...ctx(xOrgContext),
        body,
      })
    },

    confirm(slug, xOrgContext) {
      return client.request<DocumentResponse>(
        'POST',
        `/api/documents/${encodeURIComponent(slug)}/confirm`,
        { ...ctx(xOrgContext), body: {} },
      )
    },

    get(slug, query, xOrgContext) {
      return client.request<DocumentResponse>('GET', `/api/documents/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    downloadUrl(slug, xOrgContext, query) {
      return client.request<DownloadUrlResponse>(
        'GET',
        `/api/documents/${encodeURIComponent(slug)}/download-url`,
        {
          ...ctx(xOrgContext),
          query: query?.disposition != null ? { disposition: query.disposition } : undefined,
        },
      )
    },

    content(slug, xOrgContext, query) {
      const q =
        query?.disposition != null ? `?disposition=${encodeURIComponent(query.disposition)}` : ''
      return fetchBinaryDownload(
        client,
        `/api/documents/${encodeURIComponent(slug)}/content${q}`,
        'document',
        xOrgContext,
      )
    },

    update(slug, body, xOrgContext) {
      return client.request<DocumentResponse>(
        'PATCH',
        `/api/documents/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/documents/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
