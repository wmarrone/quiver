import { centsToDollarsInput, parseOptionalDollarsToCents } from '@/lib/money'
import type { VendorContractRentStepWrite, VendorContractResponse } from '@quiver/types'
import { stepsOf } from '@quiver/types'

export type RentStepDraft = {
  key: string
  slug?: string
  effectiveDate: string
  amount: string
  note: string
}

export function draftsFromContract(contract: VendorContractResponse | null): {
  loaded: boolean
  steps: RentStepDraft[]
} {
  if (contract == null || !Array.isArray(contract.steps)) return { loaded: false, steps: [] }
  return {
    loaded: true,
    steps: stepsOf(contract).map((step) => ({
      key: step.slug,
      slug: step.slug,
      effectiveDate: step.effectiveDate,
      amount: centsToDollarsInput(step.amountCents),
      note: step.note ?? '',
    })),
  }
}

export function writesFromDrafts(
  steps: RentStepDraft[],
): { ok: true; steps: VendorContractRentStepWrite[] } | { ok: false; message: string } {
  const writes: VendorContractRentStepWrite[] = []
  for (const step of steps) {
    if (step.effectiveDate.trim().length === 0) {
      return { ok: false, message: 'Each rent step needs an effective date.' }
    }
    const amount = parseOptionalDollarsToCents(step.amount)
    if (!amount.ok || amount.cents == null || BigInt(amount.cents) <= 0n) {
      return { ok: false, message: 'Each rent step needs an amount greater than 0.' }
    }
    writes.push({
      effectiveDate: step.effectiveDate,
      amountCents: amount.cents,
      note: step.note.trim().length > 0 ? step.note.trim() : null,
      ...(step.slug != null ? { slug: step.slug } : {}),
    })
  }
  return { ok: true, steps: writes }
}
