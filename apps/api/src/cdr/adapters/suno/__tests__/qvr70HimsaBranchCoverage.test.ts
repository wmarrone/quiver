import { describe, expect, it } from 'vitest'
import type { UnrecognizedTokenLog } from '../stimulusSignalOutput'
import {
  earFromHimsaSide,
  earSideFromAudMeasurementConditions,
  extractSerialFromMeasureData,
  isAidedHearingInstrumentCondition,
  isAidedMeasure,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectSpchFromHimsaAudiogram,
  projectSpchFromVendor,
  projectTympFromHimsa,
  projectUslgFromMetadata,
} from '../sunoNoahHimsaProjections'

describe('HIMSA projection branches', () => {
  it('rejects empty documents and non-records', () => {
    expect(projectAudgFromHimsa({}, 'left')).toBeNull()
    expect(projectAudgFromHimsa({ HIMSAAudiometricStandard: [] }, 'left')).toBeNull()
    expect(
      projectAudgFromHimsa(
        { HIMSAAudiometricStandard: { ToneThresholdAudiogram: { TonePoints: [] } } },
        'left',
      ),
    ).toBeNull()
    expect(projectRemsFromHimsa({}, 'left')).toBeNull()
    expect(projectRemsFromHimsa({ HIMSARemStandard: { '@Version': 1 } }, 'right')).toBeNull()
    expect(projectTympFromHimsa({}, 'left')).toBeNull()
    expect(
      projectTympFromHimsa({ AdmittanceStandard: { TympanogramTest: null } }, 'left'),
    ).toBeNull()
    expect(projectSpchFromHimsaAudiogram(null, 'left')).toBeNull()
    expect(projectSpchFromHimsaAudiogram({}, 'left')).toBeNull()
  })

  it('maps tone, speech, PTA, and audiometer aliases', () => {
    const unrecognized: UnrecognizedTokenLog[] = []
    const audg = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          ToneNotes: {
            AudiometerMakeModel: 12,
            AudiometerSerialNumber: { nope: true },
            AudiometerLastCalibration: '2024-01-01',
          },
          ToneThresholdAudiogram: [
            'skip-me',
            {
              earSide: 'Left',
              TonePoint: [
                'skip',
                { Frequency: 'nope' },
                { StimulusFrequency: '1000', TonePointStatus: 'CouldNotTest' },
                {
                  StimulusFrequency: '2000',
                  Level: '40',
                  TonePointStatus: 'Normal',
                  Masked: '1',
                  MaskingDBLevel: '55',
                },
                {
                  StimulusFrequency: '4000',
                  StimulusLevel: '50',
                  TonePointStatus: 'Normal',
                  MaskingFrequency: '4000',
                },
              ],
            },
            { EarSide: 'Right', TonePoints: [] },
          ],
          SpeechDiscriminationAudiogram: [
            'skip',
            {
              SpeechDiscriminationPoints: [
                'skip',
                {},
                { Level: '70', SpeechPointStatus: 'Normal' },
                { ScorePercent: '88' },
                { TonePointStatus: 'DidNotTest' },
              ],
            },
            { EarSide: 'Left', SpeechDiscriminationPoints: [] },
          ],
          SpeechReceptionThresholdAudiogram: {
            EarSide: 'Right',
            AudMeasurementConditions: { stimulusSignalOutput: 'InsertPhoneRight' },
            SpeechReceptionPoints: [{ StimulusLevel: '25' }],
          },
          UncomfortableLevel: {
            EarSide: 'Left',
            AudMeasurementConditions: { EarSide: 'Left' },
            TonePoints: [
              { StimulusFrequency: '1000', StimulusLevel: '90', TonePointStatus: 'Normal' },
            ],
          },
          FrequenciesUsedForToneAverage: { leftEar1: ['500', 'nope'], RightEar1: [] },
        },
      },
      'unknown',
      (event) => unrecognized.push(event),
    )
    expect(audg?.noahStandardVersion).toBe('500')
    expect(audg?.audiometer?.lastCalibration).toBe('2024-01-01')
    expect(audg?.audiometer?.makeModel).toBeUndefined()
    expect(audg?.ears.length).toBeGreaterThan(0)
    expect(audg?.speechDiscrimination?.[0]?.points.length).toBe(3)
    expect(audg?.speechReception?.[0]?.earSide).toBe('right')
    expect(audg?.ptaAverages?.left).toEqual([500])
    expect(audg?.ptaAverages?.right).toBeUndefined()
    expect(unrecognized.length).toBeGreaterThanOrEqual(0)

    const bothEmpty = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          FrequenciesUsedForToneAverage: { LeftEar1: [], rightEar1: ['1000'] },
        },
      },
      'left',
    )
    expect(bothEmpty).toBeNull()

    const rightOnly = projectAudgFromHimsa(
      {
        HIMSAAudiometricStandard: {
          '@Version': '501',
          ToneThresholdAudiogram: {
            AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
            HearingInstrumentCondition: 4,
            TonePoints: [
              {
                StimulusFrequency: '500',
                StimulusLevel: '10',
                TonePointStatus: 'Normal',
                Masked: '0',
              },
            ],
          },
          FrequenciesUsedForToneAverage: {},
        },
      },
      'right',
    )
    expect(rightOnly?.ears[0]?.earSide).toBe('left')
    expect(rightOnly?.ptaAverages).toBeUndefined()
  })

  it('projects REM targets and curve aliases', () => {
    const empty = projectRemsFromHimsa(
      { HIMSARemStandard: { RealEarData: { EarSide: 'Left' } } },
      'unknown',
    )
    expect(empty).toBeNull()

    const fromTarget = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          RealEarData: {
            EarSide: 'binaural',
            Target: [{ Frequency: '1000', Gain: '12' }, 'skip', { StimulusFrequency: 'nope' }],
            RealEarUnaidedResponse: {
              Point: [{ Frequency: '1000', Input: '50', Output: '54' }, { TargetGain: 1 }],
            },
            RealEarOccludedResponse: {
              MeasurementConditions: { SignalLevel: '65' },
              Point: [{ StimulusFrequency: '2000', StimulusLevel: '60' }],
            },
            RealEarInsertionGain: { Point: [{ Frequency: '500', Level: '3' }] },
            RealEarOther: 'skip',
          },
          MeasurementConditions: { Coupler: '2cc' },
        },
      },
      'left',
    )
    expect(fromTarget?.earSide).toBe('left')
    expect(fromTarget?.targetGains?.length).toBe(1)
    expect(fromTarget?.curves.map((c) => c.kind).sort()).toEqual([
      'insertion',
      'occluded',
      'unaided',
    ])
    expect(fromTarget?.measurementConditions).toEqual({ Coupler: '2cc' })

    const nested = projectRemsFromHimsa(
      {
        HIMSARemStandard: {
          '@Version': '502',
          RealEarData: {
            Targets: [
              'skip',
              { SignalLevel: '65', Target: { TargetFrequency: '1000', TargetGain: '8' } },
            ],
            RealEarAidedResponse: {
              Point: [{ Frequency: '1000', Input: '40' }, { Frequency: 'nope' }],
            },
            MeasurementConditions: { Probe: 'on' },
          },
        },
      },
      'right',
    )
    expect(nested?.targetMode).toBe('gain')
    expect(nested?.curves[0]?.points[0]?.inputDb).toBe(40)
    expect(nested?.measurementConditions).toEqual({ Probe: 'on' })
  })

  it('projects tympanometry from each standard name', () => {
    const tymp = projectTympFromHimsa(
      {
        AcousticImpedanceCompleteMeasurement: {
          TympanogramTest: {
            EarSide: 'Right',
            Peak: 1,
            Reflex: [
              'skip',
              { StimulusFrequency: '1000', StimulusLevel: '90', ReflexPresent: 'true' },
              {},
            ],
          },
        },
      },
      'left',
    )
    expect(tymp?.earSide).toBe('right')
    expect(tymp?.reflexes).toHaveLength(1)
    expect(tymp?.reflexes?.[0]?.present).toBe(true)

    const admittance = projectTympFromHimsa(
      {
        HIMSAAdmittanceStandard: {
          '@Version': '501',
          AdmittanceTest: {
            EarSide: 'Left',
            Reflex: { Frequency: '500', Level: '80', Present: '0' },
          },
        },
      },
      'unknown',
    )
    expect(admittance?.reflexes?.[0]?.present).toBe(false)
    expect(
      projectTympFromHimsa({ AdmittanceStandard: { TympanogramTest: { EarSide: 1 } } }, 'left')
        ?.reflexes,
    ).toBeUndefined()
  })

  it('projects speech from vendor roots and HIMSA sections', () => {
    expect(projectSpchFromVendor(null, 'left', null).examType).toBe('unknown')
    expect(projectSpchFromVendor(null, 'left', 'Speech audiometry').examType).toBe(
      'speech_audiometry',
    )

    const quick = projectSpchFromVendor(
      {
        QuickSIN_Trace: {
          EarSide: 'Left',
          Exam: {},
          DeviceIdentifier: { a_Side: 'Right', a_DeviceName: 'Box' },
        },
      },
      'unknown',
      'quicksin',
    )
    expect(quick.examType).toBe('quick_sin')
    expect(quick.device?.make).toBe('Box')

    const named = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          TestType: 'QuickSIN',
          DeviceIdentifier: { DeviceName: 'Etymotic', DeviceModel: 'QS', SerialNumber: 'SN' },
        },
      },
      'right',
      'other',
    )
    expect(named.device).toMatchObject({ make: 'Etymotic', model: 'QS', serialNumber: 'SN' })

    const aliases = projectSpchFromVendor(
      {
        OtherMeasurementData: {
          DeviceIdentifier: { a_DeviceModel: 'M', a_SerialNumber: 'S' },
        },
      },
      'left',
      'quicksin list',
    )
    expect(aliases.device).toMatchObject({ model: 'M', serialNumber: 'S' })

    const himsaSpeech = projectSpchFromVendor(
      {
        HIMSAAudiometricStandard: {
          SpeechDiscriminationAudiogram: {
            EarSide: 'Left',
            SpeechDiscriminationPoints: [{ ScorePercent: '90' }],
          },
        },
      },
      'right',
      null,
    )
    expect(himsaSpeech.payloadStatus).toBe('complete')
    expect(himsaSpeech.earSide).toBe('left')
    expect(himsaSpeech.sections?.length).toBe(1)

    const fallbackEar = projectSpchFromHimsaAudiogram(
      {
        HIMSAAudiometricStandard: {
          SpeechReceptionThresholdAudiogram: {
            SpeechReceptionPoints: [{ StimulusLevel: '20' }],
          },
        },
      },
      'right',
    )
    expect(fallbackEar?.earSide).toBe('right')

    expect(
      projectSpchFromHimsaAudiogram(
        {
          HIMSAAudiometricStandard: {
            SpeechDiscriminationAudiogram: { SpeechDiscriminationPoints: [] },
          },
        },
        'left',
      ),
    ).toBeNull()
  })

  it('projects usage metadata and aided serials', () => {
    expect(projectUslgFromMetadata(null, null).description).toBe('Instrument logging data')
    expect(projectUslgFromMetadata('Log', {}).payloadStatus).toBe('metadata_only')
    const complete = projectUslgFromMetadata('Log', {
      WearHours: 8,
      UsePercent: 90,
      HearingInstrumentSelection: { InstrumentTypeName: 'RIC', SerialNumber: 'U-1' },
    })
    expect(complete.payloadStatus).toBe('complete')
    expect(complete.usage).toMatchObject({ WearHours: 8, UsePercent: 90 })
    expect(complete.device?.serialNumber).toBe('U-1')

    const deviceOnly = projectUslgFromMetadata('Log', {
      HearingInstrumentSelection: { InstrumentTypeName: 1, SerialNumber: 2 },
    })
    expect(deviceOnly.payloadStatus).toBe('complete')
    expect(deviceOnly.usage).toBeUndefined()

    expect(isAidedHearingInstrumentCondition('')).toBe(false)
    expect(isAidedHearingInstrumentCondition(1)).toBe(false)
    expect(extractSerialFromMeasureData({ audiometer: { serialNumber: 'A' } })).toBe('A')
    expect(extractSerialFromMeasureData({ device: { serialNumber: 'S' } })).toBe('S')
    expect(extractSerialFromMeasureData({})).toBeNull()
    expect(isAidedMeasure({}, 'REMS')).toBe(true)
    expect(isAidedMeasure({}, 'USLG')).toBe(true)
    expect(isAidedMeasure({ ears: [{ hearingInstrumentCondition: 'AIDED' }] }, 'AUDG')).toBe(true)
    expect(isAidedMeasure({}, 'AUDG')).toBe(false)
    expect(isAidedMeasure({}, 'TYMP')).toBe(false)
    expect(earFromHimsaSide(1, 'left')).toBe('left')
    expect(earSideFromAudMeasurementConditions(null, 'right')).toBe('right')
    expect(
      earSideFromAudMeasurementConditions({ stimulusSignalOutput: 'InsertPhoneLeft' }, 'right'),
    ).toBe('left')
  })
})
