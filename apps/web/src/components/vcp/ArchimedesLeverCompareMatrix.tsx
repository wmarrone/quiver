import {
  ArchimedesDifficultyBadge,
  ArchimedesLeverScheduleButton,
} from '@/components/vcp/ArchimedesLeverRow'
import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
import { fmt$k } from '@/lib/vcp/chartFormat'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesLeverKey,
  ArchimedesPlannerSimulateResponse,
  ArchimedesScenarioInput,
  ArchimedesSensitivityBundle,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import { PlusIcon } from 'lucide-react'
import { useMemo, type CSSProperties } from 'react'

function clampDifficulty(diff: number): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(diff)
  if (n <= 1) return 1
  if (n >= 5) return 5
  return n as 2 | 3 | 4
}

type ImpactRank = 'best' | 'better' | 'good'

function ImpactRankBadge({ rank }: { rank: ImpactRank }) {
  const label = rank === 'best' ? 'Best' : rank === 'better' ? 'Better' : 'Good'
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide',
        rank === 'best' && 'bg-foreground text-background',
        (rank === 'better' || rank === 'good') && 'bg-muted text-foreground',
      )}
    >
      {label}
    </span>
  )
}

type Column = {
  id: string
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  sensitivity: ArchimedesSensitivityBundle | null
}

export type ArchimedesLeverCompareMatrixProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  scenarios: ArchimedesScenarioInput[]
  tornadoPct: 5 | 10 | 20
  onTornadoPctChange: (pct: 5 | 10 | 20) => void
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
  onCreateScenarioFromLever: (key: ArchimedesLeverKey, sourceId: string) => void
  /** Per-source levers already at their bound — improving them would create a no-op scenario. */
  noopLeverKeysBySource?: ReadonlyMap<string, ReadonlySet<ArchimedesLeverKey>>
  /** Opens the monthly schedule for this lever (plan units that can author months). */
  onScheduleLever?: (key: ArchimedesLeverKey) => void
  /** Calculator labels Baseline; Planner labels Current Actuals. */
  mode?: 'calculator' | 'planner'
}

