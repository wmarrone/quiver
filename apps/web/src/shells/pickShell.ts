import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import { ORG_TYPES } from '@quiver/types'

const PLATFORM_CODE = ORG_TYPES.find((t) => t.key === 'platform')!.code
const AUD_PRACTICE = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const ENT_PRACTICE = ORG_TYPES.find((t) => t.key === 'ent_practice')!.code

export type ShellKey = 'operator' | 'practice' | 'portfolio'

/**
 * Selects the UI shell from session identity.
 * - `operator`: home org is Platform and not impersonating (admin and non-admin share the shell).
 * - `practice` / `portfolio`: effective org type while impersonating or for customer home orgs.
 */
export function pickShell(
  principal: SessionPrincipal,
  impersonation: SessionImpersonation | null,
): ShellKey {
  if (principal.homeOrgType === PLATFORM_CODE && impersonation == null) {
    return 'operator'
  }
  const t = principal.orgType
  if (t === AUD_PRACTICE || t === ENT_PRACTICE) {
    return 'practice'
  }
  return 'portfolio'
}
