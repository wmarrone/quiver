import { useDeactivateVendorContractMutation } from '@/hooks/useVendorContracts'
import type { VendorContractResponse } from '@quiver/types'
import { CONTRACT_TYPE_BY_KEY } from '@quiver/types'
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

type DeactivateVendorContractDialogProps = {
  contract: VendorContractResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function contractLabel(c: VendorContractResponse): string {
  return CONTRACT_TYPE_BY_KEY.get(c.contractType)?.name ?? c.contractType
}

export function DeactivateVendorContractDialog({
  contract,
  open,
  onOpenChange,
}: DeactivateVendorContractDialogProps) {
  const deactivateMut = useDeactivateVendorContractMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(contract.slug)
      toast.success('Contract deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate contract.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {contractLabel(contract)}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated contracts are hidden from default lists. This cannot be undone from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate contract'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
