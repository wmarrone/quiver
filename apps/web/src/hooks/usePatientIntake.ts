import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { patientIntakeChartKey } from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { PatientIntakeChartResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export type PatientIntakeChartReader = (
  client: ReturnType<typeof useApiClient>,
  patientSlug: string,
  xOrgContext: string | undefined,
) => Promise<PatientIntakeChartResponse>

/**
 * Default pre-QVR-221 reader. Returns `{ status: 'inactive', snapshots: [] }`
 * without issuing an HTTP request so QVR-45 ships safely ahead of QVR-221.
 * QVR-221 replaces this one function body with
 * `(client, slug, xOrgContext) => client.cdr.getPatientIntake(slug, xOrgContext)`
 * and removes the `'inactive'` branch.
 */
export const defaultPatientIntakeReader: PatientIntakeChartReader = async () => ({
  status: 'inactive',
  snapshots: [],
})

/**
 * Chart-level patient intake snapshots query (QVR-45 / Bob R1 #5).
 * Cleared by `resetAllQueries` on org switch, practice switch, and logout.
 */
export function usePatientIntake(
  patientSlug: string,
  enabled: boolean,
  reader: PatientIntakeChartReader = defaultPatientIntakeReader,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const phiEnabled = useClinicalPhiQueryEnabled()
  return useQuery({
    queryKey: patientIntakeChartKey({
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      practiceKey,
      patientSlug,
    }),
    queryFn: () => reader(client, patientSlug, xOrgContext),
    enabled: enabled && phiEnabled && patientSlug.length > 0,
  })
}
