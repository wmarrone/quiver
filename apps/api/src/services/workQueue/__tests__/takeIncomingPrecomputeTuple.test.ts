import { describe, expect, it } from 'vitest'
import {
  VCP_PRECOMPUTE_ORIGINS,
  takeIncomingPrecomputeTuple,
  type PrecomputeTuple,
} from '../scheduledWorkQueue'

function tuple(
  origin: PrecomputeTuple['origin'],
  requestedByUserId: number | null,
): PrecomputeTuple {
  return { origin, requestedByUserId, actingAsUserId: origin === 'operator' ? null : 7 }
}

describe('takeIncomingPrecomputeTuple', () => {
  it('takes a tuple only when the pending row has no requester or a mapping row yields to a precompute', () => {
    for (const pendingOrigin of VCP_PRECOMPUTE_ORIGINS) {
      for (const incomingOrigin of VCP_PRECOMPUTE_ORIGINS) {
        const pending = tuple(
          pendingOrigin,
          pendingOrigin === 'concession-mapping-reconcile' ? null : 4,
        )
        const incoming = tuple(
          incomingOrigin,
          incomingOrigin === 'concession-mapping-reconcile' ? null : 9,
        )
        const take = takeIncomingPrecomputeTuple(pending, incoming)
        const mapping =
          pendingOrigin === 'concession-mapping' || pendingOrigin === 'concession-mapping-reconcile'
        const displacing =
          incomingOrigin === 'operator' ||
          incomingOrigin === 'timezone-save' ||
          incomingOrigin === 'operator-follow-on' ||
          incomingOrigin === 'mapping-change'
        const expected = pending.requestedByUserId == null || (mapping && displacing)
        expect(take, `${pendingOrigin} -> ${incomingOrigin}`).toBe(expected)
      }
    }
  })

  it('replaces a mapping acting-as with the operator tuple, including a null acting-as', () => {
    const pending: PrecomputeTuple = {
      origin: 'concession-mapping',
      requestedByUserId: 4,
      actingAsUserId: 8,
    }
    const incoming: PrecomputeTuple = {
      origin: 'operator',
      requestedByUserId: 2,
      actingAsUserId: null,
    }
    expect(takeIncomingPrecomputeTuple(pending, incoming)).toBe(true)
  })

  it('does not let a system reconcile displace a user', () => {
    expect(
      takeIncomingPrecomputeTuple(
        { origin: 'concession-mapping', requestedByUserId: 4, actingAsUserId: 8 },
        { origin: 'concession-mapping-reconcile', requestedByUserId: null, actingAsUserId: null },
      ),
    ).toBe(false)
  })
})
