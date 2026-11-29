import { ORG_TYPE_BY_KEY } from './orgTypes.js'

/** Canonical role keys for feature defaults and access resolution. */
export const ROLE_KEYS = [
  'platform_admin',
  'platform_user',
  'practice_manager',
  'practice_provider',
  'practice_pcc',
  'org_admin',
  'org_user',
] as const

export type RoleKey = (typeof ROLE_KEYS)[number]

/** Role key for Quiver staff with the platform admin flag (home org Platform). */
export const PLATFORM_ADMIN_ROLE_KEY = 'platform_admin' satisfies RoleKey

/** Short labels for admin UI (Feature Access grids, etc.). Title case. */
const ROLE_KEY_DISPLAY_LABELS: Record<RoleKey, string> = {
  platform_admin: 'Admin',
  platform_user: 'User',
  practice_manager: 'Manager',
  practice_provider: 'Provider',
  practice_pcc: 'PCC',
  org_admin: 'Admin',
  org_user: 'User',
}

export function roleKeyDisplayLabel(role: RoleKey): string {
  return ROLE_KEY_DISPLAY_LABELS[role]
}

const AUD_PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code

/** True when `orgType` is Audiology or ENT practice (HIPAA CE practices). */
export function isPracticeOrgTypeCode(orgType: number): boolean {
  return orgType === AUD_PRACTICE || orgType === ENT_PRACTICE
}

/** Practice orgs and practice-group Networks use non-clinical operating-unit grants. */
export function orgUsesNonclinicalGrants(orgType: number, isPracticeGroup: boolean): boolean {
  return isPracticeOrgTypeCode(orgType) || isPracticeGroup
}

/**
 * True when memberships in this org use the practice role vocabulary
 * (`practice_manager`, `practice_provider`, `practice_pcc`).
 */
export function orgUsesPracticeRoles(orgType: number, isPracticeGroup: boolean): boolean {
  if (orgType === PLATFORM) {
    return false
  }
  return isPracticeOrgTypeCode(orgType) || (orgType === NETWORK && isPracticeGroup)
}

/**
 * Role keys derived from the user's **home** organization type, practice-group flag, and flags.
 *
 * - Platform: `platform_admin` | `platform_user`.
 * - Practice OR practice-group Network: manager (`isAdmin`), provider (`isProvider` without admin),
 *   PCC (neither). Manager who also provides gets both `practice_manager` and `practice_provider`.
 * - Other customer org types (including regular Networks): `org_admin` | `org_user`.
 */
export function roleKeysForUser(
  homeOrgType: number,
  isPracticeGroup: boolean,
  isAdmin: boolean,
  isProvider: boolean,
): readonly RoleKey[] {
  if (homeOrgType === PLATFORM) {
    return [isAdmin ? 'platform_admin' : 'platform_user']
  }
  if (orgUsesPracticeRoles(homeOrgType, isPracticeGroup)) {
    if (isAdmin && isProvider) {
      return ['practice_manager', 'practice_provider']
    }
    if (isAdmin) {
      return ['practice_manager']
    }
    if (isProvider) {
      return ['practice_provider']
    }
    return ['practice_pcc']
  }
  return [isAdmin ? 'org_admin' : 'org_user']
}

/** Display label matching the web org switcher (`Manager · Provider`, `PCC`, `Admin`, `User`). */
export function formatMembershipRoleLabel(
  orgType: number,
  isPracticeGroup: boolean,
  isAdmin: boolean,
  isProvider: boolean,
): string {
  return roleKeysForUser(orgType, isPracticeGroup, isAdmin, isProvider)
    .map((r) => roleKeyDisplayLabel(r))
    .join(' · ')
}
