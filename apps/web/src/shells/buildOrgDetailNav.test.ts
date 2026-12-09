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

  it('places EHR lists in Clinical data for a practice and not for a network', () => {
    const practice = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: [],
    })
    const clinical = practice.find((g) => g.label === 'Clinical data')
    const titles = clinical?.items.map((i) => i.title) ?? []
    expect(titles).toContain('EHR lists')
    expect(titles).not.toContain('Deleted in Noah')
    expect(clinical?.items.find((i) => i.title === 'EHR lists')?.url).toBe(
      '/admin/orgs/acme/ehr-lists',
    )

    const network = buildOrgDetailNav({
      orgSlug: 'net-1',
      orgName: 'Network',
      orgType: NETWORK,
      features: [],
    })
    const networkClinical = network.find((g) => g.label === 'Clinical data')
    expect(networkClinical).toBeUndefined()
    expect(network.flatMap((g) => g.items.map((i) => i.title))).not.toContain('EHR lists')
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
    expect(analytics?.items.map((i) => i.title)).toEqual(['VCP Plans', 'KPI history'])
    expect(analytics?.items.map((i) => i.title)).not.toContain('Bullseye Viewer')
    expect(analytics?.items.find((i) => i.title === 'VCP Plans')?.url).toBe(
      '/admin/orgs/acme/vcp/plans',
    )
    expect(analytics?.items.find((i) => i.title === 'KPI history')?.url).toBe(
      '/admin/orgs/acme/kpi-history',
    )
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

  it('adds Operating units but not Location tags on a practice-group Network', () => {
    const groups = buildOrgDetailNav({
      orgSlug: 'arrow-group',
      orgName: 'Arrow Group',
      orgType: NETWORK,
      isPracticeGroup: true,
      features: [],
    })
    const admin = groups.find((g) => g.label === 'Administration')
    const titles = admin?.items.map((i) => i.title) ?? []
    expect(titles).toContain('Operating units')
    expect(titles).not.toContain('Location tags')
    expect(admin?.items.find((i) => i.title === 'Operating units')?.url).toBe(
      '/admin/orgs/arrow-group/operating-units',
    )
  })

  it('does not add Operating units on a regular Network', () => {
    const groups = buildOrgDetailNav({
      orgSlug: 'net-1',
      orgName: 'Network',
      orgType: NETWORK,
      isPracticeGroup: false,
      features: [],
    })
    const admin = groups.find((g) => g.label === 'Administration')
    expect(admin?.items.map((i) => i.title)).not.toContain('Operating units')
  })

  it('truncates a long org name but keeps the EHR practice id', () => {
    const groups = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Hearing Center of the Midwest',
      orgType: AUD_PRACTICE,
      ehrSystem: 1,
      ehrPracticeId: '1333',
      features: [],
    })
    const label = groups[0]?.label ?? ''
    expect(label.endsWith('(Suno 1333)')).toBe(true)
    expect(label).toContain('…')
  })

  it('shows Deleted in Noah only when that feature is granted', () => {
    const hidden = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['cdr.clinical-review.read'],
    })
    const shown = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['cdr.clinical-review.read', 'cdr.noah-deleted.read'],
    })
    const titles = (groups: ReturnType<typeof buildOrgDetailNav>) =>
      groups.flatMap((group) => group.items.map((item) => item.title))
    expect(titles(hidden)).not.toContain('Deleted in Noah')
    expect(titles(shown)).toContain('Deleted in Noah')
  })

  it('shows Intake assignment on practice orgs and gates Unmatched intake on patientIntakeViewEnabled', () => {
    const off = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['cdr.clinical-review.read'],
      patientIntakeViewEnabled: false,
    })
    const on = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme Audiology',
      orgType: AUD_PRACTICE,
      features: ['cdr.clinical-review.read'],
      patientIntakeViewEnabled: true,
    })
    const titles = (groups: ReturnType<typeof buildOrgDetailNav>) =>
      groups.flatMap((group) => group.items.map((item) => item.title))
    expect(titles(off)).toContain('Intake assignment')
    expect(titles(off)).not.toContain('Unmatched intake')
    expect(titles(on)).toContain('Unmatched intake')
  })
})
