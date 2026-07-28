import { ArchimedesScenarioColorPicker } from '@/components/archimedes/ArchimedesScenarioColorPicker'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesInputs,
  ArchimedesLeverGroup,
  ArchimedesLeverKey,
  ArchimedesScenarioInput,
} from '@quiver/types'
import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  ARCHIMEDES_LEVER_GROUPS,
  ARCHIMEDES_LEVER_ROWS,
  ARCHIMEDES_TPA_LEVER_KEYS,
} from '@quiver/types'
import { CopyIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { useMemo, type CSSProperties } from 'react'

type LeverEditKey = ArchimedesLeverKey | 'tpaEnabled' | 'usedHours'

type GridColumn =
  | { kind: 'lever'; key: ArchimedesLeverKey; group: ArchimedesLeverGroup; shortLabel: string }
  | { kind: 'usedHours'; group: 'Capacity'; shortLabel: string }

const SHORT_LABELS: Partial<Record<ArchimedesLeverKey | 'usedHours', string>> = {
  availNew: 'New private',
  tpaNew: 'New TPA',
  availableHours: 'Hrs avail',
  usedHours: 'Hrs used',
  timeNewHelped: 'Time helped',
  tpaTimeHelped: 'TPA time',
  timeNewNotHelped: 'Time not helped',
  timeOnExisting: 'Time existing',
  closeRate: 'Close %',
  tpaCloseRate: 'TPA fit %',
  atp: 'ATP $',
  tpaFitFee: 'TPA fee $',
  tpaAddlRevenue: 'TPA add-on $',
  repurchaseRate: 'Repurchase %',
  declineRate: 'Decline %',
  activeDatabase: 'Database',
}

const TPA_KEY_SET = new Set<string>(ARCHIMEDES_TPA_LEVER_KEYS)

function buildColumns(tpaOn: boolean): GridColumn[] {
  const cols: GridColumn[] = []
  for (const group of ARCHIMEDES_LEVER_GROUPS) {
    if (group === 'Capacity') {
      cols.push({
        kind: 'lever',
        key: 'availableHours',
        group,
        shortLabel: SHORT_LABELS.availableHours ?? 'Hrs avail',
      })
      cols.push({
        kind: 'usedHours',
        group,
        shortLabel: SHORT_LABELS.usedHours ?? 'Hrs used',
      })
      continue
    }
    for (const row of ARCHIMEDES_LEVER_ROWS[group]) {
      if (row.privateKey != null) {
        cols.push({
          kind: 'lever',
          key: row.privateKey,
          group,
          shortLabel: SHORT_LABELS[row.privateKey] ?? row.privateKey,
        })
      }
      if (tpaOn && row.tpaKey != null) {
        cols.push({
          kind: 'lever',
          key: row.tpaKey,
          group,
          shortLabel: SHORT_LABELS[row.tpaKey] ?? row.tpaKey,
        })
      }
    }
  }
  return cols
}

function groupSpans(cols: GridColumn[]): { group: ArchimedesLeverGroup; span: number }[] {
  const out: { group: ArchimedesLeverGroup; span: number }[] = []
  for (const col of cols) {
    const last = out[out.length - 1]
    if (last != null && last.group === col.group) {
      last.span += 1
    } else {
      out.push({ group: col.group, span: 1 })
    }
  }
  return out
}

function resolveInputs(
  base: ArchimedesInputs,
  scenario: ArchimedesScenarioInput | null,
): ArchimedesInputs {
  if (scenario == null) return base
  return { ...base, ...scenario.vals } as ArchimedesInputs
}

function cellNumber(value: number, step: number): string {
  if (step >= 1) return String(Math.round(value))
  const decimals = step.toString().includes('.') ? (step.toString().split('.')[1]?.length ?? 1) : 1
  return value.toFixed(decimals)
}

export type ArchimedesScenarioGridProps = {
  base: ArchimedesInputs
  scenarios: ArchimedesScenarioInput[]
  activeId: string
  onActiveIdChange: (id: string) => void
  onAddScenario: () => void
  onDeleteScenario: (id: string) => void
  onDuplicateScenario: (id: string) => void
  onRenameScenario: (id: string, name: string) => void
  onChangeScenarioColor: (id: string, color: string) => void
  onEditValue: (targetId: string, key: LeverEditKey, value: number | boolean) => void
  onResetScenarioVal: (id: string, key: LeverEditKey) => void
  simFetching?: boolean
}

function LeverCell({
  targetId,
  col,
  value,
  max,
  changed,
  accentColor,
  disabled = false,
  onEditValue,
  onReset,
}: {
  targetId: string
  col: GridColumn
  value: number
  max?: number
  changed: boolean
  accentColor?: string
  disabled?: boolean
  onEditValue: (targetId: string, key: LeverEditKey, value: number | boolean) => void
  onReset?: () => void
}) {
  const def =
    col.kind === 'lever'
      ? ARCHIMEDES_LEVER_DEFINITION_BY_KEY[col.key]
      : {
          key: 'usedHours' as const,
          label: 'Provider hours used',
          unit: 'hrs / month',
          min: 0,
          max: 400,
          step: 1,
          help: 'Provider hours currently used for patient care each month.',
        }
  const editKey: LeverEditKey = col.kind === 'lever' ? col.key : 'usedHours'
  const effectiveMax = max ?? def.max
  const accentStyle: CSSProperties | undefined =
    changed && accentColor != null && !disabled
      ? { borderColor: accentColor, boxShadow: `inset 0 0 0 1px ${accentColor}` }
      : undefined

  if (disabled) {
    return <TableCell className="text-muted-foreground p-1.5 text-center text-xs">—</TableCell>
  }

  return (
    <TableCell className="p-1.5">
      <div className="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Input
              type="number"
              className={cn(
                'h-7 w-[4.75rem] px-1.5 text-right text-xs tabular-nums',
                changed && 'border-2',
              )}
              style={accentStyle}
              value={cellNumber(value, def.step)}
              min={def.min}
              max={effectiveMax}
              step={def.step}
              aria-label={`${def.label} for ${targetId === 'base' ? 'Baseline' : targetId}`}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const next = e.target.valueAsNumber
                if (Number.isNaN(next)) return
                const clamped = Math.min(effectiveMax, Math.max(def.min, next))
                onEditValue(targetId, editKey, clamped)
              }}
            />
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            <p className="font-medium">
              {def.label} <span className="text-muted-foreground font-normal">({def.unit})</span>
            </p>
            <p className="text-muted-foreground mt-1 text-xs">{def.help}</p>
          </TooltipContent>
        </Tooltip>
        {changed && onReset != null ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-6 shrink-0"
            title="Reset to baseline"
            aria-label={`Reset ${def.label} to baseline`}
            onClick={(e) => {
              e.stopPropagation()
              onReset()
            }}
          >
            <RotateCcwIcon
              className="size-3"
              style={accentColor ? { color: accentColor } : undefined}
            />
          </Button>
        ) : null}
      </div>
    </TableCell>
  )
}

