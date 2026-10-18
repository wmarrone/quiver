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

  it('adds count rows', () => {
    const total = emptyAudgBackfillCounts()
    addAudgBackfillCounts(total, {
      missingStimulusBefore: 2,
      missingStimulusAfter: 1,
      audg_stimulus_undetermined: 1,
      projectionCount: 3,
    })
    expect(total).toEqual({
      missingStimulusBefore: 2,
      missingStimulusAfter: 1,
      audg_stimulus_undetermined: 1,
      projectionCount: 3,
    })
  })
})
