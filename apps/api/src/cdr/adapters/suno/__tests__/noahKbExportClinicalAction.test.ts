import { describe, expect, it } from 'vitest'
import { adaptNoahKbExportAction, adaptSunoNoahAction } from '../noahClinicalAction'
import { buildMeasureCaptureFromClinicalAction } from '../sunoPatientMeasureProjections'

describe('KB export clinical action pipeline', () => {
  it('projects AUDG from inline PublicData with noah-kb ehr id', () => {
    const clinical = adaptNoahKbExportAction(
      {
        typeOfData: 'Audiogram',
        description: 'Test',
        actionDate: '2024-06-01T10:30:00',
        lastModifiedDate: null,
        publicDataXml: null,
        publicDataParsed: {
          HIMSAAudiometricStandard: {
            '@Version': '500',
            ToneThresholdAudiogram: [
              {
                EarSide: 'Left',
                TonePoints: [
                  {
                    StimulusFrequency: '1000',
                    StimulusLevel: '25',
                    TonePointStatus: 'Normal',
                    Masked: 'false',
                  },
                ],
              },
            ],
          },
        },
      },
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    )
    expect(clinical).not.toBeNull()
    expect(clinical!.canonicalEhrId.startsWith('noah-kb:')).toBe(true)

    const measure = buildMeasureCaptureFromClinicalAction(clinical!)
    expect(measure?.partial.typeCode).toBe('AUDG')
    expect(measure?.partial.ehrId).toBe(clinical!.canonicalEhrId)
  })

  it('parses ActionDate in practice local time when timezone provided', () => {
    const clinical = adaptNoahKbExportAction(
      {
        typeOfData: 'Audiogram',
        description: 'Test',
        actionDate: '2024-12-20T15:16:01',
        lastModifiedDate: null,
        publicDataXml: null,
        publicDataParsed: {
          HIMSAAudiometricStandard: {
            '@Version': '500',
            ToneThresholdAudiogram: [
              {
                EarSide: 'Left',
                TonePoints: [
                  {
                    StimulusFrequency: '1000',
                    StimulusLevel: '25',
                    TonePointStatus: 'Normal',
                    Masked: 'false',
                  },
                ],
              },
            ],
          },
        },
      },
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      'America/Chicago',
    )
    expect(clinical?.actionDate?.toISOString()).toBe('2024-12-20T21:16:01.000Z')
  })

  it('uses action_id UUID as canonical ehr id for Suno actions', () => {
    const clinical = adaptSunoNoahAction(
      {
        id: 9001,
        action_id: '2aeca1ab-b8b7-492e-83e0-d892c1cffdb6',
        data_type: 1,
        action_date: '2024-12-20T20:00:00Z',
        decoded_detail_data: {
          HIMSAAudiometricStandard: {
            '@Version': '500',
            ToneThresholdAudiogram: [
              {
                EarSide: 'Left',
                TonePoints: [
                  {
                    StimulusFrequency: '1000',
                    StimulusLevel: '30',
                    TonePointStatus: 'Normal',
                    Masked: 'false',
                  },
                ],
              },
            ],
          },
        },
      },
      { session_date: '2024-12-20T20:00:00Z', patient_id: '58ea7789-fc4a-4d34-a29a-be3d2ff1491b' },
      '2275492',
    )
    expect(clinical?.canonicalEhrId).toBe('2aeca1ab-b8b7-492e-83e0-d892c1cffdb6')
    const measure = buildMeasureCaptureFromClinicalAction(clinical!)
    expect(measure?.partial.ehrId).toBe('2aeca1ab-b8b7-492e-83e0-d892c1cffdb6')
  })
})
