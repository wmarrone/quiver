import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { recordingConn } from './recordingConn.js'

describe('recordingConn', () => {
  it('records statements and transaction boundaries in order', async () => {
    const seen: string[] = []
    const inner: SqlConn = {
      async query(sql: string): Promise<[unknown, unknown]> {
        seen.push(sql)
        return [[], []]
      },
    }
    const recorded = recordingConn(inner)
    await recorded.conn.query('START TRANSACTION')
    await recorded.conn.query('UPDATE `t` SET `c` = ? WHERE `id` = ?', ['a', '1'])
    await recorded.conn.query('COMMIT')
    await recorded.conn.query('ROLLBACK')
    expect(recorded.events.map((event) => event.kind)).toEqual([
      'start',
      'query',
      'commit',
      'rollback',
    ])
    expect(seen).toHaveLength(4)
  })
})
