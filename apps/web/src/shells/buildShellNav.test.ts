import { ORG_TYPES } from '@quiver/types'
import type { FeatureAccessResponse, SessionPrincipal } from '@quiver/types'
import type { NavGroup } from '@quiver/core-ui/layouts'
import { describe, expect, it } from 'vitest'
import { buildShellNav, platformDefaultPath, shellDefaultPath } from './buildShellNav'

function access(features: string[]): FeatureAccessResponse {
  return { features }
}

const PLATFORM = ORG_TYPES.find((t) => t.key === 'platform')!.code

const FORBIDDEN_LABELS = ['Platform admin', 'Tools', 'Practice', 'Organization'] as const

function principal(partial: Partial<SessionPrincipal>): SessionPrincipal {
  return {
    id: 1,
    slug: 'u-1',
    email: 'u@example.com',
    firstName: 'Test',
    lastName: 'User',
    orgId: 1,
    orgSlug: 'org',
    orgType: PLATFORM,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: true,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: PLATFORM,
    homeIsAdmin: false,
    ...partial,
  }
}

function groupLabels(
  shell: 'operator' | 'practice' | 'portfolio',
  p: SessionPrincipal,
  features: string[],
): string[] {
  return buildShellNav({ shell, principal: p, features: access(features) })
    .map((g) => g.label)
    .filter((l): l is string => l != null && l !== '')
}

function flattenNavTitles(groups: NavGroup[]): string[] {
  return groups.flatMap((g) =>
    g.items.flatMap((i) => [i.title, ...(i.items?.map((s) => s.title) ?? [])]),
  )
}

function categoryGroup(groups: NavGroup[], categoryLabel: string): NavGroup | undefined {
  return groups.find((g) => g.label === categoryLabel)
}

