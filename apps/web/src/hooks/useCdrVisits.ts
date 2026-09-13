import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { keepPreviousPageIfFiltersMatch } from '@/hooks/useCdrListPaging'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrVisitsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

const VISIT_FILTER_KEYS = [
  'q',
  'limit',
  'sort',
  'order',
  'patientSlug',
  'locationSlug',
  'staffSlug',
  'status',
  'scheduledFrom',
  'scheduledTo',
  'includeDeactivated',
] as const

export function useCdrVisits(query: CdrVisitsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrVisits',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listVisits(query, xOrgContext),
    enabled: phiEnabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, VISIT_FILTER_KEYS),
  })
}
