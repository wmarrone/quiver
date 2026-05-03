import { Router } from 'express'
import { DataSource } from 'typeorm'
import { createOrgController } from '../controllers/orgController'
import { createAuthDomainController } from '../controllers/authDomainController'
import { createOrgRelationshipController } from '../controllers/orgRelationshipController'
import { createOrgFeatureAccessController } from '../controllers/orgFeatureAccessController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePlatformAdmin } from '../services/authz/withinOrg'
import { buildAuthDomainControllerDeps, type MountAuthDomainRoutesDeps } from './authDomains'

/**
 * @param d — `DataSource` only, or full deps. With Cognito, `/:orgSlug/auth-domains` is registered first.
 */
export function createOrgsRouter(
  d: DataSource | MountAuthDomainRoutesDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const dataSource: DataSource = d instanceof DataSource ? d : d.dataSource
  const c = createOrgController(dataSource)
  const relC = createOrgRelationshipController(dataSource)
  const fac = createOrgFeatureAccessController(dataSource)
  const fOrg = requireFeature(dataSource, 'platform-admin.orgs.manage')
  const fAd = requireFeature(dataSource, 'platform-admin.auth-domains.manage')
  const fRel = requireFeature(dataSource, 'platform-admin.relationships.manage')
  const fOvr = requireFeature(dataSource, 'platform-admin.feature-access.manage')
  const pAdmin = requirePlatformAdmin()
  const hasAuthDomains = !(d instanceof DataSource)
  if (hasAuthDomains) {
    const adC = createAuthDomainController(
      buildAuthDomainControllerDeps(d as MountAuthDomainRoutesDeps),
    )
    r.get('/:orgSlug/auth-domains', pAdmin, fAd, adC.listByOrg)
    r.post('/:orgSlug/auth-domains', pAdmin, fAd, adC.createForOrg)
  }
  r.get('/:slug/feature-access/overrides', pAdmin, fOvr, fac.getOverrides)
  r.put('/:slug/feature-access/overrides', pAdmin, fOvr, fac.putOverrides)
  r.delete('/:slug/feature-access/overrides', pAdmin, fOvr, fac.deleteOverrides)
  r.get('/:slug/relationships', pAdmin, fRel, relC.listByOrgSlug)
  r.get('/', pAdmin, fOrg, c.list)
  r.post('/', pAdmin, fOrg, c.create)
  r.get('/:slug', pAdmin, fOrg, c.get)
  r.patch('/:slug', pAdmin, fOrg, c.update)
  r.delete('/:slug', pAdmin, fOrg, c.deactivate)
  return r
}
