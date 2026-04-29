import type { SessionPrincipal } from '@quiver/types'

/**
 * Whether the current session may access PHI-bearing surfaces for the effective org context.
 * When `false`, wrap PHI routes in `<RequirePhiAccess>` (or equivalent) so users with only
 * stakeholder paths into an org see financial / aggregate views only.
 *
 * @see docs/identity-and-auth-architecture.md (principal `canAccessPhi`, `requirePhiAccess`)
 */
export function sessionCanAccessPhi(p: SessionPrincipal | null | undefined): boolean {
  return p?.canAccessPhi !== false
}
