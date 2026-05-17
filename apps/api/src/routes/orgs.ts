import { Router } from 'express'
import { DataSource } from 'typeorm'
import { createOrgController } from '../controllers/orgController'
import { createAuthDomainController } from '../controllers/authDomainController'
import { createOrgRelationshipController } from '../controllers/orgRelationshipController'
import { createOrgNetworkController } from '../controllers/orgNetworkController'
import { createOrgFeatureAccessController } from '../controllers/orgFeatureAccessController'
import { requireOperator } from '../services/authz/operatorAccess'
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
  const netC = createOrgNetworkController(dataSource)
  const fac = createOrgFeatureAccessController(dataSource)
  const operator = requireOperator()
  const hasAuthDomains = !(d instanceof DataSource)
  if (hasAuthDomains) {
    const adC = createAuthDomainController(
      buildAuthDomainControllerDeps(d as MountAuthDomainRoutesDeps),
    )
    r.get('/:orgSlug/auth-domains', operator, adC.listByOrg)
    r.post('/:orgSlug/auth-domains', operator, adC.createForOrg)
  }
  r.get('/network', operator, netC.getWholeNetwork)
  r.get('/:slug/feature-access/overrides', operator, fac.getOverrides)
  r.put('/:slug/feature-access/overrides', operator, fac.putOverrides)
  r.delete('/:slug/feature-access/overrides', operator, fac.deleteOverrides)
  r.get('/:slug/relationships', operator, relC.listByOrgSlug)
  r.get('/:slug/network', operator, netC.getOrgNetwork)
  r.get('/', operator, c.list)
  r.post('/', operator, c.create)
  r.get('/:slug', operator, c.get)
  r.patch('/:slug', operator, c.update)
  r.delete('/:slug', operator, c.deactivate)
  return r
}
