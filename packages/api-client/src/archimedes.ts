import type {
  ArchimedesMetaResponse,
  ArchimedesPlannerBreakoutResponse,
  ArchimedesPlannerHydrateResponse,
  ArchimedesPlannerSimulateRequest,
  ArchimedesPlannerSimulateResponse,
  ArchimedesSimulateRequest,
  ArchimedesSimulateResponse,
  VcpActualsHorizon,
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
  plannerHydrate(
    horizon: VcpActualsHorizon,
    xOrgContext?: string,
  ): Promise<ArchimedesPlannerHydrateResponse>
  plannerBreakout(
    horizon: VcpActualsHorizon,
    xOrgContext?: string,
  ): Promise<ArchimedesPlannerBreakoutResponse>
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
    plannerHydrate(horizon, xOrgContext) {
      return client.request<ArchimedesPlannerHydrateResponse>(
        'GET',
        '/api/archimedes/planner/hydrate',
        {
          ...ctx(xOrgContext),
          query: { horizon },
        },
      )
    },
    plannerBreakout(horizon, xOrgContext) {
      return client.request<ArchimedesPlannerBreakoutResponse>(
        'GET',
        '/api/archimedes/planner/breakout',
        {
          ...ctx(xOrgContext),
          query: { horizon },
        },
      )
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
