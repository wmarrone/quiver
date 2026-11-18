import type { ApiRequester } from './client.js'

export type ConsentDocumentSummary = {
  slug: string
  documentKey: string
  consentType: string
  platform: boolean
  title: string
  summary: string
  publishedVersion: number | null
  draftState: 'draft' | 'unpublished_changes' | 'ready_to_publish' | 'published'
}

export type ConsentDocumentDetail = ConsentDocumentSummary & { body: string }

export type ConsentDocumentsApi = {
  list(): Promise<{ items: ConsentDocumentSummary[] }>
  get(slug: string): Promise<ConsentDocumentDetail>
  create(body: {
    documentKey: string
    consentType: string
    title: string
    summary: string
    body: string
    scope?: 'platform'
  }): Promise<{ slug: string; documentKey: string }>
  update(
    slug: string,
    body: { title: string; summary: string; body: string; scope?: 'platform' },
  ): Promise<{ slug: string }>
  approve(slug: string, body?: { scope?: 'platform' }): Promise<{ recorded: boolean }>
  publish(slug: string, body?: { scope?: 'platform' }): Promise<{ versionNumber: number }>
  copy(assignmentSlug: string, itemId: number): Promise<string>
  withdraw(
    assignmentSlug: string,
    itemId: number,
    questionId: string,
  ): Promise<{ recorded: boolean }>
}

export function createConsentDocumentsApi(client: ApiRequester): ConsentDocumentsApi {
  return {
    list: () => client.request('GET', '/api/consent-documents'),
    get: (slug) => client.request('GET', `/api/consent-documents/${slug}`),
    create: (body) => client.request('POST', '/api/consent-documents', { body }),
    update: (slug, body) => client.request('PUT', `/api/consent-documents/${slug}`, { body }),
    approve: (slug, body) =>
      client.request('POST', `/api/consent-documents/${slug}/approvals`, { body }),
    publish: (slug, body) =>
      client.request('POST', `/api/consent-documents/${slug}/publish`, { body }),
    copy: async (assignmentSlug, itemId) => {
      const res = await client.request<string>(
        'GET',
        `/api/consent-records/assignments/${assignmentSlug}/items/${itemId}/copy`,
      )
      return res
    },
    withdraw: (assignmentSlug, itemId, questionId) =>
      client.request(
        'POST',
        `/api/consent-records/assignments/${assignmentSlug}/items/${itemId}/withdrawals`,
        { body: { questionId } },
      ),
  }
}
