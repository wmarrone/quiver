import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { canAccessFeature } from '@/lib/featureAccess'
import type { FeatureAccessResponse, FeatureKey } from '@quiver/types'

const appSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../App.tsx'),
  'utf8',
)

/** Paths that used to depend on the nav allowlist now live behind route feature guards. */
const ROUTE_FEATURE_GUARDS: Array<{ path: string; feature: FeatureKey }> = [
  { path: '/valuation', feature: 'acquisitions.summary' },
  { path: '/clinical-review', feature: 'cdr.clinical-review.read' },
  { path: '/bullseye', feature: 'bullseye.viewer' },
  { path: '/bullseye/simulator', feature: 'bullseye.simulator' },
  { path: '/locations', feature: 'org-admin.locations.manage' },
  { path: '/reporting-hours', feature: 'org-admin.locations.manage' },
  { path: '/users', feature: 'org-admin.users.manage' },
  { path: '/operational/equipment', feature: 'operational.equipment.manage' },
]

describe('App.tsx feature route guards', () => {
  it.each(ROUTE_FEATURE_GUARDS)('guards $path with $feature', ({ feature }) => {
    expect(appSrc).toContain(`feature="${feature}"`)
  })

  it('wraps admin clinical-review in both PHI and the clinical-review feature', () => {
    const adminBlock = appSrc.slice(appSrc.indexOf('<Route path="/admin"'))
    expect(adminBlock).toContain('path="clinical-review"')
    expect(adminBlock).toContain('feature="cdr.clinical-review.read"')
    expect(adminBlock).toContain('RequirePhiAccess')
    expect(adminBlock).toContain('feature="org-admin.users.manage"')
    expect(adminBlock).toContain('feature="org-admin.locations.manage"')
  })
})

describe('canAccessFeature (route-guard accessor)', () => {
  it('reads granted and ignores visible', () => {
    const access: FeatureAccessResponse = {
      features: ['operational.facilities.manage'],
      decisions: {
        'operational.facilities.manage': {
          granted: true,
          visible: false,
          reason: 'no-operational-scope',
        },
      } as FeatureAccessResponse['decisions'],
    }
    expect(canAccessFeature(access, 'operational.facilities.manage')).toBe(true)
  })

  it('denies when granted is false even if the key is listed', () => {
    const access: FeatureAccessResponse = {
      features: ['bullseye.viewer'],
      decisions: {
        'bullseye.viewer': { granted: false, visible: false, reason: 'phi-restricted' },
      } as FeatureAccessResponse['decisions'],
    }
    expect(canAccessFeature(access, 'bullseye.viewer')).toBe(false)
  })
})
