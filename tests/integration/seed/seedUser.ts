import type { DataSource } from 'typeorm'
import { User } from '../../../apps/api/src/entities/User'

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
  return ds.getRepository(User).save(u)
}
