import type { Request, RequestHandler } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type {
  AuthDomainResponse,
  AuthDomainUserListResponse,
  PostVerifyResponse,
} from '@quiver/types'
import {
  createAuthDomainRequestSchema,
  generateSlug,
  isImpersonationOnlyAuthDomain,
  patchAuthDomainRequestSchema,
} from '@quiver/types'
import { isImpersonationAuthDomainsEnabled } from '../config/env'
import { AuthDomain } from '../entities/AuthDomain'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { sanitizeProviderConfigForResponse } from '../util/authDomain'
import { parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { newAuthDomainDnsVerificationValue } from '../util/verificationToken'
import { requirePrincipal } from '../util/principal'
import { requireSlugParam } from '../util/resourceSlug'
import { problems } from '../middleware/problemFactories'
import { putAuthDomainClientSecret } from '../services/authDomainSync/AuthDomainSecretStore'
import type { AuthDomainSyncService } from '../services/authDomainSync/AuthDomainSyncService'
import { verifyAuthDomainTxtRecord } from '../services/authDomainSync/DnsVerifier'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import {
  listUsersForAuthDomain,
  seedOwnerMembership,
  syncOwnerMembershipJitFlags,
} from '../services/authDomains/AuthDomainMembershipService'
import { parseBoolQuery } from '../util/requestQuery'

function isOidcLike(providerType: string): boolean {
  return (
    providerType === 'oidc_generic' ||
    providerType === 'google_workspace' ||
    providerType === 'microsoft_entra'
  )
}

function verificationHostForDomain(emailDomain: string): string {
  return `_quiver-verify.${emailDomain}`
}

function toResponse(
  ad: AuthDomain,
  options?: { includeVerificationRecord: boolean },
): AuthDomainResponse {
  const needRecord =
    options?.includeVerificationRecord ??
    (ad.syncStatus === 'unverified' &&
      ad.verifiedAt == null &&
      (ad.verificationToken?.length ?? 0) > 0)
  const ver =
    needRecord && ad.verificationToken
      ? {
          host: verificationHostForDomain(ad.domain),
          value: ad.verificationToken,
        }
      : null
  return {
    id: ad.id,
    slug: ad.slug,
    orgId: ad.orgId,
    domain: ad.domain,
    providerType: ad.providerType,
    providerConfig: sanitizeProviderConfigForResponse(ad.providerConfig),
    cognitoIdpName: ad.cognitoIdpName,
    syncStatus: ad.syncStatus,
    verifiedAt: ad.verifiedAt != null ? ad.verifiedAt.toISOString() : null,
    verificationRecord: ver,
    allowJitProvisioning: ad.allowJitProvisioning,
    emailOtpLoginEnabled: ad.emailOtpLoginEnabled,
    deactivatedAt: ad.deactivatedAt != null ? ad.deactivatedAt.toISOString() : null,
    impersonationOnly: isImpersonationOnlyAuthDomain(ad.domain),
    createdAt: ad.createdAt.toISOString(),
    updatedAt: ad.updatedAt.toISOString(),
  }
}

function auditW(req: Request): AuditLogWriter {
  return (req as Request & { audit: AuditLogWriter }).audit
}

export type AuthDomainControllerDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  sync: AuthDomainSyncService
}

