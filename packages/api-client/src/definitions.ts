import type { DefinitionsListResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type DefinitionsApi = {
  list(): Promise<DefinitionsListResponse>
}

export function createDefinitionsApi(client: ApiRequester): DefinitionsApi {
  return {
    list() {
      return client.request<DefinitionsListResponse>('GET', '/api/definitions', {})
    },
  }
}
