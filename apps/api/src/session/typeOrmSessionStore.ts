import session from 'express-session'
import type { DataSource } from 'typeorm'
import { ExpressSession } from '../entities/ExpressSession'

type Callback = (err?: unknown) => void

/**
 * `express-session` `Store` backed by MySQL (Aurora) via TypeORM.
 */
export function createTypeOrmSessionStore(dataSource: DataSource): session.Store {
  const repo = dataSource.getRepository(ExpressSession)

  class TypeOrmSessionStore extends session.Store {
    get(
      sid: string,
      callback: (err: unknown, sessionData?: session.SessionData | null) => void,
    ): void {
      void (async () => {
        try {
          const row = await repo.findOne({ where: { sid } })
          if (row == null) {
            callback(null, null)
            return
          }
          if (row.expiresAt < new Date()) {
            await repo.delete({ sid })
            callback(null, null)
            return
          }
          const parsed = JSON.parse(row.data) as session.SessionData
          callback(null, parsed)
        } catch (e) {
          callback(e)
        }
      })()
    }

    set(sid: string, sess: session.SessionData, callback?: Callback): void {
      void (async () => {
        try {
          const expires = resolveSessionExpiry(sess)
          const data = JSON.stringify(sess)
          const row = repo.create({ sid, data, expiresAt: expires })
          await repo.save(row)
          callback?.()
        } catch (e) {
          callback?.(e)
        }
      })()
    }

    destroy(sid: string, callback?: Callback): void {
      void (async () => {
        try {
          await repo.delete({ sid })
          callback?.()
        } catch (e) {
          callback?.(e)
        }
      })()
    }

    touch(sid: string, sess: session.SessionData, callback?: Callback): void {
      this.set(sid, sess, callback)
    }
  }

  return new TypeOrmSessionStore()
}

function resolveSessionExpiry(sess: session.SessionData): Date {
  if (sess.cookie?.expires) {
    return new Date(sess.cookie.expires)
  }
  const maxAge =
    typeof sess.cookie?.maxAge === 'number' && sess.cookie.maxAge > 0
      ? sess.cookie.maxAge
      : 24 * 60 * 60 * 1000
  return new Date(Date.now() + maxAge)
}
