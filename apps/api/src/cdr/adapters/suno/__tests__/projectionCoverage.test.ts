import { describe, expect, it } from 'vitest'
import {
  actionHasPrivateBlob,
  deriveMeasureEarSideFromAudg,
  enrichAudgFromPrivateBlob,
  pickBetterAudg,
  projectAudgFromPrivateData,
  scoreAudgProjection,
  shouldEnrichFromPrivateBlob,
} from '../sunoNoahPrivateAudiogramProjections'
import {
  earFromHimsaSide,
  earSideFromAudMeasurementConditions,
  extractSerialFromMeasureData,
  isAidedHearingInstrumentCondition,
  isAidedMeasure,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromHimsaAudiogram,
  projectSpchFromVendor,
  projectTympFromHimsa,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'

const point = (freq: string, level: string, extra: Record<string, unknown> = {}) => ({
  StimulusFrequency: freq,
  StimulusLevel: level,
  ...extra,
})

describe('HIMSA audiogram edge paths', () => {
  it('returns null for a missing standard and for an empty audiogram', () => {
    expect(projectAudgFromHimsa({}, 'left')).toBeNull()
    expect(
      projectAudgFromHimsa({ HIMSAAudiometricStandard: { '@Version': 500 } }, 'left'),
    ).toBeNull()
  })

  it('projects a single section, masking, PTA, speech, and an uncomfortable level', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          ToneNotes: { AudiometerMakeModel: 12, AudiometerLastCalibration: 1 },
          ToneThresholdAudiogram: {
            AudMeasurementConditions: {
              StimulusSignalOutput: 'AirConductorLeft',
              HearingInstrument_1_Condition: 'AIDED',
              StimulusdBWeighting: 'HL',
            },
            TonePoints: {
              StimulusFrequency: 1000,
              StimulusLevel: '40',
              MaskingFrequency: '1000',
              MaskingLevel: '50',
            },
          },
          SpeechDiscriminationAudiogram: [
            'skip',
            {
              AudMeasurementConditions: { stimulusSignalOutput: 'InsertPhoneRight' },
              SpeechDiscriminationPoints: [
                'skip',
                { ScorePercent: '88', SpeechPointStatus: 'Normal' },
                { StimulusLevel: '60' },
                { TonePointStatus: 'NoResponse' },
                {},
              ],
            },
            { SpeechDiscriminationPoints: [{}] },
          ],
          SpeechReceptionThresholdAudiogram: {
            EarSide: 'Left',
            SpeechReceptionPoints: [{ StimulusLevel: '15', ScorePercent: '50' }],
          },
          UncomfortableLevel: {
            EarSide: 'Right',
            TonePoint: [{ StimulusFrequency: '2000', StimulusLevel: '90' }],
          },
          FrequenciesUsedForToneAverage: { LeftEar1: ['500', 'nope', 1000], RightEar1: [] },
        },
      },
      'unknown',
    )
    expect(data?.noahStandardVersion).toBe('500')
    expect(data?.ears[0]?.stimulusOutput).toBe('AC')
    expect(data?.ears[0]?.tonePoints[0]?.masked).toBe(true)
    expect(data?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(50)
    expect(data?.ears[0]?.hearingInstrumentCondition).toBe('AIDED')
    expect(data?.speechDiscrimination?.[0]?.points).toHaveLength(3)
    expect(data?.speechReception).toHaveLength(1)
    expect(data?.uncomfortableLevel?.[0]?.earSide).toBe('right')
    expect(data?.ptaAverages?.left).toEqual([500, 1000])
    expect(data?.ptaAverages?.right).toBeUndefined()
    expect(data?.audiometer?.makeModel).toBeUndefined()
  })

  it('reads the ear from conditions when the section has no side', () => {
    expect(earFromHimsaSide(null, 'left')).toBe('left')
    expect(earFromHimsaSide('binaural', 'right')).toBe('right')
    expect(earSideFromAudMeasurementConditions(null, 'left')).toBe('left')
    expect(
      earSideFromAudMeasurementConditions({ StimulusSignalOutput: 'BoneConductorRight' }, 'left'),
    ).toBe('right')
    expect(earSideFromAudMeasurementConditions({ earSide: 'Left' }, 'unknown')).toBe('left')
  })
})

