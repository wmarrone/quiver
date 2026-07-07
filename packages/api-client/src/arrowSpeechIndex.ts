import type {
  ArrowSpeechIndexComputeRequest,
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexPreviewRequest,
  ArrowSpeechIndexPreviewResponse,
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
  preview(
    body: ArrowSpeechIndexPreviewRequest,
    xOrgContext?: string,
  ): Promise<ArrowSpeechIndexPreviewResponse>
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
    preview(body, xOrgContext) {
      return client.request<ArrowSpeechIndexPreviewResponse>(
        'POST',
        '/api/arrow-speech-index/preview',
        { ...ctx(xOrgContext), body },
      )
    },
  }
}
