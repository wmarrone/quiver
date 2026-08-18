import { ORG_TYPES } from '@quiver/types'
import type { SessionPrincipal } from '@quiver/types'
import type { NavGroup } from '@quiver/core-ui/layouts'
import { describe, expect, it } from 'vitest'
import {
  buildShellNav,
  isPlatformPathAllowed,
  isShellPathAllowed,
  platformDefaultPath,
  shellDefaultPath,
} from './buildShellNav'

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
  return buildShellNav({ shell, principal: p, features })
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
        features: ['acquisitions.summary', 'bullseye.simulator'],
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
      features: operationalFeatures,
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
      shellDefaultPath('practice', principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }), {
        features: operationalFeatures,
      }),
    ).toBe('/operational/practices/acme')
    expect(
      isShellPathAllowed(
        'practice',
        '/operational/practices/acme',
        principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
        { features: operationalFeatures },
      ),
    ).toBe(true)
    expect(
      isShellPathAllowed(
        'practice',
        '/operational/practices',
        principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
        { features: operationalFeatures },
      ),
    ).toBe(false)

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
      features: operationalFeatures,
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
      shellDefaultPath('portfolio', principal({ orgType: 1, homeOrgType: 1 }), {
        features: operationalFeatures,
      }),
    ).toBe('/operational/practices')

    const practiceGroupTitles = flattenNavTitles(
      buildShellNav({
        shell: 'portfolio',
        principal: principal({ orgType: 1, homeOrgType: 1, isPracticeGroup: true }),
        features: operationalFeatures,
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
        features: ['operational.equipment.manage'],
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

  it('includes operator admin under Admin with section subgroups', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: ['bullseye.simulator'],
    })
    const admin = categoryGroup(groups, 'Admin')
    expect(admin).toBeDefined()
    expect(admin?.items.map((i) => i.title)).toEqual(
      expect.arrayContaining(['Organizations', 'Auth Domains', 'Feature access', 'Documentation']),
    )
    const t = flattenNavTitles(groups)
    expect(t).toContain('Org network')
    expect(t).toContain('Organizations')
    expect(t).toContain('Auth Domains')
    expect(t).toContain('Feature access')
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
        features: ['bullseye.simulator'],
      }),
    )
    expect(t).not.toContain('Organizations')
    expect(t).toEqual(['Bullseye Simulator'])
  })

  it('places acquisitions under Financial and bullseye under Clinical', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: ['acquisitions.summary', 'bullseye.simulator'],
    })
    expect(
      groupLabels('operator', principal({ homeIsAdmin: true }), [
        'acquisitions.summary',
        'bullseye.simulator',
      ]),
    ).toEqual(expect.arrayContaining(['Admin', 'Financial', 'Clinical']))

    const financial = categoryGroup(groups, 'Financial')
    expect(financial?.items.map((i) => i.title)).toEqual(['Acquisition summary'])

    const clinical = categoryGroup(groups, 'Clinical')
    expect(clinical?.items.map((i) => i.title)).toEqual(['Bullseye Simulator', 'Questionnaires'])
  })

  it('shows Admin Locations and CDR links only in the practice shell', () => {
    const features = ['org-admin.users.manage', 'org-admin.locations.manage']
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features,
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
    ])

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, operationalScopeOrgCount: 2 }),
      features,
    })
    expect(portfolio.map((g) => g.label)).toEqual(['Admin'])
    // Only Users remains → section collapses to a single flat link (no Organization admin group).
    expect(categoryGroup(portfolio, 'Admin')?.items.map((i) => i.title)).toEqual(['Users'])
    expect(flattenNavTitles(portfolio)).not.toContain('Locations')
    expect(flattenNavTitles(portfolio)).not.toContain('Appointment types')
    expect(flattenNavTitles(portfolio)).not.toContain('TPA fee mappings')
  })

  it('keeps Practice profile out of Admin; practice shell uses Practice dashboard instead', () => {
    const features = ['org-admin.users.manage', 'operational.facilities.manage']
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features,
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
      features,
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
      features: ['cdr.clinical-review.read', 'vcp.calculator'],
    })
    expect(groups.map((g) => g.label)).toEqual(['Clinical', 'Financial'])
    expect(categoryGroup(groups, 'Clinical')?.items[0]?.title).toBe('Clinical Data Review')
    const vcp = categoryGroup(groups, 'Financial')?.items[0]
    expect(vcp?.title).toBe('VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/plans'])
  })

  it('collapses calculator and planner under VCP for platform staff (legacy nav extras hidden)', () => {
    const groups = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: PLATFORM }),
      features: ['vcp.calculator', 'vcp.planner'],
    })
    const vcp = categoryGroup(groups, 'Financial')?.items[0]
    expect(vcp?.title).toBe('VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'VCP Planner', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/planner', '/vcp/plans'])
  })

  it('collapses calculator and planner under VCP for customers without legacy links', () => {
    const groups = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: ['vcp.calculator', 'vcp.planner'],
    })
    const vcp = categoryGroup(groups, 'Financial')?.items[0]
    expect(vcp?.title).toBe('VCP')
    expect(vcp?.items?.map((s) => s.title)).toEqual(['VCP Calculator', 'VCP Planner', 'Plans'])
    expect(vcp?.items?.map((s) => s.url)).toEqual(['/vcp', '/vcp/planner', '/vcp/plans'])
  })

  it('shows practice dashboard only in practice shell and portfolio dashboard only in portfolio shell', () => {
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features: ['financial.dashboard.practice', 'financial.dashboard.portfolio'],
    })
    const practiceTitles = flattenNavTitles(practice)
    expect(practiceTitles).toContain('Practice dashboard')
    expect(practiceTitles).not.toContain('Portfolio dashboard')

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1 }),
      features: ['financial.dashboard.practice', 'financial.dashboard.portfolio'],
    })
    const portfolioTitles = flattenNavTitles(portfolio)
    expect(portfolioTitles).toContain('Portfolio dashboard')
    expect(portfolioTitles).not.toContain('Practice dashboard')
  })
})

