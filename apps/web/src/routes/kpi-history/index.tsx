import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useAdminOrgContext } from '@/hooks/useOrgContext'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { KPI_HISTORY_GROUPS, kpiHistoryGroup } from '@quiver/definitions'
import { LineChart } from 'lucide-react'
import { useState } from 'react'
import { KpiHistoryFilters } from './KpiHistoryFilters'
import { AdjustmentBreakdown } from './AdjustmentBreakdown'
import { KpiHistoryTable } from './KpiHistoryTable'
import { ScopeTreePicker } from './ScopeTreePicker'
import { monthsCoveringEarliest } from './horizon'
import { normalizeScopeSelection, parentById, rowPlacements } from './scopeSelection'
import { useKpiHistory } from './useKpiHistory'

const DOMAINS = [...new Set(KPI_HISTORY_GROUPS.map((group) => group.domain))]

function matchesKpi(id: string, indicator: string, domain: string): boolean {
  const group = kpiHistoryGroup(id)
  if (indicator !== 'all' && group?.kpiClass !== indicator) return false
  if (domain !== 'all' && group?.domain !== domain) return false
  return true
}

export default function KpiHistoryRoute() {
  const { xOrgContext } = useAdminOrgContext()
  const orgKey = xOrgContext ?? ''
  const [boundOrg, setBoundOrg] = useState(orgKey)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [horizon, setHorizon] = useState('13')
  const [customMonths, setCustomMonths] = useState('18')
  const [cachedEarliest, setCachedEarliest] = useState<string | null>(null)
  const orgChanged = boundOrg !== orgKey
  if (orgChanged) {
    setBoundOrg(orgKey)
    setPicked(null)
    setCachedEarliest(null)
    setHorizon('13')
  }
  const horizonNow = orgChanged ? '13' : horizon
  const earliestNow = orgChanged ? null : cachedEarliest
  const [includeCurrent, setIncludeCurrent] = useState(false)
  const [indicator, setIndicator] = useState('all')
  const [domain, setDomain] = useState('all')
  const months =
    horizonNow === 'all'
      ? monthsCoveringEarliest(earliestNow)
      : horizonNow === 'custom'
        ? Number(customMonths) || 13
        : Number(horizonNow)
  const {
    tree,
    history,
    selected: queried,
  } = useKpiHistory({
    nodes: orgChanged ? null : picked,
    months,
    includeCurrent,
  })
  const earliest = history.data?.scope.earliestMonth
  if (!orgChanged && history.data != null && earliest !== cachedEarliest) {
    setCachedEarliest(earliest ?? null)
  }

  if (tree.isPending) {
    return (
      <section className="flex flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold">KPI history</h1>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </section>
    )
  }
  if (tree.isError) {
    return (
      <QueryError message="KPI history could not be loaded." onRetry={() => void tree.refetch()} />
    )
  }
  const nodes = tree.data?.nodes ?? []
  if (nodes.length === 0) {
    return (
      <section className="flex flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold">KPI history</h1>
        <EmptyState
          title="No KPI history for this organization."
          description="History appears after a practice in this organization has a stored month."
          icon={LineChart}
        />
      </section>
    )
  }
  const parents = parentById(nodes)
  const selected = normalizeScopeSelection(queried, parents)
  const body = history.data
  const kindById = new Map(nodes.map((node) => [node.id, node.kind]))
  const placements =
    body == null
      ? new Map()
      : rowPlacements(
          (body.breakdown ?? []).map((child) => child.nodeId),
          body.scope.nodeId,
          parents,
        )
  const placed = (id: string) => {
    const place = placements.get(id)
    return {
      parentId: place?.parentId ?? null,
      depth: place?.depth ?? 0,
      hasChildren: place?.hasChildren ?? false,
      // The pooled total always shows its rows. A practice starts collapsed so its
      // operating units and locations stay out of the way until asked for.
      collapsedByDefault: place?.parentId != null && kindById.get(id) === 'practice',
    }
  }
  const sections = KPI_HISTORY_GROUPS.flatMap((group) => {
    if (!matchesKpi(group.id, indicator, domain) || body?.scope.values[group.id] == null) {
      return []
    }
    return [
      {
        kpiId: group.id,
        rows: [
          {
            id: body.scope.nodeId,
            label: body.scope.label,
            ...placed(body.scope.nodeId),
            cells: body.scope.values[group.id] ?? [],
            yoy: body.scope.yoy[group.id],
          },
          ...(body.breakdown ?? []).map((child) => ({
            id: child.nodeId,
            label: child.label,
            ...placed(child.nodeId),
            cells: child.values[group.id] ?? [],
            yoy: child.yoy[group.id],
          })),
        ],
      },
    ]
  })
  const openMonth = includeCurrent ? (body?.months.at(-1) ?? null) : null
  const filtersNarrow = indicator !== 'all' || domain !== 'all'

  return (
    <section className="flex flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">KPI history</h1>
      <div className="flex flex-wrap items-end gap-4">
        <ScopeTreePicker nodes={nodes} selected={selected} onSelected={setPicked} />
        <KpiHistoryFilters
          horizon={horizonNow}
          onHorizon={setHorizon}
          customMonths={customMonths}
          onCustomMonths={(value) => {
            setCustomMonths(value)
            setHorizon('custom')
          }}
          includeCurrent={includeCurrent}
          onIncludeCurrent={setIncludeCurrent}
          indicator={indicator}
          onIndicator={setIndicator}
          domain={domain}
          onDomain={setDomain}
          domains={DOMAINS}
        />
      </div>
      {selected.length === 0 ? (
        <EmptyState title="Select a scope" description="Choose one or more items in the tree." />
      ) : history.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : history.isError ? (
        <QueryError
          message="KPI history could not be loaded."
          onRetry={() => void history.refetch()}
        />
      ) : (
        <KpiHistoryTable
          key={boundOrg}
          months={body?.months ?? []}
          sections={sections}
          notes={body?.scope.notes}
          includedPracticeCount={body?.scope.includedPracticeCount}
          openMonth={openMonth}
          currentMonthComputedAt={body?.currentMonthComputedAt}
          emptyTitle={
            filtersNarrow ? 'No KPIs match these filters.' : 'No KPI history for this scope.'
          }
        />
      )}
      {body?.adjustments != null && !history.isPending && !history.isError ? (
        <AdjustmentBreakdown months={body.months} adjustments={body.adjustments} />
      ) : null}
    </section>
  )
}
