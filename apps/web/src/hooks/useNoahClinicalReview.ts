import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { keepPreviousPageIfFiltersMatch } from '@/hooks/useCdrListPaging'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { NoahPatientsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

const NOAH_FILTER_KEYS = ['q', 'limit', 'sort', 'order', 'includeDeactivated'] as const

export function useNoahPatients(query: NoahPatientsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrNoahPatients',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listNoahPatients(query, xOrgContext),
    enabled: phiEnabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, NOAH_FILTER_KEYS),
  })
}

export function useNoahPatient(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrNoahPatient', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getNoahPatient(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
  })
}
