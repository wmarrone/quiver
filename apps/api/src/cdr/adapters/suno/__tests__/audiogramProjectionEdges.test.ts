import { describe, expect, it, vi } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { NOAH_ES_PARSE_CAP_BYTES } from '../../noahEs/noahEsLimits'
import {
  earFromHimsaSide,
  earSideFromAudMeasurementConditions,
  extractSerialFromMeasureData,
  isAidedMeasure,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromHimsaAudiogram,
  projectSpchFromVendor,
  projectTympFromHimsa,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'
import {
  deriveMeasureEarSideFromAudg,
  enrichAudgFromPrivateBlob,
  pickBetterAudg,
  projectAudgFromPrivateData,
  scoreAudgProjection,
  shouldEnrichFromPrivateBlob,
} from '../sunoNoahPrivateAudiogramProjections'
import {
  decodeLegacyB64FromDetailData,
  decodePrivateBlobFromAction,
  decodePrivateBlobString,
  decodeSunoNoahAction,
  extractInnerDataFromPrivateBlob,
  extractNoahCanonicalActionId,
  extractSunoNoahActionDate,
  extractSunoNoahActionId,
  extractSunoNoahDataType,
  isParsedNoahXml,
  parseNoahXmlToJson,
} from '../sunoNoahXmlDecode'

const TONE = {
  StimulusFrequency: 1000,
  StimulusLevel: 40,
  TonePointStatus: 'Normal',
  Masked: false,
}

function himsa(standard: Record<string, unknown>) {
  return { HIMSAAudiometricStandard: { '@Version': '500', ...standard } }
}

describe('HIMSA projection edges', () => {
  it('maps speech, PTA, masking-inferred tones, and a non-record section', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: [
          'skip-me',
          { EarSide: 'Left', TonePoints: [{ StimulusFrequency: 500 }] },
          {
            earSide: 'Left',
            AudMeasurementConditions: {
              stimulusSignalOutput: 'InsertPhoneLeft',
              HearingInstrument_1_Condition: 'AIDED',
            },
            TonePoint: [
              null,
              { StimulusFrequency: 'nope', StimulusLevel: 10 },
              {
                Frequency: 2000,
                Level: 15,
                MaskingFrequency: 2000,
                MaskingDBLevel: 40,
              },
            ],
          },
        ],
        SpeechDiscriminationAudiogram: {
          EarSide: 'Right',
          SpeechDiscriminationPoints: [
            { ScorePercent: 80 },
            { TonePointStatus: 'Normal' },
            { StimulusLevel: 'bad' },
            'skip',
          ],
        },
        SpeechReceptionThresholdAudiogram: [
          'skip',
          {
            AudMeasurementConditions: { EarSide: 'Left', HACondition: 1 },
            SpeechReceptionPoints: [{ Level: 25, SpeechPointStatus: 'Heard' }],
          },
        ],
        FrequenciesUsedForToneAverage: {
          leftEar1: [500, '1000', 'nope'],
          RightEar1: [2000],
        },
        UncomfortableLevel: { EarSide: 'Left', TonePoints: [TONE] },
      }),
      'unknown',
    )
    expect(projected?.ears.length).toBeGreaterThan(0)
    expect(projected?.speechDiscrimination?.[0]?.points[0]?.scorePercent).toBe(80)
    expect(projected?.speechReception?.[0]?.points[0]?.status).toBe('Heard')
    expect(projected?.ptaAverages?.left?.length).toBeGreaterThan(0)
    expect(projected?.ptaAverages?.right).toEqual([2000])
    expect(earFromHimsaSide('binaural', 'left')).toBe('left')
    expect(earFromHimsaSide(1, 'right')).toBe('right')
    expect(
      earSideFromAudMeasurementConditions(
        { stimulusSignalOutput: 'Bone', earSide: 'Right' },
        'left',
      ),
    ).toBe('right')
    expect(earSideFromAudMeasurementConditions(null, 'left')).toBe('left')
  })

  it('projects REM curves, a singular target, tympanometry, speech, and usage', () => {
    const rems = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          RealEarData: {
            EarSide: 'Left',
            Targets: [
              'skip',
              { SignalLevel: 65, Target: [{ TargetFrequency: 1000, TargetGain: 10 }] },
            ],
            RealEarUnaidedResponse: {
              MeasurementConditions: { SignalLevel: 65 },
              Point: [{ Frequency: 1000, Input: 50, Output: 60 }],
            },
            RealEarAidedResponse: [{ Point: [{ Frequency: 1000, Output: 70 }] }, 'skip'],
            RealEarOccludedResponse: { Point: [{ Frequency: 1000, Input: 40 }] },
            RealEarInsertionResponse: {
              Point: [
                { Frequency: 1000, TargetGain: 5 },
                { Frequency: 1000, Output: 12 },
              ],
            },
            RealEarOtherResponse: {
              Point: [{ Frequency: 'nope' }, { Frequency: 1500, Level: 9 }],
            },
          },
          MeasurementConditions: { SignalLevel: 65 },
        },
      },
      'unknown',
    )
    expect(rems?.curves.map((c) => c.kind)).toEqual([
      'unaided',
      'aided',
      'occluded',
      'insertion',
      'other',
    ])
    expect(rems?.targetSpl?.length).toBeGreaterThan(0)
    expect(rems?.targetMode).toBe('gain')

    const singular = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          RealEarData: {
            Target: [{ Frequency: 1000, Gain: 8 }, null],
            MeasurementConditions: { SignalLevel: 65 },
          },
        },
      },
      'right',
    )
    expect(singular?.targetGains).toEqual([{ frequencyHz: 1000, levelDb: 8 }])
    expect(singular?.curves).toEqual([])
    expect(projectRemsFromHimsa({ HIMSARemStandard: { RealEarData: {} } }, 'left')).toBeNull()
    expect(projectRemsFromHimsa({}, 'left')).toBeNull()

    const tymp = projectTympFromHimsa(
      {
        HIMSAAdmittanceStandard: {
          AdmittanceTest: {
            EarSide: 'Left',
            Compliance: 0.4,
            Reflex: [
              'skip',
              { StimulusFrequency: 1000, StimulusLevel: 85, ReflexPresent: 'true' },
              { Frequency: 'nope', Level: 10 },
            ],
          },
        },
      },
      'unknown',
    )
    expect(tymp?.reflexes).toEqual([{ frequencyHz: 1000, levelDb: 85, present: true }])
    expect(tymp?.earSide).toBe('left')
    expect(tymp?.noahStandardVersion).toBe('501')
    expect(
      projectTympFromHimsa(
        {
          AcousticImpedanceCompleteMeasurement: { '@Version': '502', TympanogramTest: { Peak: 1 } },
        },
        'right',
      )?.noahStandardVersion,
    ).toBe('502')
    expect(projectTympFromHimsa({ AdmittanceStandard: 'nope' }, 'left')).toBeNull()
    expect(projectTympFromHimsa({ AdmittanceStandard: {} }, 'left')).toBeNull()

    const speech = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          TestType: 'QuickSIN',
          EarSide: 'Right',
          DeviceIdentifier: { a_DeviceName: 'Demo', a_DeviceModel: '1', a_SerialNumber: 'SN' },
          QuickSIN_Trace: { List: [{ SNRLoss: 4 }], Material: 'sentences' },
        },
      },
      'unknown',
      null,
    )
    expect(speech.examType).toBe('quick_sin')
    expect(speech.payloadStatus).toBe('complete')
    expect(speech.device?.serialNumber).toBe('SN')

    const fromHimsa = projectSpchFromVendor(
      himsa({
        SpeechDiscriminationAudiogram: {
          EarSide: 'Left',
          SpeechDiscriminationPoints: [{ StimulusLevel: 70, ScorePercent: 88 }],
        },
      }),
      'unknown',
      'speech test',
    )
    expect(fromHimsa.payloadStatus).toBe('complete')
    expect(fromHimsa.sections?.length).toBe(1)
    expect(projectSpchFromHimsaAudiogram(null, 'left')).toBeNull()
    expect(projectSpchFromHimsaAudiogram({}, 'left')).toBeNull()
    expect(projectSpchFromVendor(null, 'left', null).payloadStatus).toBe('metadata_only')

    const usage = projectUslgFromMetadata(null, {
      HoursWorn: 3,
      PercentUse: 40,
      HearingInstrumentSelection: { InstrumentTypeName: 'Aid', SerialNumber: 'U-1' },
    })
    expect(usage.payloadStatus).toBe('complete')
    expect(usage.device?.serialNumber).toBe('U-1')
    expect(projectUslgFromMetadata('log', {}).payloadStatus).toBe('metadata_only')
    expect(projectUslgFromMetadata('log', { note: 'plain' }).payloadStatus).toBe('metadata_only')

    expect(extractSerialFromMeasureData({ audiometer: { serialNumber: 'A' } })).toBe('A')
    expect(extractSerialFromMeasureData({ device: { serialNumber: 'S' } })).toBe('S')
    expect(extractSerialFromMeasureData({})).toBeNull()
    expect(isAidedMeasure({}, 'REMS')).toBe(true)
    expect(isAidedMeasure({}, 'USLG')).toBe(true)
    expect(isAidedMeasure({ ears: [{ hearingInstrumentCondition: 'AIDED' }] }, 'AUDG')).toBe(true)
    expect(isAidedMeasure({ ears: [{ hearingInstrumentCondition: 'UNAIDED' }] }, 'AUDG')).toBe(
      false,
    )
    expect(isAidedMeasure({}, 'TYMP')).toBe(false)
  })

  it('reads device names, an empty aided condition, and a usage row without a product', () => {
    const named = projectSpchFromVendor(
      {
        QuickSIN_Trace: {
          EarSide: 'Left',
          DeviceIdentifier: { DeviceName: 'DemoAid', DeviceModel: 'M', SerialNumber: 'Q-1' },
          List: [{ SNRLoss: 3 }],
          Material: 'sentences',
        },
      },
      'unknown',
      'QuickSIN list',
    )
    expect(named.examType).toBe('quick_sin')
    expect(named.device).toEqual({ make: 'DemoAid', model: 'M', serialNumber: 'Q-1' })

    const unnamed = projectSpchFromVendor(
      { EarSide: 'Right', DeviceIdentifier: { a_Side: 'Right' } },
      'unknown',
      'speech in noise',
    )
    expect(unnamed.examType).toBe('speech_audiometry')
    expect(unnamed.device).toBeUndefined()

    const selection = projectUslgFromMetadata('log', { HearingInstrumentSelection: { note: 1 } })
    expect(selection.device).toEqual({ productName: undefined, serialNumber: undefined })
    expect(selection.payloadStatus).toBe('complete')
    expect(isAidedMeasure({ ears: [{ hearingInstrumentCondition: '   ' }] }, 'AUDG')).toBe(false)
    expect(isAidedMeasure({}, 'AUDG')).toBe(false)
    expect(extractSerialFromMeasureData({ device: {} })).toBeNull()
  })
})

