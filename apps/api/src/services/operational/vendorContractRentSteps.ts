import type { VendorContractRentStep as StepResponse } from '@quiver/types'
import {
  generateSlug,
  RENT_STEP_ADD_REFUSAL,
  RENT_STEP_DUPLICATE_DATE_REFUSAL,
  RENT_STEP_FREQUENCY_REFUSAL,
  RENT_STEP_NOT_ON_CONTRACT_REFUSAL,
  RENT_STEP_TYPE_REFUSAL,
} from '@quiver/types'
import type { EntityManager, Repository } from 'typeorm'
import { VendorContractRentStep } from '../../entities/VendorContractRentStep'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'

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

export function emptyRentStepWrite(): RentStepWriteResult {
  return {
    steps: [],
    changed: false,
    stepSlugs: { added: [], updated: [], deactivated: [] },
  }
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

function asPlanned(row: VendorContractRentStep): PlannedStep {
  return {
    slug: row.slug,
    effectiveDate: row.effectiveDate,
    amountCents: row.amountCents,
    note: row.note,
    row,
  }
}

function activeOwned(stored: VendorContractRentStep[], orgId: number): VendorContractRentStep[] {
  return stored.filter((row) => row.deactivatedAt == null && row.orgId === orgId)
}

function planReplacement(
  stored: VendorContractRentStep[],
  ownerOrgId: number,
  writes: RentStepInput[],
): { planned: PlannedStep[]; audit: RentStepSlugAudit } {
  const activeBySlug = new Map(activeOwned(stored, ownerOrgId).map((row) => [row.slug, row]))
  const used = new Set<string>()
  const planned: PlannedStep[] = []
  const added: string[] = []
  const updated: string[] = []
  for (const write of writes) {
    const note = write.note ?? null
    if (write.slug != null) {
      const row = activeBySlug.get(write.slug)
      if (row == null || used.has(write.slug)) {
        throw new RentStepRefusal(RENT_STEP_NOT_ON_CONTRACT_REFUSAL)
      }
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
  const deactivated = activeOwned(stored, ownerOrgId)
    .filter((row) => !used.has(row.slug))
    .map((row) => row.slug)
  return {
    planned,
    audit: {
      added: sortedSlugs(added),
      updated: sortedSlugs(updated),
      deactivated: sortedSlugs(deactivated),
    },
  }
}

function guardSteps(
  input: ApplyRentStepsInput,
  hadStoredActive: boolean,
  planned: PlannedStep[],
): string | null {
  if (input.nextType !== 'rent' && planned.length > 0) return RENT_STEP_TYPE_REFUSAL
  const frequencyChanged =
    !input.isCreate && input.frequencyInBody && input.nextFrequency !== input.storedFrequency
  const baseCleared = !input.isCreate && input.amountInBody && !positiveAmount(input.nextAmount)
  if (frequencyChanged && planned.length > 0) return RENT_STEP_FREQUENCY_REFUSAL
  if (baseCleared && hadStoredActive) return RENT_STEP_FREQUENCY_REFUSAL
  if (
    planned.length > 0 &&
    (!recurring(input.nextFrequency) || !positiveAmount(input.nextAmount))
  ) {
    if (hadStoredActive && (frequencyChanged || baseCleared)) return RENT_STEP_FREQUENCY_REFUSAL
    return RENT_STEP_ADD_REFUSAL
  }
  const dates = new Set<string>()
  for (const step of planned) {
    if (dates.has(step.effectiveDate)) return RENT_STEP_DUPLICATE_DATE_REFUSAL
    dates.add(step.effectiveDate)
  }
  return null
}

function isActiveRentStepDateCollision(err: unknown): boolean {
  if (!isMysqlDuplicateKeyError(err)) return false
  const text = err instanceof Error ? err.message : ''
  return text.includes(ACTIVE_DATE_KEY) || text.includes('active_effective_date')
}

async function freeLeavingDates(
  repo: Repository<VendorContractRentStep>,
  input: ApplyRentStepsInput,
  stored: VendorContractRentStep[],
  planned: PlannedStep[],
  now: Date,
): Promise<void> {
  const nextBySlug = new Map(
    planned.filter((step) => step.row != null).map((step) => [step.slug, step]),
  )
  const dirty: VendorContractRentStep[] = []
  const moving = input.previousOrgId !== input.orgId
  for (const row of stored) {
    if (row.orgId !== input.previousOrgId) continue
    let touched = false
    if (moving) {
      row.orgId = input.orgId
      touched = true
    }
    if (row.deactivatedAt == null) {
      const next = nextBySlug.get(row.slug)
      if (next == null || next.effectiveDate !== row.effectiveDate) {
        row.deactivatedAt = now
        touched = true
      }
    }
    if (touched) dirty.push(row)
  }
  if (dirty.length > 0) await repo.save(dirty)
}

async function writeFinalSteps(
  repo: Repository<VendorContractRentStep>,
  input: ApplyRentStepsInput,
  planned: PlannedStep[],
): Promise<void> {
  const updates: VendorContractRentStep[] = []
  for (const step of planned) {
    if (step.row == null) continue
    step.row.effectiveDate = step.effectiveDate
    step.row.amountCents = step.amountCents
    step.row.note = step.note
    step.row.deactivatedAt = null
    updates.push(step.row)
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
    if (updates.length > 0) await repo.save(updates)
    if (inserts.length > 0) await repo.save(inserts)
  } catch (err) {
    if (isActiveRentStepDateCollision(err)) {
      throw new RentStepRefusal(RENT_STEP_DUPLICATE_DATE_REFUSAL)
    }
    throw err
  }
}

async function persistPlans(
  em: EntityManager,
  input: ApplyRentStepsInput,
  stored: VendorContractRentStep[],
  planned: PlannedStep[],
): Promise<void> {
  const repo = em.getRepository(VendorContractRentStep)
  await freeLeavingDates(repo, input, stored, planned, new Date())
  await writeFinalSteps(repo, input, planned)
}

function unchangedResult(stored: VendorContractRentStep[], orgId: number): RentStepWriteResult {
  return {
    ...emptyRentStepWrite(),
    steps: toResponse(activeOwned(stored, orgId).map(asPlanned)),
  }
}

async function restampOwned(
  em: EntityManager,
  stored: VendorContractRentStep[],
  previousOrgId: number,
  orgId: number,
): Promise<void> {
  if (previousOrgId === orgId) return
  const dirty = stored.filter((row) => row.orgId === previousOrgId)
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
  const belonging = activeOwned(stored, input.previousOrgId)
  if (input.steps == null) {
    const detail = guardSteps(input, belonging.length > 0, belonging.map(asPlanned))
    if (detail != null) throw new RentStepRefusal(detail)
    await restampOwned(em, stored, input.previousOrgId, input.orgId)
    return unchangedResult(stored, input.orgId)
  }
  const { planned, audit } = planReplacement(stored, input.previousOrgId, input.steps)
  const detail = guardSteps(input, belonging.length > 0, planned)
  if (detail != null) throw new RentStepRefusal(detail)
  await persistPlans(em, input, stored, planned)
  const changed = audit.added.length + audit.updated.length + audit.deactivated.length > 0
  return { steps: toResponse(planned), changed, stepSlugs: audit }
}
