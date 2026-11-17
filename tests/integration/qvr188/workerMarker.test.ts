import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { describeDb } from '../setup'
import { markWritten, waitForBothWorkers } from './workerIsolationSync'

describeDb('qvr188 worker marker', () => {
  it('writes a marker row in this worker database', async () => {
    await waitForBothWorkers()
    const rows = (await AppDataSource.query('SELECT DATABASE() AS db')) as Array<{ db: string | null }>
    expect(rows[0]?.db).toBe(process.env.DB_NAME)
    await AppDataSource.query('CREATE TABLE qvr188_worker_marker (marker INT NOT NULL)')
    await AppDataSource.query('INSERT INTO qvr188_worker_marker (marker) VALUES (1)')
    const found = (await AppDataSource.query(
      'SELECT marker FROM qvr188_worker_marker',
    )) as Array<{ marker: number }>
    expect(found).toEqual([{ marker: 1 }])
    await markWritten()
  })
})