describe('private audiogram edges', () => {
  const privateXml = {
    Wrapper: {
      PuretoneAudiometryExam: {
        DeviceCalibrationDate: '2024-01-01',
        Traces: {
          PuretoneAudiometry_Trace: [
            'skip',
            {
              Parameters: {
                StimulusOutput: 'AirConductorLeft',
                StimulusSide: 'Left',
                HACondition: 'unaided',
              },
              Points: {
                PuretoneAudiometry_Point: [
                  'skip',
                  {
                    StimulusFrequency: 1000,
                    StimulusDBLevel: 20,
                    Masked: 'true',
                    MaskingDBLevel: 30,
                  },
                  { Frequency: 'nope', Level: 1 },
                  { StimulusFrequency: 2000, StimulusLevel: 25, NoResponse: '1', Masked: '0' },
                ],
              },
            },
            {
              Parameters: { StimulusSide: 'not-a-side' },
              Point: [{ StimulusFrequency: 500, Level: 10 }],
            },
          ],
        },
      },
    },
  }

  it('reads a nested exam, merges ears, and keeps Weber off the score', () => {
    const parsed = projectAudgFromPrivateData(privateXml)
    expect(parsed?.projectionSource).toBe('private_blob')
    expect(parsed?.audiometer?.lastCalibration).toBe('2024-01-01')
    expect(parsed?.ears.length).toBe(2)
    expect(projectAudgFromPrivateData({})).toBeNull()
    expect(projectAudgFromPrivateData({ PuretoneAudiometryExam: { Traces: {} } })).toBeNull()
    expect(
      projectAudgFromPrivateData({
        PrivateDataAudiogram: { PuretoneAudiometryExam: { Traces: 'nope' } },
      }),
    ).toBeNull()
    expect(scoreAudgProjection(null)).toBe(-1)

    const himsaAudg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'unknown',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: true }],
        },
      ],
    }
    const richer: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: true },
            { frequencyHz: 2000, levelDb: 25, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'BC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 15, status: 'Normal', masked: false }],
        },
      ],
      speechDiscrimination: [{ earSide: 'left', points: [] }],
      ptaAverages: { left: [10] },
    }
    const merged = pickBetterAudg(himsaAudg, richer)
    expect(merged.usedPrivate).toBe(true)
    expect(merged.audg?.ears.some((e) => e.stimulusOutput === 'BC')).toBe(true)

    const kept = pickBetterAudg(richer, {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: true, maskingLevelDb: 55 },
          ],
        },
      ],
    })
    expect(kept.audg?.projectionSource).toBe('himsa')
    expect(kept.audg?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(55)
    expect(pickBetterAudg(null, richer).usedPrivate).toBe(true)
    expect(pickBetterAudg(null, null)).toEqual({ audg: null, usedPrivate: false })

    const complete: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'BC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 15, status: 'Normal', masked: true, maskingLevelDb: 40 },
          ],
        },
      ],
      speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 80 }] }],
      speechReception: [{ earSide: 'right', points: [] }],
    }
    expect(shouldEnrichFromPrivateBlob(complete, {})).toBe(false)
    expect(shouldEnrichFromPrivateBlob(complete, { privateBlob: 'blob' })).toBe(false)
    expect(enrichAudgFromPrivateBlob({}, complete).usedPrivate).toBe(false)
    expect(enrichAudgFromPrivateBlob({ privateBlob: '' }, null)).toEqual({
      audg: null,
      usedPrivate: false,
    })
    const xml = `<?xml version="1.0"?><PuretoneAudiometryExam><Traces/></PuretoneAudiometryExam>`
    const enriched = enrichAudgFromPrivateBlob(
      { detail_data: { privateBlob: Buffer.from(xml).toString('base64') } },
      null,
    )
    expect(enriched.usedPrivate).toBe(false)

    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [{ earSide: 'binaural', stimulusOutput: 'AC', tonePoints: [] }],
        speechDiscrimination: [{ earSide: 'right', points: [] }],
      }),
    ).toBe('right')
    expect(
      deriveMeasureEarSideFromAudg({
        noahStandardVersion: '500',
        ears: [{ earSide: 'left', stimulusOutput: 'BC', tonePoints: [] }],
      }),
    ).toBe('left')
  })
})

