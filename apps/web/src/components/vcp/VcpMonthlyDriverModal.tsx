import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  formatPlanMonthLabel,
  isCompletedPlanMonth,
  monthKey,
  planMonthFromStartDate,
  planMonthsFromStart,
  type ArchimedesScenarioInput,
  type VcpCommittedOutputs,
  type VcpMonthlyDriverKey,
  type VcpPlanMonth,
  type VcpPlanStatus,
} from '@quiver/types'
import { useEffect, useMemo, useState } from 'react'

type Tab = 'drivers' | 'outputs'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  scenario: ArchimedesScenarioInput
  startDate: string
  projectionMonths: 12 | 24 | 36 | 60
  planStatus: VcpPlanStatus
  leverKey: VcpMonthlyDriverKey
  leverLabel: string
  goalValue: number
  hoursNull?: boolean
  initialTab?: Tab
  onChange: (next: ArchimedesScenarioInput) => void
}

const OUTPUT_FIELDS: Array<{ key: keyof VcpCommittedOutputs; label: string; hours?: boolean }> = [
  { key: 'revenuePriv', label: 'Revenue private, billed ($)' },
  { key: 'revenueTpa', label: 'Revenue TPA, billed ($)' },
  { key: 'unitsPriv', label: 'Units private, billed' },
  { key: 'unitsTpa', label: 'Units TPA, billed' },
  { key: 'newBuyersPriv', label: 'New buyers private, booked' },
  { key: 'newBuyersTpa', label: 'New buyers TPA, booked' },
  { key: 'hoursAvailable', label: 'Hours available', hours: true },
]

function outputsEditable(status: VcpPlanStatus): boolean {
  return status === 'draft' || status === 'in_review' || status === 'approved'
}

