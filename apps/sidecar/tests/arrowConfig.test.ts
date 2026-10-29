import { describe, expect, it } from 'vitest'
import { parseArrowMatches, parseArrowViewer } from '../src/arrowConfig.js'
import { applyArrowView, mountSpikePanel } from '../src/panel.js'

describe('Arrow session parsing', () => {
  it('keeps the display name and slug and drops the rest of the session', () => {
    expect(
      parseArrowViewer({
        principal: {
          slug: 'userone',
          firstName: 'Ada',
          lastName: 'Staff',
          email: 'ada@example.com',
        },
      }),
    ).toEqual({ slug: 'userone', displayName: 'Ada Staff' })
  })

  it('reads a linked clinic as slug handles', () => {
    expect(
      parseArrowMatches({
        kind: 'linked',
        matches: [
          {
            orgSlug: 'orgslug1',
            orgName: 'North Clinic Group',
            locationSlug: 'locslug1',
            locationName: 'North Office',
          },
        ],
      }),
    ).toEqual([
      {
        orgSlug: 'orgslug1',
        orgName: 'North Clinic Group',
        locationSlug: 'locslug1',
        locationName: 'North Office',
      },
    ])
  })

  it('shows sign-in when Arrow is signed out', () => {
    const host = mountSpikePanel(document, { kind: 'loading' })
    applyArrowView(document, { kind: 'signed_out' })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain('Sign in to Arrow')
    expect(host.shadowRoot?.querySelectorAll('input, textarea, select').length).toBe(0)
  })
})
