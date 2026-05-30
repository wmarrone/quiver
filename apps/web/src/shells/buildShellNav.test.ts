import { ORG_TYPES } from '@quiver/types'
import type { SessionPrincipal } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildShellNav, isPlatformPathAllowed, platformDefaultPath } from './buildShellNav'

const PLATFORM = ORG_TYPES.find((t) => t.key === 'platform')!.code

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

function titles(
  shell: 'operator' | 'practice' | 'portfolio',
  p: SessionPrincipal,
  features: string[],
) {
  return buildShellNav({ shell, principal: p, features }).flatMap((g) =>
    g.items.map((i) => i.title),
  )
}

describe('buildShellNav', () => {
  it('includes all platform admin links for home admin regardless of pathname', () => {
    const t = titles('operator', principal({ homeIsAdmin: true }), ['bullseye.simulator'])
    expect(t).toContain('Organizations')
    expect(t).toContain('Org network')
    expect(t).toContain('Auth Domains')
    expect(t).toContain('Feature access')
    expect(t).toContain('Bullseye Simulator')
  })

  it('omits admin links for platform non-admin but keeps simulator when feature is on', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: false }),
      features: ['bullseye.simulator'],
    })
    expect(groups.map((g) => g.label)).toEqual(['Tools'])
    const t = titles('operator', principal({ homeIsAdmin: false }), ['bullseye.simulator'])
    expect(t).not.toContain('Organizations')
    expect(t).toEqual(['Bullseye Simulator'])
  })

  it('shows standalone acquisitions in Tools group for operator when features enabled', () => {
    const groups = buildShellNav({
      shell: 'operator',
      principal: principal({ homeIsAdmin: true }),
      features: ['acquisitions.summary', 'bullseye.simulator'],
    })
    expect(groups.map((g) => g.label)).toEqual(['Platform admin', 'Tools'])
    const toolTitles = groups.find((g) => g.label === 'Tools')?.items.map((i) => i.title) ?? []
    expect(toolTitles).toContain('Acquisition summary')
    expect(toolTitles).toContain('Bullseye Simulator')
    expect(toolTitles).not.toContain('Users')
  })

  it('uses Practice label and gates Locations to practice shell', () => {
    const features = ['org-admin.users.manage', 'org-admin.locations.manage']
    const practice = buildShellNav({
      shell: 'practice',
      principal: principal({ orgType: 2, homeOrgType: 2 }),
      features,
    })
    expect(practice[0]?.label).toBe('Practice')
    expect(practice[0]?.items.map((i) => i.title)).toContain('Locations')

    const portfolio = buildShellNav({
      shell: 'portfolio',
      principal: principal({ orgType: 1, homeOrgType: 1 }),
      features,
    })
    expect(portfolio[0]?.label).toBe('Organization')
    expect(portfolio[0]?.items.map((i) => i.title)).not.toContain('Locations')
  })
})

describe('platform routing helpers', () => {
  it('defaults admins to /admin/orgs and non-admins to first nav item', () => {
    expect(platformDefaultPath(principal({ homeIsAdmin: true }), { features: [] })).toBe(
      '/admin/orgs',
    )
    expect(
      platformDefaultPath(principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe('/bullseye/simulator')
  })

  it('allows /admin for admins and standalone tool paths from nav', () => {
    expect(
      isPlatformPathAllowed('/admin/orgs', principal({ homeIsAdmin: true }), { features: [] }),
    ).toBe(true)
    expect(
      isPlatformPathAllowed('/admin/orgs', principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe(false)
    expect(
      isPlatformPathAllowed('/bullseye/simulator', principal({ homeIsAdmin: false }), {
        features: ['bullseye.simulator'],
      }),
    ).toBe(true)
    expect(
      isPlatformPathAllowed('/valuation', principal({ homeIsAdmin: true }), {
        features: ['acquisitions.summary'],
      }),
    ).toBe(true)
  })
})
