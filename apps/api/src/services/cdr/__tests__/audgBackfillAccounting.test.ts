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
      audg_spl_converted: 2,
      audg_spl_left_as_spl: 2,
      audg_table_version_changed: 1,
      audg_conversion_held: 3,
      audg_conversion_downgraded: 1,
      projectionCount: 3,
      audg_weber_only_created: 1,
      audg_masking_only_created: 1,
      audg_weber_and_masking_only_created: 1,
    })
    expect(total).toEqual({
      missingStimulusBefore: 2,
      missingStimulusAfter: 1,
      audg_stimulus_undetermined: 1,
      audg_tone_status_unrecognized: 4,
      audg_level_unit_spl: 4,
      audg_level_unit_unknown: 5,
      audg_spl_converted: 2,
      audg_spl_left_as_spl: 2,
      audg_table_version_changed: 1,
      audg_conversion_held: 3,
      audg_conversion_downgraded: 1,
      projectionCount: 3,
      audg_weber_only_created: 1,
      audg_masking_only_created: 1,
      audg_weber_and_masking_only_created: 1,
    })
  })

  it('QVR-75-AC12: converted, left-as-spl, and changed-version counts match the rows', () => {
    const stored = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 37,
              conversion: {
                source: 'ansi_s3_6',
                edition: 'ansi_s3_6_2025',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.1-old',
                lookup: { frequencyHz: 1000, transducer: 'insert' },
              },
            },
            {
              frequencyHz: 4000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 26,
              conversion: {
                source: 'ansi_s3_6',
                edition: 'ansi_s3_6_2025',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.2-new',
                lookup: { frequencyHz: 4000, transducer: 'insert' },
              },
            },
          ],
        },
      ],
    }

    const projected = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 37,
              conversion: {
                source: 'ansi_s3_6',
                edition: 'ansi_s3_6_2025',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.2-new',
                lookup: { frequencyHz: 1000, transducer: 'insert' },
              },
            },
            {
              frequencyHz: 4000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 26,
              conversion: {
                source: 'ansi_s3_6',
                edition: 'ansi_s3_6_2025',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.2-new',
                lookup: { frequencyHz: 4000, transducer: 'insert' },
              },
            },
            {
              frequencyHz: 2000,
              levelDb: 65,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              conversionWithheld: { reason: 'missing_frequency' },
            },
          ],
        },
      ],
    }

    const counts = accountAudgPair(stored, projected, { held: 0, downgraded: 0 })
    expect(counts.audg_level_unit_spl).toBe(3)
    expect(counts.audg_spl_converted).toBe(2)
    expect(counts.audg_spl_left_as_spl).toBe(1)
    expect(counts.audg_table_version_changed).toBe(1)
    for (const value of Object.values(counts)) {
      expect(Number.isInteger(value)).toBe(true)
    }
    expect(JSON.stringify(counts)).not.toContain('37')
    expect(JSON.stringify(counts)).not.toContain('70')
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

  it('counts a new Weber-only, masking-only, or both-only row separately', () => {
    const weber = {
      ears: [],
      weber: { earSide: 'binaural', points: [{ frequencyHz: 500, lateralization: 'left' }] },
    }
    const masking = {
      ears: [],
      additionalMasking: [{ frequencyHz: 2000, maskingLevelDb: 55 }],
    }
    const both = { ears: [], weber: weber.weber, additionalMasking: masking.additionalMasking }

    const weberCounts = accountAudgPair(undefined, weber)
    expect(weberCounts.projectionCount).toBe(1)
    expect(weberCounts.audg_weber_only_created).toBe(1)
    expect(weberCounts.audg_masking_only_created).toBe(0)
    expect(weberCounts.audg_weber_and_masking_only_created).toBe(0)

    const maskingCounts = accountAudgPair(null, masking)
    expect(maskingCounts.projectionCount).toBe(1)
    expect(maskingCounts.audg_weber_only_created).toBe(0)
    expect(maskingCounts.audg_masking_only_created).toBe(1)

    const bothCounts = accountAudgPair(undefined, both)
    expect(bothCounts.audg_weber_and_masking_only_created).toBe(1)
    expect(bothCounts.audg_weber_only_created).toBe(0)
    expect(bothCounts.audg_masking_only_created).toBe(0)
    expect(bothCounts.projectionCount).toBe(1)
  })

  it('does not count an existing row or a tone audiogram as a collection-only create', () => {
    const weberOnly = {
      ears: [],
      weber: { earSide: 'binaural', points: [{ frequencyHz: 500, lateralization: 'midline' }] },
      additionalMasking: [],
    }
    const stored = { ears: [{ earSide: 'left', stimulusOutput: 'AC' }] }
    const existing = accountAudgPair(stored, weberOnly)
    expect(existing.projectionCount).toBe(1)
    expect(existing.audg_weber_only_created).toBe(0)

    const withTone = accountAudgPair(undefined, {
      ears: [{ earSide: 'left', stimulusOutput: 'AC' }],
      weber: weberOnly.weber,
    })
    expect(withTone.audg_weber_only_created).toBe(0)
    expect(withTone.projectionCount).toBe(1)

    const withSpeech = accountAudgPair(undefined, {
      ears: [],
      speechDiscrimination: [{ earSide: 'left', points: [] }],
      weber: weberOnly.weber,
    })
    expect(withSpeech.audg_weber_only_created).toBe(0)

    expect(accountAudgPair(undefined, weberOnly).audg_weber_only_created).toBe(1)
    const emptyEars = accountAudgPair(undefined, { ears: [] })
    expect(emptyEars.projectionCount).toBe(1)
    expect(emptyEars.audg_weber_only_created).toBe(0)
    expect(emptyEars.audg_masking_only_created).toBe(0)
    expect(emptyEars.audg_weber_and_masking_only_created).toBe(0)
    expect(
      accountAudgPair(undefined, {
        ears: [],
        ptaAverages: { left: [10] },
        weber: weberOnly.weber,
      }).audg_weber_only_created,
    ).toBe(0)

    const again = accountAudgPair(weberOnly, weberOnly)
    expect(again.projectionCount).toBe(0)
    expect(again.audg_weber_only_created).toBe(0)
    expect(again.audg_masking_only_created).toBe(0)
    expect(again.audg_weber_and_masking_only_created).toBe(0)
  })
})
