import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainResponse } from '@quiver/types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { toast } from 'sonner'

type AuthDomainDeleteDialogProps = {
  authDomain: AuthDomainResponse
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}

export function AuthDomainDeleteDialog({
  authDomain,
  open,
  onOpenChange,
  onDeleted,
}: AuthDomainDeleteDialogProps) {
  const client = useApiClient()
  const qc = useQueryClient()

  const deleteMut = useMutation({
    mutationFn: () => client.authDomains.delete(authDomain.slug),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['auth-domains'] })
      await qc.invalidateQueries({ queryKey: ['auth-domain', authDomain.slug] })
      toast.success('Auth domain deleted.')
      onOpenChange(false)
      onDeleted?.()
    },
    onError: () => {
      toast.error('Could not delete auth domain.')
    },
  })

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete auth domain {authDomain.domain}?</AlertDialogTitle>
          <AlertDialogDescription>
            This will deprovision the Cognito identity provider and prevent users with{' '}
            <span className="font-mono">@{authDomain.domain}</span> emails from signing in via this
            provider. Existing sessions remain valid until expiration.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={deleteMut.isPending}
            onClick={(e) => {
              e.preventDefault()
              deleteMut.mutate()
            }}
          >
            {deleteMut.isPending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
