import { ORG_TYPE_BY_KEY } from '@quiver/types'
import type { Principal } from '../../types/principal'

export const PLATFORM_ORG_TYPE = ORG_TYPE_BY_KEY.get('platform')?.code
if (PLATFORM_ORG_TYPE == null) {
  throw new Error('Missing platform org type in ORG_TYPE_BY_KEY')
}

export function isPlatformAdmin(p: Principal): boolean {
  return p.isAdmin && p.orgType === PLATFORM_ORG_TYPE
}