describe('NOAH XML decode edges', () => {
  it('rejects oversized, doctype, and unusable XML', () => {
    expect(parseNoahXmlToJson('<!DOCTYPE foo><a/>')).toMatchObject({
      status: 'parse_rejected',
      reason: 'doctype',
    })
    expect(parseNoahXmlToJson('x'.repeat(NOAH_ES_PARSE_CAP_BYTES + 1))).toMatchObject({
      status: 'parse_rejected',
      reason: 'over_parse_cap',
    })
    expect(parseNoahXmlToJson('<not-xml')).toMatchObject({
      status: 'parse_rejected',
      reason: 'malformed',
    })
    expect(isParsedNoahXml(parseNoahXmlToJson('<?xml version="1.0"?><root>text</root>'))).toBe(true)
    const withArrays = parseNoahXmlToJson(
      `<?xml version="1.0"?><root><WeberPoint><StimulusFrequency>500</StimulusFrequency></WeberPoint><AdditionalMasking><MaskingLevel>40</MaskingLevel></AdditionalMasking><Note>plain</Note></root>`,
    )
    expect(withArrays).not.toBeNull()
  })

  it('unwraps private-blob actions and legacy detail that cannot be used', () => {
    const inner = parseNoahXmlToJson('<?xml version="1.0"?><HIMSAAudiometricStandard/>')
    expect(inner).not.toBeNull()
    const wrapped = extractInnerDataFromPrivateBlob({
      ArrayOfAction: {
        Action: [
          'skip',
          {
            Data: Buffer.from('<?xml version="1.0"?><Inner><TonePoints/></Inner>').toString(
              'base64',
            ),
          },
        ],
      },
    })
    expect(wrapped).not.toBeNull()
    expect(extractInnerDataFromPrivateBlob({ Action: { data: { TonePoints: [] } } })).toEqual({
      TonePoints: [],
    })
    expect(extractInnerDataFromPrivateBlob({ note: 1 })).toEqual({ note: 1 })
    expect(extractInnerDataFromPrivateBlob({ ArrayOfAction: { Action: [{ Data: '' }] } })).toEqual({
      ArrayOfAction: { Action: [{ Data: '' }] },
    })

    expect(decodeLegacyB64FromDetailData(null)).toBeNull()
    expect(decodeLegacyB64FromDetailData({})).toBeNull()
    expect(
      decodeLegacyB64FromDetailData({ data: { legacyData: { base64EncodedData: '' } } }),
    ).toBeNull()
    expect(
      decodeLegacyB64FromDetailData({ data: { legacyData: { base64EncodedData: '%%%' } } }),
    ).toBeNull()
    expect(decodePrivateBlobString('').document).toBeNull()
    expect(decodePrivateBlobString('%%%').document).toBeNull()

    expect(decodeSunoNoahAction(null).sourceUsed).toBe('metadata_only')
    expect(decodeSunoNoahAction({}, { timeoutMs: -1 }).sourceUsed).toBe('metadata_only')
    const timed = decodeSunoNoahAction(
      {
        decoded_detail_data: { HIMSAAudiometricStandard: { '@Version': '500' } },
        detail_data: { privateBlob: Buffer.from('<a/>').toString('base64') },
      },
      { timeoutMs: -1 },
    )
    expect(timed.normalized).toBeNull()
    expect(decodePrivateBlobFromAction('nope')).toBeNull()
    expect(decodePrivateBlobFromAction({ privateBlob: '' })).toBeNull()
    expect(decodePrivateBlobFromAction({ detail_data: { privateBlob: '' } })).toBeNull()

    expect(extractSunoNoahActionId(null)).toBeNull()
    expect(extractSunoNoahActionId({ id: 12 })).toBe('12')
    expect(extractSunoNoahActionId({ id: '  abc  ' })).toBe('abc')
    expect(extractSunoNoahActionId({ id: '   ' })).toBeNull()
    expect(extractSunoNoahActionId({ id: Number.NaN })).toBeNull()
    expect(extractNoahCanonicalActionId(null)).toBeNull()
    expect(
      extractNoahCanonicalActionId({ action_id: ' 11111111-1111-1111-1111-111111111111 ' }),
    ).toBe('11111111-1111-1111-1111-111111111111')
    expect(extractNoahCanonicalActionId({ action_id: 'nohyphen', id: 4 })).toBe('4')
    expect(extractSunoNoahActionDate(null)).toBeNull()
    expect(extractSunoNoahActionDate({ action_date: '' })).toBeNull()
    expect(extractSunoNoahActionDate({ action_date: 'not-a-date' })).toBeNull()
    expect(extractSunoNoahActionDate({ action_date: '2024-01-02T00:00:00Z' })?.toISOString()).toBe(
      '2024-01-02T00:00:00.000Z',
    )
    expect(extractSunoNoahDataType(null)).toBeNull()
    expect(extractSunoNoahDataType({ data_type: 3 })).toBe(3)
    expect(extractSunoNoahDataType({ data_type: '8' })).toBe(8)
    expect(extractSunoNoahDataType({ data_type: 'nope' })).toBeNull()
    expect(extractSunoNoahDataType({ data_type: Number.NaN })).toBeNull()
  })

  it('stops after legacy detail when the decode budget is already spent', () => {
    const now = vi.spyOn(Date, 'now')
    let ticks = 0
    now.mockImplementation(() => {
      ticks += 1
      return ticks < 3 ? 1_000 : 20_000
    })
    try {
      const legacy = Buffer.from(
        '<?xml version="1.0"?><HIMSAAudiometricStandard><TonePoints/></HIMSAAudiometricStandard>',
      ).toString('base64')
      const timed = decodeSunoNoahAction(
        {
          decoded_detail_data: { HIMSAAudiometricStandard: { '@Version': '500' } },
          detail_data: { data: { legacyData: { base64EncodedData: legacy } } },
        },
        { timeoutMs: 5 },
      )
      expect(timed.sourceUsed).toBe('decoded_detail_data+legacy_b64')
      expect(timed.normalized).not.toBeNull()
    } finally {
      now.mockRestore()
    }

    const blob = Buffer.from(
      '<?xml version="1.0"?><Inner><TonePoints><StimulusFrequency>500</StimulusFrequency></TonePoints></Inner>',
    ).toString('base64')
    expect(decodeSunoNoahAction({ privateBlob: blob }).sourceUsed).toBe('private_blob')
    expect(decodePrivateBlobFromAction({ privateBlob: blob })).not.toBeNull()
    expect(extractInnerDataFromPrivateBlob({ ArrayOfAction: {} })).toEqual({ ArrayOfAction: {} })
    expect(
      extractInnerDataFromPrivateBlob({ arrayOfAction: { action: { Data: { Note: 'x' } } } }),
    ).toEqual({
      Note: 'x',
    })
  })
})
