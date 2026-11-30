import type {
  AssignableMasterDataQuery,
  AssignableMasterDataResponse,
  OpsScopePracticesResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OpsScopeApi = {
  listPractices(xOrgContext?: string): Promise<OpsScopePracticesResponse>
  /** Contract and license picker for a record owner. Requires write access to that owner. */
  assignableMasterData(
    query: AssignableMasterDataQuery,
    xOrgContext?: string,
  ): Promise<AssignableMasterDataResponse>
}

export function createOpsScopeApi(client: ApiRequester): OpsScopeApi {
  return {
    listPractices(xOrgContext) {
      return client.request<OpsScopePracticesResponse>('GET', '/api/ops-scope/practices', {
        ...(xOrgContext != null ? { xOrgContext } : {}),
      })
    },

    assignableMasterData(query, xOrgContext) {
      const params = new URLSearchParams()
      if (query.networkWide === true) {
        params.set('networkWide', 'true')
      } else if (query.ownerPracticeSlug != null && query.ownerPracticeSlug.length > 0) {
        params.set('ownerPracticeSlug', query.ownerPracticeSlug)
      }
      const qs = params.toString()
      return client.request<AssignableMasterDataResponse>(
        'GET',
        `/api/ops-scope/assignable-master-data${qs.length > 0 ? `?${qs}` : ''}`,
        { ...(xOrgContext != null ? { xOrgContext } : {}) },
      )
    },
  }
}
