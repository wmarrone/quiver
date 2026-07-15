import type {
  ArrowSpeechIndexComputeRequest,
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexSimulateRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ArrowSpeechIndexApi = {
  compute(
    body: ArrowSpeechIndexComputeRequest,
    xOrgContext?: string,
  ): Promise<ArrowSpeechIndexComputeResponse>
  simulate(
    body: ArrowSpeechIndexSimulateRequest,
    xOrgContext?: string,
  ): Promise<ArrowSpeechIndexComputeResponse>
}

export function createArrowSpeechIndexApi(client: ApiRequester): ArrowSpeechIndexApi {
  return {
    compute(body, xOrgContext) {
      return client.request<ArrowSpeechIndexComputeResponse>(
        'POST',
        '/api/arrow-speech-index/compute',
        { ...ctx(xOrgContext), body },
      )
    },
    simulate(body, xOrgContext) {
      return client.request<ArrowSpeechIndexComputeResponse>(
        'POST',
        '/api/arrow-speech-index/simulate',
        { ...ctx(xOrgContext), body },
      )
    },
  }
}
