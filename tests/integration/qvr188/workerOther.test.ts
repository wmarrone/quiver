import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { describeDb } from '../setup'
import { waitForBothWorkers, waitForMarker } from './workerIsolationSync'

describeDb('qvr188 other worker', () => {
  it('does not see the marker row written by the other worker', async () => {
    await waitForBothWorkers()
    await waitForMarker()
    const rows = (await AppDataSource.query('SELECT DATABASE() AS db')) as Array<{ db: string | null }>
    expect(rows[0]?.db).toBe(process.env.DB_NAME)
    const tables = (await AppDataSource.query(
      "SHOW TABLES LIKE 'qvr188_worker_marker'",
    )) as unknown[]
    expect(tables).toHaveLength(0)
  })
})
