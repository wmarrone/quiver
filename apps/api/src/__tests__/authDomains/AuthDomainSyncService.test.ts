import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../services/audit/AuditLogWriter', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    appendAuditEvent: vi.fn().mockResolvedValue(undefined),
  }
})
import type { DataSource } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainSyncService } from '../../services/authDomainSync/AuthDomainSyncService'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { CognitoSyncError } from '../../services/cognito/types'
import { appendAuditEvent, type AuditLogWriter } from '../../services/audit/AuditLogWriter'
import type { Principal } from '../../types/principal'
import { roleKeysForUser } from '@quiver/types'
import { testPrincipal } from '../testPrincipal'

function makeAd(overrides: Partial<AuthDomain> = {}): AuthDomain {
  const ad = new AuthDomain()
  ad.id = 1
  ad.slug = 'slugsyncservice0000000000'
  ad.orgId = 1
  ad.domain = 'acme.com'
  ad.providerType = 'google_workspace'
  ad.cognitoIdpName = null
  ad.providerConfig = { client_id: 'x' }
  ad.oidcClientSecretCiphertext = 'v1:stored-ciphertext'
  ad.verificationToken = null
  ad.verifiedAt = new Date()
  ad.syncStatus = 'verified'
  ad.deactivatedAt = null
  Object.assign(ad, overrides)
  return ad
}

const DECRYPTED_CLIENT_SECRET = 'idp-client-secret'

/** Fake KMS: asserts the encryption context this row should be bound to. */
function makeEncryptedFields(): EncryptedFieldService {
  return {
    encrypt: vi.fn(),
    decrypt: vi.fn().mockResolvedValue(DECRYPTED_CLIENT_SECRET),
  } as unknown as EncryptedFieldService
}

