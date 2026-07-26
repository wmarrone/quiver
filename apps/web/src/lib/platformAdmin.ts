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

/**
 * The signed-in user belongs to the platform org (Quiver staff), regardless of
 * admin flag or impersonation. `homeOrgType` reflects the actor's home org and
 * stays stable while impersonating, so this remains true even when the platform
 * user is viewing another org.
 */
export function isPlatformStaff(principal: SessionPrincipal | null | undefined): boolean {
  return principal != null && principal.homeOrgType === PLATFORM_ORG_TYPE_CODE
}
