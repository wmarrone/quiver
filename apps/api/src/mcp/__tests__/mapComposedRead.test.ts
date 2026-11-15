import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import { mapComposedRead } from '../mapComposedRead'

const principal = { effectiveOrgId: 4, effectiveOrgSlug: 'home' } as Principal

describe('mapComposedRead', () => {
  it('maps the KPI read statuses', () => {
    expect(mapComposedRead({ status: 401, body: {}, principal })).toEqual({ kind: 'unauthorized' })
    expect(
      mapComposedRead({
        status: 403,
        body: { type: '/problems/cross-org-denied' },
        principal,
      }),
    ).toEqual({ kind: 'denied', principal })
    expect(
      mapComposedRead({
        status: 403,
        body: { type: ACTIVE_ORG_UNAVAILABLE },
        principal,
      }),
    ).toEqual({ kind: 'denied', principal, unavailable: true })
    expect(mapComposedRead({ status: 200, body: { nodes: [] }, principal: null })).toEqual({
      kind: 'internal',
    })
    expect(
      mapComposedRead({
        status: 200,
        body: { nodes: [] },
        principal: { effectiveOrgId: 4, effectiveOrgSlug: '' } as Principal,
      }),
    ).toEqual({ kind: 'internal' })
    const failed = mapComposedRead({
      status: 404,
      body: { type: '/problems/not-found', title: 'Not found', status: 404 },
      principal,
    })
    expect(failed.kind).toBe('failed')
    if (failed.kind !== 'failed') return
    expect(failed.body).toEqual({
      status: 404,
      problem: { type: '/problems/not-found', title: 'Not found', status: 404 },
    })
    expect(mapComposedRead({ status: 200, body: { nodes: [] }, principal })).toEqual({
      kind: 'body',
      principal,
      body: { nodes: [] },
    })
  })
})
