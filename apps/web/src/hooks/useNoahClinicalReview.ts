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

/** Cleared by `resetAllQueries` on org switch and logout. The key holds no payload. */
export function useNoahActionTree(
  patientSlug: string | undefined,
  captureSlug: string | undefined,
  cursor: string | undefined,
  enabled: boolean,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrNoahActionTree',
      patientSlug,
      captureSlug,
      cursor ?? null,
      xOrgContext ?? null,
      orgSlug,
      practiceKey,
    ],
    queryFn: () => client.cdr.getNoahActionTree(patientSlug!, captureSlug!, cursor, xOrgContext),
    enabled:
      phiEnabled &&
      enabled &&
      patientSlug != null &&
      patientSlug.length > 0 &&
      captureSlug != null &&
      captureSlug.length > 0,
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

/** Loads only when the clinician opens the readable view for one action. */
export function useNoahActionReadable(
  patientSlug: string | undefined,
  captureSlug: string | undefined,
  enabled: boolean,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrNoahActionReadable',
      patientSlug,
      captureSlug,
      xOrgContext ?? null,
      orgSlug,
      practiceKey,
    ],
    queryFn: () => client.cdr.getNoahActionReadable(patientSlug!, captureSlug!, xOrgContext),
    enabled:
      phiEnabled &&
      enabled &&
      patientSlug != null &&
      patientSlug.length > 0 &&
      captureSlug != null &&
      captureSlug.length > 0,
  })
}
