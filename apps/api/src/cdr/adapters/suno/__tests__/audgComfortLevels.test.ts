import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { mapComfortLevels, retainHimsaComfortLevels } from '../audgComfortLevels'
import { projectAudgFromHimsa } from '../audgHimsaProject'
import { isParsedNoahXml, parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import {
  deriveMeasureEarSideFromAudg,
  pickBetterAudg,
  scoreAudgProjection,
} from '../sunoNoahPrivateAudiogramProjections'
import { HIMSA_13_RECORDS } from './himsa13/manifest'

function himsa(std: Record<string, unknown>) {
  return { HIMSAAudiometricStandard: { '@Version': '500', ...std } }
}

const CONDITIONS = {
  StimulusSignalOutput: 'AirConductorRight',
  StimulusSignalType: 'PureTone',
  StimulusPresentationType: 'Continuous',
  StimulusTransducerType: 'Headphone',
  StimulusdBWeighting: 'HL',
}

const COMFORT_XML = `<?xml version="1.0"?>
<HIMSAAudiometricStandard Version="500">
  <MostComfortableLevel>
    <EarSide>Right</EarSide>
    <HearingInstrumentCondition>Unaided</HearingInstrumentCondition>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorRight</StimulusSignalOutput>
      <StimulusSignalType>PureTone</StimulusSignalType>
      <StimulusPresentationType>Continuous</StimulusPresentationType>
      <StimulusTransducerType>Headphone</StimulusTransducerType>
      <StimulusdBWeighting>HL</StimulusdBWeighting>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>1000</StimulusFrequency>
      <StimulusLevel>40</StimulusLevel>
      <TonePointStatus>Normal</TonePointStatus>
    </TonePoints>
  </MostComfortableLevel>
  <SpeechMostComfortableLevel>
    <EarSide>Left</EarSide>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorLeft</StimulusSignalOutput>
      <StimulusSignalType>Speech</StimulusSignalType>
      <StimulusPresentationType>Recorded</StimulusPresentationType>
      <StimulusTransducerType>Headphone</StimulusTransducerType>
      <StimulusdBWeighting>HL</StimulusdBWeighting>
    </AudMeasurementConditions>
    <SpeechMostComfortablePoint>
      <StimulusLevel>80</StimulusLevel>
      <ScorePercent>88</ScorePercent>
      <SpeechPointStatus>Heard</SpeechPointStatus>
      <MaskingLevel>20</MaskingLevel>
    </SpeechMostComfortablePoint>
  </SpeechMostComfortableLevel>
  <SpeechUncomfortableLevel>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorLeft</StimulusSignalOutput>
    </AudMeasurementConditions>
    <SpeechUncomfortablePoints>
      <StimulusLevel>90</StimulusLevel>
      <SpeechPointStatus>Loud</SpeechPointStatus>
    </SpeechUncomfortablePoints>
  </SpeechUncomfortableLevel>
</HIMSAAudiometricStandard>`

function parsedDocument(xml: string): Record<string, unknown> {
  const parsed = parseNoahXmlToJson(xml)
  if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
  return parsed.document
}

describe('audg comfort levels', () => {
  it('QVR-67-AC1: tone MCL, speech MCL, and speech UCL keep conditions and status', () => {
    const projected = projectAudgFromHimsa(parsedDocument(COMFORT_XML), 'unknown')
    expect(projected?.ears).toEqual([])
    const tone = projected?.mostComfortableLevel?.[0]
    expect(tone?.earSide).toBe('right')
    expect(tone?.stimulusOutput).toBe('AC')
    expect(tone?.transducer).toBe('headphone')
    expect(tone?.hearingInstrumentCondition).toBe('Unaided')
    expect(tone?.conditions).toMatchObject(CONDITIONS)
    expect(tone?.tonePoints).toEqual([
      expect.objectContaining({ frequencyHz: 1000, levelDb: 40, status: 'Normal' }),
    ])
    const speechMcl = projected?.speechMostComfortableLevel?.[0]
    expect(speechMcl?.earSide).toBe('left')
    expect(speechMcl?.points).toEqual([
      expect.objectContaining({
        stimulusLevelDb: 80,
        scorePercent: 88,
        status: 'Heard',
        maskingLevelDb: 20,
      }),
    ])
    expect(speechMcl?.points).toHaveLength(1)
    const speechUcl = projected?.speechUncomfortableLevel?.[0]
    expect(speechUcl?.points).toEqual([
      expect.objectContaining({ stimulusLevelDb: 90, status: 'Loud' }),
    ])
    expect(speechUcl?.points).toHaveLength(1)
  })

  it('QVR-67-AC1: the first present speech point alias wins', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        SpeechMostComfortableLevel: {
          SpeechMostComfortablePoint: { StimulusLevel: 55, SpeechPointStatus: 'Heard' },
          SpeechMostComfortablePoints: { StimulusLevel: 80 },
        },
        SpeechUncomfortableLevel: {
          SpeechUncomfortablePoints: { StimulusLevel: 90, TonePointStatus: 'Loud' },
        },
      }),
      'left',
    )
    expect(projected?.speechMostComfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(55)
    expect(projected?.speechUncomfortableLevel?.[0]?.points[0]).toMatchObject({
      stimulusLevelDb: 90,
      status: 'Loud',
    })
  })

  it('QVR-67-AC3: comfort-only document returns a projection and an unknown measure ear', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        SpeechMostComfortableLevel: {
          EarSide: 'Left',
          SpeechMostComfortablePoints: { StimulusLevel: 80 },
        },
      }),
      'unknown',
    )
    expect(projected).not.toBeNull()
    expect(projected?.ears).toEqual([])
    expect(deriveMeasureEarSideFromAudg(projected!)).toBe('unknown')
    expect(projected?.speechMostComfortableLevel?.[0]?.earSide).toBe('left')
  })

  it('QVR-67-AC3: private win keeps HIMSA comfort levels', () => {
    const bare = {
      noahStandardVersion: '500',
      projectionSource: 'himsa' as const,
      ears: [
        {
          earSide: 'unknown' as const,
          tonePoints: [
            { frequencyHz: 1000, levelDb: 20, status: 'Normal' as const, masked: false },
          ],
        },
      ],
    }
    const himsaAudg = {
      ...bare,
      mostComfortableLevel: [
        {
          earSide: 'right' as const,
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false },
          ],
        },
      ],
      speechMostComfortableLevel: [{ earSide: 'left' as const, points: [{ stimulusLevelDb: 80 }] }],
      speechUncomfortableLevel: [{ earSide: 'left' as const, points: [{ stimulusLevelDb: 90 }] }],
    }
    expect(scoreAudgProjection(himsaAudg)).toBe(scoreAudgProjection(bare))
    const fromPrivate = {
      noahStandardVersion: '500',
      projectionSource: 'private_blob' as const,
      ears: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          tonePoints: [
            { frequencyHz: 1000, levelDb: 25, status: 'Normal' as const, masked: false },
          ],
        },
      ],
    }
    const picked = pickBetterAudg(himsaAudg, fromPrivate)
    expect(picked.usedPrivate).toBe(true)
    expect(picked.audg?.mostComfortableLevel?.[0]?.tonePoints[0]?.levelDb).toBe(40)
    expect(picked.audg?.speechMostComfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(80)
    expect(picked.audg?.speechUncomfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(90)
    expect(retainHimsaComfortLevels(fromPrivate, null)).toBe(fromPrivate)
    expect(retainHimsaComfortLevels(himsaAudg, himsaAudg)).toBe(himsaAudg)
    const toneOnly = retainHimsaComfortLevels(fromPrivate, {
      ...bare,
      mostComfortableLevel: himsaAudg.mostComfortableLevel,
    })
    expect(toneOnly.mostComfortableLevel?.[0]?.tonePoints[0]?.levelDb).toBe(40)
    expect(toneOnly.speechMostComfortableLevel).toBeUndefined()
    expect(toneOnly.speechUncomfortableLevel).toBeUndefined()
    const speechOnly = retainHimsaComfortLevels(fromPrivate, {
      ...bare,
      speechUncomfortableLevel: himsaAudg.speechUncomfortableLevel,
    })
    expect(speechOnly.speechUncomfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(90)
    expect(speechOnly.mostComfortableLevel).toBeUndefined()
  })

  it('drops a non-numeric Normal point and keeps CouldNotTest without a level', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        MostComfortableLevel: {
          AudMeasurementConditions: {
            StimulusSignalOutput: 'InsertPhoneLeft',
            HACondition: 'Aided',
          },
          TonePoints: [
            { StimulusFrequency: '1000', StimulusLevel: 'loud', TonePointStatus: 'Normal' },
            { StimulusFrequency: 2000, TonePointStatus: 'CouldNotTest' },
            'skip',
            { TonePointStatus: 'Normal', StimulusLevel: 40 },
          ],
        },
      }),
      'unknown',
    )
    const points = projected?.mostComfortableLevel?.[0]?.tonePoints ?? []
    expect(points.map((point) => point.frequencyHz)).toEqual([2000])
    expect(points[0]?.levelDb).toBeUndefined()
    expect(points[0]?.status).toBe('CouldNotTest')
    expect(projected?.mostComfortableLevel?.[0]?.hearingInstrumentCondition).toBe('Aided')
    expect(projected?.mostComfortableLevel?.[0]?.earSide).toBe('left')
  })

  it('keeps an out-of-range level and a speech point masking alias', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        MostComfortableLevel: {
          EarSide: 'Left',
          TonePoint: {
            Frequency: 750,
            Level: 500,
            TonePointStatus: 'Normal',
            Masked: 'true',
            MaskingDBLevel: 30,
          },
        },
        SpeechUncomfortableLevel: {
          SpeechUncomfortablePoint: { MaskingLevel: 15 },
          Extra: [{ StimulusLevel: 'nope' }],
        },
        SpeechDiscriminationAudiogram: {
          SpeechDiscriminationPoints: [
            { Level: 40, ScorePercent: 80, MaskingDBLevel: 12 },
            { MaskingLevel: 10 },
          ],
        },
      }),
      'right',
    )
    expect(projected?.mostComfortableLevel?.[0]?.tonePoints[0]).toMatchObject({
      frequencyHz: 750,
      levelDb: 500,
      masked: true,
      maskingLevelDb: 30,
    })
    expect(projected?.speechUncomfortableLevel).toBeUndefined()
    expect(projected?.speechDiscrimination?.[0]?.points).toEqual([
      expect.objectContaining({ stimulusLevelDb: 40, scorePercent: 80, maskingLevelDb: 12 }),
    ])
  })

  it('skips a speech section that has no point list', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: {
          EarSide: 'Right',
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorRight' },
          TonePoints: { StimulusFrequency: 1000, StimulusLevel: 25, TonePointStatus: 'Normal' },
        },
        SpeechDiscriminationAudiogram: [
          { EarSide: 'Left' },
          { EarSide: 'Left', SpeechDiscriminationPoints: null },
          'not-a-section',
        ],
        SpeechReceptionThresholdAudiogram: {
          AudMeasurementConditions: { HearingInstrumentCondition: 4 },
          SpeechReceptionPoints: { StimulusLevel: 35 },
        },
      }),
      'unknown',
    )
    expect(projected?.speechDiscrimination).toBeUndefined()
    expect(projected?.speechReception?.[0]?.points[0]?.stimulusLevelDb).toBe(35)
    expect(projected?.speechReception?.[0]?.hearingInstrumentCondition).toBeUndefined()
    expect(projected?.ears[0]?.earSide).toBe('right')
  })

  it('omits an empty comfort section and still returns null for an empty document', () => {
    const emptyComfort = projectAudgFromHimsa(
      himsa({ MostComfortableLevel: { TonePoints: [] } }),
      'left',
    )
    expect(emptyComfort).toBeNull()
    expect(mapComfortLevels({}, 'left')).toEqual({})
    expect(projectAudgFromHimsa({}, 'left')).toBeNull()
  })

  it('QVR-67-AC4: stand-ins do not grow the three comfort keys', () => {
    const recordsDir = path.join(__dirname, 'himsa13', 'records')
    const standIns = HIMSA_13_RECORDS.filter((row) => row.source === 'synthetic')
    expect(standIns).toHaveLength(27)
    for (const row of standIns) {
      const file = row.audiogramFromBin && row.binFile != null ? row.binFile : row.xmlFile
      const xml = readFileSync(path.join(recordsDir, file), 'utf8')
      const projected = projectAudgFromHimsa(parsedDocument(xml), 'unknown')
      expect(projected?.mostComfortableLevel, row.id).toBeUndefined()
      expect(projected?.speechMostComfortableLevel, row.id).toBeUndefined()
      expect(projected?.speechUncomfortableLevel, row.id).toBeUndefined()
    }
  })

  it('QVR-67-AC7: comfort mapping does not log the level', () => {
    const writes: string[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        writes.push(args.map((arg) => String(arg)).join(' '))
      }),
    )
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk))
      return true
    })
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk))
      return true
    })
    try {
      const document = parsedDocument(COMFORT_XML.replace('40', '40').replace('>90<', '>500<'))
      const std = (document.HIMSAAudiometricStandard ?? {}) as Record<string, unknown>
      mapComfortLevels(std, 'unknown')
      projectAudgFromHimsa(document, 'unknown')
    } finally {
      for (const spy of spies) spy.mockRestore()
      stdout.mockRestore()
      stderr.mockRestore()
    }
    const blob = writes.join('\n')
    expect(blob).not.toContain('40')
    expect(blob).not.toContain('80')
    expect(blob).not.toContain('90')
    expect(blob).not.toContain('500')
  })
})
