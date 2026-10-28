import { describe, expect, it } from 'vitest'
import Bzip2 from 'compressjs/lib/Bzip2'
import {
  decodePrivateBlobFromAction,
  decodeSunoNoahAction,
  parseNoahXmlToJson,
} from '../sunoNoahXmlDecode'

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

const HIMSA_WITH_SPEECH_B64 = Buffer.from(
  `<?xml version="1.0" encoding="utf-8"?><HIMSAAudiometricStandard xmlns="http://www.himsa.com/Measurement/Audiogram" Version="500">
  <ToneThresholdAudiogram><EarSide>Right</EarSide><TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram>
  <SpeechDiscriminationAudiogram><SpeechDiscriminationPoints><StimulusLevel>85</StimulusLevel><ScorePercent>92</ScorePercent></SpeechDiscriminationPoints></SpeechDiscriminationAudiogram>
</HIMSAAudiometricStandard>`,
  'utf8',
).toString('base64')

describe('decodeSunoNoahAction', () => {
  it('merges decoded_detail_data with legacy_b64 when legacy has richer HIMSA', () => {
    const action = {
      id: 1001,
      data_type: 1,
      decoded_detail_data: MINIMAL_AUDG_DECODED,
      detail_data: {
        data: { legacyData: { base64EncodedData: HIMSA_WITH_SPEECH_B64, dataFmt: 500 } },
      },
    }
    const result = decodeSunoNoahAction(action)
    expect(result.sources).toContain('decoded_detail_data')
    expect(result.sources).toContain('legacy_b64')
    const std = result.normalized?.HIMSAAudiometricStandard as Record<string, unknown>
    expect(std.SpeechDiscriminationAudiogram).toBeDefined()
    expect(std.ToneThresholdAudiogram).toBeDefined()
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
    expect(decode.sources).toContain('decoded_detail_data')
  })

  it('decodes XCEED-compressed privateBlob into fitting XML', () => {
    const innerXml =
      '<?xml version="1.0"?><HearingInstrumentFitting><ProductName>Demo</ProductName></HearingInstrumentFitting>'
    const compressed = Bzip2.compressFile(Array.from(Buffer.from(innerXml, 'utf8')))
    const header = Buffer.from(
      "<compression compression_version='300' compression_software='XCEED'/>",
      'utf8',
    )
    const wrapped = Buffer.concat([header, Buffer.from(compressed)])
    const action = {
      id: 1003,
      data_type: 131,
      detail_data: { privateBlob: wrapped.toString('base64'), privateBlobFormat: 300 },
    }
    const result = decodeSunoNoahAction(action)
    expect(result.sourceUsed).toBe('private_blob')
    expect(result.normalized?.HearingInstrumentFitting).toBeDefined()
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

describe('parseNoahXmlToJson comfort arrays', () => {
  it('QVR-67-AC1: one comfort element and two are both arrays', () => {
    const one = `<?xml version="1.0"?>
<HIMSAAudiometricStandard Version="500">
  <MostComfortableLevel><EarSide>Left</EarSide></MostComfortableLevel>
  <SpeechDiscriminationAudiogram>
    <SpeechDiscriminationPoints><StimulusLevel>40</StimulusLevel></SpeechDiscriminationPoints>
  </SpeechDiscriminationAudiogram>
</HIMSAAudiometricStandard>`
    const parsedOne = parseNoahXmlToJson(one)
    const stdOne = parsedOne?.HIMSAAudiometricStandard as Record<string, unknown>
    expect(Array.isArray(stdOne.MostComfortableLevel)).toBe(true)
    expect(stdOne.MostComfortableLevel).toHaveLength(1)
    const speechOne = (stdOne.SpeechDiscriminationAudiogram as Record<string, unknown>[])[0]
    expect(Array.isArray(speechOne?.SpeechDiscriminationPoints)).toBe(true)
    expect(speechOne?.SpeechDiscriminationPoints).toHaveLength(1)

    const two = `<?xml version="1.0"?>
<HIMSAAudiometricStandard Version="500">
  <MostComfortableLevel><EarSide>Left</EarSide></MostComfortableLevel>
  <MostComfortableLevel><EarSide>Right</EarSide></MostComfortableLevel>
  <SpeechDiscriminationAudiogram>
    <SpeechDiscriminationPoints><StimulusLevel>40</StimulusLevel></SpeechDiscriminationPoints>
    <SpeechDiscriminationPoints><StimulusLevel>55</StimulusLevel></SpeechDiscriminationPoints>
  </SpeechDiscriminationAudiogram>
</HIMSAAudiometricStandard>`
    const stdTwo = parseNoahXmlToJson(two)?.HIMSAAudiometricStandard as Record<string, unknown>
    expect(stdTwo.MostComfortableLevel).toHaveLength(2)
    const speechTwo = (stdTwo.SpeechDiscriminationAudiogram as Record<string, unknown>[])[0]
    expect(speechTwo?.SpeechDiscriminationPoints).toHaveLength(2)
  })
})
