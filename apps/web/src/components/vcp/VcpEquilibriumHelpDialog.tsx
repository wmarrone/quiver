import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import {
  VCP_EQUILIBRIUM_HELP_SECTIONS,
  type VcpEquilibriumHelpSection,
  type VcpEquilibriumHelpTableRow,
  type VcpEquilibriumHelpTechnicalRow,
} from '@/components/vcp/vcpEquilibriumHelpContent'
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
import { computeVcpEquilibriumProjection, type VcpCalculatorMetrics } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useMemo, useState } from 'react'

type VcpEquilibriumHelpDialogProps = {
  metrics: VcpCalculatorMetrics
  className?: string
}

function InputHelpTable({ rows }: { rows: readonly VcpEquilibriumHelpTableRow[] }) {
  return (
    <div className="border-border bg-card overflow-hidden rounded-lg border">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th
              scope="col"
              className="border-border text-muted-foreground w-[22%] px-3 py-2.5 text-left text-xs font-medium"
            >
              VCP card
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground px-3 py-2.5 text-left text-xs font-medium"
            >
              Description
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[18%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Units
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-border border-b last:border-b-0">
              <td className="max-w-0 whitespace-normal break-words px-3 py-3 align-top font-medium">
                {row.label}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.description}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.detail ?? '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TechnicalHelpTable({ rows }: { rows: readonly VcpEquilibriumHelpTechnicalRow[] }) {
  return (
    <div className="border-border bg-card overflow-hidden rounded-lg border">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th
              scope="col"
              className="border-border text-muted-foreground w-[8%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Symbol
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[28%] px-3 py-2.5 text-left text-xs font-medium"
            >
              Meaning
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground w-[22%] px-3 py-2.5 text-left text-xs font-medium"
            >
              VCP field
            </th>
            <th
              scope="col"
              className="border-border text-muted-foreground px-3 py-2.5 text-left text-xs font-medium"
            >
              Transform
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.symbol} className="border-border border-b last:border-b-0">
              <td className="px-3 py-3 align-top font-mono text-sm font-medium">{row.symbol}</td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.meaning}
              </td>
              <td className="max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm font-medium">
                {row.vcpField}
              </td>
              <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                {row.transform}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function HelpSection({ section }: { section: VcpEquilibriumHelpSection }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{section.heading}</h3>
      {section.paragraphs.map((paragraph, index) => (
        <p key={index} className="text-muted-foreground text-sm leading-relaxed">
          {paragraph}
        </p>
      ))}
      {'table' in section && section.table != null ? <InputHelpTable rows={section.table} /> : null}
      {'technicalTable' in section && section.technicalTable != null ? (
        <TechnicalHelpTable rows={section.technicalTable} />
      ) : null}
      {'formula' in section && section.formula != null ? (
        <pre className="bg-muted/40 overflow-x-auto rounded-md p-3 font-mono text-sm leading-relaxed">
          {section.formula}
        </pre>
      ) : null}
    </section>
  )
}

function regimeLabel(regime: 'at-or-above-critical' | 'below-critical'): string {
  return regime === 'at-or-above-critical' ? 'Capacity-bound' : 'Demand-bound'
}

function LiveCalculationSection({ metrics }: { metrics: VcpCalculatorMetrics }) {
  const projection = useMemo(() => computeVcpEquilibriumProjection(metrics), [metrics])

  if (projection === null) {
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Your current calculation</h3>
        <p className="text-muted-foreground text-sm leading-relaxed">
          Fill all nine equilibrium Actual values (AV NEW ACT, AVAILABLE HOURS, TIME NEW HELPED,
          TIME NEW NOT HELPED, TIME ON EXISTING, CLOSE, DECLINE, ATP, and REP) to see live results
          here. Use <span className="text-foreground font-medium">Load sample data</span> to
          populate them quickly.
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">Your current calculation</h3>
      <div className="border-border bg-card overflow-hidden rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <tbody>
            <tr className="border-border border-b">
              <td className="text-muted-foreground px-3 py-2.5 font-medium">Regime</td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {regimeLabel(projection.regime)}
              </td>
            </tr>
            <tr className="border-border border-b">
              <td className="text-muted-foreground px-3 py-2.5 font-medium">
                Critical threshold (ν̃)
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {formatVcpValue('number', projection.criticalAvailableNew)}
              </td>
            </tr>
            <tr className="border-border border-b">
              <td className="text-muted-foreground px-3 py-2.5 font-medium">
                Monthly equilibrium (R*)
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {formatVcpValue('currency', projection.monthlyReward)}
              </td>
            </tr>
            <tr className="border-border border-b">
              <td className="text-muted-foreground px-3 py-2.5 font-medium">
                Annual revenue (DA VINCI)
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {formatVcpValue('currency', projection.annualRevenue)}
              </td>
            </tr>
            <tr>
              <td className="text-muted-foreground px-3 py-2.5 font-medium">Revenue / hour</td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {projection.revenuePerHour === null
                  ? '—'
                  : formatVcpValue('currency', projection.revenuePerHour)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function VcpEquilibriumHelpDialog({ metrics, className }: VcpEquilibriumHelpDialogProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className={cn('text-muted-foreground shrink-0', className)}
        onClick={() => setOpen(true)}
        aria-label="Help: equilibrium projection"
        title="Equilibrium projection help"
      >
        <CircleHelp className="size-4" aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,800px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>Equilibrium projection (DA VINCI)</DialogTitle>
            <DialogDescription className="text-pretty break-words">
              How the VCP Calculator turns your monthly operating inputs into projected revenue.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-4">
            <div className="space-y-6">
              {VCP_EQUILIBRIUM_HELP_SECTIONS.map((section) => (
                <HelpSection key={section.id} section={section} />
              ))}
              <LiveCalculationSection metrics={metrics} />
            </div>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
