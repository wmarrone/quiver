import type { DataSource, EntityManager } from 'typeorm'
import { ARROW_PATIENT_INTAKE_SLUG } from '@quiver/types'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'

/**
 * Slugs reserved as render-only templates that can never become assignable
 * across any version (BH45R-1, BH45P-1).
 */
export const RENDER_ONLY_DEFINITION_SLUGS: ReadonlySet<string> = new Set([
  ARROW_PATIENT_INTAKE_SLUG,
])

export class NonAssignableDefinitionError extends Error {
  readonly slug: string

  constructor(slug: string) {
    super(`Workflow definition '${slug}' is render-only and cannot be assigned or sent`)
    this.name = 'NonAssignableDefinitionError'
    this.slug = slug
  }
}

export function isRenderOnlyDefinitionSlug(slug: string): boolean {
  return RENDER_ONLY_DEFINITION_SLUGS.has(slug)
}

export function isDefinitionAssignable(
  def: Pick<WorkflowDefinition, 'slug' | 'isAssignable'>,
): boolean {
  return def.isAssignable !== false && !isRenderOnlyDefinitionSlug(def.slug)
}

export function assertDefinitionAssignable(
  def: Pick<WorkflowDefinition, 'slug' | 'isAssignable'>,
): void {
  if (!isDefinitionAssignable(def)) {
    throw new NonAssignableDefinitionError(def.slug)
  }
}

/**
 * Determine `is_assignable` for a newly created draft version of `slug`
 * (BH45P-1): render-only slugs and slugs whose latest version is non-assignable
 * stay non-assignable on every future version (v2, v3, ...).
 */
export async function resolveIsAssignableForNewDraft(
  dataSource: DataSource,
  slug: string,
): Promise<boolean> {
  if (isRenderOnlyDefinitionSlug(slug)) return false
  const latest = await dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug },
    order: { version: 'DESC' },
  })
  if (latest != null && latest.isAssignable === false) return false
  return true
}

/**
 * Verify every item on an assignment belongs to an assignable definition using
 * a single join query across `workflow_assignment_item` -> `workflow_definition`.
 */
export async function assertAssignmentDefinitionsAssignable(
  dataSource: DataSource | EntityManager,
  assignmentId: number,
): Promise<void> {
  const items = await dataSource
    .getRepository(WorkflowAssignmentItem)
    .createQueryBuilder('item')
    .innerJoinAndSelect('item.workflowDefinition', 'def')
    .where('item.workflowAssignmentId = :assignmentId', { assignmentId })
    .getMany()
  for (const item of items) {
    assertDefinitionAssignable(item.workflowDefinition)
  }
}
