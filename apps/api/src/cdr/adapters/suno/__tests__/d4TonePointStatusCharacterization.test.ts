import { describe, expect, it } from 'vitest'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { parseNoahXmlToJson } from '../sunoNoahXmlDecode'

/**
 * Inline synthetic HIMSA XML. Fake frequencies and fake levels. No patient data.
 * This commit locks today's wrong D4 result: CouldNotTest, DidNotTest, and
 * NotMeasurable are stored and then scored as thresholds at the placeholder level.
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

function projectXml(xml: string) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed).not.toBeNull()
  return projectAudgFromHimsa(parsed!, 'unknown')
}

describe('D4 tone point status', () => {
  it('plots and scores CouldNotTest, DidNotTest, and NotMeasurable as thresholds', () => {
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

    const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(data, [])
    expect(bullseye?.audiogram.right).toMatchObject({
      500: 20,
      1000: 91,
      2000: 82,
      4000: 73,
      8000: 95,
    })
    expect(asi.audiogramPrimary.right[1000]?.valueDb).toBe(91)
    expect(asi.audiogramPrimary.right[2000]?.valueDb).toBe(82)
    expect(asi.audiogramPrimary.right[4000]?.valueDb).toBe(73)
    expect(asi.audiogramPrimary.right[500]?.valueDb).toBe(20)
    expect(asi.audiogramPrimary.right[8000]?.valueDb).toBe(95)
  })
})