describe('HIMSA real-ear, tympanogram, speech, and usage', () => {
  it('projects aided, unaided, occluded, and insertion curves plus a target fallback', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          RealEarData: {
            EarSide: 'Left',
            Target: [{ TargetFrequency: '1000', TargetGain: '10' }, 'skip', { Frequency: 'nope' }],
            RealEarUnaidedResponse: {
              MeasurementConditions: { SignalLevel: '65' },
              Point: [{ Frequency: '1000', Input: '50', Output: '54' }],
            },
            RealEarAidedResponse: [{ Point: [{ Frequency: '1000', Output: '70' }] }, 'skip'],
            RealEarOccludedResponse: { Point: [{ Frequency: '1000', Input: '40' }] },
            RealEarInsertionGain: {
              Point: [{ Frequency: '1000', TargetGain: '9' }, { StimulusFrequency: '2000' }],
            },
            RealEarSomethingElse: { Point: [{ Frequency: '500', Level: '12' }] },
          },
          MeasurementConditions: { SignalType: 'speech' },
        },
      },
      'unknown',
    )
    expect(data?.earSide).toBe('left')
    expect(data?.targetMode).toBe('gain')
    expect(data?.targetGains).toHaveLength(1)
    expect(data?.targetSpl?.length).toBeGreaterThan(0)
    expect(data?.curves.map((curve) => curve.kind)).toEqual([
      'unaided',
      'aided',
      'occluded',
      'other',
    ])
    expect(data?.measurementConditions).toMatchObject({ SignalType: 'speech' })
  })

  it('accepts a targets block and returns null without curves or targets', () => {
    const withBlock = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '501',
          RealEarData: {
            EarSide: 'Right',
            Targets: [
              'skip',
              { SignalLevel: '65', Target: [{ TargetFrequency: 2000, TargetGain: 8 }] },
            ],
            MeasurementConditions: { SignalType: 'noise' },
          },
        },
      },
      'left',
    )
    expect(withBlock?.signalLevelDbSpl).toBe(65)
    expect(withBlock?.curves).toEqual([])
    expect(
      projectRemsFromHimsa({ HIMSARemStandard: { RealEarData: { EarSide: 'Left' } } }, 'left'),
    ).toBeNull()
    expect(projectRemsFromHimsa({}, 'left')).toBeNull()
    expect(projectRemsFromHimsa({ HIMSARemStandard: {} }, 'left')).toBeNull()
  })

  it('projects a tympanogram from each standard name', () => {
    const tymp = projectTympFromHimsa(
      {
        AcousticImpedanceCompleteMeasurement: {
          TympanogramTest: {
            EarSide: 'Left',
            PeakPressure: 10,
            Reflex: [
              'skip',
              { Frequency: '1000', Level: '90', Present: 'true' },
              { StimulusFrequency: 'nope' },
            ],
          },
        },
      },
      'unknown',
    )
    expect(tymp?.earSide).toBe('left')
    expect(tymp?.reflexes).toHaveLength(1)
    expect(tymp?.tympanogram.PeakPressure).toBe(10)
    expect(
      projectTympFromHimsa(
        { HIMSAAdmittanceStandard: { AdmittanceTest: { EarSide: 'Right' } } },
        'left',
      )?.reflexes,
    ).toBeUndefined()
    expect(projectTympFromHimsa({ AdmittanceStandard: {} }, 'left')).toBeNull()
    expect(projectTympFromHimsa({}, 'left')).toBeNull()
  })

  it('classifies vendor speech and folds a HIMSA speech section into a partial payload', () => {
    expect(projectSpchFromHimsaAudiogram(null, 'left')).toBeNull()
    expect(projectSpchFromHimsaAudiogram({}, 'left')).toBeNull()
    const sided = projectSpchFromHimsaAudiogram(
      {
        HIMSAAudiometricStandard: {
          SpeechDiscriminationAudiogram: {
            EarSide: 'Binaural',
            SpeechDiscriminationPoints: [{ ScorePercent: 80 }],
          },
        },
      },
      'right',
    )
    expect(sided?.earSide).toBe('right')

    const quick = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          TestType: 'QuickSIN',
          EarSide: 'Left',
          DeviceIdentifier: { a_DeviceName: 'Demo', a_DeviceModel: 'M', a_SerialNumber: 'S' },
          QuickSIN_Trace: { List: [{ ListNumber: 1, SNRLoss: 4 }], Material: 'lists' },
        },
      },
      'unknown',
      null,
    )
    expect(quick.examType).toBe('quick_sin')
    expect(quick.payloadStatus).toBe('complete')
    expect(quick.device).toMatchObject({ make: 'Demo', serialNumber: 'S' })

    const partial = projectSpchFromVendor(
      {
        HIMSAAudiometricStandard: {
          SpeechReceptionThresholdAudiogram: {
            EarSide: 'Left',
            SpeechReceptionPoints: [{ StimulusLevel: '20' }],
          },
        },
        QuickSIN_Trace: { EarSide: 'Right', DeviceIdentifier: {} },
      },
      'unknown',
      'speech test',
    )
    expect(partial.payloadStatus).toBe('complete')
    expect(partial.sections?.length).toBe(1)

    expect(projectSpchFromVendor(null, 'left', null).payloadStatus).toBe('metadata_only')
    expect(projectSpchFromVendor({}, 'left', 'QuickSIN').examType).toBe('quick_sin')
  })

  it('labels usage hours and keeps a metadata-only log', () => {
    expect(projectUslgFromMetadata(null, null).payloadStatus).toBe('metadata_only')
    const usage = projectUslgFromMetadata('log', {
      HoursWorn: 3,
      note: 'ignore',
      HearingInstrumentSelection: { InstrumentTypeName: 'Demo', SerialNumber: 4 },
    })
    expect(usage.payloadStatus).toBe('complete')
    expect(usage.usage).toEqual({ HoursWorn: 3 })
    expect(usage.device?.productName).toBe('Demo')
    expect(usage.device?.serialNumber).toBeUndefined()
    expect(projectUslgFromMetadata('log', { note: 'only' }).payloadStatus).toBe('metadata_only')
  })

  it('reads a serial and an aided flag from stored measure data', () => {
    expect(isAidedHearingInstrumentCondition(1)).toBe(false)
    expect(isAidedHearingInstrumentCondition('  ')).toBe(false)
    expect(extractSerialFromMeasureData({ audiometer: { serialNumber: 'A' } })).toBe('A')
    expect(extractSerialFromMeasureData({ device: { serialNumber: 'B' } })).toBe('B')
    expect(extractSerialFromMeasureData({})).toBeNull()
    expect(isAidedMeasure({}, 'REMS')).toBe(true)
    expect(isAidedMeasure({}, 'USLG')).toBe(true)
    expect(isAidedMeasure({ ears: [{ hearingInstrumentCondition: 'AIDED' }] }, 'AUDG')).toBe(true)
    expect(isAidedMeasure({}, 'AUDG')).toBe(false)
    expect(isAidedMeasure({}, 'TYMP')).toBe(false)
  })
})

