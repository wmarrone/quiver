import { Router } from 'express'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { getCognitoOAuthBaseUrl } from '../config/env'
import {
  createAuthDomainController,
  type AuthDomainControllerDeps,
} from '../controllers/authDomainController'
import { createAuthDomainMembershipController } from '../controllers/authDomainMembershipController'
import { createFeatureAccessInternalController } from '../controllers/featureAccessInternalController'
import { createPlatformSettingsInternalController } from '../controllers/platformSettingsInternalController'
import { requireOperator } from '../services/authz/operatorAccess'
import { AuthDomainSyncService } from '../services/authDomainSync/AuthDomainSyncService'
import type { CognitoProvisioningService } from '../services/cognito/CognitoProvisioningService'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import type { SecretsLoader } from '../services/secrets/SecretsLoader'

/**
 * `secrets` / `secretsManagerClient` stay here for the system-wide session and
 * Cognito app-client reads — not for org-scoped secrets, which are encrypted
 * columns now (ADR-0005).
 */
export type MountAuthDomainRoutesDeps = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
  encryptedFields: EncryptedFieldService
  cognito: CognitoProvisioningService
  platformSettings: PlatformSettingsService
}

export function buildAuthDomainControllerDeps(
  d: MountAuthDomainRoutesDeps,
): AuthDomainControllerDeps {
  return {
    dataSource: d.dataSource,
    encryptedFields: d.encryptedFields,
    sync: new AuthDomainSyncService(d.dataSource, d.cognito, d.encryptedFields),
  }
}

/**
 * `GET /api/auth-domains` (empty list placeholder), `GET|PATCH|DELETE /api/auth-domains/:slug`,
 * and `POST /api/auth-domains/:slug/verify`.
 */
export function createAuthDomainsApiRouter(
  d: MountAuthDomainRoutesDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createAuthDomainController(buildAuthDomainControllerDeps(d))
  const mc = createAuthDomainMembershipController(d.dataSource)
  const operator = requireOperator()
  r.use(operator)
  /** Smoke / health: list endpoint reserved for future pagination. */
  r.get('/', (_req, res) => {
    res.status(200).json([])
  })
  r.get('/:slug/users', c.listUsers)
  r.get('/:slug/memberships', mc.list)
  r.post('/:slug/memberships', mc.create)
  r.patch('/:slug/memberships/:orgSlug', mc.patch)
  r.delete('/:slug/memberships/:orgSlug', mc.remove)
  r.get('/:slug', c.getBySlug)
  r.patch('/:slug', c.patchBySlug)
  r.delete('/:slug', c.deleteBySlug)
  r.post('/:slug/verify', c.verifyBySlug)
  return r
}

export function createInternalAuthDomainsRouter(
  d: MountAuthDomainRoutesDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createAuthDomainController(buildAuthDomainControllerDeps(d))
  const fac = createFeatureAccessInternalController(d.dataSource)
  const ps = createPlatformSettingsInternalController({ platformSettings: d.platformSettings })
  const operator = requireOperator()
  r.post('/auth-domains/reconcile', operator, c.reconcile)
  r.get('/auth-domains/setup-hints', operator, (_req, res) => {
    const base = getCognitoOAuthBaseUrl().replace(/\/$/, '')
    res.status(200).json({ cognitoIdpRedirectUri: `${base}/oauth2/idpresponse` })
  })
  r.get('/feature-access/defaults', operator, fac.getDefaults)
  r.put('/feature-access/defaults', operator, fac.putDefaults)
  r.delete('/feature-access/defaults', operator, fac.deleteDefaults)
  r.get('/feature-access/apply-template', operator, fac.previewApplyTemplate)
  r.post('/feature-access/apply-template', operator, fac.applyTemplate)
  r.get('/platform-settings', operator, ps.get)
  r.put('/platform-settings', operator, ps.put)
  r.delete('/platform-settings', operator, ps.clear)
  return r
}
