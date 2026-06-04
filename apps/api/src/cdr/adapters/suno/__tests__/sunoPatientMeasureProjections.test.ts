import { describe, expect, it } from 'vitest'
import { buildMeasureCaptureFromNoahAction } from '../sunoPatientMeasureProjections'

const MINIMAL_PRIVATE_XML = `<?xml version="1.0"?>
<PrivateDataAudiogram_Rev5>
  <PuretoneAudiometryExam>
    <DeviceCalibrationDate>2024-07-26T00:00:00</DeviceCalibrationDate>
    <Traces>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Right</StimulusSide>
          <StimulusOutput>AC</StimulusOutput>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>1000</StimulusFrequency>
            <StimulusDBLevel>40</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Left</StimulusSide>
          <StimulusOutput>AC</StimulusOutput>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>1000</StimulusFrequency>
            <StimulusDBLevel>35</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
    </Traces>
  </PuretoneAudiometryExam>
</PrivateDataAudiogram_Rev5>`

const USELESS_HIMSA = {
  HIMSAAudiometricStandard: {
    '@Version': '500',
    ToneThresholdAudiogram: [
      {
        TonePoints: [
          {
            StimulusFrequency: '1000',
            StimulusLevel: '40',
            TonePointStatus: 'Normal',
            Masked: 'false',
          },
        ],
      },
      {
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
}

describe('buildMeasureCaptureFromNoahAction AUDG', () => {
  it('enriches from privateBlob when decoded_detail_data lacks ear sides', () => {
    const result = buildMeasureCaptureFromNoahAction(
      {
        id: 8001,
        data_type: 1,
        action_date: '2024-12-20T20:00:00Z',
        decoded_detail_data: USELESS_HIMSA,
        detail_data: {
          privateBlob: Buffer.from(MINIMAL_PRIVATE_XML).toString('base64'),
        },
      },
      { session_date: '2024-12-20T20:00:00Z' },
      'patient-fake-001',
    )
    expect(result).not.toBeNull()
    expect(result!.capture.sourceUsed).toBe('private_blob')
    const data = result!.partial.data as {
      ears: Array<{ earSide: string; stimulusOutput?: string }>
      projectionSource?: string
    }
    expect(data.projectionSource).toBe('private_blob')
    expect(data.ears[0]).toMatchObject({ earSide: 'right', stimulusOutput: 'AC' })
    expect(data.ears[1]).toMatchObject({ earSide: 'left', stimulusOutput: 'AC' })
    expect(result!.earSide).toBe('right')
    expect(result!.partial.classCode).toBe('DIAG')
  })
})

describe('isAidedMeasure AUDG class', () => {
  it('UNAIDED private traces do not flip class to VERI', () => {
    const result = buildMeasureCaptureFromNoahAction(
      {
        id: 8002,
        data_type: 1,
        action_date: '2024-12-20T20:00:00Z',
        decoded_detail_data: USELESS_HIMSA,
        detail_data: {
          privateBlob: Buffer.from(MINIMAL_PRIVATE_XML).toString('base64'),
        },
      },
      { session_date: '2024-12-20T20:00:00Z' },
      'patient-fake-002',
    )
    expect(result?.partial.classCode).toBe('DIAG')
  })
})
