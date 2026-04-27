import { useDeactivateUserMutation } from '@/hooks/useUsers'
import type { UserResponse } from '@quiver/types'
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

type DeactivateUserDialogProps = {
  user: UserResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DeactivateUserDialog({ user, open, onOpenChange }: DeactivateUserDialogProps) {
  const deactivateMut = useDeactivateUserMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(user.slug)
      toast.success('User deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate user.')
    }
  }

  const label = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {label}?</AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">
              Deactivated users will be denied on their next request. Active sessions remain until
              expiration.
            </span>
            <span className="text-muted-foreground block text-sm">
              This action is audited and cannot be undone from the UI.
            </span>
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate user'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
