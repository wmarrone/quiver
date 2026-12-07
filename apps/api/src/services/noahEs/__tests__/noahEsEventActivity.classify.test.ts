import { describe, expect, it } from 'vitest'
import {
  NOAH_ES_ACTIVITY_FAILURES,
  noahEsActivityEffectLabel,
  noahEsActivityFailureLabel,
} from '@quiver/types'
import { classifyNoahEsNotice } from '../noahEsEventActivity'
import {
  EXPECTED_QVR164_FAILURE_LABELS,
  QVR164_ADDED_FAILURE_CODES,
} from './noahEsFailureLabels.fixture'

const SAFE_LABEL_SHAPE = /^[A-Za-z ,]+$/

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

  it('includes all five QVR-164 codes in NOAH_ES_ACTIVITY_FAILURES and pins every known failure code', () => {
    for (const code of QVR164_ADDED_FAILURE_CODES) {
      expect(NOAH_ES_ACTIVITY_FAILURES).toContain(code)
    }

    const knownFailures = NOAH_ES_ACTIVITY_FAILURES.filter((code) => code !== 'other')
    for (const code of knownFailures) {
      const classified = classifyNoahEsNotice({
        eventType: 'ActionCreated',
        status: 'failed',
        outcome: code,
      })
      expect(classified).toMatchObject({ effect: 'failed', failure: code })

      const failureLabel = noahEsActivityFailureLabel(code)
      const effectLabel = noahEsActivityEffectLabel('failed', null, code)
      expect(failureLabel).not.toBe('Failed')
      expect(effectLabel).toBe(failureLabel)
      expect(failureLabel).toMatch(SAFE_LABEL_SHAPE)
    }

    for (const [code, expectedSentence] of Object.entries(EXPECTED_QVR164_FAILURE_LABELS)) {
      const classified = classifyNoahEsNotice({
        eventType: 'ActionCreated',
        status: 'failed',
        outcome: code,
      })
      expect(classified).toMatchObject({ effect: 'failed', failure: code })
      expect(noahEsActivityFailureLabel(classified.failure!)).toBe(expectedSentence)
      expect(noahEsActivityEffectLabel('failed', null, classified.failure)).toBe(expectedSentence)
    }

    expect(EXPECTED_QVR164_FAILURE_LABELS.patient_retired).not.toMatch(
      /deleted|merged|deactivated/i,
    )
  })

  it('falls back to other and Failed for an unknown failed outcome', () => {
    const classified = classifyNoahEsNotice({
      eventType: 'ActionCreated',
      status: 'failed',
      outcome: 'unlisted_future_code',
    })
    expect(classified).toMatchObject({ effect: 'failed', failure: 'other' })
    expect(noahEsActivityFailureLabel('other')).toBe('Failed')
    expect(noahEsActivityEffectLabel('failed', null, 'other')).toBe('Failed')
  })
})