export function ArchimedesScenarioGrid({
  base,
  scenarios,
  activeId,
  onActiveIdChange,
  onAddScenario,
  onDeleteScenario,
  onDuplicateScenario,
  onRenameScenario,
  onChangeScenarioColor,
  onEditValue,
  onResetScenarioVal,
  simFetching = false,
}: ArchimedesScenarioGridProps) {
  const rows: {
    id: string
    name: string
    color: string | null
    scenario: ArchimedesScenarioInput | null
  }[] = [
    { id: 'base', name: 'Baseline', color: null, scenario: null },
    ...scenarios.map((s) => ({ id: s.id, name: s.name, color: s.color, scenario: s })),
  ]

  const rowTpaOn = (scenario: ArchimedesScenarioInput | null) =>
    resolveInputs(base, scenario).tpaEnabled !== false

  // Keep TPA lever columns visible if any row models TPA patients.
  const showTpaColumns = rows.some((r) => rowTpaOn(r.scenario))
  const columns = useMemo(() => buildColumns(showTpaColumns), [showTpaColumns])
  const spans = useMemo(() => groupSpans(columns), [columns])

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          Inputs stay docked at the bottom — select a row to focus the chart above. TPA is per
          scenario.
        </p>
        <div className="flex items-center gap-2">
          {simFetching ? <Spinner className="text-muted-foreground size-4" /> : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-dashed"
            onClick={onAddScenario}
          >
            + Add scenario
          </Button>
        </div>
      </div>

      <div className="bg-card border-border max-h-[min(36vh,22rem)] overflow-auto rounded-lg border shadow-sm">
        <table className="w-full min-w-max caption-bottom text-sm">
          <TableHeader className="bg-background sticky top-0 z-20">
            <TableRow className="hover:bg-transparent">
              <TableHead
                rowSpan={2}
                className="bg-background sticky left-0 z-30 min-w-[11rem] border-r align-bottom"
              >
                Scenario
              </TableHead>
              <TableHead rowSpan={2} className="h-8 w-16 px-1.5 align-bottom text-xs font-medium">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-default">TPA</span>
                  </TooltipTrigger>
                  <TooltipContent>See TPA patients for this scenario</TooltipContent>
                </Tooltip>
              </TableHead>
              {spans.map((g) => (
                <TableHead
                  key={g.group}
                  colSpan={g.span}
                  className="text-muted-foreground h-7 border-b-0 px-2 text-center text-[10px] font-semibold uppercase tracking-wide"
                >
                  {g.group}
                </TableHead>
              ))}
              <TableHead
                rowSpan={2}
                className="bg-background sticky right-0 z-30 w-20 border-l align-bottom"
              >
                Actions
              </TableHead>
            </TableRow>
            <TableRow className="hover:bg-transparent">
              {columns.map((col) => {
                const key = col.kind === 'lever' ? col.key : 'usedHours'
                const fullLabel =
                  col.kind === 'lever'
                    ? ARCHIMEDES_LEVER_DEFINITION_BY_KEY[col.key].label
                    : 'Provider hours used'
                return (
                  <TableHead key={key} className="h-8 px-1.5 text-xs font-medium">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className={cn('cursor-default', TPA_KEY_SET.has(key) && 'text-primary')}
                        >
                          {col.shortLabel}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>{fullLabel}</TooltipContent>
                    </Tooltip>
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const inputs = resolveInputs(base, row.scenario)
              const active = activeId === row.id
              const isBase = row.id === 'base'
              const tpaOn = inputs.tpaEnabled !== false
              const tpaChanged =
                !isBase && row.scenario != null && 'tpaEnabled' in row.scenario.vals
              return (
                <TableRow
                  key={row.id}
                  data-state={active ? 'selected' : undefined}
                  className={cn('cursor-pointer', active && 'bg-muted/60')}
                  onClick={() => onActiveIdChange(row.id)}
                >
                  <TableCell className="bg-card sticky left-0 z-10 border-r p-1.5">
                    <div className="flex items-center gap-2">
                      {isBase ? (
                        <span
                          className="bg-foreground size-2.5 shrink-0 rounded-full"
                          aria-hidden
                        />
                      ) : (
                        <ArchimedesScenarioColorPicker
                          color={row.color!}
                          onColorChange={(c) => onChangeScenarioColor(row.id, c)}
                          label={row.name}
                        />
                      )}
                      {isBase ? (
                        <span className="text-sm font-medium">{row.name}</span>
                      ) : (
                        <Input
                          className="h-7 min-w-0 flex-1 px-1.5 text-xs font-medium"
                          value={row.name}
                          aria-label="Scenario name"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onRenameScenario(row.id, e.target.value)}
                        />
                      )}
                      {active ? (
                        <span className="bg-primary text-primary-foreground rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                          Active
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="p-1.5">
                    <div className="flex items-center gap-1">
                      <Checkbox
                        id={`grid-tpa-${row.id}`}
                        checked={tpaOn}
                        aria-label={`See TPA patients for ${row.name}`}
                        onClick={(e) => e.stopPropagation()}
                        onCheckedChange={(checked) =>
                          onEditValue(row.id, 'tpaEnabled', checked === true)
                        }
                      />
                      {tpaChanged ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-6 shrink-0"
                          title="Reset TPA to baseline"
                          aria-label={`Reset TPA for ${row.name} to baseline`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onResetScenarioVal(row.id, 'tpaEnabled')
                          }}
                        >
                          <RotateCcwIcon
                            className="size-3"
                            style={row.color ? { color: row.color } : undefined}
                          />
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                  {columns.map((col) => {
                    const editKey: LeverEditKey = col.kind === 'lever' ? col.key : 'usedHours'
                    const isTpaLever = col.kind === 'lever' && TPA_KEY_SET.has(col.key)
                    const value =
                      col.kind === 'lever'
                        ? (inputs[col.key] as number)
                        : Math.min(
                            Math.max(0, inputs.usedHours || 0),
                            Math.max(0, inputs.availableHours || 0),
                          )
                    const changed = !isBase && row.scenario != null && editKey in row.scenario.vals
                    return (
                      <LeverCell
                        key={col.kind === 'lever' ? col.key : 'usedHours'}
                        targetId={row.id}
                        col={col}
                        value={value}
                        max={
                          col.kind === 'usedHours'
                            ? Math.max(0, inputs.availableHours || 0)
                            : undefined
                        }
                        changed={changed}
                        accentColor={row.color ?? undefined}
                        disabled={isTpaLever && !tpaOn}
                        onEditValue={onEditValue}
                        onReset={changed ? () => onResetScenarioVal(row.id, editKey) : undefined}
                      />
                    )
                  })}
                  <TableCell className="bg-card sticky right-0 z-10 border-l p-1.5">
                    {isBase ? (
                      <span className="text-muted-foreground text-xs">—</span>
                    ) : (
                      <div className="flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-7"
                          title="Duplicate scenario"
                          aria-label={`Duplicate ${row.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onDuplicateScenario(row.id)
                          }}
                        >
                          <CopyIcon className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-7"
                          title="Delete scenario"
                          aria-label={`Delete ${row.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteScenario(row.id)
                          }}
                        >
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </table>
      </div>
    </div>
  )
}
