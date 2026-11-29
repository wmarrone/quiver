import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createAccessVisibilityController } from '../controllers/accessVisibilityController'
import { createFeatureAssignmentController } from '../controllers/featureAssignmentController'
import { createUserController, type UserControllerDeps } from '../controllers/userController'
import { createUserOrgMembershipController } from '../controllers/userOrgMembershipController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'
import { requireOperator } from '../services/authz/operatorAccess'

export function createUsersRouter(
  dataSource: DataSource,
  deps?: UserControllerDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createUserController(dataSource, deps)
  const m = createUserOrgMembershipController(dataSource, deps)
  const fa = createFeatureAssignmentController(dataSource)
  const vis = createAccessVisibilityController(dataSource)
  r.post(
    '/from-ehr-user',
    requireAnyFeature(dataSource, ['operational.equipment.manage', 'org-admin.users.manage']),
    c.ensureFromEhrUser,
  )
  r.post('/grant-practice-wide', requireOperator(), c.grantPracticeWide)
  r.put('/:slug/home-org', requireOperator(), c.setHomeOrg)
  r.use(requireFeature(dataSource, 'org-admin.users.manage'))
  r.get('/', c.list)
  r.get('/invite-eligible-orgs', c.inviteEligibleOrgs)
  r.get('/invite-domains', c.inviteDomains)
  r.get('/location-options', c.locationOptions)
  r.post('/', c.create)
  r.post('/invite-from-ehr', c.inviteFromEhrUser)
  r.get('/:slug/memberships/:orgSlug/feature-assignments', fa.listForMembership)
  r.post('/:slug/memberships/:orgSlug/feature-assignments', fa.createForMembership)
  r.get('/:slug/memberships', m.list)
  r.post('/:slug/memberships', m.create)
  r.patch('/:slug/memberships/:orgSlug', m.patch)
  r.delete('/:slug/memberships/:orgSlug', m.remove)
  r.get('/:slug/access', vis.getUserAccess)
  r.get('/:slug/access-history', vis.getUserAccessHistory)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
