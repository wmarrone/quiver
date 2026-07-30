import { ArchimedesDifficultyBadge } from '@/components/archimedes/ArchimedesLeverRow'
import { fmt$k } from '@/components/archimedes/format'
import { Button } from '@quiver/core-ui/components/ui/button'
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesLeverKey,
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
  data: ArchimedesSimulateResponse
  tornadoPct: 5 | 10 | 20
  onTornadoPctChange: (pct: 5 | 10 | 20) => void
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
  onCreateScenarioFromLever: (key: ArchimedesLeverKey) => void
  /** Levers already at their bound — improving them would create a no-op scenario. */
  noopLeverKeys?: ReadonlySet<ArchimedesLeverKey>
  /** Calculator labels Baseline; Planner labels Current Numbers. */
  mode?: 'calculator' | 'planner'
}

export function ArchimedesLeverCompareMatrix({
  data,
  tornadoPct,
  onTornadoPctChange,
  diffLabels,
  onCreateScenarioFromLever,
  noopLeverKeys,
  mode = 'calculator',
}: ArchimedesLeverCompareMatrixProps) {
  const baselineName = mode === 'calculator' ? 'Baseline' : 'Current Numbers'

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
      cols.push({
        id: scn.id,
        name: scn.name,
        swatchStyle: { backgroundColor: scn.color },
        sensitivity: scn.sensitivity,
      })
    }
    return cols
  }, [baselineName, data.scenarios, data.sensitivity])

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
          // Header (~2.5rem) + ~5.5 body rows (~2.75rem each with the New scenario control).
          <Table maxHeight="calc(2.5rem + 5.5 * 2.75rem)" className="min-w-max">
            <TableHeader sticky>
              <TableRow className="hover:bg-transparent">
                <TableHead className="min-w-52">Lever</TableHead>
                {columns.map((col) => (
                  <TableHead key={col.id} className="min-w-24 text-right">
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
                const isNoop = noopLeverKeys?.has(key) === true
                const createLabel = meta?.label ?? key
                const createTitle = isNoop
                  ? `${createLabel} is already at its limit — improving by ${tornadoPct}% would not change the value`
                  : `New scenario with ${createLabel} improved by ${tornadoPct}%`
                return (
                  <TableRow key={key}>
                    <TableCell>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-medium">{meta?.label ?? key}</span>
                          {meta != null ? (
                            <ArchimedesDifficultyBadge
                              difficulty={clampDifficulty(meta.diff)}
                              labels={diffLabels}
                            />
                          ) : null}
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                className="size-7 shrink-0"
                                disabled={isNoop}
                                title={createTitle}
                                aria-label={`New scenario from ${createLabel}`}
                                onClick={() => onCreateScenarioFromLever(key)}
                              >
                                <PlusIcon className="size-3.5" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs">
                            {createTitle}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </TableCell>
                    {columns.map((col) => {
                      const impact = impactByCol.map.get(col.id)?.get(key)
                      const rank = impactByCol.rankByCol.get(col.id)?.get(key)
                      return (
                        <TableCell key={col.id} className="text-right text-xs tabular-nums">
                          {impact == null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              {rank != null ? <ImpactRankBadge rank={rank} /> : null}
                              <span className={cn(rank != null && 'font-semibold')}>
                                {fmt$k(impact)}
                              </span>
                            </span>
                          )}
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