describe('buildShellNav', () => {
  it('never uses shell or org-type labels in the sidebar', () => {
    const cases: Array<{
      shell: 'operator' | 'practice' | 'portfolio'
      p: SessionPrincipal
      features: string[]
    }> = [
      {
        shell: 'operator',
        p: principal({ homeIsAdmin: true }),
        features: ['vcp.calculator', 'bullseye.simulator'],
      },
      {
        shell: 'operator',
        p: principal({ homeIsAdmin: false }),
        features: ['bullseye.simulator'],
      },
      {
        shell: 'practice',
        p: principal({ orgType: 2, homeOrgType: 2 }),
        features: ['vcp.calculator', 'cdr.clinical-review.read'],
      },
    ]
    for (const { shell, p, features } of cases) {
      for (const label of groupLabels(shell, p, features)) {
        expect(FORBIDDEN_LABELS).not.toContain(label)
      }
    }
  })

  it('omits Operational when no items exist', () => {
    const labels = groupLabels('operator', principal({ homeIsAdmin: true }), ['bullseye.simulator'])
    expect(labels).not.toContain('Operational')
  })

  it('includes Operational in practice and portfolio shells when operational features are enabled', () => {
    const operationalFeatures = ['operational.facilities.manage', 'operational.equipment.manage']

    const practiceLabels = groupLabels(
      'practice',
      principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      operationalFeatures,
    )
    expect(practiceLabels).toEqual(
      expect.arrayContaining(['Operational', 'Agreements', 'Equipment', 'Directory']),
    )
    const practiceNav = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features: access(operationalFeatures),
    })
    const practiceTitles = flattenNavTitles(practiceNav)
    expect(practiceTitles).toContain('Practice')
    expect(practiceTitles).toContain('Locations')
    expect(practiceTitles).toContain('Operating units')
    expect(practiceTitles).toContain('Contracts')
    expect(practiceTitles).toContain('Licenses')
    expect(practiceTitles).toContain('Contacts')
    expect(practiceTitles).toContain('Vendors')
    expect(practiceTitles).toContain('External credentials')
    expect(practiceTitles).toContain('Audiology equipment')
    expect(practiceTitles).toContain('Business equipment')
    expect(practiceTitles).not.toContain('Facilities management')
    expect(practiceTitles).not.toContain('Equipment management')
    expect(practiceTitles).not.toContain('Practice profile')
    expect(practiceTitles).not.toContain('Practices')
    expect(
      practiceNav.flatMap((g) => g.items).some((i) => i.url === '/operational/practices/acme'),
    ).toBe(true)
    expect(
      practiceNav.flatMap((g) => g.items).some((i) => i.url === '/operational/practices'),
    ).toBe(false)
    expect(
      shellDefaultPath(
        'practice',
        principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
        access(operationalFeatures),
      ),
    ).toBe('/operational/practices/acme')

    const portfolioLabels = groupLabels(
      'portfolio',
      principal({ orgType: 1, homeOrgType: 1 }),
      operationalFeatures,
    )
    expect(portfolioLabels).toEqual(
      expect.arrayContaining(['Operational', 'Agreements', 'Equipment', 'Directory']),
    )
    const portfolioNav = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1 }),
      features: access(operationalFeatures),
    })
    const portfolioTitles = flattenNavTitles(portfolioNav)
    expect(portfolioTitles).toContain('Practices')
    expect(portfolioTitles).toContain('Locations')
    expect(portfolioTitles).toContain('Operating units')
    expect(portfolioTitles).toContain('Contracts')
    expect(portfolioTitles).toContain('Licenses')
    expect(portfolioTitles).toContain('Documents')
    expect(portfolioTitles).toContain('Contacts')
    expect(portfolioTitles).toContain('Vendors')
    expect(portfolioTitles).toContain('External credentials')
    expect(portfolioTitles).toContain('Audiology equipment')
    expect(portfolioTitles).toContain('Business equipment')
    expect(portfolioTitles).not.toContain('Practice profiles')
    expect(portfolioTitles).not.toContain('Practice profile')
    expect(
      portfolioNav.flatMap((g) => g.items).some((i) => i.url === '/operational/practices'),
    ).toBe(true)
    expect(
      portfolioNav.flatMap((g) => g.items).some((i) => i.url === '/operational/locations'),
    ).toBe(true)
    expect(
      portfolioNav.flatMap((g) => g.items).some((i) => i.url === '/operational/operating-units'),
    ).toBe(true)
    expect(
      portfolioNav.flatMap((g) => g.items).some((i) => i.url === '/operational/location-tags'),
    ).toBe(true)
    expect(
      shellDefaultPath(
        'portfolio',
        principal({ orgType: 1, homeOrgType: 1 }),
        access(operationalFeatures),
      ),
    ).toBe('/operational/practices')

    const practiceGroupTitles = flattenNavTitles(
      buildShellNav({
        shell: 'portfolio',
        principal: principal({ orgType: 1, homeOrgType: 1, isPracticeGroup: true }),
        features: access(operationalFeatures),
      }),
    )
    expect(practiceGroupTitles).toContain('Practice profile')
    expect(practiceGroupTitles).toContain('Practices')
    expect(practiceGroupTitles).toContain('Locations')
  })

  it('shows Contacts, Vendors, and External credentials for equipment-only grant without Contracts/Licenses', () => {
    const titles = flattenNavTitles(
      buildShellNav({
        shell: 'practice',
        principal: principal({ orgType: 2, homeOrgType: 2 }),
        features: access(['operational.equipment.manage']),
      }),
    )
    expect(titles).toContain('Contacts')
    expect(titles).toContain('Vendors')
    expect(titles).toContain('External credentials')
    expect(titles).toContain('Audiology equipment')
    expect(titles).toContain('Business equipment')
    expect(titles).not.toContain('Contracts')
    expect(titles).not.toContain('Licenses')
    expect(titles).not.toContain('Practice profile')
  })

  it('includes operator admin under Administration as flat links', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: access(['bullseye.simulator', 'org-admin.users.manage']),
    })
    const admin = categoryGroup(groups, 'Administration')
    expect(admin).toBeDefined()
    const adminTitles = admin?.items.map((i) => i.title) ?? []
    expect(adminTitles).toEqual(
      expect.arrayContaining([
        'Organizations',
        'Network Map',
        'Auth Domains',
        'Feature access',
        'Platform Users',
        'Platform settings',
        'Suno inbound',
        'Background work',
        'Platform status',
        'Documentation',
      ]),
    )
    expect(adminTitles.indexOf('Platform settings')).toBe(adminTitles.indexOf('Platform Users') + 1)
    expect(adminTitles.indexOf('Suno inbound')).toBe(adminTitles.indexOf('Platform settings') + 1)
    expect(admin?.items.find((i) => i.title === 'Organizations')?.items).toBeUndefined()
    expect(admin?.items.find((i) => i.title === 'Feature access')?.items).toBeUndefined()
    expect(admin?.items.find((i) => i.title === 'Platform settings')?.items).toBeUndefined()
    const t = flattenNavTitles(groups)
    expect(t).toContain('Network Map')
    expect(t).not.toContain('Org network')
    expect(t).not.toContain('Access')
    expect(t).toContain('Organizations')
    expect(t).toContain('Auth Domains')
    expect(t).toContain('Feature access')
    expect(t).toContain('Platform settings')
    expect(t).toContain('Suno inbound')
    expect(t).toContain('Background work')
    expect(t).toContain('Documentation')
    expect(categoryGroup(groups, 'Clinical')?.items.map((i) => i.title)).toContain(
      'Bullseye Simulator',
    )
    expect(t).toContain('Bullseye Simulator')
  })

  it('omits Admin for platform non-admin but keeps Clinical', () => {
    const labels = groupLabels('operator', principal({ homeIsAdmin: false }), [
      'bullseye.simulator',
    ])
    expect(labels).toEqual(['Clinical'])
    const t = flattenNavTitles(
      buildShellNav({
        shell: 'operator',
        principal: principal({ homeIsAdmin: false }),
        features: access(['bullseye.simulator']),
      }),
    )
    expect(t).not.toContain('Organizations')
    expect(t).toEqual(['Bullseye Simulator'])
  })

  it('places VCP under Financial and bullseye under Clinical', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: access(['vcp.calculator', 'bullseye.simulator']),
    })
    expect(
      groupLabels('operator', principal({ homeIsAdmin: true }), [
        'vcp.calculator',
        'bullseye.simulator',
      ]),
    ).toEqual(['Administration', 'Clinical', 'Financial'])

    const financial = categoryGroup(groups, 'Financial')
    expect(financial?.items.map((i) => i.title)).toEqual([
      'VCP Calculator',
      'VCP Plans',
      'KPI history',
      'Metric definitions',
    ])
    expect(financial?.items.map((i) => i.url)).toEqual([
      '/vcp',
      '/vcp/plans',
      '/kpi-history',
      '/definitions',
    ])
    expect(financial?.items[0]?.matchEnd).toBe(true)
    expect(financial?.items.every((i) => i.items == null)).toBe(true)

    const clinical = categoryGroup(groups, 'Clinical')
    expect(clinical?.items.map((i) => i.title)).toEqual(['Bullseye Simulator', 'Workflows'])
    expect(
      clinical?.items.find((item) => item.title === 'Workflows')?.items?.map((item) => item.title),
    ).toEqual(['Questionnaires', 'Consent documents'])
  })

  it('omits standalone Plans when org-detail already has VCP Plans', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: access(['vcp.calculator']),
      omitStandaloneVcpPlans: true,
    })
    const financial = categoryGroup(groups, 'Financial')
    expect(financial?.items.map((i) => i.title)).toEqual([
      'VCP Calculator',
      'KPI history',
      'Metric definitions',
    ])
    expect(flattenNavTitles(groups)).not.toContain('VCP Plans')
    expect(financial?.items[0]?.items).toBeUndefined()
  })

  it('omits org-scoped clinical tools from operator nav even when granted', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: access([
        'bullseye.simulator',
        'bullseye.viewer',
        'cdr.clinical-review.read',
        'guest-workflow-access',
      ]),
    })
    const clinical = categoryGroup(groups, 'Clinical')
    expect(clinical?.items.map((i) => i.title)).toEqual(['Bullseye Simulator', 'Workflows'])
    expect(clinical?.items.find((i) => i.title === 'Bullseye Simulator')?.items).toBeUndefined()
    expect(
      clinical?.items.find((i) => i.title === 'Workflows')?.items?.map((item) => item.title),
    ).toEqual(['Questionnaires', 'Consent documents'])
    const t = flattenNavTitles(groups)
    expect(t).not.toContain('Bullseye Viewer')
    expect(t).not.toContain('Clinical Data Review')
    expect(t).not.toContain('Guest workflows')
  })

  it('shows a flat Platform Users link and omits locations in the operator shell', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: access(['org-admin.users.manage', 'org-admin.locations.manage']),
    })
    const titles = flattenNavTitles(groups)
    expect(titles).toContain('Platform Users')
    expect(titles).not.toContain('Users')
    expect(titles).not.toContain('Organization admin')
    expect(titles).not.toContain('Locations & scheduling')
    expect(titles).not.toContain('Appointment types')
    const admin = categoryGroup(groups, 'Administration')
    expect(admin?.items.some((i) => i.title === 'Platform Users' && i.items == null)).toBe(true)
  })

  it('shows Admin Locations and CDR links only in the practice shell', () => {
    const features = ['org-admin.users.manage', 'org-admin.locations.manage']
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: access(features),
    })
    expect(practice.map((g) => g.label)).toEqual(['Admin'])
    expect(categoryGroup(practice, 'Admin')?.items.map((i) => i.title)).toEqual([
      'Organization admin',
    ])
    expect(categoryGroup(practice, 'Admin')?.items[0]?.items?.map((s) => s.title)).toEqual([
      'Users',
      'Locations & scheduling',
      'Appointment types',
      'TPA fee mappings',
      'Adjustment types',
    ])

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, operationalScopeOrgCount: 2 }),
      features: access(features),
    })
    expect(portfolio.map((g) => g.label)).toEqual(['Admin'])
    expect(categoryGroup(portfolio, 'Admin')?.items.map((i) => i.title)).toEqual([
      'Organization admin',
    ])
    expect(categoryGroup(portfolio, 'Admin')?.items[0]?.items?.map((s) => s.title)).toEqual([
      'Users',
      'Locations & scheduling',
    ])
    expect(flattenNavTitles(portfolio)).not.toContain('Appointment types')
    expect(flattenNavTitles(portfolio)).not.toContain('TPA fee mappings')
  })

  it('keeps Practice profile out of Admin; practice shell uses Practice dashboard instead', () => {
    const features = ['org-admin.users.manage', 'operational.facilities.manage']
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features: access(features),
    })
    const practiceAdminTitles =
      categoryGroup(practice, 'Admin')?.items[0]?.items?.map((s) => s.title) ?? []
    expect(practiceAdminTitles).not.toContain('Practice profile')
    expect(flattenNavTitles(practice)).not.toContain('Practice profile')
    expect(flattenNavTitles(practice)).toContain('Practice')
    expect(
      practice.flatMap((g) => g.items).some((i) => i.url === '/operational/practices/acme'),
    ).toBe(true)

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, operationalScopeOrgCount: 2 }),
      features: access(features),
    })
    const portfolioAdminTitles =
      categoryGroup(portfolio, 'Admin')?.items[0]?.items?.map((s) => s.title) ?? []
    expect(portfolioAdminTitles).not.toContain('Practice profiles')
    expect(flattenNavTitles(portfolio)).toContain('Practices')
    expect(flattenNavTitles(portfolio)).not.toContain('Practice profiles')
  })

  it('places clinical review and vcp under Clinical and Financial', () => {
    const groups = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: PLATFORM }),
      features: access(['cdr.clinical-review.read', 'vcp.calculator']),
    })
    expect(groups.map((g) => g.label)).toEqual(['Clinical', 'Financial'])
    expect(categoryGroup(groups, 'Clinical')?.items[0]?.title).toBe('Clinical Data Review')
    expect(categoryGroup(groups, 'Financial')?.items.map((i) => i.title)).toEqual([
      'VCP Calculator',
      'VCP Plans',
      'KPI history',
      'Metric definitions',
    ])
    expect(categoryGroup(groups, 'Financial')?.items.map((i) => i.url)).toEqual([
      '/vcp',
      '/vcp/plans',
      '/kpi-history',
      '/definitions',
    ])
  })

  it('emits flat calculator and plans links when both VCP keys are granted', () => {
    const groups = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: access(['vcp.calculator', 'vcp.planner']),
    })
    expect(categoryGroup(groups, 'Financial')?.items.map((i) => i.title)).toEqual([
      'VCP Calculator',
      'VCP Plans',
      'KPI history',
      'Metric definitions',
    ])
    expect(categoryGroup(groups, 'Financial')?.items.map((i) => i.url)).toEqual([
      '/vcp',
      '/vcp/plans',
      '/kpi-history',
      '/definitions',
    ])
  })

  it('shows practice dashboard only in practice shell and portfolio dashboard only in portfolio shell', () => {
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: {
        features: ['financial.dashboard.practice'],
        decisions: {
          'financial.dashboard.practice': { granted: true, visible: true },
          'financial.dashboard.portfolio': {
            granted: false,
            visible: false,
            reason: 'org-type-not-applicable',
          },
        },
      } as FeatureAccessResponse,
    })
    const practiceTitles = flattenNavTitles(practice)
    expect(practiceTitles).toContain('Practice dashboard')
    expect(practiceTitles).not.toContain('Portfolio dashboard')

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1 }),
      features: {
        features: ['financial.dashboard.portfolio'],
        decisions: {
          'financial.dashboard.portfolio': { granted: true, visible: true },
          'financial.dashboard.practice': {
            granted: false,
            visible: false,
            reason: 'org-type-not-applicable',
          },
        },
      } as FeatureAccessResponse,
    })
    const portfolioTitles = flattenNavTitles(portfolio)
    expect(portfolioTitles).toContain('Portfolio dashboard')
    expect(portfolioTitles).not.toContain('Practice dashboard')
  })
})

