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
import { CopyIcon, PencilIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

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

/** Vertical rules that separate Demand / Capacity / Efficiency / … sections. */
function groupEdgeClass(cols: GridColumn[], index: number): string {
  const col = cols[index]
  if (col == null) return ''
  const isStart = index === 0 || cols[index - 1]?.group !== col.group
  const isEnd = index === cols.length - 1 || cols[index + 1]?.group !== col.group
  return cn(isStart && 'border-border border-l', isEnd && 'border-border border-r')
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
  mode?: 'calculator' | 'planner'
  /** Planner: levers hydrated from actuals — locked on Current Numbers, measured on Actuals. */
  lockedKeys?: ArchimedesLeverKey[]
}

type GridRow = {
  id: string
  name: string
  color: string | null
  scenario: ArchimedesScenarioInput | null
  kind: 'actuals' | 'max' | 'base' | 'scenario'
}

function LeverCell({
  targetId,
  rowName,
  col,
  value,
  max,
  changed,
  accentColor,
  disabled = false,
  readOnly = false,
  unavailable = false,
  className,
  onEditValue,
  onReset,
}: {
  targetId: string
  rowName: string
  col: GridColumn
  value: number
  max?: number
  changed: boolean
  accentColor?: string
  disabled?: boolean
  readOnly?: boolean
  unavailable?: boolean
  className?: string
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
    changed && accentColor != null && !disabled && !readOnly
      ? { borderColor: accentColor, boxShadow: `inset 0 0 0 1px ${accentColor}` }
      : undefined

  if (disabled || unavailable) {
    return (
      <TableCell className={cn('text-muted-foreground p-1.5 text-center text-xs', className)}>
        —
      </TableCell>
    )
  }

  if (readOnly) {
    return (
      <TableCell className={cn('p-1.5', className)}>
        <span
          className="text-muted-foreground block h-7 w-[4.75rem] px-1.5 text-right text-xs tabular-nums leading-7"
          aria-label={`${def.label} for ${rowName}`}
        >
          {cellNumber(value, def.step)}
        </span>
      </TableCell>
    )
  }

  return (
    <TableCell className={cn('p-1.5', className)}>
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
              aria-label={`${def.label} for ${rowName}`}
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
  mode = 'calculator',
  lockedKeys,
}: ArchimedesScenarioGridProps) {
  const isPlanner = mode === 'planner'
  const lockedKeySet = lockedKeys != null ? new Set(lockedKeys) : null
  const baselineName = isPlanner ? 'Current Numbers' : 'Baseline'

  const rows: GridRow[] = isPlanner
    ? [
        { id: 'actuals', name: 'Current Actuals', color: null, scenario: null, kind: 'actuals' },
        { id: 'max', name: 'Max Utilization', color: null, scenario: null, kind: 'max' },
        { id: 'base', name: baselineName, color: null, scenario: null, kind: 'base' },
        ...scenarios.map(
          (s): GridRow => ({
            id: s.id,
            name: s.name,
            color: s.color,
            scenario: s,
            kind: 'scenario',
          }),
        ),
      ]
    : [
        { id: 'base', name: baselineName, color: null, scenario: null, kind: 'base' },
        ...scenarios.map(
          (s): GridRow => ({
            id: s.id,
            name: s.name,
            color: s.color,
            scenario: s,
            kind: 'scenario',
          }),
        ),
      ]

  const rowTpaOn = (row: GridRow) => resolveInputs(base, row.scenario).tpaEnabled !== false

  // Keep TPA lever columns visible if any row models TPA patients.
  const showTpaColumns = rows.some((r) => rowTpaOn(r))
  const columns = useMemo(() => buildColumns(showTpaColumns), [showTpaColumns])
  const spans = useMemo(() => groupSpans(columns), [columns])
  const [editingNameId, setEditingNameId] = useState<string | null>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingNameId == null) return
    nameInputRef.current?.focus()
    nameInputRef.current?.select()
  }, [editingNameId])

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h3 className="text-base font-semibold tracking-tight sm:text-lg">Scenario inputs</h3>
          <p className="text-muted-foreground text-xs">
            Select a Baseline or scenario row as the copy source for new scenarios from levers.
          </p>
        </div>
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
              <TableHead
                rowSpan={2}
                className="border-border h-8 w-16 border-r px-1.5 align-bottom text-xs font-medium"
              >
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
                  className="text-muted-foreground border-border h-7 border-b-0 border-l border-r px-2 text-center text-[10px] font-semibold uppercase tracking-wide"
                >
                  {g.group}
                </TableHead>
              ))}
              <TableHead
                rowSpan={2}
                className="bg-background border-border sticky right-0 z-30 w-20 border-l align-bottom"
              >
                Actions
              </TableHead>
            </TableRow>
            <TableRow className="hover:bg-transparent">
              {columns.map((col, colIndex) => {
                const key = col.kind === 'lever' ? col.key : 'usedHours'
                const fullLabel =
                  col.kind === 'lever'
                    ? ARCHIMEDES_LEVER_DEFINITION_BY_KEY[col.key].label
                    : 'Provider hours used'
                return (
                  <TableHead
                    key={key}
                    className={cn(
                      'h-8 px-1.5 text-xs font-medium',
                      groupEdgeClass(columns, colIndex),
                    )}
                  >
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
              const isSystem = row.kind === 'actuals' || row.kind === 'max'
              const isBase = row.kind === 'base'
              const isScenario = row.kind === 'scenario'
              const rowReadOnly = isSystem
              const inputs =
                row.kind === 'max'
                  ? { ...base, usedHours: Math.max(0, base.availableHours) }
                  : resolveInputs(base, row.scenario)
              const active = activeId === row.id
              const tpaOn = inputs.tpaEnabled !== false
              const tpaChanged =
                isScenario && row.scenario != null && 'tpaEnabled' in row.scenario.vals
              const swatchClass =
                row.kind === 'max'
                  ? 'bg-forest-600'
                  : row.kind === 'actuals' || row.kind === 'base'
                    ? 'bg-foreground'
                    : undefined

              return (
                <TableRow
                  key={row.id}
                  data-state={active ? 'selected' : undefined}
                  className={cn('cursor-pointer', active && 'bg-muted/60')}
                  onClick={() => onActiveIdChange(row.id)}
                >
                  <TableCell className="bg-card sticky left-0 z-10 border-r p-1.5">
                    <div className="flex items-center gap-2">
                      {isScenario ? (
                        <ArchimedesScenarioColorPicker
                          color={row.color!}
                          onColorChange={(c) => onChangeScenarioColor(row.id, c)}
                          label={row.name}
                        />
                      ) : (
                        <span
                          className={cn('size-2.5 shrink-0 rounded-full', swatchClass)}
                          aria-hidden
                        />
                      )}
                      {isScenario ? (
                        editingNameId === row.id ? (
                          <Input
                            ref={nameInputRef}
                            className="h-7 min-w-0 flex-1 px-1.5 text-xs font-medium"
                            value={row.name}
                            aria-label="Scenario name"
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => onRenameScenario(row.id, e.target.value)}
                            onBlur={() => setEditingNameId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') {
                                e.preventDefault()
                                setEditingNameId(null)
                              }
                            }}
                          />
                        ) : (
                          <div className="flex min-w-0 flex-1 items-center gap-0.5">
                            <span className="truncate text-sm font-medium">{row.name}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="size-6 shrink-0"
                              title="Rename scenario"
                              aria-label={`Rename ${row.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditingNameId(row.id)
                              }}
                            >
                              <PencilIcon className="size-3" />
                            </Button>
                          </div>
                        )
                      ) : (
                        <span className="text-sm font-medium">{row.name}</span>
                      )}
                      {active && (row.kind === 'base' || row.kind === 'scenario') ? (
                        <span className="bg-primary text-primary-foreground rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                          Copy source
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="border-border border-r p-1.5">
                    <div className="flex items-center gap-1">
                      <Checkbox
                        id={`grid-tpa-${row.id}`}
                        checked={tpaOn}
                        disabled={rowReadOnly}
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
                  {columns.map((col, colIndex) => {
                    const editKey: LeverEditKey = col.kind === 'lever' ? col.key : 'usedHours'
                    const isTpaLever = col.kind === 'lever' && TPA_KEY_SET.has(col.key)
                    const value =
                      col.kind === 'lever'
                        ? (inputs[col.key] as number)
                        : Math.min(
                            Math.max(0, inputs.usedHours || 0),
                            Math.max(0, inputs.availableHours || 0),
                          )
                    const changed =
                      isScenario && row.scenario != null && editKey in row.scenario.vals
                    const leverKey = col.kind === 'lever' ? col.key : null
                    const lockedOnBase =
                      isBase &&
                      lockedKeySet != null &&
                      ((leverKey != null && lockedKeySet.has(leverKey)) ||
                        (col.kind === 'usedHours' && lockedKeySet.has('availableHours')))
                    const unavailableOnActuals =
                      row.kind === 'actuals' &&
                      lockedKeySet != null &&
                      leverKey != null &&
                      !lockedKeySet.has(leverKey)
                    return (
                      <LeverCell
                        key={col.kind === 'lever' ? col.key : 'usedHours'}
                        targetId={row.id}
                        rowName={row.name}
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
                        readOnly={rowReadOnly || lockedOnBase}
                        unavailable={unavailableOnActuals}
                        className={groupEdgeClass(columns, colIndex)}
                        onEditValue={onEditValue}
                        onReset={changed ? () => onResetScenarioVal(row.id, editKey) : undefined}
                      />
                    )
                  })}
                  <TableCell className="bg-card sticky right-0 z-10 border-l p-1.5">
                    {!isScenario ? (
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
