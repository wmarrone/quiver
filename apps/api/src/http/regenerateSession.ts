import type { Request } from 'express'

/** Issue a new session id before privilege elevation (staff login or guest claim). */
export function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof req.session.regenerate !== 'function') {
      resolve()
      return
    }
    req.session.regenerate((err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}
