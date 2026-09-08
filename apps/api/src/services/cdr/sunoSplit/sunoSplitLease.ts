import type { DataSource } from 'typeorm'
import { CdrSunoSplitLease } from '../../../entities/CdrSunoSplitLease'

export const SUNO_SPLIT_LEASE_ID = 1
/** Short TTL; run.ts renews on a timer for the whole job. */
export const SUNO_SPLIT_LEASE_MS = 20 * 60 * 1000
export const SUNO_SPLIT_LEASE_RENEW_MS = 5 * 60 * 1000

export async function acquireSunoSplitLease(
  dataSource: DataSource,
  holder: string,
  now: Date = new Date(),
  leaseMs: number = SUNO_SPLIT_LEASE_MS,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    const repo = manager.getRepository(CdrSunoSplitLease)
    const row = await repo.findOne({
      where: { id: SUNO_SPLIT_LEASE_ID },
      lock: { mode: 'pessimistic_write' },
    })
    if (row == null) {
      throw new Error('cdr_suno_split_lease id=1 is missing; run migrations')
    }
    if (row.expiresAt.getTime() > now.getTime()) {
      return false
    }
    row.holder = holder
    row.acquiredAt = now
    row.expiresAt = new Date(now.getTime() + leaseMs)
    await repo.save(row)
    return true
  })
}

export async function renewSunoSplitLease(
  dataSource: DataSource,
  holder: string,
  now: Date = new Date(),
  leaseMs: number = SUNO_SPLIT_LEASE_MS,
): Promise<boolean> {
  const result = await dataSource
    .createQueryBuilder()
    .update(CdrSunoSplitLease)
    .set({ expiresAt: new Date(now.getTime() + leaseMs) })
    .where('id = :id AND holder = :holder', { id: SUNO_SPLIT_LEASE_ID, holder })
    .execute()
  return (result.affected ?? 0) > 0
}

export async function releaseSunoSplitLease(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource
    .createQueryBuilder()
    .update(CdrSunoSplitLease)
    .set({ holder: '', expiresAt: new Date(0) })
    .where('id = :id AND holder = :holder', { id: SUNO_SPLIT_LEASE_ID, holder })
    .execute()
}
