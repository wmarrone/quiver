import { describe, expect, it } from 'vitest'
import { RunStop, runAsWorker } from '../parallel/workerScope.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { CrossWorkerRecorder, crossWorkerViolations, tablesIn } from './crossWorker.js'

const READ_DANGLING =
  'SELECT COUNT(*) AS c FROM `child` AS c LEFT JOIN `parent` AS p ON p.`id` = c.`parent_id` WHERE p.`id` IS NULL'

/** Two workers in one phase: worker 1 owns `child`, worker 2 owns `other`. */
function twoWorkers(phase: string): CrossWorkerRecorder {
  const recorder = new CrossWorkerRecorder()
  recorder.onUnit({ phase, worker: 1, table: 'child' })
  recorder.onUnit({ phase, worker: 2, table: 'other' })
  return recorder
}

async function send(
  recorder: CrossWorkerRecorder,
  worker: number,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  const conn: SqlConn = { query: async () => [[], []] }
  await runAsWorker(worker, new RunStop(), async () => {
    await recorder.wrap(conn).query(sql, params)
  })
}

describe('cross-worker check (QVR-256 slice 7)', () => {
  it('reads the table names out of a statement and skips helper tables', () => {
    expect(tablesIn('UPDATE `a` JOIN `_sanitize_x` AS h ON 1 = 1 JOIN `b` ON 1 = 1')).toEqual([
      'a',
      'b',
    ])
  })

  it('passes a worker that touches only its own table, and the id-only dangling read', async () => {
    const recorder = twoWorkers('remap')
    await send(recorder, 1, 'UPDATE `child` SET `name` = ? WHERE `id` = ?', ['x', 1])
    await send(recorder, 1, READ_DANGLING)
    await send(recorder, 2, 'SELECT `id` FROM `other` WHERE `id` > ?', [0])
    expect(crossWorkerViolations(recorder)).toEqual([])
  })

  it('passes the merged dangling check, which reads each parent for ids only', async () => {
    const recorder = twoWorkers('remap')
    const merged =
      'SELECT SUM(c.`a` IS NOT NULL AND d0.`id` IS NULL) AS c0, SUM(c.`b` IS NOT NULL AND d1.`id` IS NULL) AS c1 FROM `child` AS c LEFT JOIN `parent` AS d0 ON d0.`id` = c.`a` LEFT JOIN `location` AS d1 ON d1.`id` = c.`b`'
    await send(recorder, 1, merged)
    expect(crossWorkerViolations(recorder)).toEqual([])
    expect(recorder.statements()).toEqual([merged])
    await send(recorder, 1, merged.replace('FROM `child`', 'FROM `other`'))
    expect(crossWorkerViolations(recorder)).toEqual([
      'remap: worker 1 read other, which it does not own',
    ])
  })

  it('ignores statements on the main connection', async () => {
    const recorder = twoWorkers('remap')
    const conn: SqlConn = { query: async () => [[], []] }
    await recorder.wrap(conn).query('UPDATE `other` SET `name` = ?', ['x'])
    expect(recorder.log).toHaveLength(2)
    expect(crossWorkerViolations(recorder)).toEqual([])
  })

  it('fails a write to a table another worker owns', async () => {
    const recorder = twoWorkers('remap')
    await send(recorder, 1, 'UPDATE `other` SET `name` = ?', ['x'])
    expect(crossWorkerViolations(recorder)).toEqual([
      'remap: worker 1 wrote other, which it does not own',
    ])
  })

  it('fails a read of a table another worker owns', async () => {
    const recorder = twoWorkers('json_writes')
    await send(recorder, 1, 'SELECT `id` FROM `other` WHERE `id` > ?', [0])
    expect(crossWorkerViolations(recorder)).toEqual([
      'json_writes: worker 1 read other, which it does not own',
    ])
  })

  it('fails an UPDATE shaped like the dangling read', async () => {
    const recorder = twoWorkers('remap')
    await send(
      recorder,
      1,
      `${READ_DANGLING} AND 1 = 1`
        .replace('SELECT', 'UPDATE')
        .replace(' WHERE', ' SET c.`id` = 1 WHERE'),
    )
    expect(crossWorkerViolations(recorder).length).toBeGreaterThan(0)
  })

  it('fails a worker that writes the id outside assign', async () => {
    const recorder = twoWorkers('remap')
    await send(recorder, 1, 'UPDATE `child` SET `id` = ? WHERE `id` = ?', [2, 1])
    expect(crossWorkerViolations(recorder)).toEqual(['remap: worker 1 wrote child.id'])
  })

  it('lets assign write the id of its own table', async () => {
    const recorder = twoWorkers('assign')
    await send(recorder, 1, 'UPDATE `child` SET `id` = ? WHERE `id` = ?', [2, 1])
    expect(crossWorkerViolations(recorder)).toEqual([])
  })

  it('fails an assign worker that reads or writes id map rows of another table', async () => {
    const recorder = twoWorkers('assign')
    await send(
      recorder,
      1,
      'SELECT m.`new_id` FROM `_sanitize_idmap` AS m WHERE m.table_name = ?',
      ['child'],
    )
    await send(recorder, 1, 'INSERT INTO `_sanitize_idmap` VALUES (?, ?, ?)', ['child', 1, 2])
    expect(crossWorkerViolations(recorder)).toEqual([])
    await send(
      recorder,
      1,
      'SELECT m.`new_id` FROM `_sanitize_idmap` AS m WHERE m.table_name = ?',
      ['other'],
    )
    await send(recorder, 1, 'INSERT INTO `_sanitize_idmap` VALUES (?, ?, ?)', ['other', 1, 2])
    expect(crossWorkerViolations(recorder)).toEqual(['assign: worker 1 used id map rows for other'])
  })

  it('lets later phases read the id map and fails a write to it', async () => {
    const recorder = twoWorkers('remap')
    await send(
      recorder,
      1,
      'SELECT m.`new_id` FROM `_sanitize_idmap` AS m WHERE m.`old_id` = ?',
      [1],
    )
    expect(crossWorkerViolations(recorder)).toEqual([])
    await send(recorder, 1, 'UPDATE `_sanitize_idmap` SET `new_id` = ?', [3])
    await send(recorder, 1, 'DELETE FROM `_sanitize_idmap` WHERE `old_id` = ?', [1])
    expect(crossWorkerViolations(recorder)).toEqual(['remap: worker 1 wrote the id map'])
  })

  it('treats a statement from a worker with no unit as owning nothing', async () => {
    const recorder = new CrossWorkerRecorder()
    await send(recorder, 3, 'SELECT `id` FROM `child`')
    expect(crossWorkerViolations(recorder)).toEqual([
      'unknown: worker 3 read child, which it does not own',
    ])
  })
})
