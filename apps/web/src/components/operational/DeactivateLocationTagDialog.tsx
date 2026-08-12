import { useDeactivateLocationTagMutation } from '@/hooks/useLocationTags'
import type { LocationTagResponse } from '@quiver/types'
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

type DeactivateLocationTagDialogProps = {
  tag: LocationTagResponse
  open: boolean
  onOpenChange: (open: boolean) => void
  afterDeactivateHref?: string
}

export function DeactivateLocationTagDialog({
  tag,
  open,
  onOpenChange,
  afterDeactivateHref,
}: DeactivateLocationTagDialogProps) {
  const deactivateMut = useDeactivateLocationTagMutation()
  const navigate = useNavigate()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(tag.slug)
      toast.success('Location tag deactivated.')
      onOpenChange(false)
      if (afterDeactivateHref != null) {
        void navigate(afterDeactivateHref)
      }
    } catch {
      toast.error('Could not deactivate location tag.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {tag.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated tags are hidden from filters and selectors. Assignments on locations are
            removed. This cannot be undone from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate location tag'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
