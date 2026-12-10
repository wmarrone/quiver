import { formatUsdFromCents } from '@/lib/format'
import {
  formCurrentRent,
  type RentStepDraft,
} from '@/components/operational/vendorContractRentStepDrafts'
import type { ReactNode } from 'react'
import type { VendorContractResponse } from '@quiver/types'
import { currentRent, stepsOf } from '@quiver/types'

type FactProps = {
  label: string
  children: ReactNode
}

function Fact({ label, children }: FactProps) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

export function VendorContractRentFacts({
  contract,
  now = new Date(),
}: {
  contract: VendorContractResponse
  now?: Date
}) {
  const steps = stepsOf(contract)
  if (contract.contractType === 'rent' && steps.length > 0) {
    const rent = currentRent(contract, now)
    const since = rent.source === 'step' && rent.since != null ? `since ${rent.since}` : 'base rent'
    return (
      <>
        <Fact label="Base rent">{formatUsdFromCents(contract.amountCents)}</Fact>
        <Fact label="Current rent">
          {formatUsdFromCents(rent.amountCents)} ({since})
        </Fact>
      </>
    )
  }
  return <Fact label="Amount">{formatUsdFromCents(contract.amountCents)}</Fact>
}

export function VendorContractFormRentHint({
  amountDollars,
  billingFrequency,
  steps,
  now = new Date(),
}: {
  amountDollars: string | undefined
  billingFrequency: string | null
  steps: RentStepDraft[]
  now?: Date
}) {
  const rent = formCurrentRent(amountDollars, billingFrequency, steps, now)
  const since = rent.source === 'step' && rent.since != null ? `since ${rent.since}` : 'base rent'
  return (
    <p className="text-muted-foreground text-xs">
      Current rent {formatUsdFromCents(rent.amountCents)} ({since})
    </p>
  )
}
