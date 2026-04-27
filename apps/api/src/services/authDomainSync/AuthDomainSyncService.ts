import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import type { CreateIdentityProviderCommandOutput } from '@aws-sdk/client-cognito-identity-provider'
import { AuthDomain } from '../../entities/AuthDomain'
import type { CognitoProvisioningService } from '../cognito/CognitoProvisioningService'
import { CognitoSyncError, type AuthDomainCognitoInput } from '../cognito/types'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import type { Principal } from '../../types/principal'

function toCognitoInput(ad: AuthDomain): AuthDomainCognitoInput {
  return {
    slug: ad.slug,
    domain: ad.domain,
    providerType: ad.providerType,
    cognitoIdpName: ad.cognitoIdpName,
    providerConfig: ad.providerConfig,
  }
}

function providerNameFromCreate(
  out: CreateIdentityProviderCommandOutput | { skipped: true; reason: 'cognito_native' },
): string | null {
  if ('skipped' in out && out.skipped) {
    return null
  }
  const o = out as CreateIdentityProviderCommandOutput
  return o.IdentityProvider?.ProviderName ?? null
}

/**
 * Provisions, updates, or removes Cognito IdPs in coordination with `auth_domain` rows.
 * DB mutations + Cognito: on Cognito failure, local state is reverted to a safe prior state and audited.
 * @see docs/identity-and-auth-architecture.md §7.3
 */
export class AuthDomainSyncService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cognito: CognitoProvisioningService,
  ) {}

  /**
   * After DNS verification, creates the Cognito IdP and marks the row `active` (or `active` with no IdP for native).
   * Call only when `verified_at` is set and `sync_status` is `verified` (e.g. after a successful DNS check or a provision retry).
   */
  async provisionAfterVerify(
    adId: number,
    audit: AuditLogWriter,
    principal: Principal,
  ): Promise<AuthDomain> {
    const repo = this.dataSource.getRepository(AuthDomain)
    const row = await repo.findOne({ where: { id: adId, deactivatedAt: IsNull() } })
    if (row == null) {
      throw new Error('auth_domain not found')
    }
    if (row.syncStatus === 'active') {
      return row
    }
    if (row.verifiedAt == null || row.syncStatus !== 'verified') {
      throw new Error('auth_domain is not in verified state; cannot provision')
    }

    const input = toCognitoInput(row)
    await repo.update({ id: adId }, { syncStatus: 'provisioning' })
    try {
      const out = await this.cognito.createIdentityProvider(input)
      const pName = providerNameFromCreate(out)
      const next: Pick<AuthDomain, 'cognitoIdpName' | 'syncStatus'> = {
        cognitoIdpName: pName,
        syncStatus: 'active',
      }
      await repo.update({ id: adId }, next)
      return (await repo.findOneOrFail({ where: { id: adId } })) as AuthDomain
    } catch (e) {
      if (e instanceof CognitoSyncError) {
        await repo.update(
          { id: adId },
          { syncStatus: 'verified', cognitoIdpName: row.cognitoIdpName },
        )
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: adId,
            details: { code: e.code, message: e.message, phase: 'provision' },
          },
          principal,
        )
      } else {
        await repo.update(
          { id: adId },
          { syncStatus: 'verified', cognitoIdpName: row.cognitoIdpName },
        )
        const err = e instanceof Error ? e.message : String(e)
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: adId,
            details: { code: 'UNKNOWN', message: err, phase: 'provision' },
          },
          principal,
        )
      }
      return (await repo.findOneOrFail({ where: { id: adId } })) as AuthDomain
    }
  }

  /**
   * Updates Cognito IdP when the row is `active` and a provider exists.
   */
  async updateCognitoIdp(
    ad: AuthDomain,
    audit: AuditLogWriter,
    principal: Principal,
  ): Promise<void> {
    if (ad.syncStatus !== 'active' || ad.deactivatedAt) {
      return
    }
    if (ad.providerType === 'cognito_native' || ad.cognitoIdpName == null) {
      return
    }
    try {
      const out = await this.cognito.updateIdentityProvider(toCognitoInput(ad))
      if (out && 'skipped' in out) {
        return
      }
    } catch (e) {
      if (e instanceof CognitoSyncError) {
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { code: e.code, message: e.message, phase: 'update' },
          },
          principal,
        )
      } else {
        const err = e instanceof Error ? e.message : String(e)
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { code: 'UNKNOWN', message: err, phase: 'update' },
          },
          principal,
        )
      }
      throw e
    }
  }

  /**
   * Deletes the Cognito IdP if present, then the caller should soft-delete the row in the same call path.
   */
  async deleteCognitoIdp(
    ad: AuthDomain,
    audit: AuditLogWriter,
    principal: Principal,
  ): Promise<void> {
    if (ad.cognitoIdpName == null || ad.providerType === 'cognito_native') {
      return
    }
    try {
      await this.cognito.deleteIdentityProvider(ad.cognitoIdpName)
    } catch (e) {
      if (e instanceof CognitoSyncError) {
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { code: e.code, message: e.message, phase: 'deprovision' },
          },
          principal,
        )
      } else {
        const err = e instanceof Error ? e.message : String(e)
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { code: 'UNKNOWN', message: err, phase: 'deprovision' },
          },
          principal,
        )
      }
      throw e
    }
  }

  /**
   * Compares `active` DB rows to Cognito's IdP list; returns rows whose IdP is missing in Cognito.
   */
  async listDrift(): Promise<
    Array<{
      authDomainId: number
      slug: string
      syncStatus: string
      cognitoIdpName: string | null
      issue: string
    }>
  > {
    const repo = this.dataSource.getRepository(AuthDomain)
    const list = await this.cognito.listIdentityProviders()
    const idpNames = new Set(
      (list.Providers ?? [])
        .map((p) => p.ProviderName)
        .filter((n): n is string => n != null && n.length > 0),
    )
    const rows = await repo.find({ where: { syncStatus: 'active', deactivatedAt: IsNull() } })
    const drift: Array<{
      authDomainId: number
      slug: string
      syncStatus: string
      cognitoIdpName: string | null
      issue: string
    }> = []
    for (const r of rows) {
      if (r.providerType === 'cognito_native' || r.cognitoIdpName == null) {
        continue
      }
      if (!idpNames.has(r.cognitoIdpName)) {
        drift.push({
          authDomainId: r.id,
          slug: r.slug,
          syncStatus: r.syncStatus,
          cognitoIdpName: r.cognitoIdpName,
          issue: 'cognito_idp_missing',
        })
      }
    }
    return drift
  }
}
