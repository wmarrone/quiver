import { useDeactivateLocationMutation } from '@/hooks/useLocations'
import type { LocationResponse } from '@quiver/types'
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

type DeactivateLocationDialogProps = {
  location: LocationResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DeactivateLocationDialog({
  location,
  open,
  onOpenChange,
}: DeactivateLocationDialogProps) {
  const deactivateMut = useDeactivateLocationMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(location.slug)
      toast.success('Location deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate location.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {location.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated locations are hidden from default lists and cannot be assigned to new users.
            This cannot be undone from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate location'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
