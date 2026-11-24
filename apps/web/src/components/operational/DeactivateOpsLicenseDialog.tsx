import { licenseTypeName } from '@/components/operational/catalogTypeName'
import { useDeactivateOpsLicenseMutation } from '@/hooks/useOpsLicenses'
import type { OpsLicenseResponse } from '@quiver/types'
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

type DeactivateOpsLicenseDialogProps = {
  license: OpsLicenseResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function licenseLabel(l: OpsLicenseResponse): string {
  const typeName = licenseTypeName(l.licenseType, l.licenseTypeUnknown)
  return `${typeName} (${l.licenseNumber})`
}

export function DeactivateOpsLicenseDialog({
  license,
  open,
  onOpenChange,
}: DeactivateOpsLicenseDialogProps) {
  const deactivateMut = useDeactivateOpsLicenseMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(license.slug)
      toast.success('License deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate license.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {licenseLabel(license)}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated licenses are hidden from default lists. This cannot be undone from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate license'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
