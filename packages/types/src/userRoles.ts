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

const AUD_PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code

/** True when `orgType` is Audiology or ENT practice (HIPAA CE practices). */
export function isPracticeOrgTypeCode(orgType: number): boolean {
  return orgType === AUD_PRACTICE || orgType === ENT_PRACTICE
}

/**
 * Role keys derived from the user's **home** organization type and flags.
 * Used with `effectiveOrgType` for feature resolution (defaults are per effective org type + role).
 *
 * - Practice: manager (`isAdmin`), provider (`isProvider` without admin), PCC (neither).
 *   Manager who also provides: both `practice_manager` and `practice_provider` (union for features).
 * - Platform: `platform_admin` | `platform_user`.
 * - Other org types: `org_admin` | `org_user`.
 */
export function roleKeysForUser(
  homeOrgType: number,
  isAdmin: boolean,
  isProvider: boolean,
): readonly RoleKey[] {
  if (homeOrgType === PLATFORM) {
    return [isAdmin ? 'platform_admin' : 'platform_user']
  }
  if (isPracticeOrgTypeCode(homeOrgType)) {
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
