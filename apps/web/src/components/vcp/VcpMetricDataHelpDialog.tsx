import {
  buildVcpMetricDataHelpRows,
  type VcpMetricDataHelpRow,
} from '@/components/vcp/vcpMetricDataHelpContent'
import {
  buildVcpFactDataHelpRows,
  type VcpFactDataHelpRow,
} from '@/components/vcp/vcpFactDataHelpContent'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { cn } from '@quiver/core-ui/lib/utils'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useMemo, useState } from 'react'

type VcpMetricDataHelpDialogProps = {
  actuals: VcpPlannerActualsResponse | null
  className?: string
}

function HelpTable({ rows }: { rows: VcpMetricDataHelpRow[] }) {
  return (
    <div className="border-border bg-card overflow-hidden rounded-lg border">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th
              scope="col"
              className="border-border text-muted-foreground w-[16%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Metric
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[34%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Current
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[22%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Potential (DA VINCI)
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground px-3 py-2.5 text-left text-xs font-medium"
            >
              Goal
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.field} className="border-border border-b last:border-b-0">
              <td className="max-w-0 whitespace-normal break-words px-3 py-3 align-top font-medium">
                {row.metricLabel}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.actual}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.potential}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.goal}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function FactHelpTable({ rows }: { rows: VcpFactDataHelpRow[] }) {
  return (
    <div className="border-border bg-card overflow-hidden rounded-lg border">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th
              scope="col"
              className="border-border text-muted-foreground w-[18%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Fact
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[41%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Cohort
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground px-3 py-2.5 text-left text-xs font-medium"
            >
              Count
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.field} className="border-border border-b last:border-b-0">
              <td className="max-w-0 whitespace-normal break-words px-3 py-3 align-top font-medium">
                {row.label}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.cohort}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.count}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function VcpMetricDataHelpDialog({ actuals, className }: VcpMetricDataHelpDialogProps) {
  const [open, setOpen] = useState(false)
  const rows = useMemo(() => buildVcpMetricDataHelpRows(actuals), [actuals])
  const factRows = useMemo(() => buildVcpFactDataHelpRows(actuals), [actuals])

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className={cn('text-muted-foreground shrink-0', className)}
        onClick={() => setOpen(true)}
        aria-label="Help: metric data sources"
        title="Metric data sources"
      >
        <CircleHelp className="size-4" aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,800px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>Metric data sources</DialogTitle>
            <DialogDescription className="text-pretty break-words">
              What each VCP Planner data point includes. Org-hydrated values load for the selected
              window; three fields accept manual entry for equilibrium. Potential (DA VINCI) will
              show comparable-clinic benchmarks when that dataset is available. Goals are manual
              only and not saved.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-4">
            <div className="space-y-6">
              <HelpTable rows={rows} />
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Underlying facts</h3>
                <p className="text-muted-foreground text-sm">
                  Cohort definitions used to compute planner metrics. Values appear on the planner
                  API response under <code className="text-xs">facts</code>.
                </p>
                <FactHelpTable rows={factRows} />
              </div>
            </div>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
