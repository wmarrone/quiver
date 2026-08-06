import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrPatientsListQuery } from '@quiver/api-client'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

type CdrPatientsInfiniteQuery = Omit<CdrPatientsListQuery, 'cursor'>

/** Forward-only cursor list via `nextCursor` (no total / offset). */
export function useCdrPatients(query: CdrPatientsInfiniteQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useInfiniteQuery({
    queryKey: ['cdrPatients', { ...query, xOrgContext: xOrgContext ?? null, orgSlug }],
    queryFn: ({ pageParam }) =>
      client.cdr.listPatients(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export function useCdrPatient(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdrPatient', slug, xOrgContext ?? null, orgSlug],
    queryFn: () => client.cdr.getPatient(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}

export function useSyncPatientClinicalMeasuresMutation(patientSlug: string) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.cdr.syncPatientClinicalMeasures(patientSlug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdrPatient', patientSlug] })
    },
  })
}

export function useClinicalMeasuresSyncRun(runSlug: string | null) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['clinicalMeasuresSyncRun', runSlug, xOrgContext ?? null, orgSlug],
    queryFn: () => client.cdr.getClinicalMeasuresSyncRun(runSlug!, xOrgContext),
    enabled: runSlug != null && runSlug.length > 0,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 3000 : false),
  })
}
