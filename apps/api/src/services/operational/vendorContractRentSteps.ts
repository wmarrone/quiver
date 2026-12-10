import type { VendorContractRentStep as StepResponse } from '@quiver/types'
import { generateSlug } from '@quiver/types'
import type { EntityManager } from 'typeorm'
import { VendorContractRentStep } from '../../entities/VendorContractRentStep'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'

export const DUPLICATE_RENT_STEP_DATE = 'Two active rent steps cannot share an effective date.'
export const TYPE_CHANGE_WITH_STEPS = "Remove the rent steps before changing this contract's type"
export const FREQUENCY_OR_AMOUNT_WITH_STEPS =
  "Remove the rent steps before changing this contract's billing frequency or amount"
export const ADD_STEP_REQUIRES_BASE =
  'Set the billing frequency to Monthly, Quarterly or Annual and enter a base rent greater than 0 before adding rent steps.'
const STEP_NOT_ON_CONTRACT = 'That rent step does not belong to this contract.'
const ACTIVE_DATE_KEY = 'UQ_vendor_contract_rent_step_active_date'

export class RentStepRefusal extends Error {
  readonly detail: string

  constructor(detail: string) {
    super(detail)
    this.name = 'RentStepRefusal'
    this.detail = detail
  }
}

export type RentStepInput = {
  effectiveDate: string
  amountCents: string
  note?: string | null
  slug?: string
}

export type RentStepSlugAudit = {
  added: string[]
  updated: string[]
  deactivated: string[]
}

export type RentStepWriteResult = {
  steps: StepResponse[]
  changed: boolean
  stepSlugs: RentStepSlugAudit
}

export type ApplyRentStepsInput = {
  contractId: number
  orgId: number
  previousOrgId: number
  nextType: string | null
  storedType: string | null
  nextFrequency: string | null
  storedFrequency: string | null
  frequencyInBody: boolean
  nextAmount: string | null
  amountInBody: boolean
  steps: RentStepInput[] | undefined
  isCreate: boolean
}

type PlannedStep = {
  slug: string
  effectiveDate: string
  amountCents: string
  note: string | null
  row: VendorContractRentStep | null
}

function recurring(frequency: string | null): boolean {
  return frequency === 'monthly' || frequency === 'quarterly' || frequency === 'annual'
}

function positiveAmount(amount: string | null): boolean {
  if (amount == null || amount === '') return false
  try {
    return BigInt(amount) > 0n
  } catch {
    return false
  }
}

function sortedSlugs(slugs: string[]): string[] {
  return [...slugs].sort((a, b) => a.localeCompare(b))
}

function toResponse(steps: PlannedStep[]): StepResponse[] {
  return [...steps]
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.slug.localeCompare(b.slug))
    .map((step) => ({
      slug: step.slug,
      effectiveDate: step.effectiveDate,
      amountCents: step.amountCents,
      note: step.note,
    }))
}

function sameStep(row: VendorContractRentStep, next: PlannedStep): boolean {
  return (
    row.effectiveDate === next.effectiveDate &&
    row.amountCents === next.amountCents &&
    (row.note ?? null) === next.note
  )
}

function planReplacement(
  stored: VendorContractRentStep[],
  writes: RentStepInput[],
): { planned: PlannedStep[]; audit: RentStepSlugAudit } {
  const active = stored.filter((row) => row.deactivatedAt == null)
  const activeBySlug = new Map(active.map((row) => [row.slug, row]))
  const used = new Set<string>()
  const planned: PlannedStep[] = []
  const added: string[] = []
  const updated: string[] = []
  for (const write of writes) {
    const note = write.note ?? null
    if (write.slug != null) {
      const row = activeBySlug.get(write.slug)
      if (row == null || used.has(write.slug)) throw new RentStepRefusal(STEP_NOT_ON_CONTRACT)
      used.add(write.slug)
      const next = {
        slug: row.slug,
        effectiveDate: write.effectiveDate,
        amountCents: write.amountCents,
        note,
        row,
      }
      planned.push(next)
      if (!sameStep(row, next)) updated.push(row.slug)
    } else {
      const slug = generateSlug()
      planned.push({
        slug,
        effectiveDate: write.effectiveDate,
        amountCents: write.amountCents,
        note,
        row: null,
      })
      added.push(slug)
    }
  }
  const deactivated = active.filter((row) => !used.has(row.slug)).map((row) => row.slug)
  return {
    planned,
    audit: {
      added: sortedSlugs(added),
      updated: sortedSlugs(updated),
      deactivated: sortedSlugs(deactivated),
    },
  }
}

type GuardArgs = {
  isCreate: boolean
  nextType: string | null
  nextFrequency: string | null
  storedFrequency: string | null
  frequencyInBody: boolean
  nextAmount: string | null
  amountInBody: boolean
  hadStoredActive: boolean
  planned: PlannedStep[]
}

