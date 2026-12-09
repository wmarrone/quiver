import { toneThresholdPoints } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import { enrichAudgFromPrivateBlob } from '../sunoNoahPrivateAudiogramProjections'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { isParsedNoahXml, parseNoahXmlToJson } from '../sunoNoahXmlDecode'

/**
 * Inline synthetic HIMSA XML. Fake frequencies and fake levels. No patient data.
 */

const MINIMAL_REMS = {
  noahStandardVersion: '500',
  earSide: 'right' as const,
  targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
  signalLevelDbSpl: 65,
  targetMode: 'gain' as const,
  curves: [
    {
      kind: 'aided' as const,
      signalLevelDbSpl: 65,
      points: [{ frequencyHz: 1000, levelDb: 20, inputDb: 10, outputDb: 20 }],
    },
  ],
}

const D4_XML = `<HIMSAAudiometricStandard Version="500">
  <ToneThresholdAudiogram>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>500</StimulusFrequency>
      <StimulusLevel>20</StimulusLevel>
      <TonePointStatus>Normal</TonePointStatus>
    </TonePoints>
    <TonePoints>
      <StimulusFrequency>1000</StimulusFrequency>
      <StimulusLevel>91</StimulusLevel>
      <TonePointStatus>CouldNotTest</TonePointStatus>
    </TonePoints>
    <TonePoints>
      <StimulusFrequency>2000</StimulusFrequency>
      <StimulusLevel>82</StimulusLevel>
      <TonePointStatus>DidNotTest</TonePointStatus>
    </TonePoints>
    <TonePoints>
      <StimulusFrequency>4000</StimulusFrequency>
      <StimulusLevel>73</StimulusLevel>
      <TonePointStatus>NotMeasurable</TonePointStatus>
    </TonePoints>
    <TonePoints>
      <StimulusFrequency>8000</StimulusFrequency>
      <StimulusLevel>95</StimulusLevel>
      <TonePointStatus>NoResponse</TonePointStatus>
    </TonePoints>
  </ToneThresholdAudiogram>
</HIMSAAudiometricStandard>`

const KEPT_XML = `<HIMSAAudiometricStandard Version="500">
  <ToneThresholdAudiogram>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>500</StimulusFrequency>
      <StimulusLevel>20</StimulusLevel>
      <TonePointStatus>Normal</TonePointStatus>
    </TonePoints>
    <TonePoints>
      <StimulusFrequency>8000</StimulusFrequency>
      <StimulusLevel>95</StimulusLevel>
      <TonePointStatus>NoResponse</TonePointStatus>
    </TonePoints>
  </ToneThresholdAudiogram>
</HIMSAAudiometricStandard>`

function projectXml(xml: string) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed.status).toBe('parsed')
  if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
  return projectAudgFromHimsa(parsed.document, 'unknown')
}

function rightMaps(data: ReturnType<typeof projectXml>) {
  const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
  const asi = extractAsiMeasurements(data, [])
  return { bullseye: bullseye?.audiogram.right, asi: asi.audiogramPrimary.right }
}

