import { useDeactivateDocumentMutation } from '@/hooks/useDocuments'
import type { DocumentResponse } from '@quiver/types'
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

type RemoveDocumentDialogProps = {
  document: DocumentResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RemoveDocumentDialog({ document, open, onOpenChange }: RemoveDocumentDialogProps) {
  const deactivateMut = useDeactivateDocumentMutation()

  async function onConfirm() {
    if (document == null) return
    try {
      await deactivateMut.mutateAsync(document.slug)
      toast.success('Document removed.')
      onOpenChange(false)
    } catch {
      toast.error('Could not remove document.')
    }
  }

  const title = document?.title?.trim() || 'this document'

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {title}?</AlertDialogTitle>
          <AlertDialogDescription>
            Removed documents are deactivated and hidden from default lists. This cannot be undone
            from the UI.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deactivateMut.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={deactivateMut.isPending || document == null}
            onClick={() => void onConfirm()}
          >
            {deactivateMut.isPending ? 'Removing…' : 'Remove document'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
