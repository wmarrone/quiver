import type { OpsScopePracticesResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OpsScopeApi = {
  listPractices(xOrgContext?: string): Promise<OpsScopePracticesResponse>
}

export function createOpsScopeApi(client: ApiRequester): OpsScopeApi {
  return {
    listPractices(xOrgContext) {
      return client.request<OpsScopePracticesResponse>('GET', '/api/ops-scope/practices', {
        ...(xOrgContext != null ? { xOrgContext } : {}),
      })
    },
  }
}
