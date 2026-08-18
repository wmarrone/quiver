import type { SessionPrincipal } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildFeatureNavGroups } from './buildFeatureNavGroups'

function principal(partial: Partial<SessionPrincipal>): SessionPrincipal {
  return {
    id: 1,
    slug: 'u-1',
    email: 'u@example.com',
    firstName: 'Test',
    lastName: 'User',
    orgId: 1,
    orgSlug: 'org',
    orgType: 0,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: true,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: 0,
    homeIsAdmin: false,
    ...partial,
  }
}

describe('buildFeatureNavGroups', () => {
  it('omits sections with no enabled features', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({}),
      features: { features: ['vcp.calculator'] },
      includeLocations: true,
    })
    expect(groups.map((g) => g.label)).toEqual(['Financial'])
  })

  it('hides PHI nav when canAccessPhi is false even if features are granted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ canAccessPhi: false }),
      features: {
        features: [
          'cdr.clinical-review.read',
          'bullseye.viewer',
          'financial.dashboard.practice',
          'guest-workflow-access',
        ],
      },
      includeLocations: true,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(titles).not.toContain('Guest workflows')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('emits primary VCP links for platform staff (legacy nav extras currently hidden)', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 0 }),
      features: { features: ['vcp.calculator', 'vcp.planner'] },
      includeLocations: true,
    })
    const financial = groups.find((g) => g.label === 'Financial')
    const vcp = financial?.items.find((i) => i.title === 'VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'VCP Planner', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/planner', '/vcp/plans'])
  })

  it('hides legacy VCP links from platform staff while impersonating (SHOW_LEGACY_VCP_NAV_EXTRAS off)', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      // Effective org is a customer (orgType: 2) but the actor's home org is platform.
      principal: principal({ orgType: 2, homeOrgType: 0 }),
      features: { features: ['vcp.calculator', 'vcp.planner'] },
      includeLocations: true,
    })
    const vcp = groups.find((g) => g.label === 'Financial')?.items.find((i) => i.title === 'VCP')
    expect(vcp?.items?.map((s) => s.title)).not.toContain('VCP Calculator (Legacy)')
    expect(vcp?.items?.map((s) => s.title)).not.toContain('VCP Planner (Legacy)')
  })

  it('hides legacy VCP links from non-platform (customer) users', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: { features: ['vcp.calculator', 'vcp.planner'] },
      includeLocations: true,
    })
    const vcp = groups.find((g) => g.label === 'Financial')?.items.find((i) => i.title === 'VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'VCP Planner', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/planner', '/vcp/plans'])
  })

  it('emits primary Calculator link for platform staff when only calculator is enabled', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 0 }),
      features: { features: ['vcp.calculator'] },
      includeLocations: true,
    })
    const financial = groups.find((g) => g.label === 'Financial')
    const vcp = financial?.items.find((i) => i.title === 'VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/plans'])
  })

  it('omits operator-only sections on practice shell', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeIsAdmin: true }),
      features: { features: [] },
      includeLocations: false,
    })
    expect(groups).toEqual([])
  })

  it('emits grouped Operational nav for practice and portfolio shells', () => {
    const withFacilities = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features: { features: ['operational.facilities.manage'] },
      includeLocations: true,
    })
    expect(withFacilities.map((g) => g.label)).toEqual(
      expect.arrayContaining(['Operational', 'Agreements', 'Directory']),
    )
    const practiceTitles = withFacilities.flatMap((g) => g.items).map((i) => i.title)
    expect(practiceTitles).toEqual(
      expect.arrayContaining([
        'Practice',
        'Locations',
        'Operating units',
        'Contracts',
        'Licenses',
        'Contacts',
        'Vendors',
        'External credentials',
      ]),
    )
    expect(practiceTitles).not.toContain('Practice profile')
    expect(practiceTitles).not.toContain('Practices')
    expect(
      withFacilities.flatMap((g) => g.items).some((i) => i.url === '/operational/practices/acme'),
    ).toBe(true)

    const portfolio = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, operationalScopeOrgCount: 2 }),
      features: { features: ['operational.facilities.manage'] },
      includeLocations: false,
    })
    expect(portfolio.map((g) => g.label)).toEqual(
      expect.arrayContaining(['Operational', 'Agreements', 'Directory']),
    )
    const portfolioTitles = portfolio.flatMap((g) => g.items).map((i) => i.title)
    expect(portfolioTitles).toContain('Practices')
    expect(portfolioTitles).toContain('Locations')
    expect(portfolioTitles).toContain('Operating units')
    expect(portfolioTitles).toContain('Location tags')
    expect(portfolioTitles).toContain('Documents')
    expect(portfolioTitles).not.toContain('Practice profiles')
    expect(portfolioTitles).not.toContain('Practice profile')
    expect(portfolio.flatMap((g) => g.items).some((i) => i.url === '/operational/locations')).toBe(
      true,
    )
    expect(
      portfolio.flatMap((g) => g.items).some((i) => i.url === '/operational/operating-units'),
    ).toBe(true)
    expect(
      portfolio.flatMap((g) => g.items).some((i) => i.url === '/operational/location-tags'),
    ).toBe(true)

    const equipmentOnly = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features: { features: ['operational.equipment.manage'] },
      includeLocations: true,
    })
    const equipmentTitles = equipmentOnly.flatMap((g) => g.items).map((i) => i.title)
    expect(equipmentTitles).toContain('Contacts')
    expect(equipmentTitles).toContain('Vendors')
    expect(equipmentTitles).toContain('External credentials')
    expect(equipmentTitles).toContain('Audiology equipment')
    expect(equipmentTitles).not.toContain('Contracts')
    expect(equipmentTitles).not.toContain('Practice')
  })

  it('hides business-family nav when nonclinicalScopeKind is none, keeping VCP calculator', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({
        orgType: 2,
        homeOrgType: 2,
        orgSlug: 'acme',
        nonclinicalScopeKind: 'none',
      }),
      features: {
        features: [
          'vcp.calculator',
          'vcp.planner',
          'org-admin.users.manage',
          'org-admin.locations.manage',
          'operational.facilities.manage',
          'financial.dashboard.practice',
          'acquisitions.summary',
          'cdr.clinical-review.read',
        ],
      },
      includeLocations: true,
    })
    const titles = groups.flatMap((g) => g.items.flatMap((i) => [i.title, ...(i.items ?? []).map((s) => s.title)]))
    expect(titles).toContain('VCP Calculator')
    expect(titles).not.toContain('VCP Planner')
    expect(titles).not.toContain('Plans')
    expect(titles).not.toContain('Users')
    expect(titles).not.toContain('Locations')
    expect(titles).not.toContain('Acquisition summary')
    expect(titles).toContain('Clinical Data Review')
    expect(groups.some((g) => g.label === 'Operational')).toBe(false)
  })

  it('hides acquisitions and VCP plans when unit-scoped, keeping operational and planner', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({
        orgType: 2,
        homeOrgType: 2,
        orgSlug: 'acme',
        nonclinicalScopeKind: 'units',
        operatingUnitSlugs: ['waterloo'],
      }),
      features: {
        features: [
          'vcp.calculator',
          'vcp.planner',
          'operational.facilities.manage',
          'acquisitions.summary',
          'financial.dashboard.practice',
        ],
      },
      includeLocations: true,
    })
    const titles = groups.flatMap((g) => g.items.flatMap((i) => [i.title, ...(i.items ?? []).map((s) => s.title)]))
    expect(titles).toContain('VCP Calculator')
    expect(titles).toContain('VCP Planner')
    expect(titles).not.toContain('Plans')
    expect(titles).not.toContain('Acquisition summary')
    expect(groups.some((g) => g.label === 'Operational')).toBe(true)
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('shows clinical nav in the portfolio shell for a practice-group CE', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 1,
        homeOrgType: 1,
        isPracticeGroup: true,
        canAccessPhi: true,
      }),
      features: {
        features: ['cdr.clinical-review.read', 'bullseye.viewer'],
      },
      includeLocations: false,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides PHI clinical nav in the portfolio shell for a practice-group CE when canAccessPhi is false', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 1,
        homeOrgType: 1,
        isPracticeGroup: true,
        canAccessPhi: false,
      }),
      features: {
        features: [
          'cdr.clinical-review.read',
          'bullseye.viewer',
          'guest-workflow-access',
          'financial.dashboard.portfolio',
        ],
      },
      includeLocations: false,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(titles).not.toContain('Guest workflows')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('hides clinical nav in the portfolio shell even when features are granted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, canAccessPhi: true }),
      features: {
        features: [
          'cdr.clinical-review.read',
          'bullseye.viewer',
          'financial.dashboard.portfolio',
        ],
      },
      includeLocations: false,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('shows clinical nav in the portfolio shell for a Support Service org', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 5,
        homeOrgType: 5,
        canAccessPhi: true,
      }),
      features: {
        features: ['cdr.clinical-review.read', 'bullseye.viewer'],
      },
      includeLocations: false,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides PHI clinical nav in the portfolio shell for a Support Service org when canAccessPhi is false', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 5,
        homeOrgType: 5,
        canAccessPhi: false,
      }),
      features: {
        features: ['cdr.clinical-review.read', 'bullseye.viewer', 'financial.dashboard.portfolio'],
      },
      includeLocations: false,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('shows clinical nav in the practice shell when features and PHI allow', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 1, canAccessPhi: true }),
      features: {
        features: ['cdr.clinical-review.read', 'bullseye.viewer'],
      },
      includeLocations: true,
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides facilities/equipment nav when operationalScopeOrgCount is 0', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({
        orgType: 2,
        homeOrgType: 2,
        operationalScopeOrgCount: 0,
      }),
      features: {
        features: ['operational.facilities.manage', 'operational.equipment.manage'],
      },
      includeLocations: true,
    })
    const titles = groups.flatMap((g) => g.items).map((i) => i.title)
    expect(titles).not.toContain('Contracts')
    expect(titles).not.toContain('Licenses')
    expect(titles).not.toContain('Documents')
    expect(titles).not.toContain('Audiology equipment')
    expect(titles).not.toContain('Business equipment')
    expect(titles).not.toContain('Contacts')
    expect(titles).not.toContain('Vendors')
    expect(titles).not.toContain('External credentials')
    expect(titles).not.toContain('Practice profile')
  })
})
