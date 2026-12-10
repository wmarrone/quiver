import { formatUsdFromCents } from '@/lib/format'
import type { VendorContractResponse } from '@quiver/types'
import { stepsOf } from '@quiver/types'

export function VendorContractRentSchedule({ contract }: { contract: VendorContractResponse }) {
  const steps = stepsOf(contract)
  if (steps.length === 0) return null
  return (
    <div className="sm:col-span-2">
      <h2 className="text-sm font-medium">Rent steps</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {steps.map((step) => (
          <li key={step.slug}>
            {step.effectiveDate} · {formatUsdFromCents(step.amountCents)}
            {step.note != null && step.note.trim().length > 0 ? ` · ${step.note}` : ''}
          </li>
        ))}
      </ul>
    </div>
  )
}
