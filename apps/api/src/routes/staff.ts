import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createStaffController } from '../controllers/staffController'
import { requireFeature } from '../services/authz/featureGuards'

export function createStaffRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createStaffController(dataSource)

  r.use(requireFeature(dataSource, 'operational.staff.manage'))

  r.get('/', c.listProviders)
  // Mounted before /:userSlug so "licenses" is never parsed as a user slug.
  r.get('/licenses', c.listRenewals)
  r.get('/:userSlug', c.getProvider)
  r.patch('/:userSlug/profile', c.updateProfile)
  r.get('/:userSlug/licenses', c.listProviderLicenses)
  r.post('/:userSlug/licenses', c.createLicense)
  r.patch('/:userSlug/licenses/:licenseSlug', c.updateLicense)
  r.delete('/:userSlug/licenses/:licenseSlug', c.deactivateLicense)

  return r
}
