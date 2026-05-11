import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'

export { PLATFORM_ORG_TYPE_CODE }

/** Platform org administrator session, not impersonating (operator / admin UI). */
export function isOperatorSession(
  principal: SessionPrincipal | null | undefined,
  impersonation: SessionImpersonation | null | undefined,
): boolean {
  return (
    principal != null &&
    principal.homeIsAdmin === true &&
    principal.homeOrgType === PLATFORM_ORG_TYPE_CODE &&
    impersonation == null
  )
}
