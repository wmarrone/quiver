import { describe, expect, it, vi } from 'vitest'
import { hearingLevelDb, isAcScoringEar } from '@quiver/types'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import { buildMeasureCaptureFromClinicalAction } from '../sunoPatientMeasureProjections'
import { earFromHimsaSide, projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { projectAudgFromPrivateData } from '../sunoNoahPrivateAudiogramProjections'
import { isParsedNoahXml, parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import {
  audgEarSideFromHimsaText,
  classifyStimulusSignalOutput,
  readStimulusDbWeighting,
  stimulusDbWeightingRaw,
  UNRECOGNIZED_STIMULUS_LOG_CAP,
  type UnrecognizedTokenLog,
} from '../stimulusSignalOutput'
/** Private-blob exam. The 1000 Hz trace is SPL; the 2000 Hz trace is HL. */
const PRIVATE_SPL_AND_HL_TRACE = {
  PuretoneAudiometryExam: {
    Traces: {
      PuretoneAudiometry_Trace: [
        {
          Parameters: {
            StimulusSide: 'Left',
            StimulusOutput: 'AC',
            StimulusdBWeighting: 'spl',
          },
          Points: {
            PuretoneAudiometry_Point: { StimulusFrequency: 1000, StimulusDBLevel: 40 },
          },
        },
        {
          Parameters: {
            StimulusSide: 'Right',
            StimulusOutput: 'AC',
            StimulusdBWeighting: 'HL',
          },
          Points: {
            PuretoneAudiometry_Point: { StimulusFrequency: 2000, StimulusDBLevel: 25 },
          },
        },
      ],
    },
  },
}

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

function stimulusLogToken(event: UnrecognizedTokenLog): string {
  if (event.field === 'Weber' || event.field === 'AdditionalMasking') {
    throw new Error('expected a stimulus token event')
  }
  return event.token
}

function projectXml(xml: string, onUnrecognized?: (event: UnrecognizedTokenLog) => void) {
  const parsed = parseNoahXmlToJson(xml)
  expect(parsed.status).toBe('parsed')
  if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
  return projectAudgFromHimsa(parsed.document, 'unknown', onUnrecognized)
}

function toneXml(
  stimulus: string | null,
  earSide = 'Left',
  status: string | null = 'Normal',
  weighting?: string | null,
): string {
  const stimulusXml =
    stimulus == null ? '' : `<StimulusSignalOutput>${stimulus}</StimulusSignalOutput>`
  const statusXml = status == null ? '' : `<TonePointStatus>${status}</TonePointStatus>`
  const weightingXml =
    weighting === undefined
      ? ''
      : weighting == null
        ? '<StimulusdBWeighting></StimulusdBWeighting>'
        : `<StimulusdBWeighting>${weighting}</StimulusdBWeighting>`
  return `<HIMSAAudiometricStandard Version="500">
    <ToneThresholdAudiogram>
      <EarSide>${earSide}</EarSide>
      <AudMeasurementConditions>${stimulusXml}${weightingXml}</AudMeasurementConditions>
      <TonePoints>
        <StimulusFrequency>1000</StimulusFrequency>
        <StimulusLevel>40</StimulusLevel>
        ${statusXml}
      </TonePoints>
    </ToneThresholdAudiogram>
  </HIMSAAudiometricStandard>`
}

function scoredAt1000(data: unknown): {
  bullseye: number | undefined
  asiPrimary: number | undefined
  asiStrict: number | undefined
} {
  const bullseye = extractBullseyeMeasurements(data, [MINIMAL_REMS])
  const asi = extractAsiMeasurements(data, [])
  const sideValue = (map: {
    left: Record<number, { valueDb: number } | undefined>
    right: Record<number, { valueDb: number } | undefined>
  }) => map.left[1000]?.valueDb ?? map.right[1000]?.valueDb
  return {
    bullseye: bullseye?.audiogram.left[1000] ?? bullseye?.audiogram.right[1000],
    asiPrimary: sideValue(asi.audiogramPrimary),
    asiStrict: sideValue(asi.audiogramStrict),
  }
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
    const seen: UnrecognizedTokenLog[] = []
    const dirty = `Acoustic\n\u202E\u200E${'x'.repeat(80)}`
    const result = classifyStimulusSignalOutput(dirty, (event) => seen.push(event))
    expect(result.stimulusOutput).toBe('OTHER')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.field).toBe('StimulusSignalOutput')
    const token = stimulusLogToken(seen[0]!)
    expect([...token].some((ch) => (ch.codePointAt(0) ?? 0) < 0x20)).toBe(false)
    expect(token.includes('\u202E')).toBe(false)
    expect(token.includes('\u200E')).toBe(false)
    expect(token.length).toBeLessThanOrEqual(UNRECOGNIZED_STIMULUS_LOG_CAP)
    expect(token.startsWith('Acoustic')).toBe(true)
    expect(result.logValue).toBe(token)
  })

  it('does not log a stimulus token that sanitizes to empty', () => {
    const spy = vi.fn()
    expect(classifyStimulusSignalOutput('\u0001', spy)).toMatchObject({
      stimulusOutput: 'OTHER',
      logValue: '',
    })
    expect(spy).not.toHaveBeenCalled()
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
        expect(data?.ears[0]?.tonePoints[0]?.levelUnit).toBe('hl')
        const scored = scoredAt1000(data)
        expect(scored.bullseye).toBeUndefined()
        expect(scored.asiPrimary).toBeUndefined()
        expect(scored.asiStrict).toBeUndefined()
      }
    }

    const missingWithHl = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left' as const,
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 40,
              levelUnit: 'hl' as const,
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    }
    expect(scoredAt1000(missingWithHl)).toEqual({
      bullseye: undefined,
      asiPrimary: undefined,
      asiStrict: undefined,
    })

    for (const stimulusOutput of ['', '   ']) {
      expect(
        scoredAt1000({
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'left',
              stimulusOutput,
              tonePoints: [
                {
                  frequencyHz: 1000,
                  levelDb: 40,
                  levelUnit: 'hl',
                  status: 'Normal',
                  masked: false,
                },
              ],
            },
          ],
        }),
      ).toEqual({ bullseye: undefined, asiPrimary: undefined, asiStrict: undefined })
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
    expect(data?.ears[0]?.tonePoints[0]?.levelUnit).toBe('hl')
  })
})

