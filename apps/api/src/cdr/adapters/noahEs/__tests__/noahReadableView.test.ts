import { NOAH_ES_DATA_TYPES } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { NOAH_DATA_TYPE_DECISIONS } from '../noahReadableRegistry'
import { noahDataTypeDecision, noahReadableRegistryOutcome } from '../noahReadableView'

describe('noahReadableRegistryOutcome', () => {
  it('points the audiogram and real-ear codes at their existing surfaces', () => {
    expect(noahReadableRegistryOutcome(1)).toEqual({
      kind: 'view',
      family: 'existing_surface',
      title: 'Audiogram',
      sections: [{ kind: 'pointer', surface: 'audiogram' }],
      notShown: { unregistered: 0, unparsed: 0 },
    })
    for (const code of [3, 4]) {
      const outcome = noahReadableRegistryOutcome(code)
      expect(outcome.kind === 'view' ? outcome.sections : null).toEqual([
        { kind: 'pointer', surface: 'real_ear' },
      ])
    }
  })

  it('does not display any code the registry has not given a view', () => {
    for (const code of NOAH_ES_DATA_TYPES) {
      if (NOAH_DATA_TYPE_DECISIONS[code].kind === 'existing_surface') continue
      expect(noahReadableRegistryOutcome(code)).toEqual({
        kind: 'not_displayed',
        reason: 'no_view_for_record',
      })
    }
  })

  it('fails closed for a missing or unrequested data type', () => {
    expect(noahDataTypeDecision(null)).toBeNull()
    expect(noahDataTypeDecision(2)).toBeNull()
    expect(noahDataTypeDecision(9999)).toBeNull()
    expect(noahReadableRegistryOutcome(null)).toEqual({
      kind: 'not_displayed',
      reason: 'no_view_for_record',
    })
    expect(noahReadableRegistryOutcome(2)).toEqual({
      kind: 'not_displayed',
      reason: 'no_view_for_record',
    })
  })
})