export function VcpMonthlyDriverModal({
  open,
  onOpenChange,
  scenario,
  startDate,
  projectionMonths,
  planStatus,
  leverKey,
  leverLabel,
  goalValue,
  hoursNull,
  initialTab = 'drivers',
  onChange,
}: Props) {
  const start = planMonthFromStartDate(startDate)
  const months = useMemo(
    () => (start != null ? planMonthsFromStart(start, projectionMonths) : []),
    [start, projectionMonths],
  )
  const [rampFrom, setRampFrom] = useState(String(goalValue))
  const [rampTo, setRampTo] = useState(String(goalValue))
  const [tab, setTab] = useState<Tab>(initialTab)
  const lockedCompleted = planStatus === 'active' || planStatus === 'closed'
  const canEditOutputs = outputsEditable(planStatus)

  useEffect(() => {
    if (open) {
      setTab(initialTab)
      setRampFrom(String(goalValue))
      setRampTo(String(goalValue))
    }
  }, [open, initialTab, goalValue, leverKey])

  const setDriver = (m: VcpPlanMonth, value: number) => {
    const key = monthKey(m)
    const monthly = { ...(scenario.monthly ?? {}) }
    monthly[key] = {
      ...monthly[key],
      drivers: { ...monthly[key]?.drivers, [leverKey]: value },
    }
    onChange({ ...scenario, monthly })
  }

  const setOutput = (m: VcpPlanMonth, field: keyof VcpCommittedOutputs, value: number | null) => {
    const key = monthKey(m)
    const monthly = { ...(scenario.monthly ?? {}) }
    monthly[key] = {
      ...monthly[key],
      outputs: { ...monthly[key]?.outputs, [field]: value },
    }
    onChange({ ...scenario, monthly })
  }

  const applyRamp = () => {
    const from = Number(rampFrom)
    const to = Number(rampTo)
    if (!Number.isFinite(from) || !Number.isFinite(to) || months.length < 2) return
    const monthly = { ...(scenario.monthly ?? {}) }
    months.forEach((m, i) => {
      if (isCompletedPlanMonth(m)) return
      const t = i / (months.length - 1)
      const key = monthKey(m)
      monthly[key] = {
        ...monthly[key],
        drivers: { ...monthly[key]?.drivers, [leverKey]: from + (to - from) * t },
      }
    })
    onChange({ ...scenario, monthly })
  }

  if (start == null) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Monthly schedule</DialogTitle>
            <DialogDescription>
              This plan needs a start month before months can be authored.
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    )
  }

  const outside = Object.keys(scenario.monthly ?? {}).filter((k) => {
    const [y, mo] = k.split('-').map(Number)
    return !months.some((m) => m.year === y && m.month === mo)
  }).length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton>
        <DialogHeader>
          <DialogTitle>Monthly {tab === 'drivers' ? leverLabel : 'committed targets'}</DialogTitle>
          <DialogDescription>
            Sparse overrides on this scenario. Completed-month drivers are always record.
            {lockedCompleted
              ? ' After activate, completed months cannot be edited.'
              : ' Completed-month outputs can be edited until the plan is activated.'}
            {hoursNull
              ? ' Unattributed hours have no history — leave hours uncommitted rather than 0.'
              : ''}
            {outside > 0
              ? ` ${outside} authored month(s) sit outside the current window and are ignored.`
              : ''}
          </DialogDescription>
        </DialogHeader>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={tab}
          onValueChange={(v) => {
            if (v === 'drivers' || v === 'outputs') setTab(v)
          }}
          aria-label="Monthly schedule tab"
        >
          <ToggleGroupItem value="drivers">{leverLabel}</ToggleGroupItem>
          <ToggleGroupItem value="outputs">Committed targets</ToggleGroupItem>
        </ToggleGroup>
        {tab === 'drivers' ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="ramp-from">Ramp from</Label>
                <Input
                  id="ramp-from"
                  value={rampFrom}
                  onChange={(e) => setRampFrom(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ramp-to">to</Label>
                <Input id="ramp-to" value={rampTo} onChange={(e) => setRampTo(e.target.value)} />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={applyRamp}>
                Apply linear ramp
              </Button>
            </div>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-left">
                    <th className="py-1 font-medium">Month</th>
                    <th className="py-1 font-medium">{leverLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => {
                    const key = monthKey(m)
                    const completed = isCompletedPlanMonth(m)
                    const authored = scenario.monthly?.[key]?.drivers?.[leverKey]
                    const value = typeof authored === 'number' ? authored : goalValue
                    return (
                      <tr key={key}>
                        <td className="py-1">
                          {formatPlanMonthLabel(m)}
                          {completed ? (
                            <span className="text-muted-foreground ml-1 text-xs">completed</span>
                          ) : null}
                        </td>
                        <td className="py-1">
                          <Input
                            type="number"
                            value={value}
                            disabled={completed}
                            aria-label={`${leverLabel} ${formatPlanMonthLabel(m)}`}
                            onChange={(e) => setDriver(m, Number(e.target.value))}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground text-left">
                  <th className="py-1 font-medium">Month</th>
                  {OUTPUT_FIELDS.map((f) => (
                    <th key={f.key} className="py-1 font-medium">
                      {f.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => {
                  const key = monthKey(m)
                  const completed = isCompletedPlanMonth(m)
                  const readOnly = completed ? !canEditOutputs : planStatus === 'closed'
                  const outs = scenario.monthly?.[key]?.outputs
                  return (
                    <tr key={key}>
                      <td className="whitespace-nowrap py-1">
                        {formatPlanMonthLabel(m)}
                        {completed ? (
                          <span className="text-muted-foreground ml-1 text-xs">completed</span>
                        ) : null}
                      </td>
                      {OUTPUT_FIELDS.map((f) => {
                        if (f.hours && hoursNull) {
                          return (
                            <td key={f.key} className="text-muted-foreground py-1">
                              —
                            </td>
                          )
                        }
                        const raw = outs?.[f.key]
                        const value = raw == null ? '' : String(raw)
                        return (
                          <td key={f.key} className="py-1">
                            <Input
                              type="number"
                              value={value}
                              disabled={readOnly}
                              aria-label={`${f.label} ${formatPlanMonthLabel(m)}`}
                              onChange={(e) => {
                                const n = e.target.value === '' ? null : Number(e.target.value)
                                setOutput(m, f.key, n)
                              }}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!canEditOutputs ? (
              <p className="text-muted-foreground mt-2 text-xs">
                Committed outputs for completed months are locked after activate.
              </p>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
