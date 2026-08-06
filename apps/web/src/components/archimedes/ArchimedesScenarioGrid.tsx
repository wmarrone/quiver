import { ArchimedesScenarioColorPicker } from '@/components/archimedes/ArchimedesScenarioColorPicker'
import { ArchimedesTrendButton } from '@/components/archimedes/ArchimedesTrendButton'
import {
  ARCHIMEDES_TREND_DEFINITIONS,
  isArchimedesLeverTrendKey,
  type ArchimedesTrendMetricKey,
} from '@/components/archimedes/archimedesTrends'
import { archimedesBaselineLabel } from '@/components/archimedes/archimedesBaselineLabel'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
  type TableEdge,
} from '@quiver/core-ui/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { groupEdge, groupSpans } from '@quiver/core-ui/lib/tableGroups'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesInputs,
  ArchimedesLeverGroup,
  ArchimedesLeverKey,
  ArchimedesPulledKey,
  ArchimedesScenarioInput,
  VcpPlannerActualsResponse,
} from '@quiver/types'
import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  ARCHIMEDES_LEVER_GROUPS,
  ARCHIMEDES_LEVER_ROWS,
  ARCHIMEDES_TPA_LEVER_KEYS,
} from '@quiver/types'
import { CopyIcon, PencilIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'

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
  onAddScenario: () => void
  onDeleteScenario: (id: string) => void
  onDuplicateScenario: (id: string) => void
  onRenameScenario: (id: string, name: string) => void
  onChangeScenarioColor: (id: string, color: string) => void
  onEditValue: (targetId: string, key: LeverEditKey, value: number | boolean) => void
  onResetScenarioVal: (id: string, key: LeverEditKey) => void
  simFetching?: boolean
  mode?: 'calculator' | 'planner'
  /** Planner: measured levers (plus usedHours) locked on Current Actuals. */
  lockedKeys?: ArchimedesPulledKey[]
  /** Planner: Max Utilization row inputs with scaled demand from the sim result. */
  maxUtilizationInputs?: ArchimedesInputs | null
  /** Ref to the Scenario inputs header strip (for dock peek measurement). */
  headerRef?: Ref<HTMLDivElement>
  /** Extra controls rendered before the "Scenario inputs" heading. */
  headerActions?: ReactNode
  /** Planner actuals — enables trend chart buttons on lever column headers. */
  actuals?: VcpPlannerActualsResponse | null
  onTrendOpen?: (key: ArchimedesTrendMetricKey) => void
}

type GridRow = {
  id: string
  name: string
  color: string | null
  scenario: ArchimedesScenarioInput | null
  kind: 'max' | 'base' | 'scenario'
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
  edge,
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
  edge?: TableEdge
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
      <TableCell size="compact" edge={edge} align="center" className="text-muted-foreground">
        —
      </TableCell>
    )
  }

  if (readOnly) {
    return (
      <TableCell size="compact" edge={edge}>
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
    <TableCell size="compact" edge={edge}>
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
  maxUtilizationInputs = null,
  headerRef,
  headerActions,
  actuals = null,
  onTrendOpen,
}: ArchimedesScenarioGridProps) {
  const isPlanner = mode === 'planner'
  const lockedKeySet = lockedKeys != null ? new Set(lockedKeys) : null
  const baselineName = archimedesBaselineLabel(mode)

  const rows: GridRow[] = isPlanner
    ? [
        { id: 'base', name: baselineName, color: null, scenario: null, kind: 'base' },
        { id: 'max', name: 'Max Utilization', color: null, scenario: null, kind: 'max' },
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
  const spans = useMemo(() => groupSpans(columns, (c) => c.group), [columns])
  const [editingNameId, setEditingNameId] = useState<string | null>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingNameId == null) return
    nameInputRef.current?.focus()
    nameInputRef.current?.select()
  }, [editingNameId])

  return (
    <div className="flex flex-col gap-2">
      <div ref={headerRef} className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {headerActions}
          <h3 className="text-base font-semibold tracking-tight sm:text-lg">Scenario inputs</h3>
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

      <Table maxHeight="min(36vh, 22rem)" className="min-w-max">
        <TableHeader sticky>
          <TableRow className="hover:bg-transparent">
            <TableHead rowSpan={2} sticky="left" size="compact" className="min-w-44 align-bottom">
              Scenario
            </TableHead>
            <TableHead rowSpan={2} size="compact" edge="end" className="w-16 align-bottom">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="cursor-default">TPA</span>
                </TooltipTrigger>
                <TooltipContent>See TPA patients for this scenario</TooltipContent>
              </Tooltip>
            </TableHead>
            {spans.map((g) => (
              <TableGroupHead key={g.group} colSpan={g.span}>
                {g.group}
              </TableGroupHead>
            ))}
            <TableHead rowSpan={2} sticky="right" size="compact" className="w-20 align-bottom">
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
              const trendKey =
                col.kind === 'lever' && isArchimedesLeverTrendKey(col.key) ? col.key : null
              const trendDef = trendKey != null ? ARCHIMEDES_TREND_DEFINITIONS[trendKey] : null
              const showTrend =
                trendKey != null &&
                trendDef != null &&
                actuals != null &&
                onTrendOpen != null &&
                trendDef.hasSeries(actuals)
              return (
                <TableHead
                  key={key}
                  size="compact"
                  edge={groupEdge(columns, colIndex, (c) => c.group)}
                >
                  <span className="inline-flex items-center gap-0.5">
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
                    {showTrend && trendKey != null && trendDef != null ? (
                      <ArchimedesTrendButton
                        onClick={() => onTrendOpen(trendKey)}
                        ariaLabel={trendDef.ariaLabel}
                      />
                    ) : null}
                  </span>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const isSystem = row.kind === 'max'
            const isBase = row.kind === 'base'
            const isScenario = row.kind === 'scenario'
            const rowReadOnly = isSystem
            const inputs =
              row.kind === 'max'
                ? (maxUtilizationInputs ?? {
                    ...base,
                    usedHours: Math.max(0, base.availableHours),
                  })
                : resolveInputs(base, row.scenario)
            const tpaOn = inputs.tpaEnabled !== false
            const tpaChanged =
              isScenario && row.scenario != null && 'tpaEnabled' in row.scenario.vals
            const swatchClass =
              row.kind === 'max'
                ? 'bg-forest-600'
                : row.kind === 'base'
                  ? 'bg-foreground'
                  : undefined

            return (
              <TableRow key={row.id} className="group">
                <TableCell sticky="left" size="compact" className="bg-card group-hover:bg-muted/50">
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
                          <span className="truncate text-sm font-medium" title={row.name}>
                            {row.name}
                          </span>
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
                  </div>
                </TableCell>
                <TableCell size="compact" edge="end">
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
                  const changed = isScenario && row.scenario != null && editKey in row.scenario.vals
                  const leverKey = col.kind === 'lever' ? col.key : null
                  const lockedOnBase =
                    isBase &&
                    lockedKeySet != null &&
                    ((leverKey != null && lockedKeySet.has(leverKey)) ||
                      (col.kind === 'usedHours' && lockedKeySet.has('usedHours')))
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
                      unavailable={false}
                      edge={groupEdge(columns, colIndex, (c) => c.group)}
                      onEditValue={onEditValue}
                      onReset={changed ? () => onResetScenarioVal(row.id, editKey) : undefined}
                    />
                  )
                })}
                <TableCell
                  sticky="right"
                  size="compact"
                  className="bg-card group-hover:bg-muted/50"
                >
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
      </Table>
    </div>
  )
}
