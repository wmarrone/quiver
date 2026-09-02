import type { DataSource } from 'typeorm'
import { NONCLINICAL_SCOPE_BY_KEY } from '@quiver/types'
import { Org } from '../../../apps/api/src/entities/Org'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'

const practiceWideScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code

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
  const org = await ds.getRepository(Org).findOneByOrFail({ id: p.orgId })
  const u = new User()
  u.email = p.email.trim().toLowerCase()
  u.firstName = 'Int'
  u.lastName = 'Test'
  u.org = org
  u.orgId = org.id
  u.isAdmin = p.isAdmin ?? false
  u.isProvider = false
  u.cognitoSub = p.cognitoSub ?? null
  u.deactivatedAt = p.deactivatedAt ?? null
  const saved = await ds.getRepository(User).save(u)
  const membership = new UserOrgMembership()
  membership.user = saved
  membership.org = org
  membership.userId = saved.id
  membership.orgId = org.id
  membership.isAdmin = p.isAdmin === true
  membership.isProvider = false
  membership.nonclinicalScope = practiceWideScope
  membership.deactivatedAt = null
  await ds.getRepository(UserOrgMembership).save(membership)
  return saved
}
