import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOrgContext } from '@/hooks/useOrgContext'
import { canAccessFeature } from '@/lib/featureAccess'
import { noahDeletedChartKey, noahDeletedListKey } from '@/lib/clinicalReview/noahDeletedQueryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

export function useNoahDeletedGranted(): boolean {
  const features = useFeatureAccessQuery()
  return canAccessFeature(features.data, 'cdr.noah-deleted.read')
}

export function useNoahDeletedList(page: number, pageSize: number, enabled: boolean) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const phiEnabled = useClinicalPhiQueryEnabled()
  return useQuery({
    queryKey: noahDeletedListKey({
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      practiceKey,
      page,
      pageSize,
    }),
    queryFn: () => client.cdr.listNoahDeleted({ page, pageSize }, xOrgContext),
    enabled: enabled && phiEnabled,
  })
}

export function useNoahDeletedChart(patientSlug: string, enabled: boolean) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const phiEnabled = useClinicalPhiQueryEnabled()
  return useQuery({
    queryKey: noahDeletedChartKey({
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      practiceKey,
      patientSlug,
    }),
    queryFn: () => client.cdr.getPatientNoahDeleted(patientSlug, xOrgContext),
    enabled: enabled && phiEnabled && patientSlug.length > 0,
  })
}
