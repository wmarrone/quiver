import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import {
  patientIntakeChartKey,
  patientIntakeVisitKey,
} from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { PatientIntakeChartResponse, PatientIntakeForVisitResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export type PatientIntakeChartReader = (
  client: ReturnType<typeof useApiClient>,
  patientSlug: string,
  xOrgContext: string | undefined,
) => Promise<PatientIntakeChartResponse>

export type PatientVisitIntakeReader = (
  client: ReturnType<typeof useApiClient>,
  patientSlug: string,
  visitSlug: string,
  xOrgContext: string | undefined,
) => Promise<PatientIntakeForVisitResponse>

/**
 * Default chart-level patient intake reader backed by `GET /api/cdr/patients/:slug/intake`.
 */
export const defaultPatientIntakeReader: PatientIntakeChartReader = (
  client,
  patientSlug,
  xOrgContext,
) => client.cdr.getPatientIntake(patientSlug, xOrgContext)

/**
 * Default visit-level patient intake reader backed by
 * `GET /api/cdr/patients/:patientSlug/visits/:visitSlug/intake`.
 */
export const defaultPatientVisitIntakeReader: PatientVisitIntakeReader = (
  client,
  patientSlug,
  visitSlug,
  xOrgContext,
) => client.cdr.getPatientVisitIntake(patientSlug, visitSlug, xOrgContext)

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

/**
 * Visit-level patient intake snapshot query for the Arrow Care Intake step (QVR-222).
 * Uses `GET /api/cdr/patients/:patientSlug/visits/:visitSlug/intake` only (never the
 * chart endpoint) and clears automatically via `resetAllQueries`.
 */
export function usePatientVisitIntake(
  patientSlug: string,
  visitSlug: string,
  enabled: boolean,
  reader: PatientVisitIntakeReader = defaultPatientVisitIntakeReader,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const phiEnabled = useClinicalPhiQueryEnabled()
  return useQuery({
    queryKey: patientIntakeVisitKey({
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      practiceKey,
      patientSlug,
      visitSlug,
    }),
    queryFn: () => reader(client, patientSlug, visitSlug, xOrgContext),
    enabled: enabled && phiEnabled && patientSlug.length > 0 && visitSlug.length > 0,
  })
}
