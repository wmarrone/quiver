import { useDeactivateEquipmentMutation } from '@/hooks/useEquipment'
import type { EquipmentResponse } from '@quiver/types'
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

type DeactivateEquipmentDialogProps = {
  equipment: EquipmentResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function equipmentLabel(e: EquipmentResponse): string {
  const parts = [e.make, e.model].filter((p) => p != null && p.length > 0)
  if (parts.length > 0) return parts.join(' ')
  return e.equipmentType
}

export function DeactivateEquipmentDialog({
  equipment,
  open,
  onOpenChange,
}: DeactivateEquipmentDialogProps) {
  const deactivateMut = useDeactivateEquipmentMutation()

  async function onConfirm() {
    try {
      await deactivateMut.mutateAsync(equipment.slug)
      toast.success('Equipment deactivated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not deactivate equipment.')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {equipmentLabel(equipment)}?</AlertDialogTitle>
          <AlertDialogDescription>
            Deactivated equipment is hidden from default lists. This cannot be undone from the UI.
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
            {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate equipment'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
