import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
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
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useInfiniteQuery({
    queryKey: [
      'cdrPatients',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: ({ pageParam }) =>
      client.cdr.listPatients(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: phiEnabled,
  })
}

export function useCdrPatient(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrPatient', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getPatient(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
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
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['clinicalMeasuresSyncRun', runSlug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getClinicalMeasuresSyncRun(runSlug!, xOrgContext),
    enabled: phiEnabled && runSlug != null && runSlug.length > 0,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 3000 : false),
  })
}