describe('stimulusDbWeightingRaw', () => {
  it('reads the first present weighting key and keeps an empty element', () => {
    expect(stimulusDbWeightingRaw(null)).toBeUndefined()
    expect(stimulusDbWeightingRaw({})).toBeUndefined()
    expect(stimulusDbWeightingRaw({ StimulusdBWeighting: '' })).toBe('')
    expect(stimulusDbWeightingRaw({ stimulusdBWeighting: 'spl' })).toBe('spl')
    expect(stimulusDbWeightingRaw({ stimulusDbWeighting: 'HL' })).toBe('HL')
    expect(stimulusDbWeightingRaw({ StimulusdBWeighting: '', stimulusDbWeighting: 'SPL' })).toBe('')
  })
})

describe('readStimulusDbWeighting', () => {
  it('missing StimulusdBWeighting is HL', () => {
    expect(readStimulusDbWeighting(undefined)).toEqual({ levelUnit: 'hl' })
    const data = projectXml(toneXml('AirConductorLeft'))
    expect(data?.ears[0]?.tonePoints[0]?.levelUnit).toBe('hl')
    expect(data?.ears[0]?.tonePoints[0]?.levelDb).toBe(40)
    expect(hearingLevelDb(data!.ears[0]!.tonePoints[0]!)).toBe(40)
    expect(scoredAt1000(data)).toEqual({ bullseye: 40, asiPrimary: 40, asiStrict: 40 })
  })

  it('keeps explicit HL plotted and scored, and keeps the raw level', () => {
    const data = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', 'hl'))
    expect(data?.ears[0]?.tonePoints[0]).toMatchObject({ levelDb: 40, levelUnit: 'hl' })
    expect(hearingLevelDb(data!.ears[0]!.tonePoints[0]!)).toBe(40)
    expect(scoredAt1000(data)).toEqual({ bullseye: 40, asiPrimary: 40, asiStrict: 40 })
  })

  it('withholds an SPL point from the HL chart and from both audiogram maps', () => {
    const data = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', 'SPL'))
    expect(data?.ears[0]?.tonePoints[0]).toMatchObject({ levelDb: 40, levelUnit: 'spl' })
    expect(data?.ears[0]?.conditions).toMatchObject({ StimulusdBWeighting: 'SPL' })
    expect(hearingLevelDb(data!.ears[0]!.tonePoints[0]!)).toBeNull()
    expect(scoredAt1000(data)).toEqual({
      bullseye: undefined,
      asiPrimary: undefined,
      asiStrict: undefined,
    })
    const hl = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', 'HL'))
    expect(scoredAt1000(hl)).toEqual({ bullseye: 40, asiPrimary: 40, asiStrict: 40 })

    const camel = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          ToneThresholdAudiogram: [
            {
              EarSide: 'Left',
              AudMeasurementConditions: {
                StimulusSignalOutput: 'AirConductorLeft',
                stimulusdBWeighting: 'SPL',
              },
              TonePoints: [{ StimulusFrequency: '1000', StimulusLevel: '40' }],
            },
          ],
        },
      },
      'unknown',
    )
    expect(camel?.ears[0]?.tonePoints[0]?.levelUnit).toBe('spl')
  })

  it('tags HLX as StimulusdBWeighting and does not log a blank token', () => {
    const spy = vi.fn()
    expect(readStimulusDbWeighting('', spy)).toEqual({ levelUnit: 'unknown', logValue: '' })
    expect(readStimulusDbWeighting('   ', spy)).toEqual({ levelUnit: 'unknown', logValue: '' })
    expect(spy).not.toHaveBeenCalled()
    expect(readStimulusDbWeighting('HLX', spy)).toEqual({ levelUnit: 'unknown', logValue: 'HLX' })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith({ field: 'StimulusdBWeighting', token: 'HLX' })
  })

  it('unknown StimulusdBWeighting fails closed', () => {
    const seen: UnrecognizedTokenLog[] = []
    const spy = (event: UnrecognizedTokenLog) => seen.push(event)
    expect(readStimulusDbWeighting('', spy)).toEqual({ levelUnit: 'unknown', logValue: '' })
    expect(readStimulusDbWeighting('   ', spy)).toEqual({ levelUnit: 'unknown', logValue: '' })
    expect(seen).toEqual([])
    expect(readStimulusDbWeighting('HLX', spy)).toEqual({ levelUnit: 'unknown', logValue: 'HLX' })
    expect(readStimulusDbWeighting('SPLHL', spy)).toEqual({
      levelUnit: 'unknown',
      logValue: 'SPLHL',
    })
    expect(readStimulusDbWeighting(12, spy)).toEqual({ levelUnit: 'unknown' })
    expect(readStimulusDbWeighting(null, spy)).toEqual({ levelUnit: 'unknown' })

    const dirty = `HL\u2028X\u202E\u2066${'y'.repeat(80)}`
    const read = readStimulusDbWeighting(dirty, spy)
    expect(read.levelUnit).toBe('unknown')
    const last = seen.at(-1)
    expect(last).toBeDefined()
    expect(read.logValue).toBe(stimulusLogToken(last!))
    expect(last?.field).toBe('StimulusdBWeighting')
    expect(read.logValue!.includes('\u2028')).toBe(false)
    expect(read.logValue!.includes('\u202E')).toBe(false)
    expect(read.logValue!.includes('\u2066')).toBe(false)
    expect(read.logValue!.length).toBeLessThanOrEqual(UNRECOGNIZED_STIMULUS_LOG_CAP)
    expect(
      seen.filter((event) => {
        if (event.field === 'Weber' || event.field === 'AdditionalMasking') return false
        return (
          event.token.includes('\u2028') ||
          event.token.includes('\u202E') ||
          event.token.includes('\u2066')
        )
      }),
    ).toEqual([])

    const projected = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', 'HLX'), spy)
    expect(projected?.ears[0]?.tonePoints[0]?.levelUnit).toBe('unknown')
    expect(hearingLevelDb(projected!.ears[0]!.tonePoints[0]!)).toBeNull()
    expect(scoredAt1000(projected)).toEqual({
      bullseye: undefined,
      asiPrimary: undefined,
      asiStrict: undefined,
    })

    const empty = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', null))
    expect(empty?.ears[0]?.tonePoints[0]?.levelUnit).toBe('unknown')
    const whitespace = projectXml(toneXml('AirConductorLeft', 'Left', 'Normal', '   '))
    expect(whitespace?.ears[0]?.tonePoints[0]?.levelUnit).toBe('unknown')
  })

  it('uses the structured levelUnit and ignores a contradictory conditions bag', () => {
    const splWins = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          conditions: { StimulusdBWeighting: 'HL' },
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 40,
              levelUnit: 'spl' as const,
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    }
    expect(hearingLevelDb(splWins.ears[0]!.tonePoints[0]!)).toBeNull()
    expect(scoredAt1000(splWins).bullseye).toBeUndefined()
    expect(scoredAt1000(splWins).asiPrimary).toBeUndefined()
    expect(scoredAt1000(splWins).asiStrict).toBeUndefined()

    const legacy = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          conditions: { StimulusdBWeighting: 'SPL' },
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
    }
    expect(hearingLevelDb(legacy.ears[0]!.tonePoints[0]!)).toBe(40)
    expect(scoredAt1000(legacy)).toEqual({ bullseye: 40, asiPrimary: 40, asiStrict: 40 })
  })

  it('keeps a private-blob SPL trace out of both scoring maps', () => {
    const seen: UnrecognizedTokenLog[] = []
    const spl = projectAudgFromPrivateData(PRIVATE_SPL_AND_HL_TRACE, (event) => seen.push(event))
    expect(spl?.ears[0]?.tonePoints[0]).toMatchObject({
      frequencyHz: 1000,
      levelDb: 40,
      levelUnit: 'spl',
    })
    expect(spl?.ears[1]?.tonePoints[0]).toMatchObject({
      frequencyHz: 2000,
      levelDb: 25,
      levelUnit: 'hl',
    })
    expect(seen).toEqual([])
    const bullseye = extractBullseyeMeasurements(spl, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(spl, [])
    expect(bullseye?.audiogram.left[1000]).toBeUndefined()
    expect(bullseye?.audiogram.right[2000]).toBe(25)
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(asi.audiogramStrict.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[2000]?.valueDb).toBe(25)
    expect(asi.audiogramStrict.right[2000]?.valueDb).toBe(25)

    const camel = projectAudgFromPrivateData({
      PuretoneAudiometryExam: {
        Traces: {
          PuretoneAudiometry_Trace: {
            Parameters: { StimulusSide: 'Right', StimulusOutput: 'AC', stimulusDbWeighting: 'HL' },
            Points: {
              PuretoneAudiometry_Point: { StimulusFrequency: 1000, StimulusDBLevel: 25 },
            },
          },
        },
      },
    })
    expect(camel?.ears[0]?.tonePoints[0]?.levelUnit).toBe('hl')
    expect(scoredAt1000(camel).bullseye).toBe(25)
  })

  it('copies the unit onto uncomfortable-level tone points', () => {
    const data = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          UncomfortableLevel: [
            {
              EarSide: 'Left',
              AudMeasurementConditions: {
                StimulusSignalOutput: 'AirConductorLeft',
                StimulusdBWeighting: 'SPL',
              },
              TonePoints: [
                { StimulusFrequency: '500', StimulusLevel: '90', TonePointStatus: 'Normal' },
              ],
            },
          ],
        },
      },
      'unknown',
    )
    expect(data?.uncomfortableLevel?.[0]?.tonePoints[0]).toMatchObject({
      levelDb: 90,
      levelUnit: 'spl',
    })
    expect(data?.uncomfortableLevel?.[0]?.tonePoints[0]).not.toHaveProperty('levelDbHl')
  })
})

