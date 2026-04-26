import type { DataSource } from 'typeorm'
import { AuthDomain } from '../../../apps/api/src/entities/AuthDomain'

export async function seedAuthDomain(
  ds: DataSource,
  p: {
    orgId: number
    domain: string
    providerType: string
    syncStatus: string
    cognitoIdpName?: string | null
    providerConfig?: Record<string, unknown>
    verificationToken?: string | null
    verifiedAt?: Date | null
  },
): Promise<AuthDomain> {
  const ad = new AuthDomain()
  ad.orgId = p.orgId
  ad.domain = p.domain.trim().toLowerCase()
  ad.providerType = p.providerType
  ad.cognitoIdpName = p.cognitoIdpName ?? null
  ad.providerConfig = p.providerConfig ?? {}
  ad.verificationToken = p.verificationToken ?? null
  ad.verifiedAt = p.verifiedAt ?? null
  ad.syncStatus = p.syncStatus
  ad.deactivatedAt = null
  return ds.getRepository(AuthDomain).save(ad)
}
