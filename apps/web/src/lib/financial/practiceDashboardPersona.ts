import type { SessionPrincipal } from '@quiver/types'

export type PracticeDashboardPersona = 'manager' | 'provider' | 'pcc'

/** Primary practice dashboard layout; admin flag wins over provider. */
export function resolvePracticeDashboardPersona(
  principal: Pick<SessionPrincipal, 'isAdmin' | 'isProvider'>,
): PracticeDashboardPersona {
  if (principal.isAdmin) {
    return 'manager'
  }
  if (principal.isProvider) {
    return 'provider'
  }
  return 'pcc'
}
