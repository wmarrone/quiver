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
              A Location is a physical site — a building or suite — used for facilities, leases,
              licenses, and equipment. One Location can still hold several EHR clinic ids.
            </p>
            <p>
              One EHR clinic can also attach to several Locations (for example the same Suno clinic
              at different buildings on different days). Harvest creates a Location the first time
              it sees a clinic id and does not match by name. Extra links after that are IWMS-only.
            </p>
            <p>
              Visits, billing, and preferred-clinic lookup follow the CDR primary link. Attach does
              not split visit history by weekday. Setting a new primary does not rewrite historical
              visits.
            </p>
            <p>
              Attach, set-primary, and merge are platform operator actions on the organization
              Locations page. Create extra buildings here, then ask a platform operator to attach
              the clinic id. Location authors cannot attach or merge from this page.
            </p>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
