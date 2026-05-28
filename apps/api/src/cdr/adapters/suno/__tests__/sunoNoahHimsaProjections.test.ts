import { describe, expect, it } from 'vitest'
import {
  isAidedHearingInstrumentCondition,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromVendor,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'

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
    expect(data?.targets).toHaveLength(2)
    expect(data?.targets?.[0]).toEqual({ frequencyHz: 1000, levelDb: 75 })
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
})
