import { describe, expect, it } from 'vitest'
import type { Dssi11PublishedReference, IntakeDssi11Mapping } from '@quiver/types'
import { evaluateDssi11Outcome } from '../dssi11'

const SYNTHETIC_REFERENCE: Dssi11PublishedReference = {
  edition: 'synthetic-test-only',
  moduleVersion: 'test-1.0',
  items: [
    { itemKey: 'item_a', prompt: 'Synthetic question A' },
    { itemKey: 'item_b', prompt: 'Synthetic question B' },
  ],
  optionBands: [
    { label: 'Never', points: 0 },
    { label: 'Sometimes', points: 2 },
    { label: 'Always', points: 4 },
  ],
  scoreBands: [
    { min: 0, max: 3, label: 'Low' },
    { min: 4, max: 8, label: 'Elevated' },
  ],
}

const MATCHING_MAPPING: IntakeDssi11Mapping = {
  items: [
    { itemKey: 'item_a', sourceQuestionId: 'q_dssi_1', observedPrompt: 'Synthetic question A' },
    { itemKey: 'item_b', sourceQuestionId: 'q_dssi_2', observedPrompt: 'Synthetic question B' },
  ],
  observedOptionBands: [
    { label: 'Never', points: 0 },
    { label: 'Sometimes', points: 2 },
    { label: 'Always', points: 4 },
  ],
}

describe('evaluateDssi11Outcome (MQ1 gate & FLO221P-5)', () => {
  it('returns unavailable by default while MQ1 published reference is null', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map([
        ['q_dssi_1', 'Always'],
        ['q_dssi_2', 'Always'],
      ]),
      mapping: MATCHING_MAPPING,
    })
    expect(result).toEqual({ status: 'unavailable', reason: 'unverified_mapping' })
  })

  it('scores when wording, option bands, and all items match the reference', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map([
        ['q_dssi_1', 'Sometimes'],
        ['q_dssi_2', 'Always'],
      ]),
      mapping: MATCHING_MAPPING,
      reference: SYNTHETIC_REFERENCE,
    })
    expect(result).toEqual({
      status: 'scored',
      score: 6,
      band: 'Elevated',
      provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: 'test-1.0' },
    })
  })

  it('withholds strictly on wording mismatch', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map([
        ['q_dssi_1', 'Never'],
        ['q_dssi_2', 'Never'],
      ]),
      mapping: {
        ...MATCHING_MAPPING,
        items: [
          { itemKey: 'item_a', sourceQuestionId: 'q_dssi_1', observedPrompt: 'Modified wording' },
          {
            itemKey: 'item_b',
            sourceQuestionId: 'q_dssi_2',
            observedPrompt: 'Synthetic question B',
          },
        ],
      },
      reference: SYNTHETIC_REFERENCE,
    })
    expect(result).toEqual({
      status: 'withheld',
      reason: 'wording_mismatch',
      mismatches: ['item_a'],
      flaggedForClinicalReview: true,
      provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: 'test-1.0' },
    })
  })

  it('withholds strictly on option-band mismatch', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map([
        ['q_dssi_1', 'Never'],
        ['q_dssi_2', 'Never'],
      ]),
      mapping: {
        ...MATCHING_MAPPING,
        observedOptionBands: [
          { label: 'Never', points: 0 },
          { label: 'Often', points: 2 },
          { label: 'Always', points: 4 },
        ],
      },
      reference: SYNTHETIC_REFERENCE,
    })
    expect(result).toMatchObject({
      status: 'withheld',
      reason: 'option_band_mismatch',
      flaggedForClinicalReview: true,
    })
  })

  it('returns not_present when DSSI-11 is absent from the form mapping', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map(),
      mapping: null,
      reference: SYNTHETIC_REFERENCE,
    })
    expect(result).toEqual({ status: 'unavailable', reason: 'not_present' })
  })

  it('never emits withheld for missing answers; provisionally emits unavailable missing_items (FLO221P-5, FLO221C-3)', () => {
    const result = evaluateDssi11Outcome({
      rawAnswersByQuestionId: new Map([['q_dssi_1', 'Always']]),
      mapping: MATCHING_MAPPING,
      reference: SYNTHETIC_REFERENCE,
    })
    expect(result).toEqual({ status: 'unavailable', reason: 'missing_items' })
  })
})
