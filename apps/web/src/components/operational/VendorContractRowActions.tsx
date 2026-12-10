import type { VendorContractResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'

export type VendorContractColumnActions = {
  onDocs: (contract: VendorContractResponse) => void
  onCredentials: (contract: VendorContractResponse) => void
  onEdit: (contract: VendorContractResponse) => void
  onDeactivate: (contract: VendorContractResponse) => void
}

export function VendorContractRowActions({
  contract,
  actions,
}: {
  contract: VendorContractResponse
  actions: VendorContractColumnActions
}) {
  const inactive = contract.deactivatedAt != null
  return (
    <div className="flex justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={inactive}
        onClick={() => actions.onDocs(contract)}
      >
        Docs
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={inactive}
        onClick={() => actions.onCredentials(contract)}
      >
        Credentials
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={inactive}
        onClick={() => actions.onEdit(contract)}
      >
        Edit
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={inactive}
        onClick={() => actions.onDeactivate(contract)}
      >
        Deactivate
      </Button>
    </div>
  )
}
