import { useLatestMutation } from '@/hooks/useLatestMutation'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ArrowSpeechIndexComputeRequest, ArrowSpeechIndexSimulateRequest } from '@quiver/types'
import { useMutation } from '@tanstack/react-query'

export function useArrowSpeechIndexComputeMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: ArrowSpeechIndexComputeRequest) =>
      client.arrowSpeechIndex.compute(body, xOrgContext),
  })
}

export function useArrowSpeechIndexSimulateMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useLatestMutation((body: ArrowSpeechIndexSimulateRequest) =>
    client.arrowSpeechIndex.simulate(body, xOrgContext),
  )
}