export function ArchimedesLeverCompareMatrix({
  data,
  scenarios,
  tornadoPct,
  onTornadoPctChange,
  diffLabels,
  onCreateScenarioFromLever,
  noopLeverKeysBySource,
  onScheduleLever,
  mode = 'calculator',
}: ArchimedesLeverCompareMatrixProps) {
  const baselineName = archimedesBaselineLabel(mode)

  const columns: Column[] = useMemo(() => {
    const cols: Column[] = [
      {
        id: 'base',
        name: baselineName,
        swatchClass: 'bg-foreground',
        sensitivity: data.sensitivity,
      },
    ]
    for (const scn of data.scenarios) {
      const local = scenarios.find((s) => s.id === scn.id)
      cols.push({
        id: scn.id,
        name: local?.name ?? scn.id,
        swatchStyle: local != null ? { backgroundColor: local.color } : undefined,
        sensitivity: scn.sensitivity,
      })
    }
    return cols
  }, [baselineName, data.scenarios, data.sensitivity, scenarios])

  const leverKeys = useMemo(() => {
    const baseAdjusted = data.sensitivity?.adjusted ?? []
    return baseAdjusted.map((r) => r.key)
  }, [data.sensitivity])

  const impactByCol = useMemo(() => {
    const map = new Map<string, Map<ArchimedesLeverKey, number>>()
    /** Per scenario: lever → Good / Better / Best (top 3 by impact). */
    const rankByCol = new Map<string, Map<ArchimedesLeverKey, 'good' | 'better' | 'best'>>()
    const rankLabels = ['best', 'better', 'good'] as const
    for (const col of columns) {
      const byKey = new Map<ArchimedesLeverKey, number>()
      for (const row of col.sensitivity?.adjusted ?? []) {
        byKey.set(row.key, row.impact)
      }
      map.set(col.id, byKey)

      const ranked = [...byKey.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
      const ranks = new Map<ArchimedesLeverKey, 'good' | 'better' | 'best'>()
      ranked.forEach(([key], i) => {
        const label = rankLabels[i]
        if (label != null) ranks.set(key, label)
      })
      rankByCol.set(col.id, ranks)
    }
    return { map, rankByCol }
  }, [columns])

  const leverMeta = useMemo(() => {
    const meta = new Map<ArchimedesLeverKey, { label: string; diff: number }>()
    for (const row of data.sensitivity?.adjusted ?? []) {
      meta.set(row.key, { label: row.label, diff: row.diff })
    }
    // Fill labels from scenario bundles if baseline is missing a row.
    for (const scn of data.scenarios) {
      for (const row of scn.sensitivity?.adjusted ?? []) {
        if (!meta.has(row.key)) meta.set(row.key, { label: row.label, diff: row.diff })
      }
    }
    return meta
  }, [data.scenarios, data.sensitivity])

  if (data.sensitivity == null && data.scenarios.every((s) => s.sensitivity == null)) {
    return null
  }

  return (
    <TooltipProvider>
      <div className="bg-card border-border shadow-card flex min-w-0 flex-col gap-2.5 rounded-xl border px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <div className="text-foreground text-sm font-semibold tracking-tight">
              Lever impact by scenario
            </div>
            <div className="text-muted-foreground text-xs leading-snug">Effort-adjusted</div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-xs">Improve by</span>
            <Select
              value={String(tornadoPct)}
              onValueChange={(v) => onTornadoPctChange(Number.parseInt(v, 10) as 5 | 10 | 20)}
            >
              <SelectTrigger size="sm" className="w-22">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="5">5%</SelectItem>
                <SelectItem value="10">10%</SelectItem>
                <SelectItem value="20">20%</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {leverKeys.length === 0 ? (
          <p className="text-muted-foreground text-sm">No lever opportunities yet.</p>
        ) : (
          // Roughly header + ~7 body rows of compact cells.
          <Table maxHeight="calc(18.875rem)" className="min-w-max">
            <TableHeader sticky>
              <TableRow className="hover:bg-transparent">
                <TableHead className="min-w-44">Lever</TableHead>
                {columns.map((col) => (
                  <TableHead key={col.id} className="min-w-28 text-right">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      <span
                        className={cn('size-2 shrink-0 rounded-full', col.swatchClass)}
                        style={col.swatchStyle}
                        aria-hidden
                      />
                      <span className="truncate font-medium">{col.name}</span>
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {leverKeys.map((key) => {
                const meta = leverMeta.get(key)
                const createLabel = meta?.label ?? key
                return (
                  <TableRow key={key}>
                    <TableCell>
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-xs font-medium">{meta?.label ?? key}</span>
                        {meta != null ? (
                          <ArchimedesDifficultyBadge
                            difficulty={clampDifficulty(meta.diff)}
                            labels={diffLabels}
                          />
                        ) : null}
                        {onScheduleLever != null && key !== 'activeDatabase' ? (
                          <ArchimedesLeverScheduleButton
                            label={meta?.label ?? key}
                            onClick={() => onScheduleLever(key)}
                          />
                        ) : null}
                      </span>
                    </TableCell>
                    {columns.map((col) => {
                      const impact = impactByCol.map.get(col.id)?.get(key)
                      const rank = impactByCol.rankByCol.get(col.id)?.get(key)
                      const isNoop = noopLeverKeysBySource?.get(col.id)?.has(key) === true
                      const disabled = impact == null || isNoop
                      if (impact == null) {
                        return (
                          <TableCell key={col.id} className="text-right text-xs tabular-nums">
                            <span className="text-muted-foreground">—</span>
                          </TableCell>
                        )
                      }
                      return (
                        <TableCell key={col.id} className="p-0 text-right text-xs tabular-nums">
                          <button
                            type="button"
                            disabled={disabled}
                            aria-label={`New scenario from ${col.name} with ${createLabel} improved by ${tornadoPct}%`}
                            onClick={() => onCreateScenarioFromLever(key, col.id)}
                            className="focus-visible:outline-ring enabled:hover:border-primary enabled:hover:bg-muted group flex h-full min-h-8 w-full items-center justify-end gap-1.5 border border-transparent px-2 py-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 enabled:hover:cursor-pointer disabled:cursor-default disabled:opacity-60"
                          >
                            <PlusIcon className="text-muted-foreground size-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                            {rank != null ? <ImpactRankBadge rank={rank} /> : null}
                            <span className={cn(rank != null && 'font-semibold')}>
                              {fmt$k(impact)}
                            </span>
                          </button>
                        </TableCell>
                      )
                    })}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </TooltipProvider>
  )
}
