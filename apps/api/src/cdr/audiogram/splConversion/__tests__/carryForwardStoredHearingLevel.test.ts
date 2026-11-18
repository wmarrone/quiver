import { describe, expect, it } from 'vitest'
import { carryForwardStoredHearingLevel } from '../carryForwardStoredHearingLevel'

const VALID_CONVERSION = {
  source: 'ansi_s3_6' as const,
  edition: 'ansi_s3_6_2025' as const,
  tableId: 'stub_not_a_standard',
  tableVersion: '0.0.0-stub',
  lookup: {
    frequencyHz: 1000,
    transducer: 'headphone' as const,
    earphoneModel: 'stub-earphone-a',
  },
}

describe('carryForwardStoredHearingLevel', () => {
  it('is a no-op when the table is available or inputs are not audiogram objects', () => {
    const projected = { ears: [] }
    expect(carryForwardStoredHearingLevel({ ears: [] }, projected, true)).toEqual({
      projected,
      held: 0,
      downgraded: 0,
    })
    expect(carryForwardStoredHearingLevel(null, projected, false)).toEqual({
      projected,
      held: 0,
      downgraded: 0,
    })
    expect(carryForwardStoredHearingLevel({ ears: 'bad' }, projected, false)).toEqual({
      projected,
      held: 0,
      downgraded: 0,
    })
  })

  it('carries forward only when ear, frequency, raw level, unit, and full lookup key match', () => {
    const stored = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          earphoneModel: 'stub-earphone-a',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 59,
              conversion: VALID_CONVERSION,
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

    const matchingProjected = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          earphoneModel: 'stub-earphone-a',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              conversionWithheld: { reason: 'table_unavailable' },
            },
            {
              frequencyHz: 2000,
              levelDb: 65,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              conversionWithheld: { reason: 'table_unavailable' },
            },
          ],
        },
      ],
    }

    const heldResult = carryForwardStoredHearingLevel(stored, matchingProjected, false)
    expect(heldResult.held).toBe(1)
    expect(heldResult.downgraded).toBe(0)
    expect(heldResult.projected.ears[0]?.tonePoints[0]).toMatchObject({
      hearingLevelDbConverted: 59,
      conversion: VALID_CONVERSION,
    })
    expect(heldResult.projected.ears[0]?.tonePoints[0]).not.toHaveProperty('conversionWithheld')

    // Different earphone model downgrades instead of copying
    const differentModel = structuredClone(matchingProjected)
    differentModel.ears[0]!.earphoneModel = 'other-model'
    const modelMismatch = carryForwardStoredHearingLevel(stored, differentModel, false)
    expect(modelMismatch.held).toBe(0)
    expect(modelMismatch.downgraded).toBe(1)
    expect(modelMismatch.projected.ears[0]?.tonePoints[0]).toEqual({
      frequencyHz: 1000,
      levelDb: 70,
      levelUnit: 'spl',
      status: 'Normal',
      masked: false,
      conversionWithheld: { reason: 'table_unavailable' },
    })

    // Changed raw levelDb downgrades instead of copying
    const changedLevel = structuredClone(matchingProjected)
    changedLevel.ears[0]!.tonePoints[0]!.levelDb = 75
    const levelMismatch = carryForwardStoredHearingLevel(stored, changedLevel, false)
    expect(levelMismatch.held).toBe(0)
    expect(levelMismatch.downgraded).toBe(1)

    // Changed transducer breaks ear pairing and counts downgraded
    const changedTransducer = structuredClone(matchingProjected)
    ;(changedTransducer.ears[0] as { transducer: string }).transducer = 'insert'
    const transducerMismatch = carryForwardStoredHearingLevel(stored, changedTransducer, false)
    expect(transducerMismatch.held).toBe(0)
    expect(transducerMismatch.downgraded).toBe(1)
  })

  it('stores two points at one frequency unconverted and counts each in downgraded', () => {
    const stored = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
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
                tableVersion: '0.0.0-stub',
                lookup: { frequencyHz: 4000, transducer: 'insert' },
              },
            },
          ],
        },
      ],
    }

    const projectedDuplicate = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 4000, levelDb: 70, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 75, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 500, levelDb: 40, levelUnit: 'hl', status: 'Normal', masked: false },
          ],
        },
      ],
    }

    const out = carryForwardStoredHearingLevel(stored, projectedDuplicate, false)
    expect(out.held).toBe(0)
    expect(out.downgraded).toBe(2)
    expect(out.projected.ears[0]?.tonePoints[0]).toMatchObject({
      conversionWithheld: { reason: 'table_unavailable' },
    })
    expect(out.projected.ears[0]?.tonePoints[1]).toMatchObject({
      conversionWithheld: { reason: 'table_unavailable' },
    })

    // Frequency dropped from projected ear also counts downgraded
    const droppedFreq = carryForwardStoredHearingLevel(
      stored,
      {
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              { frequencyHz: 1000, levelDb: 70, levelUnit: 'spl', status: 'Normal', masked: false },
            ],
          },
        ],
      },
      false,
    )
    expect(droppedFreq.downgraded).toBe(1)
  })

  it('handles device conversions, unit changes to hl, point-level earphone models, and malformed entries', () => {
    const stored = {
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'Unaided',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 60,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 42,
              conversion: {
                source: 'device',
                lookup: { frequencyHz: 1000, transducer: 'headphone' },
              },
            },
            {
              frequencyHz: 2000,
              levelDb: 50,
              levelUnit: 'hl',
              status: 'Normal',
              masked: false,
            },
            { frequencyHz: 'bad' },
          ],
        },
        { earSide: 'binaural', tonePoints: 'not-an-array' },
      ],
    }

    // Matching device conversion holds; unit changed to hl on a converted point downgrades cleanly without conversionWithheld
    const unitChanged = carryForwardStoredHearingLevel(
      stored,
      {
        ears: [
          'skip-ear',
          { earSide: 'unknown', tonePoints: 'not-an-array' },
          {
            earSide: 'right',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            hearingInstrumentCondition: 'Unaided',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 60,
                levelUnit: 'hl',
                status: 'Normal',
                masked: false,
              },
              {
                frequencyHz: 2000,
                levelDb: 50,
                levelUnit: 'hl',
                status: 'Normal',
                masked: false,
              },
              'skip-point',
              { frequencyHz: Number.NaN },
            ],
          },
        ],
      },
      false,
    )
    expect(unitChanged.held).toBe(0)
    expect(unitChanged.downgraded).toBe(1)
    const rightEar = unitChanged.projected.ears[2] as {
      tonePoints: Array<Record<string, unknown>>
    }
    expect(rightEar.tonePoints[0]).not.toHaveProperty('conversionWithheld')

    // Point-level earphoneModel matches stored lookup
    const pointModelStored = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              earphoneModel: 'stub-earphone-a',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 59,
              conversion: VALID_CONVERSION,
            },
          ],
        },
      ],
    }
    const pointModelProjected = {
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              earphoneModel: 'stub-earphone-a',
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    }
    expect(carryForwardStoredHearingLevel(pointModelStored, pointModelProjected, false).held).toBe(
      1,
    )

    // Stored lookup transducer mismatch inside paired ear fails closed
    const badStoredTransducer = structuredClone(pointModelStored)
    ;(
      badStoredTransducer.ears[0]!.tonePoints[0]!.conversion.lookup as { transducer: string }
    ).transducer = 'insert'
    expect(
      carryForwardStoredHearingLevel(badStoredTransducer, pointModelProjected, false).downgraded,
    ).toBe(1)
  })
})
