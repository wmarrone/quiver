import { centsToDollarsInput, parseOptionalDollarsToCents } from '@/lib/money'
import { ApiError } from '@quiver/api-client'
import type {
  CurrentRent,
  VendorContractRentStepWrite,
  VendorContractResponse,
} from '@quiver/types'
import { currentRent, stepsOf } from '@quiver/types'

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

export function rentStepsForSubmit(
  steps: RentStepDraft[],
  stepsLoaded: boolean,
): { ok: true; steps: VendorContractRentStepWrite[] | undefined } | { ok: false; message: string } {
  const stepWrites = writesFromDrafts(steps)
  if (!stepWrites.ok) return stepWrites
  return {
    ok: true,
    steps: stepsLoaded || stepWrites.steps.length > 0 ? stepWrites.steps : undefined,
  }
}

export function contractSaveError(err: unknown, creating: boolean): string {
  if (
    err instanceof ApiError &&
    err.status === 400 &&
    err.detail != null &&
    err.detail.length > 0
  ) {
    return err.detail
  }
  return creating ? 'Could not create contract.' : 'Could not update contract.'
}

export function formCurrentRent(
  amountDollars: string | undefined,
  billingFrequency: string | null,
  steps: RentStepDraft[],
  now: Date,
): CurrentRent {
  const amount = parseOptionalDollarsToCents(amountDollars ?? '')
  return currentRent(
    {
      contractType: 'rent',
      amountCents: amount.ok ? amount.cents : null,
      billingFrequency,
      steps: steps.map((step) => {
        const parsed = parseOptionalDollarsToCents(step.amount)
        return {
          slug: step.slug ?? step.key,
          effectiveDate: step.effectiveDate,
          amountCents: parsed.ok && parsed.cents != null ? parsed.cents : '0',
          note: step.note.trim().length > 0 ? step.note.trim() : null,
        }
      }),
    },
    now,
  )
}
