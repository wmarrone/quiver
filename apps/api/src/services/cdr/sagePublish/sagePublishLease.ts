import type { DataSource } from 'typeorm'
import { SageExportPublishLease } from '../../../entities/SageExportPublishLease'

export const SAGE_PUBLISH_LEASE_ID = 1
export const SAGE_PUBLISH_LEASE_MS = 20 * 60 * 1000
export const SAGE_PUBLISH_LEASE_RENEW_MS = 5 * 60 * 1000

export async function acquireSagePublishLease(
  dataSource: DataSource,
  holder: string,
  now: Date = new Date(),
  leaseMs: number = SAGE_PUBLISH_LEASE_MS,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    const repo = manager.getRepository(SageExportPublishLease)
    const row = await repo.findOne({
      where: { id: SAGE_PUBLISH_LEASE_ID },
      lock: { mode: 'pessimistic_write' },
    })
    if (row == null) {
      throw new Error('sage_export_publish_lease id=1 is missing; run migrations')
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

export async function renewSagePublishLease(
  dataSource: DataSource,
  holder: string,
  now: Date = new Date(),
  leaseMs: number = SAGE_PUBLISH_LEASE_MS,
): Promise<boolean> {
  const result = await dataSource
    .createQueryBuilder()
    .update(SageExportPublishLease)
    .set({ expiresAt: new Date(now.getTime() + leaseMs) })
    .where('id = :id AND holder = :holder', { id: SAGE_PUBLISH_LEASE_ID, holder })
    .execute()
  return (result.affected ?? 0) > 0
}

export async function releaseSagePublishLease(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource
    .createQueryBuilder()
    .update(SageExportPublishLease)
    .set({ holder: '', expiresAt: new Date(0) })
    .where('id = :id AND holder = :holder', { id: SAGE_PUBLISH_LEASE_ID, holder })
    .execute()
}
