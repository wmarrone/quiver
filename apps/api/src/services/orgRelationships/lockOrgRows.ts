import type { EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'

/**
 * Lock org rows for the rest of this transaction, lowest id first, so a
 * concurrent deactivation cannot commit between the active check and the insert.
 */
export async function lockOrgRows(
  manager: EntityManager,
  orgIds: readonly number[],
): Promise<Org[]> {
  const ids = [...new Set(orgIds)].sort((a, b) => a - b)
  if (ids.length === 0) {
    return []
  }
  return manager
    .getRepository(Org)
    .createQueryBuilder('o')
    .setLock('pessimistic_write')
    .where('o.id IN (:...ids)', { ids })
    .orderBy('o.id', 'ASC')
    .getMany()
}
