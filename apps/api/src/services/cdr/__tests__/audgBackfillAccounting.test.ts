import { describe, expect, it } from 'vitest'
import {
  accountAudgPair,
  addAudgBackfillCounts,
  audgDataBytesEqual,
  emptyAudgBackfillCounts,
  stableJson,
} from '../audgBackfillAccounting'

describe('audg backfill accounting', () => {
  it('treats a blank, non-string, or missing live stimulus as undetermined', () => {
    const counts = accountAudgPair(
      {
        ears: [
          { earSide: 'left', stimulusOutput: '  ' },
          { earSide: 'binaural', stimulusOutput: null },
          { earSide: 'right', stimulusOutput: 1 },
        ],
      },
      { ears: [{ earSide: 'left', stimulusOutput: '' }] },
    )
    expect(counts.missingStimulusBefore).toBe(2)
    expect(counts.missingStimulusAfter).toBe(2)
    expect(counts.audg_stimulus_undetermined).toBe(1)
    expect(counts.audg_tone_status_unrecognized).toBe(0)
    expect(counts.projectionCount).toBe(1)
  })

  it('does not count a byte-identical projection as a change', () => {
    const stored = { ears: [{ earSide: 'left', stimulusOutput: 'AC', skipped: undefined }] }
    const projected = { skipped: undefined, ears: [{ stimulusOutput: 'AC', earSide: 'left' }] }
    expect(audgDataBytesEqual(stored, projected)).toBe(true)
    expect(stableJson(stored)).toBe(stableJson(projected))
    const counts = accountAudgPair(stored, projected)
    expect(counts.projectionCount).toBe(0)
    expect(counts.audg_stimulus_undetermined).toBe(0)
    expect(counts.audg_tone_status_unrecognized).toBe(0)
  })

  it('ignores a payload that is not an audiogram object', () => {
    expect(accountAudgPair(null, null).projectionCount).toBe(0)
    expect(accountAudgPair(['not-an-ear'], { ears: 'nope' }).missingStimulusBefore).toBe(0)
  })

  it('pairs a reordered ear by side instead of list position', () => {
    const counts = accountAudgPair(
      {
        ears: [
          { earSide: 'right', stimulusOutput: '  ' },
          { earSide: 'left', stimulusOutput: 'AC' },
        ],
      },
      {
        ears: [
          { earSide: 'left', stimulusOutput: '' },
          { earSide: 'right', stimulusOutput: 'AC' },
        ],
      },
    )
    expect(counts.missingStimulusBefore).toBe(1)
    expect(counts.missingStimulusAfter).toBe(0)
    expect(counts.audg_stimulus_undetermined).toBe(1)
  })

  it('pairs two traces on one side by stimulus when the list order flips', () => {
    const counts = accountAudgPair(
      {
        ears: [
          { earSide: 'left', stimulusOutput: 'AC' },
          { earSide: 'left', stimulusOutput: null },
        ],
      },
      {
        ears: [
          { earSide: 'left', stimulusOutput: '' },
          { earSide: 'left', stimulusOutput: 'AC' },
          { earSide: 'right', stimulusOutput: ' ' },
        ],
      },
    )
    expect(counts.missingStimulusBefore).toBe(1)
    expect(counts.missingStimulusAfter).toBe(1)
    expect(counts.audg_stimulus_undetermined).toBe(2)
  })

  it('counts absent, non-string, and unknown tone statuses and skips known words', () => {
    const counts = accountAudgPair(null, {
      ears: [
        'skip-ear',
        { tonePoints: 'skip-points' },
        {
          tonePoints: [
            'skip-point',
            { status: 'Normal' },
            { status: 'No Response' },
            { status: 'Could Not Test' },
            { status: 'Did Not Test' },
            { status: 'Not Measurable' },
            { frequencyHz: 500 },
            { status: 4 },
            { status: '' },
            { status: 'VendorFutureStatus' },
            { status: 'CNT' },
          ],
        },
      ],
      uncomfortableLevel: [{ tonePoints: [{ status: 'Unknown' }] }],
      speechDiscrimination: [{ points: [{ status: 'Unknown', stimulusLevelDb: 40 }] }],
    })
    expect(counts.audg_tone_status_unrecognized).toBe(6)
  })

  it('ignores tone sections that are not arrays', () => {
    const counts = accountAudgPair({ ears: 'stored' }, { ears: { tonePoints: [] } })
    expect(counts.audg_tone_status_unrecognized).toBe(0)
  })

  it('adds count rows', () => {
    const total = emptyAudgBackfillCounts()
    addAudgBackfillCounts(total, {
      missingStimulusBefore: 2,
      missingStimulusAfter: 1,
      audg_stimulus_undetermined: 1,
      audg_tone_status_unrecognized: 4,
      audg_level_unit_spl: 4,
      audg_level_unit_unknown: 5,
      projectionCount: 3,
    })
    expect(total).toEqual({
      missingStimulusBefore: 2,
      missingStimulusAfter: 1,
      audg_stimulus_undetermined: 1,
      audg_tone_status_unrecognized: 4,
      audg_level_unit_spl: 4,
      audg_level_unit_unknown: 5,
      projectionCount: 3,
    })
  })

  it('counts projected ear tone points that leave the maps', () => {
    const counts = accountAudgPair(
      { ears: [{ earSide: 'left', stimulusOutput: 'AC', tonePoints: [{ levelDb: 40 }] }] },
      {
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            tonePoints: [
              { levelDb: 40, levelUnit: 'spl' },
              { levelDb: 50, levelUnit: 'unknown' },
              { levelDb: 60, levelUnit: 'hl' },
              { levelDb: 70 },
              'not-a-point',
            ],
          },
          { earSide: 'right', stimulusOutput: 'AC' },
        ],
        uncomfortableLevel: [
          {
            earSide: 'left',
            tonePoints: [{ levelDb: 90, levelUnit: 'spl' }],
          },
        ],
      },
    )
    expect(counts.audg_level_unit_spl).toBe(1)
    expect(counts.audg_level_unit_unknown).toBe(1)
    expect(accountAudgPair(null, null).audg_level_unit_spl).toBe(0)
    expect(accountAudgPair(null, null).audg_level_unit_unknown).toBe(0)
  })
})
