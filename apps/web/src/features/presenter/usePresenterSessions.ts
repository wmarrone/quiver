import { useQuery } from '@tanstack/react-query'
import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'

/** Display sessions for a patient, optionally narrowed to one visit (AC-49, AC-61, AC-62). */
export function usePresenterSessions(patientSlug: string | undefined, visitSlug?: string) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'carePresenterSessions',
      patientSlug,
      visitSlug ?? null,
      xOrgContext ?? null,
      orgSlug,
      practiceKey,
    ],
    queryFn: () =>
      client.carePresenter.listForPatient(
        patientSlug!,
        visitSlug != null ? { visitSlug } : undefined,
        xOrgContext,
      ),
    enabled: phiEnabled && patientSlug != null && patientSlug.length > 0,
  })
}
