import { ORG_TYPES } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildOrgDetailNav, orgDetailNavHasVcpPlans } from './buildOrgDetailNav'

const AUD_PRACTICE = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

describe('buildOrgDetailNav', () => {
  it('marks every org-detail group as org-context surface', () => {
    const practice = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['bullseye.viewer', 'vcp.planner'],
    })
    expect(practice.length).toBeGreaterThan(1)
    expect(practice.every((g) => g.surface === 'org-context')).toBe(true)

    const network = buildOrgDetailNav({
      orgSlug: 'net-1',
      orgName: 'Network',
      orgType: NETWORK,
      features: [],
    })
    expect(network.every((g) => g.surface === 'org-context')).toBe(true)
  })

  it('places Bullseye Viewer in Clinical data, not Analytics', () => {
    const groups = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['bullseye.viewer', 'vcp.planner'],
    })
    const clinical = groups.find((g) => g.label === 'Clinical data')
    const analytics = groups.find((g) => g.label === 'Analytics')
    expect(clinical?.items.map((i) => i.title)).toContain('Bullseye Viewer')
    expect(clinical?.items.map((i) => i.title)).not.toContain('Bullseye')
    expect(analytics?.items.map((i) => i.title)).toEqual(['VCP Plans'])
    expect(analytics?.items.map((i) => i.title)).not.toContain('Bullseye Viewer')
    expect(analytics?.items.find((i) => i.title === 'VCP Plans')?.url).toBe('/admin/orgs/acme/vcp/plans')
    expect(orgDetailNavHasVcpPlans(groups)).toBe(true)
  })

  it('does not emit VCP Plans on network org-detail', () => {
    const groups = buildOrgDetailNav({
      orgSlug: 'net-1',
      orgName: 'Network',
      orgType: NETWORK,
      features: ['vcp.calculator', 'vcp.planner'],
    })
    expect(groups.find((g) => g.label === 'Analytics')).toBeUndefined()
    expect(orgDetailNavHasVcpPlans(groups)).toBe(false)
  })
})
