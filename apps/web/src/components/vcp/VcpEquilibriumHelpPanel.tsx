import {
  getVcpEquilibriumHelpSections,
  type VcpEquilibriumHelpSection,
  type VcpEquilibriumHelpTableRow,
  type VcpEquilibriumHelpTechnicalRow,
  type VcpEquilibriumHelpVariant,
} from '@/components/vcp/vcpEquilibriumHelpContent'
import { VcpEquilibriumLiveCalculationSection } from '@/components/vcp/vcpEquilibriumDisplay'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'
import { cn } from '@quiver/core-ui/lib/utils'
import type { VcpActualsHorizon, VcpCalculatorMetrics } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useMemo, useState } from 'react'

type VcpEquilibriumHelpPanelProps = {
  metrics: VcpCalculatorMetrics
  variant?: VcpEquilibriumHelpVariant
  horizon?: VcpActualsHorizon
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

export function VcpEquilibriumHelpPanel({
  metrics,
  variant = 'calculator',
  horizon,
  className,
}: VcpEquilibriumHelpPanelProps) {
  const [open, setOpen] = useState(false)
  const sections = useMemo(() => getVcpEquilibriumHelpSections(variant), [variant])

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className={cn('text-muted-foreground shrink-0', className)}
            onClick={() => setOpen(true)}
            aria-label="Help: equilibrium estimate"
          >
            <CircleHelp className="size-4" aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Equilibrium estimate help</TooltipContent>
      </Tooltip>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex h-full flex-col gap-0 p-0 data-[side=right]:!w-[min(38.5rem,90vw)] data-[side=right]:!max-w-[min(38.5rem,90vw)]"
        >
          <SheetHeader className="border-border shrink-0 space-y-2 border-b px-6 pb-4 pt-6">
            <SheetTitle>Equilibrium estimate</SheetTitle>
            <SheetDescription className="text-pretty break-words">
              {variant === 'planner'
                ? 'How the VCP Planner combines org data and manual inputs into a best-case equilibrium revenue estimate.'
                : 'How the VCP Calculator turns your monthly operating inputs into a best-case equilibrium revenue estimate.'}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-6">
            <div className="space-y-6 pt-4">
              {sections.map((section) => (
                <HelpSection key={section.id} section={section} />
              ))}
              <VcpEquilibriumLiveCalculationSection
                metrics={metrics}
                variant={variant}
                horizon={horizon}
              />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
