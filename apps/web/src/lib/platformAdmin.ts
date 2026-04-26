import type { SessionPrincipal } from '@quiver/types'
import { ORG_TYPES } from '@quiver/types'

export const PLATFORM_ORG_TYPE_CODE = ORG_TYPES.find((t) => t.key === 'platform')!.code

export function isPlatformAdmin(p: SessionPrincipal | null | undefined): boolean {
  return p != null && p.isAdmin === true && p.orgType === PLATFORM_ORG_TYPE_CODE
}