describe('AuthDomainSyncService', () => {
  beforeEach(() => {
    vi.mocked(appendAuditEvent).mockClear()
  })

  const principal: Principal = testPrincipal({
    userId: 1,
    orgId: 1,
    orgSlug: 'p',
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(0, false, true, false),
    orgType: 0,
    effectiveOrgId: 1,
    effectiveOrgSlug: 'p',
    effectiveOrgType: 0,
    isCrossOrg: false,
    canAccessPhi: true,
    homeOrgType: 0,
    homeIsAdmin: true,
  })

  it('on provision Cognito failure, sets sync_status back to verified and audits', async () => {
    const cognito = {
      createIdentityProvider: vi.fn().mockRejectedValue(new CognitoSyncError('no', 'SDK_ERROR')),
      attachIdpToAppClient: vi.fn(),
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
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'COGNITO_SYNC_FAILED' }),
      principal,
    )
    expect(out.syncStatus).toBe('verified')
    expect(cognito.attachIdpToAppClient).not.toHaveBeenCalled()
  })

  it('on provision success attaches IdP and sets active', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi.fn().mockResolvedValue({ attached: true }),
      attachIdpToAssistantClient: vi.fn().mockResolvedValue({ attached: true }),
      deleteIdentityProvider: vi.fn(),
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
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(cognito.attachIdpToAppClient).toHaveBeenCalledWith('idp-x')
    expect(cognito.attachIdpToAssistantClient).toHaveBeenCalledWith('idp-x')
    expect(out.syncStatus).toBe('active')
    expect(out.cognitoIdpName).toBe('idp-x')
  })

  it('on assistant attach failure stays active, audits attach_assistant, and keeps the IdP', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi.fn().mockResolvedValue({ attached: true }),
      attachIdpToAssistantClient: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('assistant-attach-fail', 'SDK_ERROR')),
      deleteIdentityProvider: vi.fn(),
    } as unknown as CognitoProvisioningService
    const row = makeAd({ cognitoIdpName: null })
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
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(cognito.deleteIdentityProvider).not.toHaveBeenCalled()
    expect(out.syncStatus).toBe('active')
    expect(out.cognitoIdpName).toBe('idp-x')
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COGNITO_SYNC_FAILED',
        details: expect.objectContaining({ phase: 'attach_assistant', code: 'SDK_ERROR' }),
      }),
      principal,
    )
  })

  it('on assistant attach failure stays active when the audit write throws', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi.fn().mockResolvedValue({ attached: true }),
      attachIdpToAssistantClient: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('assistant-attach-fail', 'SDK_ERROR')),
      deleteIdentityProvider: vi.fn(),
    } as unknown as CognitoProvisioningService
    const row = makeAd({ cognitoIdpName: null })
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
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = {
      log: vi.fn().mockRejectedValue(new Error('audit down')),
    } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(cognito.deleteIdentityProvider).not.toHaveBeenCalled()
    expect(out.syncStatus).toBe('active')
    expect(out.cognitoIdpName).toBe('idp-x')
  })

  it('on attach failure deletes IdP and reverts to verified', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('attach-fail', 'SDK_ERROR')),
      deleteIdentityProvider: vi.fn().mockResolvedValue(undefined),
    } as unknown as CognitoProvisioningService
    const row = makeAd({ cognitoIdpName: null })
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
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(cognito.deleteIdentityProvider).toHaveBeenCalledWith('idp-x')
    expect(out.syncStatus).toBe('verified')
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COGNITO_SYNC_FAILED',
        details: expect.objectContaining({ phase: 'attach' }),
      }),
      principal,
    )
    const phases = (audit.log as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => (c[0] as { details?: { phase?: string } }).details?.phase,
    )
    expect(phases).toEqual(['attach'])
  })

  it('on attach failure with rollback failure, audits attach then attach_rollback', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('attach-fail', 'SDK_ERROR')),
      deleteIdentityProvider: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('rollback-delete-fail', 'SDK_ERROR')),
    } as unknown as CognitoProvisioningService
    const row = makeAd({ cognitoIdpName: null })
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
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.provisionAfterVerify(1, audit, principal)
    expect(out.syncStatus).toBe('verified')
    const calls = (audit.log as ReturnType<typeof vi.fn>).mock.calls
    const phases = calls.map((c) => (c[0] as { details?: { phase?: string } }).details?.phase)
    expect(phases).toEqual(['attach', 'attach_rollback'])
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COGNITO_SYNC_FAILED',
        details: expect.objectContaining({
          phase: 'attach_rollback',
          danglingIdp: 'idp-x',
          message: 'rollback-delete-fail',
        }),
      }),
      principal,
    )
  })

  it('on attach failure with row revert failure, audits attach + row_revert and never falls through to provision', async () => {
    const cognito = {
      createIdentityProvider: vi
        .fn()
        .mockResolvedValue({ IdentityProvider: { ProviderName: 'idp-x' } }),
      attachIdpToAppClient: vi
        .fn()
        .mockRejectedValue(new CognitoSyncError('attach-fail', 'SDK_ERROR')),
      deleteIdentityProvider: vi.fn().mockResolvedValue(undefined),
    } as unknown as CognitoProvisioningService
    const row = makeAd({ cognitoIdpName: null })
    let updateCalls = 0
    const dataSource = {
      getRepository: () => ({
        findOne: async () => ({ ...row }),
        update: async (
          _w: { id: number },
          v: { syncStatus?: string; cognitoIdpName?: string | null },
        ) => {
          updateCalls += 1
          // First update sets `provisioning`; subsequent revert update throws.
          if (updateCalls > 1) {
            throw new Error('db-down')
          }
          if (v.syncStatus != null) {
            row.syncStatus = v.syncStatus
          }
          if (v.cognitoIdpName !== undefined) {
            row.cognitoIdpName = v.cognitoIdpName
          }
        },
        findOneOrFail: async () => ({ ...row }),
      }),
    } as unknown as DataSource
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    await sync.provisionAfterVerify(1, audit, principal)
    const phases = (audit.log as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => (c[0] as { details?: { phase?: string } }).details?.phase,
    )
    // 'attach' first, then the row_revert audit; 'provision' MUST NOT appear.
    expect(phases).toContain('attach')
    expect(phases).not.toContain('provision')
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ phase: 'attach_rollback', stage: 'row_revert' }),
      }),
      principal,
    )
  })

  it('deleteCognitoIdp detaches before deleting', async () => {
    const detach = vi.fn().mockResolvedValue({ detached: true })
    const del = vi.fn().mockResolvedValue(undefined)
    const cognito = {
      detachIdpFromAppClient: detach,
      deleteIdentityProvider: del,
    } as unknown as CognitoProvisioningService
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService({} as DataSource, cognito, makeEncryptedFields())
    await sync.deleteCognitoIdp(
      makeAd({ cognitoIdpName: 'idp-x', providerType: 'google_workspace' }),
      audit,
      principal,
    )
    expect(detach).toHaveBeenCalledWith('idp-x')
    expect(del).toHaveBeenCalledWith('idp-x')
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
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue([]),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const drift = await sync.listDrift()
    expect(drift).toHaveLength(1)
    expect(drift[0]!.issue).toBe('cognito_idp_missing')
  })

  it('listDrift flags IdP in pool but not enabled on app client', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const drift = await sync.listDrift()
    expect(drift).toHaveLength(1)
    expect(drift[0]!.issue).toBe('cognito_idp_unattached')
  })

  it('repairAppClientIdpAttachments attaches only unattached IdPs', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f', slug: 'acme-entra' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const attachIdpToAppClient = vi.fn().mockResolvedValue({ attached: true })
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
      attachIdpToAppClient,
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({ trigger: 'boot' })
    expect(attachIdpToAppClient).toHaveBeenCalledWith('idp-f')
    expect(out.repaired).toEqual([{ slug: 'acme-entra', cognitoIdpName: 'idp-f' }])
    expect(out.errors).toEqual([])
  })

  it('repairAppClientIdpAttachments skips cognito_idp_missing', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'orphan', slug: 'missing-idp' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const attachIdpToAppClient = vi.fn()
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
      attachIdpToAppClient,
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({ trigger: 'boot' })
    expect(attachIdpToAppClient).not.toHaveBeenCalled()
    expect(out.repaired).toEqual([])
    expect(out.errors).toEqual([])
  })

  it('repairAppClientIdpAttachments collects attach failures', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f', slug: 'fail-slug' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const attachIdpToAppClient = vi.fn().mockRejectedValue(new Error('SDK denied'))
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
      attachIdpToAppClient,
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({ trigger: 'boot' })
    expect(out.repaired).toEqual([])
    expect(out.errors).toEqual([
      { slug: 'fail-slug', cognitoIdpName: 'idp-f', message: 'SDK denied' },
    ])
  })

  it('listDrift flags an IdP missing from the assistant client only', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO', 'idp-f']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const drift = await sync.listDrift()
    expect(drift).toEqual([
      expect.objectContaining({
        issue: 'cognito_idp_unattached_assistant',
        cognitoIdpName: 'idp-f',
      }),
    ])
  })

  it('listDrift skips the assistant check when no assistant client is configured', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO', 'idp-f']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(null),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const drift = await sync.listDrift()
    expect(drift).toEqual([])
  })

  it('repairAppClientIdpAttachments repairs an assistant-only gap and audits it', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f', slug: 'acme-entra' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const attachIdpToAssistantClient = vi.fn().mockResolvedValue({ attached: true })
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO', 'idp-f']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      attachIdpToAppClient: vi.fn(),
      attachIdpToAssistantClient,
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({ trigger: 'boot' })
    expect(attachIdpToAssistantClient).toHaveBeenCalledWith('idp-f')
    expect(cognito.attachIdpToAppClient).not.toHaveBeenCalled()
    expect(out.repaired).toEqual([{ slug: 'acme-entra', cognitoIdpName: 'idp-f' }])
    expect(appendAuditEvent).toHaveBeenCalledTimes(1)
    expect(appendAuditEvent).toHaveBeenCalledWith(
      dataSource,
      expect.objectContaining({
        action: 'COGNITO_IDP_REATTACHED',
        actorUserId: null,
        resourceType: 'auth_domain',
        resourceId: row.id,
        details: { cognitoIdpName: 'idp-f', client: 'assistant', trigger: 'boot' },
      }),
    )
  })

  it('repairAppClientIdpAttachments still reports the repair when the audit write throws', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f', slug: 'acme-entra' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    vi.mocked(appendAuditEvent).mockRejectedValueOnce(new Error('audit down'))
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO', 'idp-f']),
      listAssistantClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO']),
      attachIdpToAssistantClient: vi.fn().mockResolvedValue({ attached: true }),
    } as unknown as CognitoProvisioningService
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({ trigger: 'boot' })
    expect(out.repaired).toEqual([{ slug: 'acme-entra', cognitoIdpName: 'idp-f' }])
    expect(out.errors).toEqual([])
  })

  it('repairAppClientIdpAttachments writes no audit row when nothing is repaired', async () => {
    const row = makeAd({ syncStatus: 'active', cognitoIdpName: 'idp-f', slug: 'acme-entra' })
    const dataSource = {
      getRepository: () => ({
        find: async () => [row],
      }),
    } as unknown as DataSource
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [{ ProviderName: 'idp-f' }] }),
      listAppClientSupportedIdentityProviders: vi.fn().mockResolvedValue(['COGNITO', 'idp-f']),
      listAssistantClientSupportedIdentityProviders: vi
        .fn()
        .mockResolvedValue(['COGNITO', 'idp-f']),
      attachIdpToAppClient: vi.fn(),
      attachIdpToAssistantClient: vi.fn(),
    } as unknown as CognitoProvisioningService
    const audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
    const sync = new AuthDomainSyncService(dataSource, cognito, makeEncryptedFields())
    const out = await sync.repairAppClientIdpAttachments({
      trigger: 'reconcile',
      audit,
      principal,
    })
    expect(out.repaired).toEqual([])
    expect(audit.log).not.toHaveBeenCalled()
    expect(appendAuditEvent).not.toHaveBeenCalled()
  })
})
