import type { SqlConn } from '../schema-coverage/liveSchema.js'

export type RecordedKind = 'query' | 'start' | 'commit' | 'rollback'

export interface RecordedStatement {
  kind: RecordedKind
  sql: string
}

/** Wraps a connection and records every statement, including transaction boundaries. */
export function recordingConn(inner: SqlConn): {
  conn: SqlConn
  events: RecordedStatement[]
} {
  const events: RecordedStatement[] = []
  return {
    events,
    conn: {
      async query(sql: string, params?: unknown[]): Promise<[unknown, unknown]> {
        const text = sql.trim()
        const head = text.slice(0, 24).toUpperCase()
        const kind: RecordedKind = head.startsWith('START TRANSACTION')
          ? 'start'
          : head.startsWith('COMMIT')
            ? 'commit'
            : head.startsWith('ROLLBACK')
              ? 'rollback'
              : 'query'
        events.push({ kind, sql: text })
        return inner.query(sql, params)
      },
    },
  }
}
