import type { OperatorDocDetailResponse, OperatorDocListResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OperatorDocsApi = {
  list(): Promise<OperatorDocListResponse>
  get(slug: string): Promise<OperatorDocDetailResponse>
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
  }
}
