import { NONCLINICAL_SCOPE_BY_KEY } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { grantEligiblePersonFeaturesForTest } from '../../../apps/api/src/__tests__/helpers/grantPersonFeatureForTest'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { seedMembershipForUser } from '../../../apps/api/src/services/users/UserOrgMembershipService'

export async function seedUser(
  ds: DataSource,
  p: {
    orgId: number
    email: string
    isAdmin?: boolean
    cognitoSub?: string | null
    deactivatedAt?: Date | null
  },
): Promise<User> {
  const u = new User()
  u.email = p.email.trim().toLowerCase()
  u.firstName = 'Int'
  u.lastName = 'Test'
  u.orgId = p.orgId
  u.isAdmin = p.isAdmin ?? false
  u.cognitoSub = p.cognitoSub ?? null
  u.deactivatedAt = p.deactivatedAt ?? null
  const saved = await ds.getRepository(User).save(u)
  // Session and principal resolution require an active membership, not only user.org_id.
  await seedMembershipForUser(ds.manager, saved)
  // Membership defaults to nonclinical scope "none". Practice admins in these tests are
  // org-wide, which is the "practice" grant (unrestricted). Platform orgs ignore the column.
  if (saved.isAdmin) {
    const practice = NONCLINICAL_SCOPE_BY_KEY.get('practice')
    if (practice == null) {
      throw new Error('nonclinical scope "practice" is missing from the catalog')
    }
    await ds.getRepository(UserOrgMembership).update(
      { userId: saved.id, orgId: saved.orgId },
      { nonclinicalScope: practice.code },
    )
  }
  await grantEligiblePersonFeaturesForTest(ds, saved.id, saved.orgId)
  return saved
}
