import { HIERARCHICAL_CONTEXTS } from '@quiver/types'
import type { CrossOrgAccessLevel } from './CrossOrgAccessResolver'

const RANK: Record<CrossOrgAccessLevel, number> = {
  full: 3,
  read: 2,
  restricted: 1,
}

export function rankAccess(a: CrossOrgAccessLevel): number {
  return RANK[a]
}

export function morePermissive(
  a: CrossOrgAccessLevel,
  b: CrossOrgAccessLevel,
): CrossOrgAccessLevel {
  return rankAccess(a) >= rankAccess(b) ? a : b
}

/** Narrowest grant along a multi-hop path (weakest link). */
export function leastPermissive(
  a: CrossOrgAccessLevel,
  b: CrossOrgAccessLevel,
): CrossOrgAccessLevel {
  return rankAccess(a) <= rankAccess(b) ? a : b
}

const PARTNER = 5
const VENDOR = 4

/**
 * Access for principal `principalOrg` to org `otherOrg` using one active relationship edge
 * `source` → `target`. `otherOrg` must be either `source` or `target` and differ from
 * `principalOrg`.
 */
export function accessAlongEdge(
  principalOrg: number,
  otherOrg: number,
  source: number,
  target: number,
  context: number,
  isHipaaBa: boolean,
  isAdmin: boolean,
): CrossOrgAccessLevel | null {
  if (otherOrg !== source && otherOrg !== target) {
    return null
  }
  if (principalOrg === otherOrg) {
    return null
  }
  if (principalOrg !== source && principalOrg !== target) {
    return null
  }

  const forward = principalOrg === source && otherOrg === target
  const backward = principalOrg === target && otherOrg === source

  if (HIERARCHICAL_CONTEXTS.has(context)) {
    if (forward) {
      if (isHipaaBa) {
        return 'restricted'
      }
      return isAdmin ? 'full' : 'read'
    }
    if (backward) {
      return null
    }
    return null
  }

  if (context === VENDOR) {
    if (forward) {
      return isHipaaBa ? 'restricted' : 'read'
    }
    return null
  }

  if (context === PARTNER) {
    if (forward || backward) {
      return isHipaaBa ? 'restricted' : 'read'
    }
    return null
  }

  return null
}
