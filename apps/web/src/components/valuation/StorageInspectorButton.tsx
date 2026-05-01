import { openValuationStorageInspector } from '@/lib/valuation/storage'
import { Button } from '@quiver/core-ui/components/ui/button'

export function StorageInspectorButton() {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => openValuationStorageInspector()}
    >
      View storage
    </Button>
  )
}
