import type { OperatingUnitHelpVariant } from '@/components/operational/operatingUnitHelp'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { CircleHelp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

/** Counterpart mermaid lives in docs/iwms-operations-and-portfolio-scoping.md §2a. */
function RivertonAltitudeDiagram() {
  return (
    <div
      className="border-border bg-muted/40 text-foreground space-y-2 rounded-md border p-3"
      data-testid="ou-help-diagram"
    >
      <p className="text-xs font-medium uppercase tracking-wide">Practice group Network</p>
      <div className="border-border bg-background space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">
          Across your EHRs <span className="text-muted-foreground font-normal">(group unit)</span>
        </p>
        <p className="text-sm">Riverton</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="border-border rounded-md border p-2">
            <p className="text-xs font-medium">
              Inside one EHR <span className="text-muted-foreground font-normal">(leaf unit)</span>
            </p>
            <p className="text-sm">Riverton on Suno practice</p>
            <p className="text-muted-foreground mt-1 text-xs">
              Clinic sites: Location A, Location B
            </p>
          </div>
          <div className="border-border rounded-md border p-2">
            <p className="text-xs font-medium">
              Inside one EHR <span className="text-muted-foreground font-normal">(leaf unit)</span>
            </p>
            <p className="text-sm">Riverton on CounselEAR practice</p>
            <p className="text-muted-foreground mt-1 text-xs">Clinic sites: Location C</p>
          </div>
        </div>
      </div>
    </div>
  )
}

const DOCS_HREF =
  '/admin/docs/iwms-operations-and-portfolio-scoping#2a-within-practice-grouping-operating-units--tags'

type OperatingUnitsHelpDialogProps = {
  variant: OperatingUnitHelpVariant
  /** Operator shell only — `/admin/docs` 403s for customer sessions. */
  showOperatorDocsLink?: boolean
  className?: string
}

export function OperatingUnitsHelpDialog({
  variant,
  showOperatorDocsLink = false,
  className,
}: OperatingUnitsHelpDialogProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className={cn('text-muted-foreground shrink-0', className)}
              onClick={() => setOpen(true)}
              aria-label="Help: Operating units"
            >
              <CircleHelp className="size-4" aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>How operating units work</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,640px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>Operating units</DialogTitle>
            <DialogDescription className="wrap-break-word text-pretty">
              {variant === 'practiceGroup'
                ? 'How a group unit spans EHR practices.'
                : variant === 'portfolio'
                  ? 'How units relate to the practices you cover.'
                  : 'How units group locations inside this clinic.'}
            </DialogDescription>
          </DialogHeader>
          <div className="text-muted-foreground min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-6 pb-4 text-sm leading-relaxed">
            {variant === 'practiceGroup' ? (
              <>
                <RivertonAltitudeDiagram />
                <p>
                  Create a unit with owner{' '}
                  <strong className="text-foreground">This practice group</strong> to span EHR
                  practices. Assign the matching unit on each EHR practice (preferred), or a site. A
                  site may or may not belong to a unit.
                </p>
                <p>A location or matching practice unit belongs to at most one group unit.</p>
              </>
            ) : variant === 'portfolio' ? (
              <>
                <p>
                  You are looking across owned practices. Operating units still belong to a{' '}
                  <strong className="text-foreground">practice</strong> — pick that practice when
                  you create a unit.
                </p>
                <p>
                  Use units for region or brand <em>inside</em> a practice. Do not create extra
                  Networks for those slices. A site may or may not belong to a unit.
                </p>
              </>
            ) : (
              <>
                <p>
                  An operating unit is an optional group of locations inside this clinic, for
                  example a region or brand. A practice does not need one, whether it has one
                  location or many.
                </p>
                <p>
                  A location belongs to at most one unit. That keeps totals from double-counting.
                </p>
                <p>Locations can stay unassigned. That is a complete state.</p>
              </>
            )}
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4">
            {showOperatorDocsLink ? (
              <Button type="button" variant="outline" size="sm" asChild>
                <Link to={DOCS_HREF}>Read the full guide</Link>
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