function guardSteps(args: GuardArgs): string | null {
  if (args.nextType !== 'rent' && args.planned.length > 0) return TYPE_CHANGE_WITH_STEPS
  const frequencyChanged =
    !args.isCreate && args.frequencyInBody && args.nextFrequency !== args.storedFrequency
  const baseCleared = !args.isCreate && args.amountInBody && !positiveAmount(args.nextAmount)
  if (frequencyChanged && args.planned.length > 0) return FREQUENCY_OR_AMOUNT_WITH_STEPS
  if (baseCleared && args.hadStoredActive) return FREQUENCY_OR_AMOUNT_WITH_STEPS
  const keeps = args.planned.length > 0
  if (keeps && (!recurring(args.nextFrequency) || !positiveAmount(args.nextAmount))) {
    if (args.hadStoredActive && (frequencyChanged || baseCleared))
      return FREQUENCY_OR_AMOUNT_WITH_STEPS
    return ADD_STEP_REQUIRES_BASE
  }
  const dates = new Set<string>()
  for (const step of args.planned) {
    if (dates.has(step.effectiveDate)) return DUPLICATE_RENT_STEP_DATE
    dates.add(step.effectiveDate)
  }
  return null
}

export function isActiveRentStepDateCollision(err: unknown): boolean {
  if (!isMysqlDuplicateKeyError(err)) return false
  const text = err instanceof Error ? err.message : ''
  return text.includes(ACTIVE_DATE_KEY) || text.includes('active_effective_date')
}

async function persistPlans(
  em: EntityManager,
  input: ApplyRentStepsInput,
  stored: VendorContractRentStep[],
  planned: PlannedStep[],
): Promise<void> {
  const repo = em.getRepository(VendorContractRentStep)
  const keep = new Set(planned.map((step) => step.slug))
  const now = new Date()
  for (const row of stored) {
    if (row.deactivatedAt == null && !keep.has(row.slug)) row.deactivatedAt = now
    if (row.orgId !== input.orgId) row.orgId = input.orgId
  }
  for (const step of planned) {
    if (step.row == null) continue
    step.row.effectiveDate = step.effectiveDate
    step.row.amountCents = step.amountCents
    step.row.note = step.note
    step.row.orgId = input.orgId
  }
  const inserts = planned
    .filter((step) => step.row == null)
    .map((step) =>
      repo.create({
        slug: step.slug,
        orgId: input.orgId,
        vendorContractId: input.contractId,
        effectiveDate: step.effectiveDate,
        amountCents: step.amountCents,
        note: step.note,
        deactivatedAt: null,
      }),
    )
  try {
    if (stored.length > 0) await repo.save(stored)
    if (inserts.length > 0) await repo.save(inserts)
  } catch (err) {
    if (isActiveRentStepDateCollision(err)) throw new RentStepRefusal(DUPLICATE_RENT_STEP_DATE)
    throw err
  }
}

function activePlans(stored: VendorContractRentStep[]): PlannedStep[] {
  return stored
    .filter((row) => row.deactivatedAt == null)
    .map((row) => ({
      slug: row.slug,
      effectiveDate: row.effectiveDate,
      amountCents: row.amountCents,
      note: row.note,
      row,
    }))
}

function guardFor(
  input: ApplyRentStepsInput,
  hadStoredActive: boolean,
  planned: PlannedStep[],
): string | null {
  return guardSteps({
    isCreate: input.isCreate,
    nextType: input.nextType,
    nextFrequency: input.nextFrequency,
    storedFrequency: input.storedFrequency,
    frequencyInBody: input.frequencyInBody,
    nextAmount: input.nextAmount,
    amountInBody: input.amountInBody,
    hadStoredActive,
    planned,
  })
}

function unchangedResult(stored: VendorContractRentStep[], orgId: number): RentStepWriteResult {
  const active = stored
    .filter((row) => row.deactivatedAt == null && row.orgId === orgId)
    .map((row) => ({
      slug: row.slug,
      effectiveDate: row.effectiveDate,
      amountCents: row.amountCents,
      note: row.note,
      row,
    }))
  return {
    steps: toResponse(active),
    changed: false,
    stepSlugs: { added: [], updated: [], deactivated: [] },
  }
}

async function restampOnly(
  em: EntityManager,
  stored: VendorContractRentStep[],
  orgId: number,
): Promise<void> {
  const dirty = stored.filter((row) => row.orgId !== orgId)
  for (const row of dirty) row.orgId = orgId
  if (dirty.length > 0) await em.getRepository(VendorContractRentStep).save(dirty)
}

/** Read, check, and write rent steps after the parent contract row is locked. */
export async function applyVendorContractRentSteps(
  em: EntityManager,
  input: ApplyRentStepsInput,
): Promise<RentStepWriteResult> {
  await em.query('SELECT id FROM `vendor_contract` WHERE id = ? FOR UPDATE', [input.contractId])
  const stored = await em.getRepository(VendorContractRentStep).find({
    where: { vendorContractId: input.contractId },
  })
  const hadStoredActive = stored.some((row) => row.deactivatedAt == null)
  if (input.steps == null) {
    const detail = guardFor(input, hadStoredActive, activePlans(stored))
    if (detail != null) throw new RentStepRefusal(detail)
    if (input.previousOrgId !== input.orgId) await restampOnly(em, stored, input.orgId)
    return unchangedResult(stored, input.orgId)
  }
  const { planned, audit } = planReplacement(stored, input.steps)
  const detail = guardFor(input, hadStoredActive, planned)
  if (detail != null) throw new RentStepRefusal(detail)
  await persistPlans(em, input, stored, planned)
  const changed = audit.added.length + audit.updated.length + audit.deactivated.length > 0
  return { steps: toResponse(planned), changed, stepSlugs: audit }
}
