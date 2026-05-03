import { Router } from 'express'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { getEnvName } from '../config/env'
import {
  createAuthDomainController,
  type AuthDomainControllerDeps,
} from '../controllers/authDomainController'
import { createFeatureAccessInternalController } from '../controllers/featureAccessInternalController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePlatformAdmin } from '../services/authz/withinOrg'
import { AuthDomainSyncService } from '../services/authDomainSync/AuthDomainSyncService'
import type { CognitoProvisioningService } from '../services/cognito/CognitoProvisioningService'
import type { SecretsLoader } from '../services/secrets/SecretsLoader'

export type MountAuthDomainRoutesDeps = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
  cognito: CognitoProvisioningService
}

export function buildAuthDomainControllerDeps(
  d: MountAuthDomainRoutesDeps,
): AuthDomainControllerDeps {
  return {
    dataSource: d.dataSource,
    secrets: d.secrets,
    secretsManagerClient: d.secretsManagerClient,
    envName: getEnvName(),
    sync: new AuthDomainSyncService(d.dataSource, d.cognito),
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
  const fAd = requireFeature(d.dataSource, 'platform-admin.auth-domains.manage')
  const pAdmin = requirePlatformAdmin()
  r.use(pAdmin)
  r.use(fAd)
  /** Smoke / health: list endpoint reserved for future pagination. */
  r.get('/', (_req, res) => {
    res.status(200).json([])
  })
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
  const fAd = requireFeature(d.dataSource, 'platform-admin.auth-domains.manage')
  const fFa = requireFeature(d.dataSource, 'platform-admin.feature-access.manage')
  const pAdmin = requirePlatformAdmin()
  r.post('/auth-domains/reconcile', pAdmin, fAd, c.reconcile)
  r.get('/feature-access/defaults', pAdmin, fFa, fac.getDefaults)
  r.put('/feature-access/defaults', pAdmin, fFa, fac.putDefaults)
  r.delete('/feature-access/defaults', pAdmin, fFa, fac.deleteDefaults)
  return r
}
