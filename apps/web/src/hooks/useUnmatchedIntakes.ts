import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { unmatchedIntakeListKey } from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ParsedUnmatchedIntakesListQuery } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export function useUnmatchedIntakes(
  query: Partial<ParsedUnmatchedIntakesListQuery> = {},
  enabled = true,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const phiEnabled = useClinicalPhiQueryEnabled()

  const page = query.page ?? 1
  const limit = query.limit ?? 25
  const sort = query.sort ?? 'originalSubmittedAt'
  const order = query.order ?? 'asc'

  return useQuery({
    queryKey: unmatchedIntakeListKey({
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      practiceKey,
      page,
      limit,
      sort,
      order,
    }),
    queryFn: ({ signal }) =>
      client.cdr.listUnmatchedIntakes({ page, limit, sort, order }, xOrgContext, { signal }),
    enabled: enabled && phiEnabled,
  })
}
