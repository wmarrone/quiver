import { useQuery } from '@tanstack/react-query'
import { useAdminOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useKpiHistory(input: {
  selected: string
  months: number
  includeCurrent: boolean
  includeBreakdown: boolean
  kpiId?: string
}) {
  const client = useApiClient()
  const { xOrgContext } = useAdminOrgContext()
  const orgKey = xOrgContext ?? null
  const scopes = useQuery({
    queryKey: ['kpi-history-scopes', orgKey],
    queryFn: () => client.vcp.getKpiHistoryScopes(xOrgContext ?? undefined),
  })
  const fallback =
    scopes.data?.defaultScope == null
      ? ''
      : `${scopes.data.defaultScope.kind}:${scopes.data.defaultScope.slug ?? ''}`
  const selected = input.selected !== '' ? input.selected : fallback
  const [kind, slug] = selected.split(':')
  const history = useQuery({
    queryKey: [
      'kpi-history',
      orgKey,
      selected,
      input.months,
      input.includeCurrent,
      input.includeBreakdown,
      input.kpiId ?? null,
    ],
    enabled: selected !== '' && scopes.data != null,
    queryFn: () =>
      client.vcp.getKpiHistory(
        {
          scopeKind: kind,
          scopeSlug: slug === '' ? undefined : slug,
          months: input.months,
          includeCurrentMonth: input.includeCurrent,
          includeBreakdown: input.includeBreakdown,
          kpiId: input.includeBreakdown ? input.kpiId : undefined,
        },
        xOrgContext ?? undefined,
      ),
  })
  return { scopes, history, selected }
}
