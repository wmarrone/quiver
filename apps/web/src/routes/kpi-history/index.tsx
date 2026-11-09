import { QueryError } from '@/components/common/QueryError'
import { DEFINITIONS, KPI_HISTORY_GROUPS, kpiHistoryGroup } from '@quiver/definitions'
import { useState } from 'react'
import { useAdminOrgContext } from '@/hooks/useOrgContext'
import { KpiHistoryTable } from './KpiHistoryTable'
import { monthsCoveringEarliest } from './horizon'
import { useKpiHistory } from './useKpiHistory'

const HORIZONS = [6, 13, 24, 36, 84] as const
const DOMAINS = [...new Set(KPI_HISTORY_GROUPS.map((group) => group.domain))]

function matchesKpi(
  id: string,
  label: string,
  indicator: string,
  domain: string,
  search: string,
): boolean {
  const group = kpiHistoryGroup(id)
  if (indicator !== 'all' && group?.kpiClass !== indicator) return false
  if (domain !== 'all' && group?.domain !== domain) return false
  const needle = search.trim().toLowerCase()
  if (needle === '') return true
  return label.toLowerCase().includes(needle) || id.toLowerCase().includes(needle)
}

export default function KpiHistoryRoute() {
  const { xOrgContext } = useAdminOrgContext()
  const orgKey = xOrgContext ?? ''
  const [boundOrg, setBoundOrg] = useState(orgKey)
  const [picked, setPicked] = useState('')
  const [horizon, setHorizon] = useState('13')
  const [customMonths, setCustomMonths] = useState('18')
  const [cachedEarliest, setCachedEarliest] = useState<string | null>(null)
  const orgChanged = boundOrg !== orgKey
  if (orgChanged) {
    setBoundOrg(orgKey)
    setPicked('')
    setCachedEarliest(null)
    setHorizon('13')
  }
  const horizonNow = orgChanged ? '13' : horizon
  const earliestNow = orgChanged ? null : cachedEarliest
  const pickedNow = orgChanged ? '' : picked
  const [includeCurrent, setIncludeCurrent] = useState(false)
  const [view, setView] = useState<'table' | 'byKpi' | 'grouping'>('table')
  const [kpiId, setKpiId] = useState('vcp.hours-available')
  const [indicator, setIndicator] = useState('all')
  const [domain, setDomain] = useState('all')
  const [search, setSearch] = useState('')
  const months =
    horizonNow === 'all'
      ? monthsCoveringEarliest(earliestNow)
      : horizonNow === 'custom'
        ? Number(customMonths) || 13
        : Number(horizonNow)
  const { scopes, history, selected } = useKpiHistory({
    selected: pickedNow,
    months,
    includeCurrent,
    includeBreakdown: view === 'byKpi',
    kpiId,
  })
  const earliest = history.data?.scope.earliestMonth
  if (!orgChanged && history.data != null && earliest !== cachedEarliest) {
    setCachedEarliest(earliest ?? null)
  }

  if (scopes.isPending) return <p>Loading KPI history…</p>
  if (scopes.isError) {
    return (
      <QueryError
        message="KPI history could not be loaded."
        onRetry={() => void scopes.refetch()}
      />
    )
  }
  const scopeBody = scopes.data
  if (scopeBody == null || scopeBody.scopes.length === 0) {
    return <p>No KPI history for this organization.</p>
  }
  const body = history.data
  const rows = Object.entries(body?.scope.values ?? {})
    .map(([id, cells]) => ({
      id,
      label: DEFINITIONS.find((entry) => entry.id === id)?.label ?? id,
      cells,
    }))
    .filter((row) => matchesKpi(row.id, row.label, indicator, domain, search))
  const visibleGroups = KPI_HISTORY_GROUPS.filter((group) => {
    const label = DEFINITIONS.find((entry) => entry.id === group.id)?.label ?? group.id
    return matchesKpi(group.id, label, indicator, domain, search)
  })
  const visibleKpiIds = new Set(visibleGroups.map((group) => group.id))
  const byKpiRows =
    body == null
      ? []
      : [
          {
            id: `scope:${body.scope.slug ?? body.scope.kind}`,
            label: body.scope.label,
            cells: body.scope.values[kpiId] ?? [],
            yoy: body.scope.yoy[kpiId],
          },
          ...(body.breakdown ?? []).map((child) => ({
            id: `${child.kind}:${child.slug ?? child.label}`,
            label: child.label,
            cells: child.values[kpiId] ?? [],
            yoy: child.yoy[kpiId],
          })),
        ]
  const openMonth = includeCurrent ? (body?.months.at(-1) ?? null) : null

  return (
    <section className="flex flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">KPI history</h1>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm">
          Months
          <select
            aria-label="History horizon"
            value={horizon}
            onChange={(event) => {
              const next = event.target.value
              if (next === 'custom') setCustomMonths(customMonths)
              setHorizon(next)
            }}
          >
            {HORIZONS.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
            <option value="all">All available</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Custom months
          <input
            aria-label="Custom month count"
            value={customMonths}
            onChange={(event) => {
              setCustomMonths(event.target.value)
              setHorizon('custom')
            }}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeCurrent}
            onChange={(event) => setIncludeCurrent(event.target.checked)}
          />
          Include current month
        </label>
        {view === 'byKpi' ? (
          <label className="flex flex-col gap-1 text-sm">
            KPI
            <select
              aria-label="KPI"
              value={kpiId}
              onChange={(event) => setKpiId(event.target.value)}
            >
              {visibleGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {DEFINITIONS.find((entry) => entry.id === group.id)?.label ?? group.id}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-sm">
          View
          <select
            aria-label="History view"
            value={view}
            onChange={(event) => setView(event.target.value as typeof view)}
          >
            <option value="table">Table</option>
            <option value="byKpi">By KPI</option>
            <option value="grouping">Grouping reference</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Indicator class
          <select
            aria-label="Indicator class"
            value={indicator}
            onChange={(event) => setIndicator(event.target.value)}
          >
            <option value="all">All</option>
            <option value="leading">Leading</option>
            <option value="lagging">Lagging</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Domain
          <select
            aria-label="Domain"
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
          >
            <option value="all">All</option>
            {DOMAINS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          KPI search
          <input
            aria-label="KPI search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {history.isPending ? <p>Loading KPI history…</p> : null}
      {history.isError ? (
        <QueryError
          message="KPI history could not be loaded."
          onRetry={() => void history.refetch()}
        />
      ) : null}
      <KpiHistoryTable
        scopes={scopeBody.scopes}
        months={body?.months ?? []}
        rows={rows}
        selectedScope={selected}
        onScope={setPicked}
        yoy={body?.scope.yoy}
        notes={body?.scope.notes}
        includedPracticeCount={body?.scope.includedPracticeCount}
        view={view}
        openMonth={openMonth}
        currentMonthComputedAt={body?.currentMonthComputedAt}
        kpiId={kpiId}
        byKpiRows={visibleKpiIds.has(kpiId) ? byKpiRows : []}
        visibleKpiIds={visibleKpiIds}
      />
    </section>
  )
}
