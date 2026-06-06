import type { VcpActualsHorizon, VcpPlannerActualsResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type VcpApi = {
  getPlannerActuals(
    query: { horizon: VcpActualsHorizon },
    xOrgContext?: string,
  ): Promise<VcpPlannerActualsResponse>
}

export function createVcpApi(client: ApiRequester): VcpApi {
  return {
    getPlannerActuals(query, xOrgContext) {
      return client.request<VcpPlannerActualsResponse>('GET', '/api/vcp/planner/actuals', {
        ...ctx(xOrgContext),
        query: { horizon: query.horizon },
      })
    },
  }
}
