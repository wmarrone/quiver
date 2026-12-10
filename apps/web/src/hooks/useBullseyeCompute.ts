import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useLatestMutation } from '@/hooks/useLatestMutation'
import { useOrgContext } from '@/hooks/useOrgContext'
import { bullseyeQueryKeys } from '@/lib/bullseye/queryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  BullseyeComputeRequest,
  BullseyePreviewRequest,
  BullseyeSimulateRequest,
} from '@quiver/types'
import { useMutation, useQuery } from '@tanstack/react-query'

export function useBullseyeDefaultsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: bullseyeQueryKeys.defaults,
    queryFn: () => client.bullseye.defaults(xOrgContext),
    staleTime: 60_000,
  })
}

export function useBullseyePreviewQuery(body: BullseyePreviewRequest | null, enabled: boolean) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['bullseye', 'preview', xOrgContext, practiceKey, body],
    enabled: enabled && phiEnabled && body != null,
    queryFn: () => client.bullseye.preview(body!, xOrgContext),
    staleTime: 30_000,
  })
}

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
  return useLatestMutation((body: BullseyeSimulateRequest) =>
    client.bullseye.simulate(body, xOrgContext),
  )
}