describe('shell landing paths', () => {
  it('defaults operator admins to /admin/orgs and empty nav to /no-access', () => {
    expect(shellDefaultPath('operator', principal({ homeIsAdmin: true }), access([]))).toBe(
      '/admin/orgs',
    )
    expect(shellDefaultPath('operator', principal({ homeIsAdmin: false }), access([]))).toBe(
      '/no-access',
    )
    expect(
      shellDefaultPath(
        'operator',
        principal({ homeIsAdmin: false }),
        access(['bullseye.simulator']),
      ),
    ).toBe('/bullseye/simulator')
    expect(platformDefaultPath(principal({ homeIsAdmin: true }), access([]))).toBe('/admin/orgs')
  })

  it('defaults practice users to the first visible nav item', () => {
    expect(
      shellDefaultPath(
        'practice',
        principal({ orgType: 2, homeOrgType: 2 }),
        access(['cdr.clinical-review.read']),
      ),
    ).toBe('/clinical-review')
    expect(
      shellDefaultPath(
        'practice',
        principal({ orgType: 2, homeOrgType: 2 }),
        access(['org-admin.locations.manage']),
      ),
    ).toBe('/locations')
  })

  it('does not land Operational-first users on triage worklists', () => {
    expect(
      shellDefaultPath(
        'portfolio',
        principal({ orgType: 5, homeOrgType: 5, canAccessPhi: true }),
        access(['operational.facilities.manage', 'financial.dashboard.portfolio']),
      ),
    ).toBe('/operational/practices')
    const titles = flattenNavTitles(
      buildShellNav({
        shell: 'portfolio',
        principal: principal({ orgType: 5, homeOrgType: 5, canAccessPhi: true }),
        features: access(['operational.facilities.manage', 'financial.dashboard.portfolio']),
      }),
    )
    expect(titles).toContain('Triage worklists')
    expect(titles.indexOf('Practices')).toBeLessThan(titles.indexOf('Triage worklists'))
  })

  it('QVR-152-WEB-01: renders Staff nav group when operational.staff.manage is visible, including without facilities/equipment', () => {
    const withStaffOnly = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 5, homeOrgType: 5 }),
      features: access(['operational.staff.manage']),
    })
    const staffGroup = categoryGroup(withStaffOnly, 'Staff')
    expect(staffGroup).toBeDefined()
    expect(staffGroup!.items.map((i) => ({ title: i.title, url: i.url }))).toEqual([
      { title: 'Staff', url: '/operational/staff' },
      { title: 'Licensure', url: '/operational/licensure' },
    ])

    const withoutStaff = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: access(['operational.facilities.manage']),
    })
    expect(categoryGroup(withoutStaff, 'Staff')).toBeUndefined()
  })
})