describe('harvest unrecognized stimulus', () => {
  function audgAction(conditions: Record<string, unknown>, standard?: Record<string, unknown>) {
    return {
      source: 'suno_api' as const,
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
        HIMSAAudiometricStandard: standard ?? {
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: conditions,
              TonePoints: [{ StimulusFrequency: '1000', StimulusLevel: '40' }],
            },
          ],
        },
      },
      sourceUsed: 'decoded_detail_data' as const,
      captureFields: {
        id: 1,
        action_id: '11111111-1111-1111-1111-111111111111',
        action_date: '2024-12-20T20:00:00Z',
        data_type: 1,
        data_type_display: null,
        session_id: null,
        patient_id: null,
      },
    }
  }

  it('warns with the sanitized token and does not log the stripped control character', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const result = buildMeasureCaptureFromClinicalAction(
      audgAction({ StimulusSignalOutput: 'not-a-token\u0001' }),
    )
    expect(result).not.toBeNull()
    expect(warn).toHaveBeenCalledWith(
      'CDR NOAH unrecognized StimulusSignalOutput token=not-a-token',
    )
    warn.mockRestore()
  })

  it('tags a weighting token and does not log an empty or whitespace element', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const blank of ['', '   ']) {
      const stored = buildMeasureCaptureFromClinicalAction(
        audgAction({
          StimulusSignalOutput: 'AirConductorLeft',
          StimulusdBWeighting: blank,
        }),
      )
      const point = (stored?.partial.data as { ears?: { tonePoints?: { levelUnit?: string }[] }[] })
        .ears?.[0]?.tonePoints?.[0]
      expect(point?.levelUnit).toBe('unknown')
    }
    expect(warn).not.toHaveBeenCalled()

    buildMeasureCaptureFromClinicalAction(
      audgAction({
        StimulusSignalOutput: 'AirConductorLeft',
        StimulusdBWeighting: 'HLX',
      }),
    )
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('CDR NOAH unrecognized StimulusdBWeighting token=HLX')
    warn.mockRestore()
  })

  it('logs a shape diagnostic with field, shape, and count and no token', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const marker = 'SHAPE-MARKER'
    const mixed = buildMeasureCaptureFromClinicalAction(
      audgAction(
        { StimulusSignalOutput: 'AirConductorLeft' },
        {
          SupplementaryData: marker,
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
              TonePoints: [
                {
                  StimulusFrequency: 1000,
                  StimulusLevel: 40,
                  TonePointStatus: 'Normal',
                  MaskingLevel: 30,
                  AdditionalMaskingPoint: {
                    AdditionalMaskingLevel: 70,
                    AdditionalMaskingPointStatus: marker,
                  },
                },
              ],
            },
          ],
          Weber: { TonePoints: [{ StimulusFrequency: 500, WeberValue: marker }] },
          WeberPoints: { WeberPoint: [{ StimulusFrequency: 1000, PointStatus: 'Right' }] },
        },
      ),
    )
    const unwalked = buildMeasureCaptureFromClinicalAction(
      audgAction(
        { StimulusSignalOutput: 'AirConductorLeft' },
        {
          SupplementaryData: marker,
          ToneThresholdAudiogram: [
            {
              AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
              TonePoints: [
                {
                  StimulusFrequency: 1000,
                  StimulusLevel: 40,
                  TonePointStatus: 'Normal',
                  Masked: true,
                  MaskingLevel: 30,
                  AdditionalMaskingPoint: {
                    AdditionalMaskingLevel: 70,
                    AdditionalMaskingPointStatus: 'Normal',
                  },
                },
              ],
            },
          ],
          SpeechReceptionThresholdAudiogram: [
            {
              SpeechReceptionPoints: [
                {
                  StimulusFrequency: 1000,
                  StimulusLevel: 20,
                  AdditionalMaskingPoint: {
                    AdditionalMaskingLevel: 15,
                    AdditionalMaskingPointStatus: 'Normal',
                  },
                },
              ],
            },
          ],
        },
      ),
    )
    expect(mixed).not.toBeNull()
    expect(unwalked).not.toBeNull()
    const mixedData = mixed?.partial.data as {
      weber?: unknown
      additionalMasking?: unknown
      ears?: { tonePoints?: { maskingLevelDb?: number }[] }[]
    }
    expect(mixedData.weber).toBeUndefined()
    expect(mixedData.additionalMasking).toBeUndefined()
    expect(mixedData.ears?.[0]?.tonePoints?.[0]?.maskingLevelDb).toBe(30)
    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(lines).toEqual([
      'CDR NOAH unrecognized Weber shape=unrecognized',
      'CDR NOAH unrecognized AdditionalMasking shape=non-normal-status omittedCount=1',
      'CDR NOAH unrecognized AdditionalMasking shape=unrecognized',
    ])
    for (const line of lines) {
      expect(line).not.toContain('token=')
      expect(line).not.toContain(marker)
      expect(line).not.toContain('patient')
      expect(line).not.toContain('session')
      expect(line).not.toContain('action')
      expect(line).not.toContain('org')
    }
    warn.mockRestore()
  })
})

describe('parseNoahXmlToJson limits', () => {
  it('rejects a DOCTYPE document', () => {
    const doctype = `<!DOCTYPE foo [<!ENTITY x "nope">]><HIMSAAudiometricStandard Version="500"/>`
    const parsed = parseNoahXmlToJson(doctype)
    expect(parsed.status).toBe('parse_rejected')
    if (parsed.status === 'parse_rejected') expect(parsed.reason).toBe('doctype')
  })
})
