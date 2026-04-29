import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainSyncService } from '../../services/authDomainSync/AuthDomainSyncService'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import { CognitoSyncError } from '../../services/cognito/types'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'

function makeAd(overrides: Partial<AuthDomain> = {}): AuthDomain {
  const ad = new AuthDomain()
  ad.id = 1
  ad.slug = 'slugsyncservice0000000000'
  ad.orgId = 1
  ad.domain = 'acme.com'
  ad.providerType = 'google_workspace'
  ad.cognitoIdpName = null
  ad.providerConfig = { client_id: 'x' }
  ad.verificationToken = null
  ad.verifiedAt = new Date()
  ad.syncStatus = 'verified'
  ad.deactivatedAt = null
  Object.assign(ad, overrides)
  return ad
}

describe('AuthDomainSyncService', () => {
  const principal = {
    userId: 1,
    orgId: 1,
    orgSlug: 'p',
    isAdmin: true,
    orgType: 0,
    effectiveOrgId: 1,
    effectiveOrgSlug: 'p',
    effectiveOrgType: 0,
    isCrossOrg: false,
    canAccessPhi: true,
  }

  it('on provision Cognito failure, sets sync_status back to verified and audits', async () => {
    const cognito = {
      createIdentityProvider: vi.fn().mockRejectedValue(new CognitoSyncError('no', 'SDK_ERROR')),
    } as unknown as CognitoProvisioningService
    const row = makeAd()
    const dataSource = {
      getRepository: () => ({
        findOne: async (opts: { where: { id: number; deactivatedAt?: null } }) =>
          opts.where.id === 1 ? { ...row } : null,
        update: async (
          _w: { id: number },
          v: { syncStatus?: string; cognitoIdpName?: string | null },
        ) => {
          if (v.syncStatus != null) {
            row.syncStatus = v.syncStatus
          }
          if (v.cognitoIdpName !== undefined) {
            row.cognitoIdpName = v.cognitoIdpName
          }
        },
        findOneOrFail: async () => {
          return { ...row }
        },
      }),
    } as unknown as DataSource
    const audit = {
      log: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito)
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'COGNITO_SYNC_FAILED' }),
      principal,
    )
    expect(out.syncStatus).toBe('verified')
  })

  it('listDrift flags active rows whose cognitoIdp is missing in Cognito', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'orphan' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'other' }] }),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito)
    const drift = await sync.listDrift()
    expect(drift).toHaveLength(1)
    expect(drift[0]!.issue).toBe('cognito_idp_missing')
  })
})
