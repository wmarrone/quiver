import { describe, expect, it } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { applySplConversion } from '../applySplConversion'
import { STUB_AUDG_REFERENCE_TABLE } from './fixtures/stubReferenceTable'

describe('applySplConversion', () => {
  it('QVR-75-AC15: a point with no levelUnit is untouched', () => {
    const legacyAudg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 55, levelUnit: 'hl', status: 'Normal', masked: false },
            {
              frequencyHz: 2000,
              levelDb: 60,
              levelUnit: 'unknown',
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    }

    const result = applySplConversion(legacyAudg, STUB_AUDG_REFERENCE_TABLE)
    expect(result).toEqual(legacyAudg)
    for (const pt of result.ears[0]!.tonePoints) {
      expect(pt.hearingLevelDbConverted).toBeUndefined()
      expect(pt.conversion).toBeUndefined()
      expect(pt.conversionWithheld).toBeUndefined()
    }
  })

  it('converts eligible SPL threshold points, marks withheld SPL points, and leaves non-thresholds and UCL untouched', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 4000, levelDb: 70, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 70, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 1000, levelUnit: 'spl', status: 'CouldNotTest', masked: false },
          ],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 100, levelUnit: 'spl', status: 'Normal', masked: false },
          ],
        },
      ],
    }

    const converted = applySplConversion(audg, STUB_AUDG_REFERENCE_TABLE)
    const [p4000, p2000, pCnt] = converted.ears[0]!.tonePoints
    expect(p4000).toEqual({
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
        tableVersion: '0.0.0-stub',
        lookup: { frequencyHz: 4000, transducer: 'insert' },
      },
    })
    expect(p2000).toEqual({
      frequencyHz: 2000,
      levelDb: 70,
      levelUnit: 'spl',
      status: 'Normal',
      masked: false,
      conversionWithheld: { reason: 'missing_frequency' },
    })
    expect(pCnt).toEqual({
      frequencyHz: 1000,
      levelUnit: 'spl',
      status: 'CouldNotTest',
      masked: false,
    })
    expect(
      converted.uncomfortableLevel?.[0]?.tonePoints[0]?.hearingLevelDbConverted,
    ).toBeUndefined()
  })
})
