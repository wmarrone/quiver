import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import { ORG_TYPES } from '@quiver/types'

const PLATFORM_CODE = ORG_TYPES.find((t) => t.key === 'platform')!.code
const AUD_PRACTICE = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const ENT_PRACTICE = ORG_TYPES.find((t) => t.key === 'ent_practice')!.code

export type ShellKey = 'operator' | 'practice' | 'portfolio' | 'no_access'

/**
 * Selects the UI shell from the signed-in user's home identity and the optional
 * impersonation context. Operator shell requires a home platform admin AND no
 * active impersonation; while impersonating an operator falls into the target's shell.
 */
export function pickShell(
  principal: SessionPrincipal,
  impersonation: SessionImpersonation | null,
): ShellKey {
  if (principal.homeOrgType === PLATFORM_CODE && principal.homeIsAdmin && impersonation == null) {
    return 'operator'
  }
  if (principal.homeOrgType === PLATFORM_CODE && !principal.homeIsAdmin) {
    return 'portfolio'
  }
  const t = principal.orgType
  if (t === AUD_PRACTICE || t === ENT_PRACTICE) {
    return 'practice'
  }
  return 'portfolio'
}
