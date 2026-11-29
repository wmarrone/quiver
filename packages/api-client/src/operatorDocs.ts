import {
  operatorDocsSearchResponseSchema,
  type OperatorDocDetailResponse,
  type OperatorDocListResponse,
  type OperatorDocsSearchResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type OperatorDocsApi = {
  list(): Promise<OperatorDocListResponse>
  get(slug: string): Promise<OperatorDocDetailResponse>
  /** API-only / used by MCP (`get_admin_record` / `operator_docs_search`); no web UI caller yet. */
  search(q: string): Promise<OperatorDocsSearchResponse>
}

export function createOperatorDocsApi(client: ApiRequester): OperatorDocsApi {
  return {
    list() {
      return client.request<OperatorDocListResponse>('GET', '/api/operator-docs', {})
    },
    get(slug) {
      return client.request<OperatorDocDetailResponse>(
        'GET',
        `/api/operator-docs/${encodeURIComponent(slug)}`,
        {},
      )
    },
    async search(q) {
      const raw = await client.request<unknown>('GET', '/api/operator-docs/search', {
        query: { q },
      })
      return parseWithSchema(operatorDocsSearchResponseSchema, raw, 'OperatorDocsSearchResponse')
    },
  }
}
