import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PayerChannelKey, QuiverAppointmentTypeKey } from '@quiver/types'

export function useCdrAppointmentTypeMappingsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr', 'appointment-types', xOrgContext ?? null],
    queryFn: () => client.cdr.listAppointmentTypeMappings(xOrgContext),
  })
}

export function usePatchCdrAppointmentTypeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      quiverAppointmentTypeKey,
      payerChannel,
    }: {
      slug: string
      quiverAppointmentTypeKey?: QuiverAppointmentTypeKey | null
      payerChannel?: PayerChannelKey | null
    }) =>
      client.cdr.patchAppointmentTypeMapping(
        slug,
        {
          ...(quiverAppointmentTypeKey !== undefined ? { quiverAppointmentTypeKey } : {}),
          ...(payerChannel !== undefined ? { payerChannel } : {}),
        },
        xOrgContext,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr', 'appointment-types'] })
    },
  })
}