describe('D4 tone point status', () => {
  it('Format500CNTDNT', () => {
    const data = projectXml(`<HIMSAAudiometricStandard Version="500">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>500</StimulusFrequency>
          <StimulusLevel>15</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
        </TonePoints>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>88</StimulusLevel>
          <TonePointStatus>CouldNotTest</TonePointStatus>
        </TonePoints>
        <TonePoints>
          <StimulusFrequency>2000</StimulusFrequency>
          <StimulusLevel>77</StimulusLevel>
          <TonePointStatus>DidNotTest</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(data?.ears[0]?.tonePoints.map((point) => point.status)).toEqual([
      'Normal',
      'CouldNotTest',
      'DidNotTest',
    ])
    const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(data, [])
    expect(bullseye?.audiogram.right[500]).toBe(15)
    expect(bullseye?.audiogram.right[1000]).toBeUndefined()
    expect(bullseye?.audiogram.right[2000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[1000]?.valueDb).not.toBe(88)
    expect(asi.audiogramPrimary.right[2000]?.valueDb).not.toBe(77)
    expect(asi.audiogramPrimary.right[500]?.valueDb).toBe(15)
  })

  it('keeps CouldNotTest, DidNotTest, and NotMeasurable on the ear and out of both score maps', () => {
    const data = projectXml(D4_XML)
    const ear = data?.ears[0]
    expect(ear?.tonePoints.map((point) => point.status)).toEqual([
      'Normal',
      'CouldNotTest',
      'DidNotTest',
      'NotMeasurable',
      'NoResponse',
    ])
    expect(ear?.tonePoints.map((point) => point.levelDb)).toEqual([20, 91, 82, 73, 95])

    const withPlaceholders = rightMaps(data)
    const withoutPlaceholders = rightMaps(projectXml(KEPT_XML))
    expect(withPlaceholders).toEqual(withoutPlaceholders)
    expect(withPlaceholders.bullseye).toMatchObject({ 500: 20, 8000: 95 })
    expect(withPlaceholders.bullseye?.[1000]).toBeUndefined()
    expect(withPlaceholders.bullseye?.[2000]).toBeUndefined()
    expect(withPlaceholders.bullseye?.[4000]).toBeUndefined()
    expect(withPlaceholders.asi[1000]?.valueDb).not.toBe(91)
    expect(withPlaceholders.asi[2000]?.valueDb).not.toBe(82)
    expect(withPlaceholders.asi[4000]?.valueDb).not.toBe(73)
    expect(withPlaceholders.asi[500]?.valueDb).toBe(20)
    expect(withPlaceholders.asi[8000]?.valueDb).toBe(95)
  })

  it('keeps AlwaysResponse as a threshold on the ear and in both score maps', () => {
    const data = projectXml(`<HIMSAAudiometricStandard Version="500">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>30</StimulusLevel>
          <MaskingLevel>50</MaskingLevel>
          <TonePointStatus>AlwaysResponse</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(data?.ears[0]?.tonePoints[0]).toMatchObject({
      frequencyHz: 1000,
      levelDb: 30,
      status: 'AlwaysResponse',
      masked: true,
    })
    const scores = rightMaps(data)
    expect(scores.bullseye?.[1000]).toBe(30)
    expect(scores.asi[1000]?.valueDb).toBe(30)
  })

  it('captures ConvertedFromDataStandard when it differs from Version and omits non-numeric or matching values', () => {
    const from200 =
      projectXml(`<HIMSAAudiometricStandard Version="500" ConvertedFromDataStandard="200">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>20</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(from200?.noahStandardVersion).toBe('500')
    expect(from200?.convertedFromDataStandard).toBe('200')

    const matching =
      projectXml(`<HIMSAAudiometricStandard Version="500" ConvertedFromDataStandard="500">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>20</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(matching?.convertedFromDataStandard).toBeUndefined()

    const notConverted =
      projectXml(`<HIMSAAudiometricStandard Version="500" ConvertedFromDataStandard="false">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>20</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(notConverted?.convertedFromDataStandard).toBeUndefined()
  })

  it('projects Format 502 nested AdditionalMaskingPoint on tone and speech points alongside primary points', () => {
    const data = projectXml(`<HIMSAAudiometricStandard Version="502">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>10</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
          <AdditionalMaskingPoint>
            <AdditionalStimulusLevel>30</AdditionalStimulusLevel>
            <AdditionalMaskingLevel>40</AdditionalMaskingLevel>
            <AdditionalMaskingPointStatus>AlwaysResponse</AdditionalMaskingPointStatus>
          </AdditionalMaskingPoint>
        </TonePoints>
        <TonePoints>
          <StimulusFrequency>1500</StimulusFrequency>
          <StimulusLevel>10</StimulusLevel>
          <TonePointStatus>Normal</TonePointStatus>
          <AdditionalMaskingPoint>
            <AdditionalStimulusLevel>30</AdditionalStimulusLevel>
            <AdditionalMaskingLevel>40</AdditionalMaskingLevel>
            <AdditionalMaskingPointStatus>NotMeasurable</AdditionalMaskingPointStatus>
          </AdditionalMaskingPoint>
        </TonePoints>
      </ToneThresholdAudiogram>
      <SpeechDiscriminationAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>InsertPhoneRight</StimulusSignalOutput>
          <MaskingSignalOutput>InsertPhoneLeft</MaskingSignalOutput>
        </AudMeasurementConditions>
        <SpeechDiscriminationPoints>
          <StimulusLevel>50</StimulusLevel>
          <MaskingLevel>60</MaskingLevel>
          <ScorePercent>100</ScorePercent>
          <SpeechPointStatus>AlwaysResponse</SpeechPointStatus>
          <AdditionalMaskingPoint>
            <AdditionalStimulusLevel>60</AdditionalStimulusLevel>
            <AdditionalMaskingLevel>80</AdditionalMaskingLevel>
            <AdditionalMaskingPointStatus>AlwaysResponse</AdditionalMaskingPointStatus>
          </AdditionalMaskingPoint>
        </SpeechDiscriminationPoints>
      </SpeechDiscriminationAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(data?.noahStandardVersion).toBe('502')
    expect(data?.ears[0]?.tonePoints[0]?.additionalMaskingPoint).toEqual({
      levelDb: 30,
      maskingLevelDb: 40,
      status: 'AlwaysResponse',
    })
    expect(data?.ears[0]?.tonePoints[1]?.additionalMaskingPoint).toEqual({
      levelDb: 30,
      maskingLevelDb: 40,
      status: 'NotMeasurable',
    })
    expect(data?.speechDiscrimination?.[0]?.points[0]?.additionalMaskingPoint).toEqual({
      stimulusLevelDb: 60,
      maskingLevelDb: 80,
      status: 'AlwaysResponse',
    })
  })

  it('keeps the measure when every tone point is a non-threshold', () => {
    const data = projectXml(`<HIMSAAudiometricStandard Version="500">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorLeft</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>91</StimulusLevel>
          <TonePointStatus>CouldNotTest</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    expect(data?.ears).toHaveLength(1)
    expect(data?.ears[0]?.tonePoints[0]?.status).toBe('CouldNotTest')
    expect(data?.ears[0]?.tonePoints[0]?.levelDb).toBe(91)
    expect(toneThresholdPoints(data?.ears[0]?.tonePoints ?? [])).toEqual([])
    expect(extractBullseyeMeasurements(data, [MINIMAL_REMS])?.audiogram.left[1000]).toBeUndefined()
    expect(extractAsiMeasurements(data, []).audiogramPrimary.left[1000]).toBeUndefined()
  })

  it('canonicalizes VendorFutureStatus to Unrecognized and omits that level from both maps', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
              TonePoints: [
                {
                  StimulusFrequency: 1000,
                  StimulusLevel: 44,
                  TonePointStatus: 'VendorFutureStatus',
                },
              ],
            },
          ],
        },
      },
      'unknown',
    )
    expect(data).not.toBeNull()
    expect(data?.ears[0]?.tonePoints[0]?.status).toBe('Unrecognized')
    expect(extractBullseyeMeasurements(data, [MINIMAL_REMS])?.audiogram.left[1000]).toBeUndefined()
    expect(extractAsiMeasurements(data, []).audiogramPrimary.left[1000]).toBeUndefined()
  })

  it('a status-less point is excluded from scoring', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
              TonePoints: [
                { StimulusFrequency: 500, StimulusLevel: 25 },
                { StimulusFrequency: 1000, StimulusLevel: 30, TonePointStatus: 4 },
                { StimulusFrequency: 2000, StimulusLevel: 35, TonePointStatus: 'Normal' },
                { StimulusLevel: 50, TonePointStatus: 'CouldNotTest' },
                { StimulusFrequency: 4000, TonePointStatus: 'Normal' },
                { StimulusFrequency: 750, TonePointStatus: 'CouldNotTest' },
              ],
            },
          ],
        },
      },
      'unknown',
    )
    expect(data?.ears[0]?.tonePoints.map((point) => point.status)).toEqual([
      'Unrecognized',
      'Unrecognized',
      'Normal',
      'CouldNotTest',
    ])
    expect(data?.ears[0]?.tonePoints.map((point) => point.frequencyHz)).toEqual([
      500, 1000, 2000, 750,
    ])
    expect(data?.ears[0]?.tonePoints[3]?.levelDb).toBeUndefined()
    const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(data, [])
    expect(bullseye?.audiogram.left[500]).toBeUndefined()
    expect(bullseye?.audiogram.left[1000]).toBeUndefined()
    expect(bullseye?.audiogram.left[2000]).toBe(35)
    expect(asi.audiogramPrimary.left[500]).toBeUndefined()
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.left[2000]?.valueDb).toBe(35)
  })

  it('keeps a HIMSA CouldNotTest when the private blob would store Normal', () => {
    const himsa = projectXml(`<HIMSAAudiometricStandard Version="500">
      <ToneThresholdAudiogram>
        <AudMeasurementConditions>
          <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
        </AudMeasurementConditions>
        <TonePoints>
          <StimulusFrequency>1000</StimulusFrequency>
          <StimulusLevel>99</StimulusLevel>
          <TonePointStatus>CouldNotTest</TonePointStatus>
        </TonePoints>
      </ToneThresholdAudiogram>
    </HIMSAAudiometricStandard>`)
    const privateXml = `<?xml version="1.0"?>
      <PrivateDataAudiogram_Rev5>
        <PuretoneAudiometryExam>
          <Traces>
            <PuretoneAudiometry_Trace>
              <Parameters>
                <StimulusSide>Right</StimulusSide>
                <StimulusOutput>AC</StimulusOutput>
              </Parameters>
              <Points>
                <PuretoneAudiometry_Point>
                  <StimulusFrequency>1000</StimulusFrequency>
                  <StimulusDBLevel>45</StimulusDBLevel>
                  <NoResponse>false</NoResponse>
                </PuretoneAudiometry_Point>
                <PuretoneAudiometry_Point>
                  <StimulusFrequency>250</StimulusFrequency>
                  <StimulusDBLevel>30</StimulusDBLevel>
                  <NoResponse>false</NoResponse>
                </PuretoneAudiometry_Point>
              </Points>
            </PuretoneAudiometry_Trace>
            <PuretoneAudiometry_Trace>
              <Parameters>
                <StimulusSide>Right</StimulusSide>
                <StimulusOutput>BC</StimulusOutput>
              </Parameters>
              <Points>
                <PuretoneAudiometry_Point>
                  <StimulusFrequency>500</StimulusFrequency>
                  <StimulusDBLevel>20</StimulusDBLevel>
                  <NoResponse>false</NoResponse>
                </PuretoneAudiometry_Point>
              </Points>
            </PuretoneAudiometry_Trace>
          </Traces>
        </PuretoneAudiometryExam>
      </PrivateDataAudiogram_Rev5>`
    const { audg } = enrichAudgFromPrivateBlob(
      { detail_data: { privateBlob: Buffer.from(privateXml).toString('base64') } },
      himsa,
    )
    const rightAc = audg?.ears.find((ear) => ear.earSide === 'right' && ear.stimulusOutput === 'AC')
    expect(rightAc?.tonePoints.find((point) => point.frequencyHz === 1000)?.status).toBe(
      'CouldNotTest',
    )
    const bullseye = extractBullseyeMeasurements(audg, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(audg, [])
    expect(bullseye?.audiogram.right[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
    expect(bullseye?.audiogram.right[1000]).not.toBe(99)
    expect(bullseye?.audiogram.right[1000]).not.toBe(45)
  })
})
