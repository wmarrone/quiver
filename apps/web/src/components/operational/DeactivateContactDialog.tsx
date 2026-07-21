import { useDeactivateContactMutation } from '@/hooks/useContacts'
import type { ContactResponse } from '@quiver/types'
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

type DeactivateContactDialogProps = {
  contact: ContactResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DeactivateContactDialog({
  contact,
  open,
  onOpenChange,
}: DeactivateContactDialogProps) {
  const deactivateMut = useDeactivateContactMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(contact.slug)
      toast.success('Contact deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate contact.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {contact.displayName}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated contacts are hidden from default lists and selectors. This cannot be undone
            from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate contact'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
