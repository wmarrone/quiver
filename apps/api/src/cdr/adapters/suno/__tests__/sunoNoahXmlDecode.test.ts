import { describe, expect, it } from 'vitest'
import { decodePrivateBlobFromAction, decodeSunoNoahAction } from '../sunoNoahXmlDecode'

const MINIMAL_AUDG_DECODED = {
  HIMSAAudiometricStandard: {
    '@Version': '500',
    ToneNotes: {
      AudiometerMakeModel: 'TestAud',
      AudiometerSerialNumber: 'SN-001',
    },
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
}

describe('decodeSunoNoahAction', () => {
  it('prefers decoded_detail_data over legacy blob fields', () => {
    const action = {
      id: 1001,
      data_type: 1,
      decoded_detail_data: MINIMAL_AUDG_DECODED,
      detail_data: {
        privateBlob: 'should-not-be-used',
        data: { legacyData: { base64EncodedData: Buffer.from('<xml/>').toString('base64') } },
      },
    }
    const result = decodeSunoNoahAction(action)
    expect(result.sourceUsed).toBe('decoded_detail_data')
    expect(result.normalized).toEqual(MINIMAL_AUDG_DECODED)
  })

  it('decodePrivateBlobFromAction reads blob even when decoded_detail_data exists', () => {
    const xml = `<?xml version="1.0"?><PrivateDataAudiogram_Rev5><PuretoneAudiometryExam><Traces/></PuretoneAudiometryExam></PrivateDataAudiogram_Rev5>`
    const action = {
      id: 1002,
      decoded_detail_data: MINIMAL_AUDG_DECODED,
      detail_data: { privateBlob: Buffer.from(xml).toString('base64') },
    }
    const parsed = decodePrivateBlobFromAction(action)
    expect(parsed).not.toBeNull()
    expect(
      parsed?.PuretoneAudiometryExam ??
        (parsed?.PrivateDataAudiogram_Rev5 as Record<string, unknown> | undefined)
          ?.PuretoneAudiometryExam,
    ).toBeDefined()
    const decode = decodeSunoNoahAction(action)
    expect(decode.sourceUsed).toBe('decoded_detail_data')
  })

  it('returns metadata_only when no payload is present', () => {
    const action = {
      id: 2002,
      data_type: 137,
      action_description: 'Instrument logging data',
      detail_data: {},
    }
    const result = decodeSunoNoahAction(action)
    expect(result.sourceUsed).toBe('metadata_only')
    expect(result.normalized).toBeNull()
  })
})
