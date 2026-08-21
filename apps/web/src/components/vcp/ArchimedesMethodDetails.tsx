import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { CircleHelp } from 'lucide-react'
import { useState } from 'react'

export function ArchimedesMethodDetails({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)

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
            aria-label="Help: how the engine works"
          >
            <CircleHelp className="size-4" aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>How the engine works</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,640px)] min-h-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>How the engine works</DialogTitle>
            <DialogDescription className="text-pretty">
              A short overview of how VCP projections turn clinic inputs into monthly results.
            </DialogDescription>
          </DialogHeader>
          <div className="text-muted-foreground min-h-0 flex-1 overflow-y-auto px-6 pb-6 text-sm">
            <div className="flex flex-col gap-2.5 pt-2">
              <p>
                <span className="text-foreground font-medium">Monthly engine.</span> Inputs are
                normalized to months. Annual figures convert (existing-patient time ÷12, annual
                decline → monthly equivalent); repurchase is already monthly.
              </p>
              <p>
                <span className="text-foreground font-medium">Capacity is the constraint.</span>{' '}
                Each month, provider minutes are allocated in order: existing-patient maintenance,
                repurchase fittings, then new-patient acquisition. Surplus demand shows up as wasted
                opportunities when the schedule is full.
              </p>
              <p>
                <span className="text-foreground font-medium">Revenue &amp; payer mix.</span>{' '}
                Private-pay and TPA opportunities are separate counts. Private buyers earn ATP; TPA
                fittings earn the fitting fee plus add-ons. Both draw on the same capacity.
              </p>
              <p>
                <span className="text-foreground font-medium">Database dynamics.</span> Each month
                the active database loses patients to decline and gains new buyers, so a growing
                database tightens capacity for new acquisition over time.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
