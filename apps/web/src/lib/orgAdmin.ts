import type { SessionPrincipal } from '@quiver/types'

/** Organization administrator: may manage users and locations for their org (session org). */
export function isOrgAdmin(p: SessionPrincipal | null | undefined): boolean {
  return p != null && p.isAdmin === true
}
