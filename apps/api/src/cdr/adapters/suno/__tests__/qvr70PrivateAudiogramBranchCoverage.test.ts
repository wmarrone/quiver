import { describe, expect, it } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import {
  actionHasPrivateBlob,
  deriveMeasureEarSideFromAudg,
  enrichAudgFromPrivateBlob,
  pickBetterAudg,
  projectAudgFromPrivateData,
  scoreAudgProjection,
  shouldEnrichFromPrivateBlob,
} from '../sunoNoahPrivateAudiogramProjections'

function ear(
  partial: Partial<AudgDataV1['ears'][number]> & Pick<AudgDataV1['ears'][number], 'earSide'>,
): AudgDataV1['ears'][number] {
  return {
    stimulusOutput: 'AC',
    tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
    ...partial,
  }
}

function audg(partial: Partial<AudgDataV1> = {}): AudgDataV1 {
  return {
    noahStandardVersion: '500',
    ears: [ear({ earSide: 'left' })],
    ...partial,
  }
}

describe('private audiogram projection branches', () => {
  it('finds the exam under each wrapper and skips empty traces', () => {
    expect(projectAudgFromPrivateData({})).toBeNull()
    expect(
      projectAudgFromPrivateData({
        PuretoneAudiometryExam: { Traces: { PuretoneAudiometry_Trace: 'nope' } },
      }),
    ).toBeNull()
    expect(
      projectAudgFromPrivateData({
        PrivateDataAudiogram: {
          PuretoneAudiometryExam: {
            Traces: {
              PuretoneAudiometry_Trace: {
                Parameters: { StimulusSide: 'Left', StimulusOutput: 'AC' },
                Points: { Point: { Frequency: 'abc', Level: '' } },
              },
            },
          },
        },
      }),
    ).toBeNull()

    const nested = projectAudgFromPrivateData({
      VendorWrapper: {
        PuretoneAudiometryExam: {
          DeviceCalibrationDate: 12,
          Traces: {
            PuretoneAudiometry_Trace: [
              {
                Parameters: {
                  StimulusSide: 'Right',
                  StimulusOutput: 'NotARealOutput',
                  HACondition: 4,
                },
                Point: {
                  StimulusFrequency: '1000',
                  StimulusLevel: '35',
                  NoResponse: '1',
                  Masked: 'true',
                  MaskingLevel: '60',
                },
              },
              {
                Parameters: { StimulusOutput: 'BC' },
                Points: {
                  PuretoneAudiometry_Point: {
                    Frequency: '500',
                    Level: '20',
                    NoResponse: '0',
                    Masked: 'false',
                  },
                },
              },
            ],
          },
        },
      },
    })
    expect(nested?.audiometer).toBeUndefined()
    expect(nested?.ears).toHaveLength(2)
    expect(nested?.ears[0]?.tonePoints[0]?.status).toBe('NoResponse')
    expect(nested?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(60)
    expect(nested?.ears[1]?.earSide).toBe('unknown')
  })

  it('scores, merges, and picks a projection', () => {
    expect(scoreAudgProjection(null)).toBe(-1)
    const himsa = audg({
      ears: [
        ear({
          earSide: 'left',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: true }],
        }),
        ear({ earSide: 'right', stimulusOutput: 'BC' }),
      ],
      speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 80 }] }],
      speechReception: [{ earSide: 'right', points: [{ stimulusLevelDb: 25 }] }],
    })
    expect(scoreAudgProjection(himsa)).toBeGreaterThan(scoreAudgProjection(audg()))

    const patch = audg({
      ears: [
        ear({
          earSide: 'left',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false, maskingLevelDb: 70 },
            { frequencyHz: 2000, levelDb: 45, status: 'Normal', masked: false },
          ],
        }),
      ],
      uncomfortableLevel: [ear({ earSide: 'left' })],
      ptaAverages: { left: [1000] },
      audiometer: { serialNumber: 'P' },
    })
    const merged = pickBetterAudg(himsa, patch)
    expect(merged.usedPrivate).toBe(true)
    expect(merged.audg?.projectionSource).toBe('himsa')
    expect(merged.audg?.ears.some((row) => row.earSide === 'right')).toBe(true)
    const left = merged.audg?.ears.find(
      (row) => row.earSide === 'left' && row.stimulusOutput === 'AC',
    )
    expect(left?.tonePoints.find((point) => point.frequencyHz === 1000)?.maskingLevelDb).toBe(70)
    expect(left?.tonePoints.find((point) => point.frequencyHz === 2000)?.levelDb).toBe(45)
    expect(merged.audg?.uncomfortableLevel?.length).toBe(1)
    expect(merged.audg?.audiometer?.serialNumber).toBe('P')

    expect(pickBetterAudg(null, patch).audg?.ears[0]?.earSide).toBe('left')
    expect(pickBetterAudg(himsa, null).usedPrivate).toBe(false)
    expect(pickBetterAudg(null, null)).toEqual({ audg: null, usedPrivate: false })
  })

  it('decides when a private blob can fill gaps', () => {
    expect(actionHasPrivateBlob(null)).toBe(false)
    expect(actionHasPrivateBlob({ privateBlob: '' })).toBe(false)
    expect(actionHasPrivateBlob({ privateBlob: 'abc' })).toBe(true)
    expect(shouldEnrichFromPrivateBlob(audg(), {})).toBe(false)
    expect(shouldEnrichFromPrivateBlob(null, { privateBlob: 'abc' })).toBe(true)
    expect(
      shouldEnrichFromPrivateBlob(audg({ ears: [ear({ earSide: 'unknown' })] }), {
        privateBlob: 'abc',
      }),
    ).toBe(true)
    expect(
      shouldEnrichFromPrivateBlob(
        audg({
          ears: [
            ear({ earSide: 'left', stimulusOutput: undefined }),
            ear({ earSide: 'right', stimulusOutput: undefined }),
          ],
        }),
        { privateBlob: 'abc' },
      ),
    ).toBe(true)
    const complete = audg({
      ears: [
        ear({
          earSide: 'left',
          stimulusOutput: 'BC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: true, maskingLevelDb: 50 },
          ],
        }),
      ],
      speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 92 }] }],
    })
    expect(shouldEnrichFromPrivateBlob(complete, { privateBlob: 'abc' })).toBe(false)
    expect(
      shouldEnrichFromPrivateBlob(
        audg({
          ears: [
            ear({
              earSide: 'left',
              stimulusOutput: 'BC',
              tonePoints: [{ frequencyHz: 500, levelDb: 20, status: 'Normal', masked: true }],
            }),
          ],
          speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 92 }] }],
        }),
        { privateBlob: 'abc' },
      ),
    ).toBe(true)
  })

  it('overlays non-threshold statuses and leaves a missing blob alone', () => {
    const himsa = audg({
      ears: [
        ear({
          earSide: 'left',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'CouldNotTest', masked: false }],
        }),
        ear({
          earSide: 'right',
          stimulusOutput: 'BC',
          tonePoints: [{ frequencyHz: 500, status: 'NotMeasurable', masked: false }],
        }),
      ],
    })
    const untouched = enrichAudgFromPrivateBlob({}, himsa)
    expect(untouched).toEqual({
      audg: { ...himsa, projectionSource: 'himsa' },
      usedPrivate: false,
    })
    expect(enrichAudgFromPrivateBlob({}, null)).toEqual({ audg: null, usedPrivate: false })
    expect(enrichAudgFromPrivateBlob({ privateBlob: '%%%' }, null)).toEqual({
      audg: null,
      usedPrivate: false,
    })
    expect(enrichAudgFromPrivateBlob({ privateBlob: '%%%' }, himsa).usedPrivate).toBe(false)

    const xml = Buffer.from(
      `<?xml version="1.0"?><PuretoneAudiometryExam><Traces><PuretoneAudiometry_Trace><Parameters><StimulusSide>Left</StimulusSide><StimulusOutput>AC</StimulusOutput></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>40</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point><PuretoneAudiometry_Point><StimulusFrequency>2000</StimulusFrequency><StimulusDBLevel>50</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace></Traces></PuretoneAudiometryExam>`,
    ).toString('base64')
    const overlaid = enrichAudgFromPrivateBlob({ privateBlob: xml }, himsa)
    const ac = overlaid.audg?.ears.find(
      (row) => row.earSide === 'left' && row.stimulusOutput === 'AC',
    )
    expect(ac?.tonePoints.find((point) => point.frequencyHz === 1000)?.status).toBe('CouldNotTest')
    expect(
      overlaid.audg?.ears.some((row) => row.earSide === 'right' && row.stimulusOutput === 'BC'),
    ).toBe(true)
  })

  it('overlays an unaided placeholder without scoring it, and leaves the aided threshold', () => {
    const xml = Buffer.from(
      `<?xml version="1.0"?><PuretoneAudiometryExam><Traces><PuretoneAudiometry_Trace><Parameters><StimulusSide>Left</StimulusSide><StimulusOutput>AC</StimulusOutput><HACondition>AIDED</HACondition></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>30</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace><PuretoneAudiometry_Trace><Parameters><StimulusSide>Left</StimulusSide><StimulusOutput>AC</StimulusOutput><HACondition>UNAIDED</HACondition></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>95</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace></Traces></PuretoneAudiometryExam>`,
    ).toString('base64')
    const himsa = audg({
      ears: [
        ear({
          earSide: 'left',
          stimulusOutput: 'AC',
          hearingInstrumentCondition: 'UNAIDED',
          tonePoints: [{ frequencyHz: 1000, levelDb: 95, status: 'CouldNotTest', masked: false }],
        }),
      ],
    })
    const overlaid = enrichAudgFromPrivateBlob({ privateBlob: xml }, himsa)
    const aided = overlaid.audg?.ears.find((row) => row.hearingInstrumentCondition === 'AIDED')
    const unaided = overlaid.audg?.ears.find((row) => row.hearingInstrumentCondition === 'UNAIDED')
    expect(aided?.tonePoints.find((point) => point.frequencyHz === 1000)).toMatchObject({
      levelDb: 30,
      status: 'Normal',
    })
    expect(unaided?.tonePoints.find((point) => point.frequencyHz === 1000)?.status).toBe(
      'CouldNotTest',
    )
    const rems = {
      noahStandardVersion: '500',
      earSide: 'left' as const,
      targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
      curves: [],
    }
    expect(extractBullseyeMeasurements(overlaid.audg, [rems])?.audiogram.left[1000]).toBe(30)
    expect(extractAsiMeasurements(overlaid.audg, []).audiogramPrimary.left[1000]?.valueDb).toBe(30)
    expect(extractBullseyeMeasurements(overlaid.audg, [rems])?.audiogram.left[1000]).not.toBe(95)
  })

  it('does not copy an undetermined HIMSA stimulus onto a private air-conduction ear', () => {
    const xml = Buffer.from(
      `<?xml version="1.0"?><PuretoneAudiometryExam><Traces><PuretoneAudiometry_Trace><Parameters><StimulusSide>Left</StimulusSide><StimulusOutput>AC</StimulusOutput></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>30</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace></Traces></PuretoneAudiometryExam>`,
    ).toString('base64')
    const himsa = audg({
      ears: [
        ear({
          earSide: 'left',
          stimulusOutput: undefined,
          tonePoints: [{ frequencyHz: 1000, levelDb: 95, status: 'CouldNotTest', masked: false }],
        }),
      ],
    })
    const overlaid = enrichAudgFromPrivateBlob({ privateBlob: xml }, himsa)
    const ac = overlaid.audg?.ears.find((row) => row.stimulusOutput === 'AC')
    expect(ac?.tonePoints.find((point) => point.frequencyHz === 1000)).toMatchObject({
      levelDb: 30,
      status: 'Normal',
    })
    expect(
      overlaid.audg?.ears.some(
        (row) =>
          row.stimulusOutput == null &&
          row.tonePoints.some((point) => point.status === 'CouldNotTest'),
      ),
    ).toBe(true)
    const rems = {
      noahStandardVersion: '500',
      earSide: 'left' as const,
      targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
      curves: [],
    }
    expect(extractBullseyeMeasurements(overlaid.audg, [rems])?.audiogram.left[1000]).toBe(30)
    expect(extractAsiMeasurements(overlaid.audg, []).audiogramPrimary.left[1000]?.valueDb).toBe(30)
  })

  it('applies a non-threshold status to every same-side stimulus ear when aided class does not match', () => {
    const xml = Buffer.from(
      `<?xml version="1.0"?><PuretoneAudiometryExam><Traces><PuretoneAudiometry_Trace><Parameters><StimulusSide>Left</StimulusSide><StimulusOutput>AC</StimulusOutput><HACondition>AIDED</HACondition></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>30</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace><PuretoneAudiometry_Trace><Parameters><StimulusSide>Right</StimulusSide><StimulusOutput>BC</StimulusOutput></Parameters><Points><PuretoneAudiometry_Point><StimulusFrequency>1000</StimulusFrequency><StimulusDBLevel>20</StimulusDBLevel><NoResponse>false</NoResponse></PuretoneAudiometry_Point></Points></PuretoneAudiometry_Trace></Traces></PuretoneAudiometryExam>`,
    ).toString('base64')
    const himsa = audg({
      ears: [
        ear({
          earSide: 'left',
          stimulusOutput: 'AC',
          hearingInstrumentCondition: 'UNAIDED',
          tonePoints: [{ frequencyHz: 1000, levelDb: 95, status: 'NotMeasurable', masked: false }],
        }),
      ],
    })
    const overlaid = enrichAudgFromPrivateBlob({ privateBlob: xml }, himsa)
    const aided = overlaid.audg?.ears.find((row) => row.hearingInstrumentCondition === 'AIDED')
    expect(aided?.tonePoints.find((point) => point.frequencyHz === 1000)?.status).toBe(
      'NotMeasurable',
    )
    expect(extractAsiMeasurements(overlaid.audg, []).audiogramPrimary.left[1000]).toBeUndefined()
  })

  it('derives a measure ear from AC, then any ear, then speech', () => {
    expect(deriveMeasureEarSideFromAudg(audg())).toBe('left')
    expect(
      deriveMeasureEarSideFromAudg(
        audg({ ears: [ear({ earSide: 'right', stimulusOutput: 'BC' })] }),
      ),
    ).toBe('right')
    expect(
      deriveMeasureEarSideFromAudg(
        audg({
          ears: [ear({ earSide: 'unknown', stimulusOutput: 'BC', tonePoints: [] })],
          speechReception: [{ earSide: 'left', points: [] }],
        }),
      ),
    ).toBe('left')
    expect(
      deriveMeasureEarSideFromAudg(
        audg({ ears: [], speechDiscrimination: [{ earSide: 'binaural', points: [] }] }),
      ),
    ).toBe('unknown')
  })
})
