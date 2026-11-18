import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useAdminOrgContext } from '@/hooks/useOrgContext'

export function useKpiHistory(input: {
  nodes: readonly string[] | null
  months: number
  includeCurrent: boolean
}) {
  const client = useApiClient()
  const { xOrgContext } = useAdminOrgContext()
  const orgKey = xOrgContext ?? 'home'
  const tree = useQuery({
    queryKey: ['kpi-history-tree', orgKey],
    queryFn: () => client.vcp.getKpiHistoryTree(xOrgContext),
  })
  const allowed = new Set((tree.data?.nodes ?? []).map((node) => node.id))
  const base = input.nodes ?? tree.data?.defaultSelection ?? []
  const present = tree.data == null ? base : base.filter((id) => allowed.has(id))
  const fellBack =
    tree.data != null && input.nodes != null && present.length === 0 && input.nodes.length > 0
  const chosen = fellBack ? (tree.data?.defaultSelection ?? []) : present
  const nodes = [...chosen].sort().join(',')
  const history = useQuery({
    queryKey: ['kpi-history', orgKey, nodes, input.months, input.includeCurrent],
    enabled: tree.isSuccess && nodes.length > 0,
    queryFn: () =>
      client.vcp.getKpiHistory(
        {
          nodes,
          months: input.months,
          includeCurrentMonth: input.includeCurrent,
          includeBreakdown: true,
        },
        xOrgContext,
      ),
  })
  return { tree, history, selected: chosen }
}
