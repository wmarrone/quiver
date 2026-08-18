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

type LocationEhrHelpDialogProps = {
  className?: string
}

export function LocationEhrHelpDialog({ className }: LocationEhrHelpDialogProps) {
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
              aria-label="Help: Locations and EHR clinics"
            >
              <CircleHelp className="size-4" aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Locations and EHR clinics</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,640px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>Locations and EHR clinics</DialogTitle>
            <DialogDescription className="text-pretty wrap-break-word">
              How physical locations relate to clinics in the EHR.
            </DialogDescription>
          </DialogHeader>
          <div className="text-muted-foreground min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-6 pb-4 text-sm leading-relaxed">
            <p>
              A Location is a physical place — a building or suite — used for facilities, leases,
              licenses, and equipment.
            </p>
            <p>
              Harvested EHR clinics attach to Locations. Several EHR clinics can share one Location
              (duplicates, a rename, or a second EHR). One EHR clinic cannot split across several
              Locations.
            </p>
            <p>
              You can still create extra physical Locations by hand. Visits, billing, and
              preferred-clinic lookup for that EHR clinic stay on the one linked Location.
            </p>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
