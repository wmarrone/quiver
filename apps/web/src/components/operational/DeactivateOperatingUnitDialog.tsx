import { useDeactivateOperatingUnitMutation } from '@/hooks/useOperatingUnits'
import type { OperatingUnitResponse } from '@quiver/types'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { Button } from '@quiver/core-ui/components/ui/button'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'

type DeactivateOperatingUnitDialogProps = {
  unit: OperatingUnitResponse
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where to go after deactivate. Defaults to the Operational IWMS list. */
  afterDeactivateHref?: string
}

export function DeactivateOperatingUnitDialog({
  unit,
  open,
  onOpenChange,
  afterDeactivateHref = '/operational/operating-units',
}: DeactivateOperatingUnitDialogProps) {
  const deactivateMut = useDeactivateOperatingUnitMutation()
  const navigate = useNavigate()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(unit.slug)
      toast.success('Operating unit deactivated.')
      onOpenChange(false)
      void navigate(afterDeactivateHref)
    } catch {
      toast.error('Could not deactivate operating unit.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {unit.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated units are hidden from default lists and selectors. Member locations are
            unassigned and remain active in the practice without an operating unit. People whose
            non-clinical access is limited to this unit lose access to these locations until
            they&apos;re given access again. Any VCP plan units bound to this operating unit become
            unbound (virtual). The unit&apos;s code is freed so a new unit can reuse it. Cancel if
            you need to rebind plan units first. This cannot be undone from the UI.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deactivateMut.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={deactivateMut.isPending}
            onClick={() => void onConfirm()}
          >
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate operating unit'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
