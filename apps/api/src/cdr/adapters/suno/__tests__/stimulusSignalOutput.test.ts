import { describe, expect, it, vi } from 'vitest'
import { isAcScoringEar } from '@quiver/types'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import { buildMeasureCaptureFromClinicalAction } from '../sunoPatientMeasureProjections'
import { earFromHimsaSide, projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { projectAudgFromPrivateData } from '../sunoNoahPrivateAudiogramProjections'
import { parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import {
  audgEarSideFromHimsaText,
  classifyStimulusSignalOutput,
  UNRECOGNIZED_STIMULUS_LOG_CAP,
} from '../stimulusSignalOutput'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../noahEs/noahEsLimits'

const MINIMAL_REMS = {
  noahStandardVersion: '500',
  earSide: 'left' as const,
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

function projectXml(xml: string, onUnrecognized?: (sanitized: string) => void) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed).not.toBeNull()
  return projectAudgFromHimsa(parsed!, 'unknown', onUnrecognized)
}

function toneXml(
  stimulus: string | null,
  earSide = 'Left',
  status: string | null = 'Normal',
): string {
  const stimulusXml =
    stimulus == null ? '' : `<StimulusSignalOutput>${stimulus}</StimulusSignalOutput>`
  const statusXml = status == null ? '' : `<TonePointStatus>${status}</TonePointStatus>`
  return `<HIMSAAudiometricStandard Version="500">
    <ToneThresholdAudiogram>
      <EarSide>${earSide}</EarSide>
      <AudMeasurementConditions>${stimulusXml}</AudMeasurementConditions>
      <TonePoints>
        <StimulusFrequency>1000</StimulusFrequency>
        <StimulusLevel>40</StimulusLevel>
        ${statusXml}
      </TonePoints>
    </ToneThresholdAudiogram>
  </HIMSAAudiometricStandard>`
}

function audiogramAt1000(data: unknown): { bullseye: unknown; asi: unknown } {
  const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
  const asi = extractAsiMeasurements(data, [])
  return {
    bullseye: bullseye?.audiogram,
    asi: asi.audiogramPrimary.left[1000] ?? asi.audiogramPrimary.right[1000],
  }
}

describe('classifyStimulusSignalOutput', () => {
  it('maps whole HIMSA tokens and exact short codes', () => {
    expect(classifyStimulusSignalOutput('AirConductorLeft')).toMatchObject({
      stimulusOutput: 'AC',
      earSide: 'left',
      transducer: 'headphone',
    })
    expect(classifyStimulusSignalOutput('InsertPhone')).toMatchObject({
      stimulusOutput: 'AC',
      transducer: 'insert',
    })
    expect(classifyStimulusSignalOutput('InsertPhone').earSide).toBeUndefined()
    expect(classifyStimulusSignalOutput('BoneConductorRight')).toMatchObject({
      stimulusOutput: 'BC',
      earSide: 'right',
      transducer: 'bone',
    })
    expect(classifyStimulusSignalOutput('FreeFieldBinaural')).toMatchObject({
      stimulusOutput: 'SF',
      earSide: 'binaural',
      transducer: 'sound_field',
    })
    expect(classifyStimulusSignalOutput('ac')).toEqual({ stimulusOutput: 'AC' })
    expect(classifyStimulusSignalOutput('BC')).toEqual({ stimulusOutput: 'BC' })
    expect(classifyStimulusSignalOutput('sf')).toEqual({ stimulusOutput: 'SF' })
  })

  it('leaves missing, blank, and non-string values unset', () => {
    expect(classifyStimulusSignalOutput(undefined)).toEqual({})
    expect(classifyStimulusSignalOutput(null)).toEqual({})
    expect(classifyStimulusSignalOutput('')).toEqual({})
    expect(classifyStimulusSignalOutput('   ')).toEqual({})
    expect(classifyStimulusSignalOutput(12)).toEqual({})
  })

  it('does not classify a token that merely contains ac, bc, phone, or bone', () => {
    for (const token of ['Acoustic', 'backbone', 'headphones', 'AirConductorLeftExtra']) {
      expect(classifyStimulusSignalOutput(token).stimulusOutput).toBe('OTHER')
    }
  })

  it('logs Acoustic only as the sanitized value', () => {
    const seen: string[] = []
    const dirty = `Acoustic\n\u202E\u200E${'x'.repeat(80)}`
    const result = classifyStimulusSignalOutput(dirty, (value) => seen.push(value))
    expect(result.stimulusOutput).toBe('OTHER')
    expect(seen).toHaveLength(1)
    expect([...seen[0]!].some((ch) => (ch.codePointAt(0) ?? 0) < 0x20)).toBe(false)
    expect(seen[0]!.includes('\u202E')).toBe(false)
    expect(seen[0]!.includes('\u200E')).toBe(false)
    expect(seen[0]!.length).toBeLessThanOrEqual(UNRECOGNIZED_STIMULUS_LOG_CAP)
    expect(seen[0]!.startsWith('Acoustic')).toBe(true)
    expect(result.logValue).toBe(seen[0])
  })

  it('reads a whole-word audiogram ear and leaves other text unset', () => {
    expect(audgEarSideFromHimsaText('Left')).toBe('left')
    expect(audgEarSideFromHimsaText('RIGHT')).toBe('right')
    expect(audgEarSideFromHimsaText('Binaural')).toBe('binaural')
    expect(audgEarSideFromHimsaText('unknown')).toBe('unknown')
    expect(audgEarSideFromHimsaText('InsertPhoneRight')).toBeUndefined()
    expect(audgEarSideFromHimsaText('   ')).toBeUndefined()
    expect(audgEarSideFromHimsaText(null)).toBeUndefined()
  })

  it('keeps binaural off the measure ear catalog', () => {
    expect(earFromHimsaSide('Binaural', 'unknown')).toBe('unknown')
    expect(earFromHimsaSide('Binaural', 'left')).toBe('left')
    expect(earFromHimsaSide('InsertPhoneRight', 'unknown')).toBe('right')
  })
})

describe('audiogram scoring after classification', () => {
  it('insert-phone regression snapshot is unchanged', () => {
    const insert = projectXml(toneXml('InsertPhoneLeft'))
    expect(extractBullseyeMeasurements(insert, [MINIMAL_REMS])?.audiogram).toEqual({
      left: { 1000: 40 },
      right: {},
    })
    expect(extractAsiMeasurements(insert, []).audiogramPrimary).toEqual({
      left: { 1000: { valueDb: 40, source: 'measured' } },
      right: {},
    })
  })

  it('gives AirConductor and InsertPhone the same Bullseye and ASI maps', () => {
    const air = projectXml(toneXml('AirConductorLeft'))
    const insert = projectXml(toneXml('InsertPhoneLeft'))
    expect(insert?.ears[0]?.stimulusOutput).toBe('AC')
    expect(insert?.ears[0]?.transducer).toBe('insert')
    expect(audiogramAt1000(air)).toEqual(audiogramAt1000(insert))
    expect(extractBullseyeMeasurements(insert, [MINIMAL_REMS])?.audiogram.left[1000]).toBe(40)
  })

  it('keeps a FreeField record out of ASI', () => {
    const data = projectXml(toneXml('FreeFieldLeft'))
    const asi = extractAsiMeasurements(data, [])
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
    expect(isAcScoringEar(data!.ears[0]!)).toBe(false)
  })

  it('keeps SF, BC, binaural, and OTHER out of AC scoring', () => {
    const cases = [
      toneXml('FreeFieldLeft'),
      toneXml('BoneConductorLeft'),
      toneXml('AirConductor', 'Binaural'),
      toneXml('Acoustic'),
    ]
    for (const xml of cases) {
      const data = projectXml(xml)
      expect(isAcScoringEar(data!.ears[0]!)).toBe(false)
      const scored = audiogramAt1000(data)
      expect(scored.asi).toBeUndefined()
    }
  })

  it('missing StimulusSignalOutput is not air conduction', () => {
    for (const stimulus of [null, '', '   ']) {
      for (const status of ['Normal', 'CouldNotTest', null]) {
        const data = projectXml(toneXml(stimulus, 'Left', status))
        expect(data?.ears[0]?.stimulusOutput).toBeUndefined()
        expect(data?.ears[0]?.earSide).toBe('left')
        const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
        const asi = extractAsiMeasurements(data, [])
        expect(bullseye?.audiogram.left[1000]).toBeUndefined()
        expect(bullseye?.audiogram.right[1000]).toBeUndefined()
        expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
        expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
      }
    }
  })

  it('uses StimulusSide when a private short code leaves the ear unset', () => {
    const data = projectAudgFromPrivateData({
      PuretoneAudiometryExam: {
        Traces: {
          PuretoneAudiometry_Trace: {
            Parameters: { StimulusSide: 'Left', StimulusOutput: 'AC' },
            Points: {
              PuretoneAudiometry_Point: { StimulusFrequency: 1000, StimulusDBLevel: 30 },
            },
          },
        },
      },
    })
    expect(data?.ears[0]?.stimulusOutput).toBe('AC')
    expect(data?.ears[0]?.earSide).toBe('left')
    expect(data?.ears[0]?.transducer).toBeUndefined()
  })
})

describe('harvest unrecognized stimulus', () => {
  it('warns with the sanitized token and does not log the stripped control character', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const result = buildMeasureCaptureFromClinicalAction({
      source: 'suno_api',
      canonicalEhrId: '11111111-1111-1111-1111-111111111111',
      dataType: 1,
      typeOfData: null,
      actionDescription: null,
      actionDate: new Date('2024-12-20T20:00:00Z'),
      sessionDate: null,
      noahPatientGuid: null,
      sunoRowId: '1',
      actionId: '11111111-1111-1111-1111-111111111111',
      normalized: {
        HIMSAAudiometricStandard: {
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'not-a-token\u0001' },
              TonePoints: [{ StimulusFrequency: '1000', StimulusLevel: '40' }],
            },
          ],
        },
      },
      sourceUsed: 'decoded_detail_data',
      captureFields: {
        id: 1,
        action_id: '11111111-1111-1111-1111-111111111111',
        action_date: '2024-12-20T20:00:00Z',
        data_type: 1,
        data_type_display: null,
        session_id: null,
        patient_id: null,
      },
    })
    expect(result).not.toBeNull()
    const text = warn.mock.calls.map((call) => String(call[0])).join(' ')
    expect(text).toContain('not-a-token')
    expect(text).not.toContain('\u0001')
    warn.mockRestore()
  })
})

describe('parseNoahXmlToJson limits', () => {
  it('returns null for a DOCTYPE document and an oversized document', () => {
    const doctype = `<!DOCTYPE foo [<!ENTITY x "nope">]><HIMSAAudiometricStandard Version="500"/>`
    expect(parseNoahXmlToJson(doctype)).toBeNull()
    const oversized = `<HIMSAAudiometricStandard>${'a'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES)}</HIMSAAudiometricStandard>`
    expect(parseNoahXmlToJson(oversized)).toBeNull()
  })
})