describe('private audiogram edge paths', () => {
  it('returns null without an exam and skips traces that have no points', () => {
    expect(projectAudgFromPrivateData({})).toBeNull()
    expect(
      projectAudgFromPrivateData({
        Wrapper: { PuretoneAudiometryExam: { Traces: { PuretoneAudiometry_Trace: 'skip' } } },
      }),
    ).toBeNull()
    const nested = projectAudgFromPrivateData({
      PrivateDataAudiogram: {
        PuretoneAudiometryExam: {
          DeviceCalibrationDate: 1,
          Traces: {
            PuretoneAudiometry_Trace: {
              Parameters: {
                StimulusOutput: 'not-a-class',
                StimulusSide: 'Left',
                StimulusdBWeighting: '',
              },
              Points: {
                Point: [
                  'skip',
                  { Frequency: '1000', Level: '30', NoResponse: '1', Masked: true },
                  { StimulusFrequency: 'bad' },
                ],
              },
            },
          },
        },
      },
    })
    expect(nested?.ears[0]?.tonePoints[0]).toMatchObject({
      status: 'NoResponse',
      levelUnit: 'unknown',
      masked: true,
    })
    expect(nested?.audiometer).toBeUndefined()
  })

  it('merges a private ear into HIMSA and falls back when one side is missing', () => {
    expect(scoreAudgProjection(null)).toBe(-1)
    const himsa = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          ToneThresholdAudiogram: {
            EarSide: 'Left',
            AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
            TonePoints: [point('1000', '40'), point('2000', '45', { Masked: 'true' })],
          },
          SpeechDiscriminationAudiogram: {
            EarSide: 'Left',
            SpeechDiscriminationPoints: [{ ScorePercent: '90' }],
          },
        },
      },
      'unknown',
    )
    const fromPrivate = projectAudgFromPrivateData({
      PuretoneAudiometryExam: {
        DeviceCalibrationDate: '2024-01-01',
        Traces: {
          PuretoneAudiometry_Trace: {
            Parameters: { StimulusOutput: 'AC', StimulusSide: 'Left' },
            Points: {
              PuretoneAudiometry_Point: [
                { StimulusFrequency: '1000', StimulusDBLevel: '40', MaskingDBLevel: '55' },
                { StimulusFrequency: '4000', StimulusDBLevel: '60' },
              ],
            },
          },
        },
      },
    })
    const merged = pickBetterAudg(himsa, fromPrivate)
    expect(merged.usedPrivate).toBe(true)
    expect(merged.audg?.projectionSource).toBe('himsa')
    const left = merged.audg?.ears.find((ear) => ear.stimulusOutput === 'AC')
    expect(left?.tonePoints.find((row) => row.frequencyHz === 1000)?.maskingLevelDb).toBe(55)
    expect(left?.tonePoints.some((row) => row.frequencyHz === 4000)).toBe(true)
    expect(pickBetterAudg(himsa, null).usedPrivate).toBe(false)
    expect(pickBetterAudg(null, fromPrivate).audg?.projectionSource).toBe('private_blob')
    expect(pickBetterAudg(null, null)).toEqual({ audg: null, usedPrivate: false })
  })

  it('skips enrichment when the stored audiogram is already complete', () => {
    const complete = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false },
          ],
        },
        {
          earSide: 'right' as const,
          stimulusOutput: 'BC' as const,
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 30,
              status: 'Normal' as const,
              masked: true,
              maskingLevelDb: 40,
            },
          ],
        },
      ],
      speechDiscrimination: [{ earSide: 'left' as const, points: [{ scorePercent: 80 }] }],
    }
    expect(shouldEnrichFromPrivateBlob(complete, { privateBlob: 'abc' })).toBe(false)
    expect(enrichAudgFromPrivateBlob({ privateBlob: 'abc' }, complete).usedPrivate).toBe(false)
    expect(enrichAudgFromPrivateBlob({}, null)).toEqual({ audg: null, usedPrivate: false })
    expect(enrichAudgFromPrivateBlob({ detail_data: { privateBlob: '%%%' } }, null).audg).toBeNull()
    expect(shouldEnrichFromPrivateBlob(null, { detail_data: { privateBlob: '' } })).toBe(false)
  })

  it('covers a missing trace list, an unknown side, and a merge that copies gaps', () => {
    expect(projectAudgFromPrivateData({ PuretoneAudiometryExam: { Traces: null } })).toBeNull()
    const parsed = projectAudgFromPrivateData({
      PuretoneAudiometryExam: {
        DeviceCalibrationDate: '2020-02-02',
        Traces: {
          PuretoneAudiometry_Trace: [
            {
              PuretoneAudiometry_Point: {
                StimulusFrequency: '500',
                StimulusDBLevel: '15',
                NoResponse: '0',
                Masked: 'false',
              },
            },
            {
              Parameters: 'not-a-record',
              PuretoneAudiometry_Point: { StimulusFrequency: 'bad', StimulusDBLevel: ' ' },
            },
            {
              Parameters: { StimulusSide: 'not-an-ear', HACondition: 4 },
              Points: {
                Point: [
                  { StimulusFrequency: Number.POSITIVE_INFINITY, StimulusLevel: '20' },
                  { StimulusFrequency: '750', StimulusLevel: '25', NoResponse: 'nope' },
                ],
              },
            },
          ],
        },
      },
    })
    expect(parsed?.audiometer?.lastCalibration).toBe('2020-02-02')
    expect(parsed?.ears).toHaveLength(2)
    expect(parsed?.ears[0]?.tonePoints[0]).toMatchObject({ status: 'Normal', masked: false })
    expect(parsed?.ears[1]?.earSide).toBe('unknown')
    expect(parsed?.ears[1]?.hearingInstrumentCondition).toBeUndefined()

    const basePoint = { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false }
    const himsa = {
      noahStandardVersion: '500' as const,
      ears: [
        { earSide: 'unknown' as const, tonePoints: [basePoint] },
        { earSide: 'left' as const, stimulusOutput: 'BC' as const, tonePoints: [basePoint] },
      ],
    }
    const fromPrivate = {
      noahStandardVersion: '500' as const,
      projectionSource: 'private_blob' as const,
      ears: [
        {
          earSide: 'unknown' as const,
          tonePoints: [{ ...basePoint, maskingLevelDb: 12 }],
        },
        {
          earSide: 'right' as const,
          stimulusOutput: 'AC' as const,
          hearingInstrumentCondition: 'UNAIDED',
          tonePoints: [{ ...basePoint, frequencyHz: 2000 }],
        },
      ],
      speechDiscrimination: [{ earSide: 'left' as const, points: [{ scorePercent: 80 }] }],
      speechReception: [],
    }
    const merged = pickBetterAudg(himsa, fromPrivate)
    expect(merged.audg?.projectionSource).toBe('himsa')
    expect(merged.audg?.speechDiscrimination).toHaveLength(1)
    expect(merged.audg?.ears.some((ear) => ear.hearingInstrumentCondition === 'UNAIDED')).toBe(true)
    const unknown = merged.audg?.ears.find((ear) => ear.earSide === 'unknown')
    expect(unknown?.tonePoints[0]?.maskingLevelDb).toBe(12)

    expect(
      scoreAudgProjection({ ...himsa, speechReception: [], speechDiscrimination: [] }),
    ).toBeGreaterThan(0)
    expect(actionHasPrivateBlob(null)).toBe(false)
    expect(actionHasPrivateBlob({ privateBlob: 1 })).toBe(false)
    expect(actionHasPrivateBlob({ privateBlob: 'abc' })).toBe(true)

    const acOnly = {
      noahStandardVersion: '500' as const,
      ears: [{ earSide: 'left' as const, stimulusOutput: 'AC' as const, tonePoints: [basePoint] }],
    }
    expect(shouldEnrichFromPrivateBlob(acOnly, { privateBlob: 'abc' })).toBe(true)
    expect(
      shouldEnrichFromPrivateBlob(
        {
          noahStandardVersion: '500',
          ears: [
            { earSide: 'left' as const, tonePoints: [basePoint] },
            { earSide: 'right' as const, tonePoints: [basePoint] },
          ],
        },
        { privateBlob: 'abc' },
      ),
    ).toBe(true)
    const conductionNoSpeech = {
      noahStandardVersion: '500' as const,
      ears: [
        { earSide: 'left' as const, stimulusOutput: 'AC' as const, tonePoints: [basePoint] },
        { earSide: 'right' as const, stimulusOutput: 'BC' as const, tonePoints: [basePoint] },
      ],
      speechDiscrimination: [],
      speechReception: [],
    }
    expect(shouldEnrichFromPrivateBlob(conductionNoSpeech, { privateBlob: 'abc' })).toBe(true)
    expect(
      shouldEnrichFromPrivateBlob(
        {
          ...conductionNoSpeech,
          speechDiscrimination: [{ earSide: 'left' as const, points: [{ scorePercent: 70 }] }],
          ears: [
            conductionNoSpeech.ears[0]!,
            {
              ...conductionNoSpeech.ears[1]!,
              tonePoints: [{ ...basePoint, masked: true }],
            },
          ],
        },
        'not-a-record',
      ),
    ).toBe(false)
    expect(
      shouldEnrichFromPrivateBlob(
        {
          ...conductionNoSpeech,
          speechDiscrimination: [{ earSide: 'left' as const, points: [{ scorePercent: 70 }] }],
          ears: [
            conductionNoSpeech.ears[0]!,
            {
              ...conductionNoSpeech.ears[1]!,
              tonePoints: [{ ...basePoint, masked: true }],
            },
          ],
        },
        { privateBlob: 'abc' },
      ),
    ).toBe(true)
    expect(enrichAudgFromPrivateBlob({ privateBlob: '%%%' }, acOnly).audg?.projectionSource).toBe(
      'himsa',
    )
  })

  it('derives the measure ear from air conduction, then any ear, then speech', () => {
    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [{ earSide: 'left', stimulusOutput: 'AC', tonePoints: [] }],
      }),
    ).toBe('left')
    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [{ earSide: 'right', stimulusOutput: 'BC', tonePoints: [] }],
      }),
    ).toBe('right')
    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [{ earSide: 'binaural', tonePoints: [] }],
        speechReception: [{ earSide: 'left', points: [] }],
      }),
    ).toBe('left')
    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [],
      }),
    ).toBe('unknown')
  })
})
