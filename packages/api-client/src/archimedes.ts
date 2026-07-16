import type {
  ArchimedesMetaResponse,
  ArchimedesPlannerSimulateRequest,
  ArchimedesPlannerSimulateResponse,
  ArchimedesSimulateRequest,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ArchimedesApi = {
  getMeta(xOrgContext?: string): Promise<ArchimedesMetaResponse>
  simulate(
    body: ArchimedesSimulateRequest,
    xOrgContext?: string,
  ): Promise<ArchimedesSimulateResponse>
  plannerSimulate(
    body: ArchimedesPlannerSimulateRequest,
    xOrgContext?: string,
  ): Promise<ArchimedesPlannerSimulateResponse>
}

export function createArchimedesApi(client: ApiRequester): ArchimedesApi {
  return {
    getMeta(xOrgContext) {
      return client.request<ArchimedesMetaResponse>('GET', '/api/archimedes/meta', {
        ...ctx(xOrgContext),
      })
    },
    simulate(body, xOrgContext) {
      return client.request<ArchimedesSimulateResponse>('POST', '/api/archimedes/simulate', {
        ...ctx(xOrgContext),
        body,
      })
    },
    plannerSimulate(body, xOrgContext) {
      return client.request<ArchimedesPlannerSimulateResponse>(
        'POST',
        '/api/archimedes/planner/simulate',
        {
          ...ctx(xOrgContext),
          body,
        },
      )
    },
  }
}
