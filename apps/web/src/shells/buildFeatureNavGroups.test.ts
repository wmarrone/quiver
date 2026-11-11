import type {
  FeatureAccessResponse,
  FeatureDecision,
  FeatureKey,
  SessionPrincipal,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildFeatureNavGroups } from './buildFeatureNavGroups'

function access(
  features: string[],
  visibility: Partial<Record<FeatureKey, Pick<FeatureDecision, 'visible' | 'reason'>>> = {},
): FeatureAccessResponse {
  const decisions = {} as Record<FeatureKey, FeatureDecision>
  for (const key of features) {
    const fk = key as FeatureKey
    const override = visibility[fk]
    decisions[fk] = {
      granted: true,
      visible: override?.visible ?? true,
      reason: override?.reason,
    }
  }
  return { features, decisions }
}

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
    })
    expect(groups.map((g) => g.label)).toEqual(['Financial'])
  })

  it('hides PHI nav when decisions mark those keys phi-restricted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ canAccessPhi: false }),
      features: access(['financial.dashboard.practice'], {
        'cdr.clinical-review.read': { visible: false, reason: 'phi-restricted' },
        'bullseye.viewer': { visible: false, reason: 'phi-restricted' },
        'guest-workflow-access': { visible: false, reason: 'phi-restricted' },
      }),
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(titles).not.toContain('Guest workflows')
    expect(titles).not.toContain('Triage worklists')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
    expect(groups.some((g) => g.label === 'Operational')).toBe(false)
  })

  it('emits primary VCP links for calculator and planner grants', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 0 }),
      features: { features: ['vcp.calculator', 'vcp.planner'] },
    })
    const financial = groups.find((g) => g.label === 'Financial')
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
    expect(financial?.items.every((i) => i.items == null)).toBe(true)
  })

  it('emits primary Calculator link for platform staff when only calculator is enabled', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 0 }),
      features: { features: ['vcp.calculator'] },
    })
    const financial = groups.find((g) => g.label === 'Financial')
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
  })

  it('emits flat VCP links for operator when calculator is enabled', () => {
    const groups = buildFeatureNavGroups({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: { features: ['vcp.calculator'] },
    })
    const financial = groups.find((g) => g.label === 'Financial')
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
  })

  it('omits standalone Plans for operator when org-detail already has them', () => {
    const groups = buildFeatureNavGroups({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: { features: ['vcp.calculator'] },
      omitStandaloneVcpPlans: true,
    })
    const financial = groups.find((g) => g.label === 'Financial')
    expect(financial?.items.map((i) => i.title)).toEqual([
      'VCP Calculator',
      'KPI history',
      'Metric definitions',
    ])
    expect(financial?.items[0]?.items).toBeUndefined()
  })

  it('shows Metric definitions for a calculator grant, a practice dashboard grant, and hides it otherwise', () => {
    const calculator = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 2, orgType: 2 }),
      features: { features: ['vcp.calculator'] },
    })
    expect(
      calculator.flatMap((group) => group.items).some((item) => item.url === '/definitions'),
    ).toBe(true)
    const dashboard = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 2, orgType: 2 }),
      features: { features: ['financial.dashboard.practice'] },
    })
    expect(
      dashboard.flatMap((group) => group.items).some((item) => item.title === 'Metric definitions'),
    ).toBe(true)
    const none = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeOrgType: 2, orgType: 2 }),
      features: { features: ['operational.facilities.manage'] },
    })
    expect(none.flatMap((group) => group.items).some((item) => item.url === '/definitions')).toBe(
      false,
    )
  })

  it('omits operator-only sections on practice shell', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeIsAdmin: true }),
      features: { features: [] },
    })
    expect(groups).toEqual([])
  })

  it('emits grouped Operational nav for practice and portfolio shells', () => {
    const withFacilities = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme' }),
      features: { features: ['operational.facilities.manage'] },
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
    })
    const equipmentTitles = equipmentOnly.flatMap((g) => g.items).map((i) => i.title)
    expect(equipmentTitles).toContain('Contacts')
    expect(equipmentTitles).toContain('Vendors')
    expect(equipmentTitles).toContain('External credentials')
    expect(equipmentTitles).toContain('Audiology equipment')
    expect(equipmentTitles).not.toContain('Contracts')
    expect(equipmentTitles).not.toContain('Practice')
  })

  it('hides business-family nav when decisions mark scope-none, keeping VCP calculator', () => {
    const hidden = { visible: false as const, reason: 'scope-none' as const }
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({
        orgType: 2,
        homeOrgType: 2,
        orgSlug: 'acme',
      }),
      features: access(
        [
          'vcp.calculator',
          'vcp.planner',
          'org-admin.users.manage',
          'org-admin.locations.manage',
          'operational.facilities.manage',
          'financial.dashboard.practice',
          'cdr.clinical-review.read',
        ],
        {
          'vcp.planner': hidden,
          'org-admin.users.manage': hidden,
          'org-admin.locations.manage': hidden,
          'operational.facilities.manage': hidden,
          'financial.dashboard.practice': hidden,
        },
      ),
    })
    const titles = groups.flatMap((g) =>
      g.items.flatMap((i) => [i.title, ...(i.items ?? []).map((s) => s.title)]),
    )
    expect(titles).toContain('VCP Calculator')
    expect(titles).not.toContain('VCP Planner')
    expect(titles).toContain('VCP Plans')
    expect(titles).not.toContain('Users')
    expect(titles).not.toContain('Locations')
    expect(titles).toContain('Clinical Data Review')
    expect(groups.some((g) => g.label === 'Operational')).toBe(false)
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
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides PHI clinical nav in the portfolio shell when decisions are phi-restricted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 1,
        homeOrgType: 1,
        isPracticeGroup: true,
        canAccessPhi: false,
      }),
      features: access(['financial.dashboard.portfolio'], {
        'cdr.clinical-review.read': { visible: false, reason: 'phi-restricted' },
        'bullseye.viewer': { visible: false, reason: 'phi-restricted' },
        'guest-workflow-access': { visible: false, reason: 'phi-restricted' },
      }),
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Clinical Data Review')
    expect(titles).not.toContain('Bullseye Viewer')
    expect(titles).not.toContain('Guest workflows')
    expect(groups.some((g) => g.label === 'Financial')).toBe(true)
  })

  it('shows clinical nav in the portfolio shell for a regular Network when granted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, canAccessPhi: true }),
      features: {
        features: ['cdr.clinical-review.read', 'bullseye.viewer', 'financial.dashboard.portfolio'],
      },
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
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
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides PHI clinical nav in the portfolio shell for a Support Service org when decisions are phi-restricted', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({
        orgType: 5,
        homeOrgType: 5,
        canAccessPhi: false,
      }),
      features: access(['financial.dashboard.portfolio'], {
        'cdr.clinical-review.read': { visible: false, reason: 'phi-restricted' },
        'bullseye.viewer': { visible: false, reason: 'phi-restricted' },
      }),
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
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).toContain('Clinical Data Review')
    expect(titles).toContain('Bullseye Viewer')
  })

  it('hides facilities/equipment nav when decisions mark no-operational-scope', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({
        orgType: 2,
        homeOrgType: 2,
      }),
      features: access(['operational.facilities.manage', 'operational.equipment.manage'], {
        'operational.facilities.manage': { visible: false, reason: 'no-operational-scope' },
        'operational.equipment.manage': { visible: false, reason: 'no-operational-scope' },
      }),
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

  it('shows Triage worklists for a practice provider with dashboard + PHI and no facilities', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme', canAccessPhi: true }),
      features: { features: ['financial.dashboard.practice'] },
    })
    expect(groups.map((g) => g.label)).toEqual(['Operational', 'Financial'])
    const operational = groups.find((g) => g.label === 'Operational')
    expect(operational?.items.map((i) => i.title)).toEqual(['Triage worklists'])
    expect(operational?.items[0]?.url).toBe('/operational/triage-worklists')
  })

  it('hides Triage worklists when canAccessPhi is false', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme', canAccessPhi: false }),
      features: { features: ['financial.dashboard.practice'] },
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Triage worklists')
    expect(groups.some((g) => g.label === 'Operational')).toBe(false)
  })

  it('hides Triage worklists when the shell-matching dashboard feature is not visible', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2, orgSlug: 'acme', canAccessPhi: true }),
      features: { features: ['financial.dashboard.portfolio'] },
    })
    const titles = groups.flatMap((g) => g.items.map((i) => i.title))
    expect(titles).not.toContain('Triage worklists')
    expect(groups.some((g) => g.label === 'Operational')).toBe(false)
  })

  it('appends Triage worklists after IWMS items when facilities and dashboard are visible', () => {
    const groups = buildFeatureNavGroups({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1, canAccessPhi: true }),
      features: {
        features: ['operational.facilities.manage', 'financial.dashboard.portfolio'],
      },
    })
    const operational = groups.find((g) => g.label === 'Operational')
    expect(operational?.items.map((i) => i.title)).toEqual([
      'Practices',
      'Locations',
      'Operating units',
      'Location tags',
      'Triage worklists',
    ])
  })
})