export function createAuthDomainController(d: AuthDomainControllerDeps): {
  listByOrg: RequestHandler
  createForOrg: RequestHandler
  getBySlug: RequestHandler
  patchBySlug: RequestHandler
  deleteBySlug: RequestHandler
  verifyBySlug: RequestHandler
  reconcile: RequestHandler
  listUsers: RequestHandler
} {
  return {
    listByOrg: async (req, res) => {
      const orgSlug = req.params.orgSlug as string
      const o = await d.dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      const rows = await d.dataSource.getRepository(AuthDomain).find({
        where: { orgId: o.id, deactivatedAt: IsNull() },
        order: { domain: 'ASC' },
      })
      res.json(rows.map((r) => toResponse(r)))
    },

    createForOrg: async (req, res) => {
      const orgSlug = req.params.orgSlug as string
      const o = await d.dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      const parsed = parseBody(req.body, createAuthDomainRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const impersonationOnly = isImpersonationOnlyAuthDomain(parsed.value.domain)
      if (impersonationOnly) {
        if (!isImpersonationAuthDomainsEnabled()) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'example.com subdomains are reserved for non-production impersonation testing',
          )
          return
        }
        if (parsed.value.providerType !== 'cognito_native') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Impersonation-only example.com domains require cognito_native provider_type',
          )
          return
        }
        if (
          parsed.value.allowJitProvisioning === true ||
          parsed.value.emailOtpLoginEnabled === true
        ) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'JIT and email OTP are not supported for impersonation-only example.com domains',
          )
          return
        }
      }
      const slug = parsed.value.slug ?? generateSlug()
      let providerConfig: Record<string, unknown> = { ...parsed.value.providerConfig }
      let clientSecretCiphertext: string | null = null
      if (!impersonationOnly) {
        if (isOidcLike(parsed.value.providerType)) {
          const rawSecret = providerConfig.client_secret
          if (typeof rawSecret !== 'string' || rawSecret.length === 0) {
            sendProblem(
              res,
              400,
              PROBLEM_TYPES.badRequest,
              'Invalid request',
              'provider_config.client_secret is required for OIDC providers',
            )
            return
          }
          try {
            clientSecretCiphertext = await putAuthDomainClientSecret(
              d.encryptedFields,
              slug,
              rawSecret,
            )
          } catch {
            sendProblem(
              res,
              502,
              PROBLEM_TYPES.upstreamError,
              'Secret unavailable',
              'Could not encrypt the OIDC client secret. Try again.',
            )
            return
          }
        }
        // The secret is a column, never a `provider_config` key — that bag is
        // returned to the operator UI (ADR-0005 rule 4).
        delete (providerConfig as { client_secret?: unknown }).client_secret
      } else {
        providerConfig = {}
      }
      const ad = new AuthDomain()
      ad.slug = slug
      ad.orgId = o.id
      ad.domain = parsed.value.domain
      ad.providerType = parsed.value.providerType
      ad.providerConfig = providerConfig
      ad.oidcClientSecretCiphertext = clientSecretCiphertext
      ad.cognitoIdpName = null
      if (impersonationOnly) {
        ad.verificationToken = null
        ad.verifiedAt = new Date()
        ad.syncStatus = 'active'
        ad.allowJitProvisioning = false
        ad.emailOtpLoginEnabled = false
      } else {
        ad.verificationToken = newAuthDomainDnsVerificationValue()
        ad.verifiedAt = null
        ad.syncStatus = 'unverified'
        ad.allowJitProvisioning = parsed.value.allowJitProvisioning ?? false
        ad.emailOtpLoginEnabled =
          parsed.value.providerType === 'cognito_native' &&
          parsed.value.emailOtpLoginEnabled === true
      }
      ad.deactivatedAt = null
      try {
        await d.dataSource.transaction(async (em) => {
          await em.getRepository(AuthDomain).save(ad)
          await seedOwnerMembership(em, ad)
        })
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Conflict',
            'domain or slug already exists for an auth domain',
          )
          return
        }
        throw e
      }
      const pCreate = req.principal
      const auditCreate = (req as Request & { audit?: AuditLogWriter }).audit
      if (auditCreate != null && pCreate != null) {
        await auditCreate.log(
          {
            action: 'AUTH_DOMAIN_CREATED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: {
              slug: ad.slug,
              domain: ad.domain,
              orgId: ad.orgId,
              providerType: ad.providerType,
              ...(impersonationOnly ? { impersonationOnly: true } : {}),
            },
          },
          pCreate,
        )
      }
      res.status(201).json(toResponse(ad, { includeVerificationRecord: !impersonationOnly }))
    },

    listUsers: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const ad = await d.dataSource
        .getRepository(AuthDomain)
        .findOne({ where: { slug, deactivatedAt: IsNull() } })
      if (ad == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const users = await listUsersForAuthDomain(d.dataSource, ad, includeDeactivated)
      const body: AuthDomainUserListResponse = { users }
      res.json(body)
    },

    getBySlug: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const ad = await d.dataSource
        .getRepository(AuthDomain)
        .findOne({ where: { slug, deactivatedAt: IsNull() } })
      if (ad == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
        return
      }
      res.json(toResponse(ad))
    },

    patchBySlug: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const repo = d.dataSource.getRepository(AuthDomain)
      const ad = await repo.findOne({ where: { slug, deactivatedAt: IsNull() } })
      if (ad == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
        return
      }
      const parsed = parseBody(req.body, patchAuthDomainRequestSchema(ad.providerType))
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = requirePrincipal(req)
      const audit = auditW(req)
      const beforeAllowJit = ad.allowJitProvisioning
      const beforeEmailOtp = ad.emailOtpLoginEnabled
      const providerConfigProvided = parsed.value.providerConfig !== undefined
      const nextConfig: Record<string, unknown> = providerConfigProvided
        ? { ...parsed.value.providerConfig }
        : { ...ad.providerConfig }
      // Rotation replaces the ciphertext in place; omitting `client_secret`
      // leaves the stored one alone (the edit dialog shows `•••• (rotated)`).
      let rotatedCiphertext: string | null = null
      if (isOidcLike(ad.providerType) && nextConfig.client_secret != null) {
        const cs = nextConfig.client_secret
        if (typeof cs !== 'string' || cs.length === 0) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'client_secret must be a non-empty string if provided',
          )
          return
        }
        try {
          rotatedCiphertext = await putAuthDomainClientSecret(d.encryptedFields, ad.slug, cs)
        } catch {
          sendProblem(
            res,
            502,
            PROBLEM_TYPES.upstreamError,
            'Secret unavailable',
            'Could not encrypt the OIDC client secret. Try again.',
          )
          return
        }
      }
      delete (nextConfig as { client_secret?: unknown }).client_secret
      try {
        await d.dataSource.transaction(async (m) => {
          const r = m.getRepository(AuthDomain)
          const current = await r.findOneOrFail({ where: { id: ad.id } })
          current.providerConfig = nextConfig
          if (rotatedCiphertext != null) {
            current.oidcClientSecretCiphertext = rotatedCiphertext
          }
          if (parsed.value.allowJitProvisioning != null) {
            current.allowJitProvisioning = parsed.value.allowJitProvisioning
            await syncOwnerMembershipJitFlags(m, current.id, parsed.value.allowJitProvisioning)
          }
          if (parsed.value.emailOtpLoginEnabled != null) {
            current.emailOtpLoginEnabled = parsed.value.emailOtpLoginEnabled
          }
          await r.save(current)
          const forCognito = Object.assign(new AuthDomain(), current)
          await d.sync.updateCognitoIdp(forCognito, audit, p)
        })
        const finalRow = (await repo.findOneOrFail({ where: { id: ad.id } })) as AuthDomain
        const changedFields: string[] = []
        if (providerConfigProvided) {
          changedFields.push('providerConfig')
        }
        const beforeDiff: Record<string, unknown> = {}
        const afterDiff: Record<string, unknown> = {}
        if (parsed.value.allowJitProvisioning != null) {
          changedFields.push('allowJitProvisioning')
          beforeDiff.allowJitProvisioning = beforeAllowJit
          afterDiff.allowJitProvisioning = finalRow.allowJitProvisioning
        }
        if (parsed.value.emailOtpLoginEnabled != null) {
          changedFields.push('emailOtpLoginEnabled')
          beforeDiff.emailOtpLoginEnabled = beforeEmailOtp
          afterDiff.emailOtpLoginEnabled = finalRow.emailOtpLoginEnabled
        }
        await audit.log(
          {
            action: 'AUTH_DOMAIN_UPDATED',
            resourceType: 'auth_domain',
            resourceId: finalRow.id,
            details: {
              slug: finalRow.slug,
              changed: changedFields,
              before: beforeDiff,
              after: afterDiff,
            },
          },
          p,
        )
        res.json(toResponse(finalRow))
      } catch {
        sendProblem(
          res,
          502,
          PROBLEM_TYPES.upstreamError,
          'Upstream sync failed',
          'Cognito could not be updated. No changes were applied.',
        )
      }
    },

    deleteBySlug: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const p = requirePrincipal(req)
      const audit = auditW(req)
      const repo = d.dataSource.getRepository(AuthDomain)
      const ad = await repo.findOne({ where: { slug, deactivatedAt: IsNull() } })
      if (ad == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
        return
      }
      const needsCognitoDelete =
        ad.cognitoIdpName != null &&
        ad.providerType !== 'cognito_native' &&
        ad.cognitoIdpName.length > 0
      if (!needsCognitoDelete) {
        await repo.update(
          { id: ad.id },
          { deactivatedAt: new Date(), syncStatus: 'inactive', updatedAt: new Date() },
        )
        await audit.log(
          {
            action: 'AUTH_DOMAIN_DELETED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { slug: ad.slug, domain: ad.domain },
          },
          p,
        )
        res.status(204).end()
        return
      }
      try {
        await d.dataSource.transaction(async (m) => {
          const r = m.getRepository(AuthDomain)
          const row = await r.findOne({ where: { id: ad.id, deactivatedAt: IsNull() } })
          if (row == null) {
            throw new Error('auth_domain row missing')
          }
          await r.update({ id: row.id }, { syncStatus: 'deprovisioning', updatedAt: new Date() })
          await d.sync.deleteCognitoIdp(
            Object.assign(new AuthDomain(), { ...row, syncStatus: 'deprovisioning' }),
            audit,
            p,
          )
          await r.update(
            { id: row.id },
            {
              deactivatedAt: new Date(),
              syncStatus: 'inactive',
              updatedAt: new Date(),
            },
          )
        })
        await audit.log(
          {
            action: 'AUTH_DOMAIN_DELETED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { slug: ad.slug, domain: ad.domain },
          },
          p,
        )
        res.status(204).end()
      } catch (e) {
        sendProblem(
          res,
          502,
          PROBLEM_TYPES.upstreamError,
          'Deprovision failed',
          e instanceof Error ? e.message : 'Cognito deprovision or database update failed',
        )
      }
    },

    verifyBySlug: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const p = requirePrincipal(req)
      const audit = auditW(req)
      const repo = d.dataSource.getRepository(AuthDomain)
      const ad = await repo.findOne({ where: { slug, deactivatedAt: IsNull() } })
      if (ad == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
        return
      }
      if (isImpersonationOnlyAuthDomain(ad.domain)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Impersonation-only domains do not require DNS verification',
        )
        return
      }
      if (ad.syncStatus === 'active') {
        const body: PostVerifyResponse = {
          status: 'already_active',
          authDomain: toResponse(ad),
        }
        res.json(body)
        return
      }
      if (ad.syncStatus === 'verified' && ad.verifiedAt) {
        const after = await d.sync.provisionAfterVerify(ad.id, audit, p)
        if (after.syncStatus === 'active') {
          const body: PostVerifyResponse = { status: 'active', authDomain: toResponse(after) }
          res.json(body)
          return
        }
        const body: PostVerifyResponse = {
          status: 'verified_pending_provision',
          authDomain: toResponse(after),
        }
        res.status(502).json(body)
        return
      }
      const token = ad.verificationToken
      if (token == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid state',
          'Missing verification token',
        )
        return
      }
      const host = verificationHostForDomain(ad.domain)
      await audit.log(
        {
          action: 'DOMAIN_VERIFY_ATTEMPTED',
          resourceType: 'auth_domain',
          resourceId: ad.id,
          details: { host },
        },
        p,
      )
      await repo.update({ id: ad.id }, { syncStatus: 'verifying' })
      let verified: boolean
      let observedRecords: string[]
      try {
        const r = await verifyAuthDomainTxtRecord(host, token)
        verified = r.verified
        observedRecords = r.observedRecords
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        await repo.update({ id: ad.id }, { syncStatus: 'unverified' })
        await audit.log(
          {
            action: 'DOMAIN_VERIFY_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { host, reason: 'dns_error', message: msg },
          },
          p,
        )
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Domain verification failed',
          'DNS lookup failed or timed out',
        )
        return
      }
      if (!verified) {
        await repo.update({ id: ad.id }, { syncStatus: 'unverified' })
        await audit.log(
          {
            action: 'DOMAIN_VERIFY_FAILED',
            resourceType: 'auth_domain',
            resourceId: ad.id,
            details: { host, observedRecords },
          },
          p,
        )
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Domain verification failed',
          'DNS TXT did not match the expected quiver verification value',
        )
        return
      }
      const now = new Date()
      await repo.update(
        { id: ad.id },
        {
          syncStatus: 'verified',
          verifiedAt: now,
        },
      )
      await audit.log(
        {
          action: 'DOMAIN_VERIFIED',
          resourceType: 'auth_domain',
          resourceId: ad.id,
          details: { host },
        },
        p,
      )
      const afterRow = (await repo.findOneOrFail({ where: { id: ad.id } })) as AuthDomain
      const after = await d.sync.provisionAfterVerify(afterRow.id, audit, p)
      if (after.syncStatus === 'active') {
        const body: PostVerifyResponse = { status: 'active', authDomain: toResponse(after) }
        res.json(body)
        return
      }
      const body: PostVerifyResponse = {
        status: 'verified_pending_provision',
        authDomain: toResponse(after),
      }
      res.status(502).json(body)
    },

    reconcile: async (req, res) => {
      const p = requirePrincipal(req)
      const audit = auditW(req)
      const { repaired, errors } = await d.sync.repairAppClientIdpAttachments({
        trigger: 'reconcile',
        audit,
        principal: p,
      })
      const drift = await d.sync.listDrift()
      const repairedSlugs = Array.isArray(repaired) ? [...new Set(repaired.map((r) => r.slug))] : []
      if (repairedSlugs.length > 0) {
        const repairedDomains = await d.dataSource
          .getRepository(AuthDomain)
          .createQueryBuilder('ad')
          .select(['ad.id', 'ad.slug'])
          .where('ad.slug IN (:...slugs)', { slugs: repairedSlugs })
          .getMany()
        for (const domain of repairedDomains) {
          await audit.log(
            {
              action: 'AUTH_DOMAIN_RECONCILED',
              resourceType: 'auth_domain',
              resourceId: domain.id,
              details: {
                repaired: 1,
                authDomainSlug: domain.slug,
                errorCount: Array.isArray(errors) ? errors.length : 0,
              },
            },
            p,
          )
        }
      } else {
        await audit.log(
          {
            action: 'AUTH_DOMAIN_RECONCILED',
            resourceType: 'auth_domain',
            resourceId: 0,
            details: {
              repaired: 0,
              drift: Array.isArray(drift) ? drift.length : 0,
              errorCount: Array.isArray(errors) ? errors.length : 0,
            },
          },
          p,
        )
      }
      res.json({ drift, repaired, errors })
    },
  }
}
