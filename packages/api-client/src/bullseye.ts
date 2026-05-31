import type {
  BullseyeComputeRequest,
  BullseyeComputeResponse,
  BullseyeSimulateRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type BullseyeApi = {
  compute(body: BullseyeComputeRequest, xOrgContext?: string): Promise<BullseyeComputeResponse>
  simulate(body: BullseyeSimulateRequest, xOrgContext?: string): Promise<BullseyeComputeResponse>
}

export function createBullseyeApi(client: ApiRequester): BullseyeApi {
  return {
    compute(body, xOrgContext) {
      return client.request<BullseyeComputeResponse>('POST', '/api/bullseye/compute', {
        ...ctx(xOrgContext),
        body,
      })
    },
    simulate(body, xOrgContext) {
      return client.request<BullseyeComputeResponse>('POST', '/api/bullseye/simulate', {
        ...ctx(xOrgContext),
        body,
      })
    },
  }
}
