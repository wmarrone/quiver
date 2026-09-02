import type { DataSource } from 'typeorm'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'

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
  u.isProvider = false
  u.cognitoSub = p.cognitoSub ?? null
  u.deactivatedAt = p.deactivatedAt ?? null
  const saved = await ds.getRepository(User).save(u)
  const membership = new UserOrgMembership()
  membership.userId = saved.id
  membership.orgId = saved.orgId
  membership.isAdmin = saved.isAdmin
  membership.isProvider = saved.isProvider
  membership.deactivatedAt = null
  await ds.getRepository(UserOrgMembership).save(membership)
  return saved
}
