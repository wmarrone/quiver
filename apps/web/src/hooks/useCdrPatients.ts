import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrPatientsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

export function useCdrPatients(query: CdrPatientsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdrPatients', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.cdr.listPatients(query, xOrgContext),
  })
}

export function useCdrPatient(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdrPatient', slug, xOrgContext ?? null],
    queryFn: () => client.cdr.getPatient(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}
