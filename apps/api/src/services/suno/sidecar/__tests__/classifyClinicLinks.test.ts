import { describe, expect, it } from 'vitest'
import {
  classifySunoSidecarClinicLinks,
  normalizeClinicLastSync,
  type SunoSidecarClinicLink,
} from '../classifyClinicLinks'

function link(overrides: Partial<SunoSidecarClinicLink> = {}): SunoSidecarClinicLink {
  return {
    orgId: 42,
    orgSlug: 'orgslug1',
    orgName: 'North Clinic Group',
    locationSlug: 'locslug1',
    locationName: 'North Office',
    lastSyncAt: '2026-12-09T17:45:00.000Z',
    lastSyncStatus: 'succeeded',
    accessible: true,
    ...overrides,
  }
}

describe('normalizeClinicLastSync (QVR-245 AC 7)', () => {
  const ts = new Date('2026-12-09T17:45:00.000Z')

  it('returns ISO timestamp only for a clean succeeded run with a valid date', () => {
    expect(normalizeClinicLastSync({ lastSyncAt: ts, lastSyncStatus: 'succeeded' })).toEqual({
      lastSyncAt: '2026-12-09T17:45:00.000Z',
      lastSyncStatus: 'succeeded',
    })
    expect(normalizeClinicLastSync({ lastSyncAt: null, lastSyncStatus: 'succeeded' })).toEqual({
      lastSyncAt: null,
      lastSyncStatus: null,
    })
  })

  it('suppresses lastSyncAt for failed, partial, and unexpected statuses', () => {
    expect(normalizeClinicLastSync({ lastSyncAt: ts, lastSyncStatus: 'failed' })).toEqual({
      lastSyncAt: null,
      lastSyncStatus: 'failed',
    })
    expect(normalizeClinicLastSync({ lastSyncAt: ts, lastSyncStatus: 'partial' })).toEqual({
      lastSyncAt: null,
      lastSyncStatus: 'partial',
    })
    expect(normalizeClinicLastSync({ lastSyncAt: ts, lastSyncStatus: 'crashed' })).toEqual({
      lastSyncAt: null,
      lastSyncStatus: 'failed',
    })
  })

  it('returns null/null when never synced or no connection exists', () => {
    expect(normalizeClinicLastSync(undefined)).toEqual({
      lastSyncAt: null,
      lastSyncStatus: null,
    })
    expect(normalizeClinicLastSync({ lastSyncAt: null, lastSyncStatus: null })).toEqual({
      lastSyncAt: null,
      lastSyncStatus: null,
    })
  })
})

describe('classifySunoSidecarClinicLinks', () => {
  it('is not linked when nothing matches the clinic id', () => {
    expect(classifySunoSidecarClinicLinks([])).toEqual({ kind: 'not_linked' })
  })

  it('denies when every match is an org the caller cannot open', () => {
    expect(classifySunoSidecarClinicLinks([link({ accessible: false })])).toEqual({
      kind: 'no_access',
    })
  })

  it('returns slug handles and last-sync metadata for orgs the caller can open', () => {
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
          lastSyncAt: '2026-12-09T17:45:00.000Z',
          lastSyncStatus: 'succeeded',
        },
      ],
    })
    expect(JSON.stringify(decision)).not.toContain('"orgId"')
  })
})
