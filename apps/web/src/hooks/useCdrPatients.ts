import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { keepPreviousPageIfFiltersMatch } from '@/hooks/useCdrListPaging'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CdrPatientDevicesListQuery,
  CdrPatientsListQuery,
  CdrPatientVisitsListQuery,
} from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

const PATIENT_FILTER_KEYS = [
  'q',
  'limit',
  'sort',
  'order',
  'includeDeactivated',
  'hasInsurancePolicy',
  'hasRemsMeasures',
] as const

export function useCdrPatients(query: CdrPatientsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrPatients',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listPatients(query, xOrgContext),
    enabled: phiEnabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, PATIENT_FILTER_KEYS),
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

export function useCdrPatientVisits(slug: string | undefined, query: CdrPatientVisitsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrPatientVisits',
      { slug, ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listPatientVisits(slug!, query, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
    placeholderData: keepPreviousPageIfFiltersMatch({ slug, ...query }, [
      'slug',
      'limit',
      'sort',
      'order',
    ]),
  })
}

export function useCdrPatientDevices(slug: string | undefined, query: CdrPatientDevicesListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrPatientDevices',
      { slug, ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listPatientDevices(slug!, query, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
    placeholderData: keepPreviousPageIfFiltersMatch({ slug, ...query }, [
      'slug',
      'limit',
      'sort',
      'order',
    ]),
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
