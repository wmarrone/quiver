import { describe, expect, it } from 'vitest'
import { classifyNoahEsNotice } from '../noahEsEventActivity'

describe('classifyNoahEsNotice', () => {
  it('treats a matched create notice as a chart refresh and an update that inserts as added', () => {
    expect(
      classifyNoahEsNotice({
        eventType: 'PatientCreated',
        status: 'succeeded',
        outcome: 'guid',
      }),
    ).toMatchObject({ effect: 'chart_refreshed', matchBy: 'guid' })
    expect(
      classifyNoahEsNotice({
        eventType: 'PatientUpdated',
        status: 'succeeded',
        outcome: 'created',
      }),
    ).toMatchObject({ effect: 'patient_added', matchBy: null })
    expect(
      classifyNoahEsNotice({
        eventType: 'PatientCreated',
        status: 'collapsed',
        outcome: 'collapsed',
      }).effect,
    ).toBe('collapsed')
    expect(
      classifyNoahEsNotice({
        eventType: 'ActionCreated',
        status: 'succeeded',
        outcome: 'measure',
      }).effect,
    ).toBe('measure')
    expect(
      classifyNoahEsNotice({
        eventType: 'ActionCreated',
        status: 'ignored',
        outcome: 'self_echo',
      }).effect,
    ).toBe('self_echo')
  })
})
