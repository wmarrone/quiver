import { In, type DataSource, type FindOperator } from 'typeorm'
import { Contact } from '../../entities/Contact'
import { Vendor } from '../../entities/Vendor'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from './resolveMasterDataScope'

export type MasterEntity = 'vendor' | 'contact'

export type MasterAssignment =
  | { kind: 'keep' }
  | { kind: 'clear'; fromSlug: string | null }
  | { kind: 'set'; id: number; fromSlug: string | null; toSlug: string }

export type AssignmentAudit = {
  vendorChange?: { from: string | null; to: string }
  contactChange?: { from: string | null; to: string | null }
}

type MasterRow = { id: number; slug: string; orgId: number; deactivatedAt: Date | null }
type MasterWhere = { id: number } | { slug: string; orgId: FindOperator<number> }

/**
 * Missing, out-of-scope, and non-current deactivated slugs must be indistinguishable,
 * so every refusal is this one body with no `detail`.
 */
export const ASSIGNMENT_NOT_FOUND: Readonly<Record<MasterEntity, ProblemResult>> = {
  vendor: problemResult(404, PROBLEM_TYPES.notFound, 'Vendor not found'),
  contact: problemResult(404, PROBLEM_TYPES.notFound, 'Contact not found'),
}

async function loadRow(
  dataSource: DataSource,
  entity: MasterEntity,
  where: MasterWhere,
): Promise<MasterRow | null> {
  const select: ('id' | 'slug' | 'orgId' | 'deactivatedAt')[] = [
    'id',
    'slug',
    'orgId',
    'deactivatedAt',
  ]
  return entity === 'vendor'
    ? dataSource.getRepository(Vendor).findOne({ where, select })
    : dataSource.getRepository(Contact).findOne({ where, select })
}

/**
 * Resolves a submitted vendor or contact slug for a contract or license owned by
 * `ownerOrgId` (the final owner, after any owner move). The writer may attach only a
 * row in that owner's master-data scope.
 *
 * - `submitted === undefined` (key omitted) keeps the stored row, but an owner move
 *   still re-validates it against the final owner.
 * - An unchanged slug is decided by comparing to the slug loaded from `storedId`, never
 *   by looking up the submitted slug, and only when the owner did not change.
 * - A deactivated row is accepted only when it is the stored row.
 */
export async function resolveOwnerMasterAssignment(
  dataSource: DataSource,
  entity: MasterEntity,
  input: {
    ownerOrgId: number
    ownerChanged: boolean
    storedId: number | null
    submitted: string | null | undefined
  },
): Promise<MasterAssignment | ProblemResult> {
  const notFound = ASSIGNMENT_NOT_FOUND[entity]
  const stored =
    input.storedId != null ? await loadRow(dataSource, entity, { id: input.storedId }) : null
  const fromSlug = stored?.slug ?? null

  if (input.submitted === undefined) {
    if (!input.ownerChanged || stored == null) return { kind: 'keep' }
    const scope = await resolveMasterDataScopeOrgIds(dataSource, input.ownerOrgId)
    return scope.includes(stored.orgId) ? { kind: 'keep' } : notFound
  }

  if (input.submitted === null) {
    return stored == null ? { kind: 'keep' } : { kind: 'clear', fromSlug }
  }

  if (!input.ownerChanged && stored != null && input.submitted === stored.slug) {
    return { kind: 'keep' }
  }

  const scope = await resolveMasterDataScopeOrgIds(dataSource, input.ownerOrgId)
  const row = await loadRow(dataSource, entity, { slug: input.submitted, orgId: In(scope) })
  if (row == null) return notFound
  if (row.id === input.storedId) return { kind: 'keep' }
  if (row.deactivatedAt != null) return notFound
  return { kind: 'set', id: row.id, fromSlug, toSlug: row.slug }
}

/** Applies a resolution to the record, its `changed` list, and the audit diff (slugs only). */
export function applyMasterAssignment(
  assignment: MasterAssignment,
  entity: MasterEntity,
  target: { setId(id: number | null): void; changed: string[]; audit: AssignmentAudit },
): void {
  if (assignment.kind === 'keep') return
  const to = assignment.kind === 'set' ? assignment.toSlug : null
  target.setId(assignment.kind === 'set' ? assignment.id : null)
  if (entity === 'vendor') {
    target.changed.push('vendorSlug')
    if (to != null) target.audit.vendorChange = { from: assignment.fromSlug, to }
  } else {
    target.changed.push('contactSlug')
    target.audit.contactChange = { from: assignment.fromSlug, to }
  }
}
