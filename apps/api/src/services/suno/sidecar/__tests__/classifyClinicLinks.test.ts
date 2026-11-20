import { describe, expect, it } from 'vitest'
import { classifySunoSidecarClinicLinks, type SunoSidecarClinicLink } from '../classifyClinicLinks'

function link(overrides: Partial<SunoSidecarClinicLink> = {}): SunoSidecarClinicLink {
  return {
    orgId: 42,
    orgSlug: 'orgslug1',
    orgName: 'North Clinic Group',
    locationSlug: 'locslug1',
    locationName: 'North Office',
    accessible: true,
    ...overrides,
  }
}

describe('classifySunoSidecarClinicLinks', () => {
  it('is not linked when nothing matches the clinic id', () => {
    expect(classifySunoSidecarClinicLinks([])).toEqual({ kind: 'not_linked' })
  })

  it('denies when every match is an org the caller cannot open', () => {
    expect(classifySunoSidecarClinicLinks([link({ accessible: false })])).toEqual({
      kind: 'no_access',
    })
  })

  it('returns slug handles for orgs the caller can open', () => {
    const decision = classifySunoSidecarClinicLinks([
      link({ accessible: false, orgSlug: 'hiddenorg', orgName: 'Hidden' }),
      link(),
    ])
    expect(decision).toEqual({
      kind: 'linked',
      matches: [
        {
          orgSlug: 'orgslug1',
          orgName: 'North Clinic Group',
          locationSlug: 'locslug1',
          locationName: 'North Office',
        },
      ],
    })
    expect(JSON.stringify(decision)).not.toContain('"orgId"')
  })
})
