import { describe, expect, it } from 'vitest'
import { isParsedNoahXml, parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'

/** Inline synthetic HIMSA XML. No patient data. */
function projectXml(xml: string) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed.status).toBe('parsed')
  if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
  return projectAudgFromHimsa(parsed.document, 'unknown')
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

describe('StimulusSignalOutput classification', () => {
  it('classifies AirConductorLeft as headphone air conduction', () => {
    const data = projectXml(toneXml('AirConductorLeft'))
    expect(data?.ears[0]?.stimulusOutput).toBe('AC')
    expect(data?.ears[0]?.earSide).toBe('left')
    expect(data?.ears[0]?.transducer).toBe('headphone')
  })

  it('classifies FreeFieldLeft as sound field', () => {
    const data = projectXml(toneXml('FreeFieldLeft'))
    expect(data?.ears[0]?.stimulusOutput).toBe('SF')
    expect(data?.ears[0]?.earSide).toBe('left')
    expect(data?.ears[0]?.transducer).toBe('sound_field')
  })

  it('classifies an EarSide of Binaural as binaural', () => {
    const data = projectXml(toneXml('AirConductor', 'Binaural'))
    expect(data?.ears[0]?.earSide).toBe('binaural')
    expect(data?.ears[0]?.stimulusOutput).toBe('AC')
    expect(data?.ears[0]?.transducer).toBe('headphone')
  })
})
