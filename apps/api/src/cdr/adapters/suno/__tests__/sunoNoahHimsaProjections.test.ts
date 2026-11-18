import { afterEach, describe, expect, it } from 'vitest'
import {
  isAidedHearingInstrumentCondition,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromVendor,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'
import { buildMeasureCaptureFromNoahAction } from '../sunoPatientMeasureProjections'
import { setActiveAudgReferenceTableForTests } from '../../../audiogram/splConversion/referenceTable'
import { STUB_AUDG_REFERENCE_TABLE } from '../../../audiogram/splConversion/__tests__/fixtures/stubReferenceTable'

describe('isAidedHearingInstrumentCondition', () => {
  it('does not treat UNAIDED as aided', () => {
    expect(isAidedHearingInstrumentCondition('UNAIDED')).toBe(false)
    expect(isAidedHearingInstrumentCondition('UnAided')).toBe(false)
    expect(isAidedHearingInstrumentCondition('UN_AIDED')).toBe(false)
  })

  it('detects aided conditions', () => {
    expect(isAidedHearingInstrumentCondition('AIDED')).toBe(true)
    expect(isAidedHearingInstrumentCondition('Aided')).toBe(true)
  })
})

describe('sunoNoahHimsaProjections', () => {
  it('projects AUDG v1 from HIMSA audiogram JSON', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneNotes: { AudiometerSerialNumber: 'SN-001' },
          ToneThresholdAudiogram: [
            {
              EarSide: 'Left',
              HearingInstrumentCondition: 'UnAided',
              TonePoints: [
                {
                  StimulusFrequency: '1000',
                  StimulusLevel: '30',
                  TonePointStatus: 'Normal',
                  Masked: 'false',
                },
                {
                  StimulusFrequency: '2000',
                  StimulusLevel: '25',
                  TonePointStatus: 'Normal',
                  Masked: 'false',
                },
              ],
            },
            {
              EarSide: 'Right',
              TonePoints: [
                {
                  StimulusFrequency: '1000',
                  StimulusLevel: '35',
                  TonePointStatus: 'Normal',
                  Masked: 'false',
                },
              ],
            },
          ],
        },
      },
      'unknown',
    )
    expect(data?.noahStandardVersion).toBe('500')
    expect(data?.ears).toHaveLength(2)
    expect(data?.ears[0]?.tonePoints).toHaveLength(2)
    expect(data?.audiometer?.serialNumber).toBe('SN-001')
  })

  it('projects speech discrimination and masking level from HIMSA audiogram', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
              TonePoints: [
                {
                  StimulusFrequency: '500',
                  StimulusLevel: '20',
                  MaskingFrequency: '500',
                  MaskingLevel: '60',
                  TonePointStatus: 'Normal',
                },
              ],
            },
          ],
          SpeechDiscriminationAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
              SpeechDiscriminationPoints: {
                StimulusLevel: '85',
                ScorePercent: '92',
                SpeechPointStatus: 'Normal',
              },
            },
          ],
        },
      },
      'unknown',
    )
    expect(data?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(60)
    expect(data?.speechDiscrimination).toHaveLength(1)
    expect(data?.speechDiscrimination?.[0]?.points[0]?.scorePercent).toBe(92)
  })

  it('derives ear side from AudMeasurementConditions when EarSide is absent', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: {
                StimulusSignalOutput: 'InsertPhoneRight',
                HearingInstrument_1_Condition: 'UnAided',
                StimulusSignalType: 'Warble',
              },
              TonePoints: [
                {
                  StimulusFrequency: '1000',
                  StimulusLevel: '40',
                  TonePointStatus: 'Normal',
                  MaskingFrequency: '1000',
                },
              ],
            },
            {
              AudMeasurementConditions: {
                StimulusSignalOutput: 'InsertPhoneLeft',
                HearingInstrument_1_Condition: 'UnAided',
              },
              TonePoints: [
                {
                  StimulusFrequency: '1000',
                  StimulusLevel: '35',
                  TonePointStatus: 'Normal',
                  MaskingFrequency: '1000',
                },
              ],
            },
          ],
        },
      },
      'unknown',
    )
    expect(data?.projectionSource).toBe('himsa')
    expect(data?.ears[0]?.earSide).toBe('right')
    expect(data?.ears[0]?.stimulusOutput).toBe('AC')
    expect(data?.ears[1]?.earSide).toBe('left')
    expect(data?.ears[0]?.conditions?.StimulusSignalType).toBe('Warble')
  })

  it('projects REMS curves from HIMSA REM JSON', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '500',
          RealEarData: {
            EarSide: 'Right',
            RealEarAidedResponse: [
              {
                Point: [
                  { Frequency: '1000', Output: '85' },
                  { Frequency: '2000', Output: '80' },
                ],
              },
            ],
          },
        },
      },
      'right',
    )
    expect(data?.earSide).toBe('right')
    expect(data?.curves.some((c) => c.kind === 'aided')).toBe(true)
    expect(data?.curves[0]?.points).toHaveLength(2)
  })

  it('projects REMS targets from HIMSA REM JSON', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '500',
          RealEarData: {
            EarSide: 'Left',
            Targets: {
              Target: [
                { TargetFrequency: '1000', TargetGain: '75' },
                { TargetFrequency: '2000', TargetGain: '80' },
              ],
            },
            RealEarUnaidedResponse: [
              {
                Point: [
                  { Frequency: '1000', Output: '55' },
                  { Frequency: '2000', Output: '60' },
                ],
              },
            ],
            RealEarAidedResponse: [
              {
                Point: [{ Frequency: '1000', Output: '72' }],
              },
            ],
          },
        },
      },
      'left',
    )
    expect(data?.targetGains).toHaveLength(2)
    expect(data?.targetGains?.[0]).toEqual({ frequencyHz: 1000, levelDb: 75 })
    expect(data?.targetSpl?.find((p) => p.frequencyHz === 1000)?.levelDb).toBe(130)
    expect(data?.targetMode).toBe('gain')
  })

  it('stores Input and Output separately on REM response points', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '500',
          RealEarData: {
            EarSide: 'Right',
            RealEarAidedResponse: [
              {
                Point: [{ Frequency: '1000', Input: '54', Output: '60.3' }],
              },
            ],
          },
        },
      },
      'right',
    )
    const aided = data?.curves.find((c) => c.kind === 'aided')
    expect(aided?.points[0]).toMatchObject({
      frequencyHz: 1000,
      levelDb: 60.3,
      inputDb: 54,
      outputDb: 60.3,
    })
  })

  it('projects REM targets when Suno wraps Targets as an array', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '500',
          RealEarData: {
            EarSide: 'Right',
            Targets: [
              {
                SignalLevel: '50',
                Target: [
                  { TargetFrequency: '1000', TargetGain: '21' },
                  { TargetFrequency: '2000', TargetGain: '23.7' },
                ],
              },
              {
                SignalLevel: '65',
                Target: [
                  { TargetFrequency: '1000', TargetGain: '13.9' },
                  { TargetFrequency: '2000', TargetGain: '34.8' },
                ],
              },
            ],
            RealEarUnaidedResponse: [
              {
                Point: [
                  { Frequency: '1000', Output: '54' },
                  { Frequency: '2000', Output: '58' },
                ],
              },
            ],
            RealEarAidedResponse: [
              {
                MeasurementConditions: { SignalLevel: '65' },
                Point: [{ Frequency: '1000', Output: '65' }],
              },
            ],
          },
        },
      },
      'right',
    )
    expect(data?.signalLevelDbSpl).toBe(65)
    expect(data?.targetGains).toHaveLength(2)
    expect(data?.targetGains?.find((t) => t.frequencyHz === 1000)?.levelDb).toBe(13.9)
    expect(data?.targetSpl?.find((t) => t.frequencyHz === 1000)?.levelDb).toBeCloseTo(67.9, 1)
    const aided = data?.curves.find((c) => c.kind === 'aided')
    expect(aided?.signalLevelDbSpl).toBe(65)
  })

  it('does not merge insertion-response Target nodes into targetGains', () => {
    const data = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '500',
          RealEarData: {
            EarSide: 'Right',
            Targets: {
              SignalLevel: '65',
              Target: [{ TargetFrequency: '1000', TargetGain: '21' }],
            },
            RealEarInsertionResponse: [
              {
                Target: [{ TargetFrequency: '1000', TargetGain: '68' }],
                Point: [{ Frequency: '1000', Output: '6' }],
              },
            ],
            RealEarAidedResponse: [
              {
                Point: [{ Frequency: '1000', Output: '65' }],
              },
            ],
          },
        },
      },
      'right',
    )
    expect(data?.targetGains).toHaveLength(1)
    expect(data?.targetGains?.[0]?.levelDb).toBe(21)
    const aided = data?.curves.find((c) => c.kind === 'aided')
    expect(aided?.points).toHaveLength(1)
    expect(aided?.points[0]).toMatchObject({ frequencyHz: 1000, levelDb: 65, outputDb: 65 })
  })

  it('projects QuickSIN SPCH from vendor JSON', () => {
    const data = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          QuickSIN_Trace: {
            List: [
              { ListNumber: '1', SNRLoss: '8' },
              { ListNumber: '2', SNRLoss: '6' },
            ],
            Material: 'QuickSIN',
          },
          DeviceIdentifier: {
            a_DeviceName: 'CELLO',
            a_SerialNumber: 'SN-99',
          },
        },
      },
      'left',
      'QuickSIN',
    )
    expect(data.examType).toBe('quick_sin')
    expect(data.payloadStatus).toBe('complete')
    expect(data.lists).toHaveLength(2)
    expect(data.device?.serialNumber).toBe('SN-99')
  })

  it('projects QuickSIN SPCH from base64 OtherMeasurementData.Exam', () => {
    const examXml = `<QuickSIN xmlns="http://schemas.datacontract.org/2004/07/MA1.Common.Audiology.Exams">
  <Traces>
    <QuickSIN_Trace>
      <Parameters><List>List 01</List><Material>Standard</Material></Parameters>
      <Points><QuickSIN_Point><SNRloss>145</SNRloss></QuickSIN_Point></Points>
    </QuickSIN_Trace>
    <QuickSIN_Trace>
      <Parameters><List>List 02</List><Material>Standard</Material></Parameters>
      <Points><QuickSIN_Point><SNRloss>85</SNRloss></QuickSIN_Point></Points>
    </QuickSIN_Trace>
  </Traces>
</QuickSIN>`
    const data = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          TestType: 'QuickSIN',
          Exam: Buffer.from(examXml, 'utf8').toString('base64'),
          DeviceIdentifier: {
            DeviceName: 'CELLO',
            DeviceModel: 'Cello',
            SerialNumber: 'AI1PA24259025',
          },
        },
      },
      'left',
      'QuickSIN',
    )
    expect(data.examType).toBe('quick_sin')
    expect(data.payloadStatus).toBe('complete')
    expect(data.lists).toEqual([
      { listNumber: 1, snrLossDb: 14.5 },
      { listNumber: 2, snrLossDb: 8.5 },
    ])
    expect(data.device).toEqual({
      make: 'CELLO',
      model: 'Cello',
      serialNumber: 'AI1PA24259025',
    })
  })

  it('projects USLG metadata-only when no decode payload', () => {
    const data = projectUslgFromMetadata('Instrument logging data', null)
    expect(data.payloadStatus).toBe('metadata_only')
    expect(data.description).toBe('Instrument logging data')
  })

  describe('QVR-75 SPL-to-HL projection', () => {
    afterEach(() => {
      setActiveAudgReferenceTableForTests(undefined)
    })

    function projectHimsaSplAction() {
      setActiveAudgReferenceTableForTests(STUB_AUDG_REFERENCE_TABLE)
      const projected = buildMeasureCaptureFromNoahAction(
        {
          id: 9101,
          action_id: '22222222-2222-2222-2222-222222222222',
          data_type: 1,
          action_date: '2025-01-10T10:00:00Z',
          decoded_detail_data: {
            HIMSAAudiometricStandard: {
              '@Version': '500',
              ToneThresholdAudiogram: [
                {
                  EarSide: 'Left',
                  AudMeasurementConditions: {
                    StimulusSignalOutput: 'InsertPhoneLeft',
                    StimulusdBWeighting: 'SPL',
                  },
                  TonePoints: [
                    {
                      StimulusFrequency: '4000',
                      StimulusLevel: '70',
                      TonePointStatus: 'Normal',
                      Masked: 'false',
                    },
                  ],
                },
              ],
            },
          },
        },
        { session_id: 12, session_date: '2025-01-10' },
        '100',
      )
      return projected?.partial.data as {
        ears: Array<{ tonePoints: Array<Record<string, unknown>> }>
      }
    }

    it('QVR-75-AC6: conversion leaves levelDb and levelUnit unchanged', () => {
      const data = projectHimsaSplAction()
      const point = data.ears[0]?.tonePoints[0]
      expect(point?.levelDb).toBe(70)
      expect(point?.levelUnit).toBe('spl')
      expect(point?.hearingLevelDbConverted).toBe(26)
    })

    it('QVR-75-AC7: stores provenance on the converted point', () => {
      const data = projectHimsaSplAction()
      const point = data.ears[0]?.tonePoints[0]
      expect(point?.conversion).toEqual({
        source: 'ansi_s3_6',
        edition: 'ansi_s3_6_2025',
        tableId: 'stub_not_a_standard',
        tableVersion: '0.0.0-stub',
        lookup: {
          frequencyHz: 4000,
          transducer: 'insert',
        },
      })
    })
  })
})
