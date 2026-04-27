import { Router } from 'express'
import { DataSource } from 'typeorm'
import { createOrgController } from '../controllers/orgController'
import { createAuthDomainController } from '../controllers/authDomainController'
import { createOrgRelationshipController } from '../controllers/orgRelationshipController'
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
  const hasAuthDomains = !(d instanceof DataSource)
  if (hasAuthDomains) {
    const adC = createAuthDomainController(
      buildAuthDomainControllerDeps(d as MountAuthDomainRoutesDeps),
    )
    r.use(requirePlatformAdmin())
    r.get('/:orgSlug/auth-domains', adC.listByOrg)
    r.post('/:orgSlug/auth-domains', adC.createForOrg)
  } else {
    r.use(requirePlatformAdmin())
  }
  r.get('/:slug/relationships', relC.listByOrgSlug)
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.deactivate)
  return r
}
