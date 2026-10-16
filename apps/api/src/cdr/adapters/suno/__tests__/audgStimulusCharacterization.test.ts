import { describe, expect, it } from 'vitest'
import { parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'

/**
 * Today's classifier, recorded before the fix. AirConductor misses the
 * substring "ac", FreeField is not a known class, and Binaural is not an ear.
 */
function projectXml(xml: string) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed).not.toBeNull()
  return projectAudgFromHimsa(parsed!, 'unknown')
}

function toneXml(stimulus: string, earSide?: string): string {
  const ear = earSide == null ? '' : `<EarSide>${earSide}</EarSide>`
  return `<HIMSAAudiometricStandard Version="500">
    <ToneThresholdAudiogram>
      ${ear}
      <AudMeasurementConditions>
        <StimulusSignalOutput>${stimulus}</StimulusSignalOutput>
      </AudMeasurementConditions>
      <TonePoints>
        <StimulusFrequency>1000</StimulusFrequency>
        <StimulusLevel>40</StimulusLevel>
        <TonePointStatus>Normal</TonePointStatus>
      </TonePoints>
    </ToneThresholdAudiogram>
  </HIMSAAudiometricStandard>`
}

describe('unfixed StimulusSignalOutput characterization', () => {
  it('classifies AirConductorLeft as OTHER', () => {
    const data = projectXml(toneXml('AirConductorLeft'))
    expect(data?.ears[0]?.stimulusOutput).toBe('OTHER')
    expect(data?.ears[0]?.earSide).toBe('left')
  })

  it('classifies FreeFieldLeft as OTHER', () => {
    const data = projectXml(toneXml('FreeFieldLeft'))
    expect(data?.ears[0]?.stimulusOutput).toBe('OTHER')
    expect(data?.ears[0]?.earSide).toBe('left')
  })

  it('classifies an EarSide of Binaural as unknown', () => {
    const data = projectXml(toneXml('AirConductor', 'Binaural'))
    expect(data?.ears[0]?.earSide).toBe('unknown')
  })
})
