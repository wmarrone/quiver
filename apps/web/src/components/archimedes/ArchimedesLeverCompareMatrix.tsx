import { ArchimedesDifficultyBadge } from '@/components/archimedes/ArchimedesLeverRow'
import { ArchimedesSensitivitySection } from '@/components/archimedes/ArchimedesSensitivitySection'
import { fmt$k } from '@/components/archimedes/format'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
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
  ArchimedesSensitivityBundle,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import { ChevronDownIcon, PlusIcon } from 'lucide-react'
import { useMemo, useState, type CSSProperties } from 'react'

function clampDifficulty(diff: number): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(diff)
  if (n <= 1) return 1
  if (n >= 5) return 5
  return n as 2 | 3 | 4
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
  horizon: number
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
  onCreateScenarioFromLever: (key: ArchimedesLeverKey) => void
  /** Calculator labels Baseline; Planner labels Current Numbers. */
  mode?: 'calculator' | 'planner'
}

export function ArchimedesLeverCompareMatrix({
  data,
  tornadoPct,
  onTornadoPctChange,
  horizon,
  diffLabels,
  onCreateScenarioFromLever,
  mode = 'calculator',
}: ArchimedesLeverCompareMatrixProps) {
  const [fullOpen, setFullOpen] = useState(false)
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
    const bestByCol = new Map<string, ArchimedesLeverKey | null>()
    for (const col of columns) {
      const byKey = new Map<ArchimedesLeverKey, number>()
      let bestKey: ArchimedesLeverKey | null = null
      let bestImpact = -Infinity
      for (const row of col.sensitivity?.adjusted ?? []) {
        byKey.set(row.key, row.impact)
        if (row.impact > bestImpact) {
          bestImpact = row.impact
          bestKey = row.key
        }
      }
      map.set(col.id, byKey)
      bestByCol.set(col.id, bestKey)
    }
    return { map, bestByCol }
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
      <div className="flex flex-col gap-3">
        <div className="border-border/80 flex min-w-0 flex-col gap-2.5 rounded-xl border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h3 className="text-sm font-semibold tracking-tight">Lever impact by scenario</h3>
              <span className="text-muted-foreground text-xs">
                Effort-adjusted · best lever per column emphasized · create a scenario from a lever
              </span>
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
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="bg-background sticky left-0 z-10 min-w-52">
                      Lever
                    </TableHead>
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
                    return (
                      <TableRow key={key}>
                        <TableCell className="bg-background sticky left-0 z-10">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-xs font-medium">
                                {meta?.label ?? key}
                              </span>
                              {meta != null ? (
                                <ArchimedesDifficultyBadge
                                  difficulty={clampDifficulty(meta.diff)}
                                  labels={diffLabels}
                                />
                              ) : null}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 shrink-0 gap-1 px-2 text-xs"
                              title={`New scenario with ${meta?.label ?? key} improved by ${tornadoPct}%`}
                              aria-label={`New scenario from ${meta?.label ?? key}`}
                              onClick={() => onCreateScenarioFromLever(key)}
                            >
                              <PlusIcon className="size-3" />
                              New scenario
                            </Button>
                          </div>
                        </TableCell>
                        {columns.map((col) => {
                          const impact = impactByCol.map.get(col.id)?.get(key)
                          const isBest = impactByCol.bestByCol.get(col.id) === key
                          return (
                            <TableCell
                              key={col.id}
                              className={cn(
                                'text-right text-xs tabular-nums',
                                isBest && impact != null && 'bg-muted/60 font-semibold',
                              )}
                            >
                              {impact == null ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                fmt$k(impact)
                              )}
                            </TableCell>
                          )
                        })}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        {data.sensitivity != null ? (
          <Collapsible open={fullOpen} onOpenChange={setFullOpen}>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="gap-1 self-start">
                <ChevronDownIcon
                  className={`size-3.5 transition-transform ${fullOpen ? 'rotate-180' : ''}`}
                />
                Full sensitivity ({baselineName})
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2">
              <ArchimedesSensitivitySection
                raw={data.sensitivity.raw}
                adjusted={data.sensitivity.adjusted}
                tornadoPct={tornadoPct}
                onTornadoPctChange={onTornadoPctChange}
                horizon={horizon}
                diffLabels={diffLabels}
              />
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
