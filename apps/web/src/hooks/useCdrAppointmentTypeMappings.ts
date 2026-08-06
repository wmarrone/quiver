import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PayerChannelKey, QuiverAppointmentTypeKey } from '@quiver/types'

export function useCdrAppointmentTypeMappingsQuery() {
  const client = useApiClient()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdr', 'appointment-types', orgSlug],
    queryFn: () => client.cdr.listAppointmentTypeMappings(),
  })
}

export function usePatchCdrAppointmentTypeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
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
      client.cdr.patchAppointmentTypeMapping(slug, {
        ...(quiverAppointmentTypeKey !== undefined ? { quiverAppointmentTypeKey } : {}),
        ...(payerChannel !== undefined ? { payerChannel } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr', 'appointment-types'] })
    },
  })
}
