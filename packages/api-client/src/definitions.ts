import { definitionsListResponseClientSchema, type DefinitionsListResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type DefinitionsApi = {
  list(): Promise<DefinitionsListResponse>
}

export function createDefinitionsApi(client: ApiRequester): DefinitionsApi {
  return {
    async list() {
      const body = await client.request<unknown>('GET', '/api/definitions', {})
      return definitionsListResponseClientSchema.parse(body)
    },
  }
}
