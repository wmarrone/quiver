import type { User as QuiverUser } from '../entities/User'
import type { Principal } from './principal'
import type { GuestPrincipal } from './guestPrincipal'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'

/** Passport `deserializeUser` loads our ORM user onto `req.user`. */
declare global {
  namespace Express {
    // Merges with Passport: empty child interface is the standard augmentation pattern.
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface User extends QuiverUser {}

    interface Request {
      principal?: Principal
      audit?: AuditLogWriter
      guestPrincipal?: GuestPrincipal
    }
  }
}
export {}
