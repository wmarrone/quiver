import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ArrowSpeechIndexComputeRequest, ArrowSpeechIndexPreviewRequest } from '@quiver/types'
import { useMutation, useQuery } from '@tanstack/react-query'

export function useArrowSpeechIndexPreviewQuery(
  body: ArrowSpeechIndexPreviewRequest | null,
  enabled: boolean,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['arrow-speech-index', 'preview', xOrgContext, body],
    enabled: enabled && body != null,
    queryFn: () => client.arrowSpeechIndex.preview(body!, xOrgContext),
    staleTime: 30_000,
  })
}

export function useArrowSpeechIndexComputeMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: ArrowSpeechIndexComputeRequest) =>
      client.arrowSpeechIndex.compute(body, xOrgContext),
  })
}
