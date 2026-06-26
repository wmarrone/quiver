import type { VcpEquilibriumHelpSection } from '@/components/vcp/vcpEquilibriumHelpContent'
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
import { CircleHelp } from 'lucide-react'
import { useState, type ReactNode } from 'react'

type VcpCalculationPathHelpPanelProps = {
  title: string
  description: string
  ariaLabel: string
  tooltipContent: string
  sections: readonly VcpEquilibriumHelpSection[]
  liveCalculation?: ReactNode
  className?: string
}

function InputHelpTable({
  rows,
}: {
  rows: readonly { label: string; description: string; detail?: string }[]
}) {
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
      {'formula' in section && section.formula != null ? (
        <pre className="bg-muted/40 overflow-x-auto rounded-md p-3 font-mono text-sm leading-relaxed">
          {section.formula}
        </pre>
      ) : null}
    </section>
  )
}

export function VcpCalculationPathHelpPanel({
  title,
  description,
  ariaLabel,
  tooltipContent,
  sections,
  liveCalculation,
  className,
}: VcpCalculationPathHelpPanelProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn('text-muted-foreground shrink-0', className)}
            onClick={() => setOpen(true)}
            aria-label={ariaLabel}
          >
            <CircleHelp className="size-4" aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltipContent}</TooltipContent>
      </Tooltip>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex h-full flex-col gap-0 p-0 data-[side=right]:!w-[min(38.5rem,90vw)] data-[side=right]:!max-w-[min(38.5rem,90vw)]"
        >
          <SheetHeader className="border-border shrink-0 space-y-2 border-b px-6 pb-4 pt-6">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription className="text-pretty break-words">{description}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-6">
            <div className="space-y-6 pt-4">
              {sections.map((section) => (
                <HelpSection key={section.id} section={section} />
              ))}
              {liveCalculation}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
