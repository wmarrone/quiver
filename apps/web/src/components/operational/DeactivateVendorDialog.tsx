import { useDeactivateVendorMutation } from '@/hooks/useVendors'
import type { VendorResponse } from '@quiver/types'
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

type DeactivateVendorDialogProps = {
  vendor: VendorResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DeactivateVendorDialog({
  vendor,
  open,
  onOpenChange,
}: DeactivateVendorDialogProps) {
  const deactivateMut = useDeactivateVendorMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(vendor.slug)
      toast.success('Vendor deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate vendor.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {vendor.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated vendors are hidden from default lists and selectors. This cannot be undone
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate vendor'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
