import { expect } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'

/**
 * Asserts exactly one audit row for this resource.
 * A global action count races other files, which share one database under the forks pool.
 */
export async function expectOneAudit(
  action: string,
  resourceType: string,
  resourceId: number,
): Promise<void> {
  const n = await AppDataSource.getRepository(AuditLog).count({
    where: { action: action as never, resourceType, resourceId },
  })
  expect(n, `${action} for ${resourceType} ${resourceId}`).toBe(1)
}
