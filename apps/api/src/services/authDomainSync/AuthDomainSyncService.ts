import { isImpersonationOnlyAuthDomain } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import type { CreateIdentityProviderCommandOutput } from '@aws-sdk/client-cognito-identity-provider'
import { AuthDomain } from '../../entities/AuthDomain'
import type { CognitoProvisioningService } from '../cognito/CognitoProvisioningService'
import { CognitoSyncError, type AuthDomainCognitoInput } from '../cognito/types'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import { getAuthDomainClientSecret } from './AuthDomainSecretStore'
import type { Principal } from '../../types/principal'

function isOidcLike(providerType: string): boolean {
  return (
    providerType === 'oidc_generic' ||
    providerType === 'google_workspace' ||
    providerType === 'microsoft_entra'
  )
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
    private readonly encryptedFields: EncryptedFieldService,
  ) {}

  /**
   * Builds the Cognito input, decrypting the OIDC client secret from the row.
   * The provisioning service never reads storage itself, so a missing or
   * unreadable ciphertext surfaces here as a `COGNITO_SYNC_FAILED` audit and a
   * 502 to the caller rather than an IdP configured with an empty secret.
   */
  private async toCognitoInput(ad: AuthDomain): Promise<AuthDomainCognitoInput> {
    const oidcClientSecret = isOidcLike(ad.providerType)
      ? await getAuthDomainClientSecret(
          this.encryptedFields,
          ad.slug,
          ad.oidcClientSecretCiphertext,
        )
      : null
    return {
      slug: ad.slug,
      domain: ad.domain,
      providerType: ad.providerType,
      cognitoIdpName: ad.cognitoIdpName,
      providerConfig: ad.providerConfig,
      oidcClientSecret,
    }
  }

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
    if (isImpersonationOnlyAuthDomain(row.domain)) {
      throw new Error('impersonation-only auth domains cannot be provisioned in Cognito')
    }
    if (row.syncStatus === 'active') {
      return row
    }
    if (row.verifiedAt == null || row.syncStatus !== 'verified') {
      throw new Error('auth_domain is not in verified state; cannot provision')
    }

    await repo.update({ id: adId }, { syncStatus: 'provisioning' })
    try {
      const out = await this.cognito.createIdentityProvider(await this.toCognitoInput(row))
      const pName = providerNameFromCreate(out)
      if (pName != null) {
        const attachErr = await this.tryAttachIdp(pName)
        if (attachErr != null) {
          return await this.handleAttachFailure(
            adId,
            row.cognitoIdpName,
            pName,
            attachErr,
            audit,
            principal,
          )
        }
      }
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
   * Calls attach and returns the error (if any) without throwing.
   * Keeps `provisionAfterVerify`'s control flow shallow.
   */
  private async tryAttachIdp(providerName: string): Promise<unknown | null> {
    try {
      await this.cognito.attachIdpToAppClient(providerName)
      return null
    } catch (e) {
      return e
    }
  }

  /**
   * Reverts an auth-domain row after `attachIdpToAppClient` fails, in this order:
   *
   * 1. Audit `phase: 'attach'` immediately (chronologically the first failure observed).
   * 2. Best-effort delete the Cognito IdP we just created; if that delete throws,
   *    audit `phase: 'attach_rollback'` so operators see the dangling `ProviderName`.
   * 3. Best-effort revert `sync_status` to `verified` and clear / restore `cognito_idp_name`.
   *
   * Every secondary failure is swallowed and audited so the caller sees a coherent
   * `phase: 'attach'` outcome instead of leaking through to the outer
   * `phase: 'provision'` handler.
   */
  private async handleAttachFailure(
    adId: number,
    priorCognitoIdpName: string | null,
    newIdpName: string,
    attachErr: unknown,
    audit: AuditLogWriter,
    principal: Principal,
  ): Promise<AuthDomain> {
    const repo = this.dataSource.getRepository(AuthDomain)
    if (attachErr instanceof CognitoSyncError) {
      await this.safeAuditLog(audit, principal, {
        action: 'COGNITO_SYNC_FAILED',
        resourceType: 'auth_domain',
        resourceId: adId,
        details: { code: attachErr.code, message: attachErr.message, phase: 'attach' },
      })
    } else {
      const msg = attachErr instanceof Error ? attachErr.message : String(attachErr)
      await this.safeAuditLog(audit, principal, {
        action: 'COGNITO_SYNC_FAILED',
        resourceType: 'auth_domain',
        resourceId: adId,
        details: { code: 'UNKNOWN', message: msg, phase: 'attach' },
      })
    }
    try {
      await this.cognito.deleteIdentityProvider(newIdpName)
    } catch (rollbackErr) {
      const rb = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)
      await this.safeAuditLog(audit, principal, {
        action: 'COGNITO_SYNC_FAILED',
        resourceType: 'auth_domain',
        resourceId: adId,
        details: { phase: 'attach_rollback', danglingIdp: newIdpName, message: rb },
      })
    }
    try {
      await repo.update(
        { id: adId },
        { syncStatus: 'verified', cognitoIdpName: priorCognitoIdpName },
      )
    } catch (updateErr) {
      const um = updateErr instanceof Error ? updateErr.message : String(updateErr)
      await this.safeAuditLog(audit, principal, {
        action: 'COGNITO_SYNC_FAILED',
        resourceType: 'auth_domain',
        resourceId: adId,
        details: { phase: 'attach_rollback', stage: 'row_revert', message: um },
      })
    }
    return (await repo.findOneOrFail({ where: { id: adId } })) as AuthDomain
  }

  /** Audit log that swallows its own errors; used inside rollback paths so they never leak. */
  private async safeAuditLog(
    audit: AuditLogWriter,
    principal: Principal,
    event: Parameters<AuditLogWriter['log']>[0],
  ): Promise<void> {
    try {
      await audit.log(event, principal)
    } catch {
      // Audit storage failed during rollback. Surfacing the error here would mask the
      // underlying Cognito problem we are already trying to record. Best-effort only.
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
    if (isImpersonationOnlyAuthDomain(ad.domain)) {
      return
    }
    if (ad.syncStatus !== 'active' || ad.deactivatedAt) {
      return
    }
    if (ad.providerType === 'cognito_native' || ad.cognitoIdpName == null) {
      return
    }
    try {
      const out = await this.cognito.updateIdentityProvider(await this.toCognitoInput(ad))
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
      await this.cognito.detachIdpFromAppClient(ad.cognitoIdpName)
    } catch (e) {
      if (e instanceof CognitoSyncError) {
        await audit.log(
          {
            action: 'COGNITO_SYNC_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { code: e.code, message: e.message, phase: 'detach' },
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
            details: { code: 'UNKNOWN', message: err, phase: 'detach' },
          },
          principal,
        )
      }
      throw e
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
    const supportedOnClient = new Set(await this.cognito.listAppClientSupportedIdentityProviders())
    const rows = await repo.find({ where: { syncStatus: 'active', deactivatedAt: IsNull() } })
    const drift: Array<{
      authDomainId: number
      slug: string
      syncStatus: string
      cognitoIdpName: string | null
      issue: string
    }> = []
    for (const r of rows) {
      if (isImpersonationOnlyAuthDomain(r.domain)) {
        continue
      }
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
        continue
      }
      if (!supportedOnClient.has(r.cognitoIdpName)) {
        drift.push({
          authDomainId: r.id,
          slug: r.slug,
          syncStatus: r.syncStatus,
          cognitoIdpName: r.cognitoIdpName,
          issue: 'cognito_idp_unattached',
        })
      }
    }
    return drift
  }

  /**
   * Re-attaches federated IdPs that exist in the pool but are missing from the app client's
   * SupportedIdentityProviders (e.g. after a Terraform apply reset the list to COGNITO only).
   */
  async repairAppClientIdpAttachments(): Promise<{
    repaired: Array<{ slug: string; cognitoIdpName: string }>
    errors: Array<{ slug: string; cognitoIdpName: string; message: string }>
  }> {
    const drift = await this.listDrift()
    const repaired: Array<{ slug: string; cognitoIdpName: string }> = []
    const errors: Array<{ slug: string; cognitoIdpName: string; message: string }> = []
    for (const d of drift) {
      if (d.issue !== 'cognito_idp_unattached' || d.cognitoIdpName == null) {
        continue
      }
      try {
        const out = await this.cognito.attachIdpToAppClient(d.cognitoIdpName)
        if (out.attached) {
          repaired.push({ slug: d.slug, cognitoIdpName: d.cognitoIdpName })
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        errors.push({ slug: d.slug, cognitoIdpName: d.cognitoIdpName, message })
      }
    }
    return { repaired, errors }
  }
}
