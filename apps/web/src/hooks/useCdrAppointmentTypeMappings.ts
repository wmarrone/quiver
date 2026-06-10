import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QuiverAppointmentTypeKey } from '@quiver/types'

export function useCdrAppointmentTypeMappingsQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'appointment-types'],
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
    }: {
      slug: string
      quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null
    }) => client.cdr.patchAppointmentTypeMapping(slug, { quiverAppointmentTypeKey }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr', 'appointment-types'] })
    },
  })
}