describe('shell routing helpers', () => {
  it('defaults operator admins to /admin/orgs and non-admins to first nav item', () => {
    expect(shellDefaultPath('operator', principal({ homeIsAdmin: true }), { features: [] })).toBe(
      '/admin/orgs',
    )
    expect(
      shellDefaultPath('operator', principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe('/bullseye/simulator')
    expect(platformDefaultPath(principal({ homeIsAdmin: true }), { features: [] })).toBe(
      '/admin/orgs',
    )
  })

  it('defaults practice users to first nav item', () => {
    expect(
      shellDefaultPath('practice', principal({ orgType: 2, homeOrgType: 2 }), {
        features: ['cdr.clinical-review.read'],
      }),
    ).toBe('/clinical-review')
  })

  it('allows /admin for operator admins and standalone tool paths from nav', () => {
    expect(
      isShellPathAllowed('operator', '/admin/orgs', principal({ homeIsAdmin: true }), {
        features: [],
      }),
    ).toBe(true)
    expect(
      isShellPathAllowed('operator', '/admin/orgs', principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe(false)
    expect(
      isShellPathAllowed('operator', '/bullseye/simulator', principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe(true)
    expect(
      isPlatformPathAllowed('/valuation', principal({ homeIsAdmin: true }), {
        features: ['acquisitions.summary'],
      }),
    ).toBe(true)
  })

  it('denies practice users paths outside their nav', () => {
    const p = principal({ orgType: 2, homeOrgType: 2 })
    const features = { features: ['cdr.clinical-review.read'] as string[] }
    expect(isShellPathAllowed('practice', '/valuation', p, features)).toBe(false)
    expect(isShellPathAllowed('practice', '/clinical-review', p, features)).toBe(true)
    expect(isShellPathAllowed('practice', '/clinical-review/invoices', p, features)).toBe(true)
  })

  it('allows clinical paths in the portfolio shell for a practice-group CE', () => {
    const p = principal({ orgType: 1, homeOrgType: 1, isPracticeGroup: true })
    const features = {
      features: ['cdr.clinical-review.read', 'bullseye.viewer'] as string[],
    }
    expect(isShellPathAllowed('portfolio', '/clinical-review', p, features)).toBe(true)
    expect(isShellPathAllowed('portfolio', '/clinical-review/invoices', p, features)).toBe(true)
    expect(isShellPathAllowed('portfolio', '/bullseye', p, features)).toBe(true)
  })

  it('denies clinical paths in the portfolio shell for a regular Network', () => {
    const p = principal({ orgType: 1, homeOrgType: 1 })
    const features = {
      features: ['cdr.clinical-review.read', 'bullseye.viewer'] as string[],
    }
    expect(isShellPathAllowed('portfolio', '/clinical-review', p, features)).toBe(false)
    expect(isShellPathAllowed('portfolio', '/clinical-review/invoices', p, features)).toBe(false)
    expect(isShellPathAllowed('portfolio', '/bullseye', p, features)).toBe(false)
  })

  it('allows clinical paths in the portfolio shell for a Support Service org', () => {
    const p = principal({ orgType: 5, homeOrgType: 5 })
    const features = {
      features: ['cdr.clinical-review.read', 'bullseye.viewer'] as string[],
    }
    expect(isShellPathAllowed('portfolio', '/clinical-review', p, features)).toBe(true)
    expect(isShellPathAllowed('portfolio', '/clinical-review/invoices', p, features)).toBe(true)
    expect(isShellPathAllowed('portfolio', '/bullseye', p, features)).toBe(true)
  })

  it('denies clinical paths in the portfolio shell for a practice-group CE when canAccessPhi is false', () => {
    const p = principal({
      orgType: 1,
      homeOrgType: 1,
      isPracticeGroup: true,
      canAccessPhi: false,
    })
    const features = {
      features: ['cdr.clinical-review.read', 'bullseye.viewer'] as string[],
    }
    expect(isShellPathAllowed('portfolio', '/clinical-review', p, features)).toBe(false)
    expect(isShellPathAllowed('portfolio', '/clinical-review/invoices', p, features)).toBe(false)
    expect(isShellPathAllowed('portfolio', '/bullseye', p, features)).toBe(false)
  })

  it('allows /reporting-hours when locations.manage is granted without adding it to nav defaults', () => {
    const p = principal({ orgType: 2, homeOrgType: 2 })
    const features = { features: ['org-admin.locations.manage'] as string[] }
    expect(isShellPathAllowed('practice', '/reporting-hours', p, features)).toBe(true)
    expect(isShellPathAllowed('practice', '/locations', p, features)).toBe(true)
    expect(shellDefaultPath('practice', p, features)).toBe('/locations')
    expect(shellDefaultPath('practice', p, features)).not.toBe('/reporting-hours')
  })

  it('does not allow /reporting-hours without locations.manage', () => {
    const p = principal({ orgType: 2, homeOrgType: 2 })
    const features = { features: ['org-admin.users.manage'] as string[] }
    expect(isShellPathAllowed('practice', '/reporting-hours', p, features)).toBe(false)
  })

  it('allows nested equipment import paths under category list nav urls', () => {
    const p = principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' })
    const features = { features: ['operational.equipment.manage'] as string[] }
    expect(isShellPathAllowed('practice', '/operational/equipment/audiology', p, features)).toBe(
      true,
    )
    expect(
      isShellPathAllowed('practice', '/operational/equipment/audiology/import', p, features),
    ).toBe(true)
    expect(
      isShellPathAllowed('practice', '/operational/equipment/business/import', p, features),
    ).toBe(true)
    expect(isShellPathAllowed('practice', '/operational/equipment/import', p, features)).toBe(false)
  })
})
