import { describe, expect, it } from 'vitest'
import {
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromVendor,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'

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

  it('projects USLG metadata-only when no decode payload', () => {
    const data = projectUslgFromMetadata('Instrument logging data', null)
    expect(data.payloadStatus).toBe('metadata_only')
    expect(data.description).toBe('Instrument logging data')
  })
})
