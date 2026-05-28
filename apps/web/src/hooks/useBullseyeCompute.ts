import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { BullseyeComputeRequest, BullseyeSimulateRequest } from '@quiver/types'
import { useMutation } from '@tanstack/react-query'

export function useBullseyeComputeMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: BullseyeComputeRequest) => client.bullseye.compute(body, xOrgContext),
  })
}

export function useBullseyeSimulateMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: BullseyeSimulateRequest) => client.bullseye.simulate(body, xOrgContext),
  })
}
