import { describe, expect, it, vi } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { extractAsiMeasurements } from '../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../services/bullseye/bullseyeMeasureExtract'
import { mapWeberAndAdditionalMasking, retainHimsaWeberAndMasking } from '../audgWeberMasking'
import {
  deriveMeasureEarSideFromAudg,
  pickBetterAudg,
  scoreAudgProjection,
  shouldEnrichFromPrivateBlob,
} from '../sunoNoahPrivateAudiogramProjections'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { isParsedNoahXml, parseNoahXmlToJson } from '../sunoNoahXmlDecode'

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

const TONE_POINT = {
  StimulusFrequency: 1000,
  StimulusLevel: 40,
  TonePointStatus: 'Normal',
  Masked: true,
  MaskingLevel: 30,
}

function himsa(standard: Record<string, unknown>): Record<string, unknown> {
  return { HIMSAAudiometricStandard: { '@Version': '500', ...standard } }
}

function toneEar(stimulus: string | null, extra: Record<string, unknown> = {}) {
  const conditions = stimulus == null ? null : { StimulusSignalOutput: stimulus, ...extra }
  return {
    EarSide: 'Left',
    ...(conditions != null ? { AudMeasurementConditions: conditions } : {}),
    TonePoints: [TONE_POINT],
  }
}

describe('Weber and AdditionalMasking', () => {
  it('a masker with no stimulus value stays unset', () => {
    const cases: Array<Record<string, unknown> | null> = [
      null,
      {},
      { StimulusSignalOutput: '' },
      { StimulusSignalOutput: '   ' },
    ]
    for (const conditions of cases) {
      const projected = projectAudgFromHimsa(
        himsa({
          AdditionalMasking: {
            ...(conditions != null ? { AudMeasurementConditions: conditions } : {}),
            StimulusFrequency: 2000,
            MaskingLevel: 55,
            StimulusLevel: 10,
          },
        }),
        'unknown',
      )
      expect(projected?.additionalMasking).toEqual([{ frequencyHz: 2000, maskingLevelDb: 55 }])
      const point = projected!.additionalMasking![0]!
      expect(point).not.toHaveProperty('stimulusOutput')
      expect(point).not.toHaveProperty('earSide')
      expect(point).not.toHaveProperty('transducer')
      expect(point.maskingLevelDb).not.toBe(10)
    }
  })

  it('keeps a tone point masking level when AdditionalMasking uses a different level', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: toneEar('AirConductorLeft'),
        AdditionalMasking: {
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
          TonePoints: [{ StimulusFrequency: 1000, MaskingLevel: 70, StimulusLevel: 15 }],
        },
      }),
      'unknown',
    )
    expect(projected?.ears[0]?.tonePoints[0]).toMatchObject({
      frequencyHz: 1000,
      levelDb: 40,
      masked: true,
      maskingLevelDb: 30,
    })
    expect(projected?.additionalMasking).toEqual([
      {
        frequencyHz: 1000,
        maskingLevelDb: 70,
        stimulusOutput: 'AC',
        earSide: 'right',
        transducer: 'insert',
      },
    ])
  })

  it('stores Weber earSide binaural when conditions say BoneConductorLeft', () => {
    const onUnrecognized = vi.fn()
    const projected = projectAudgFromHimsa(
      himsa({
        Weber: {
          AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorLeft' },
          TonePoints: [
            { StimulusFrequency: 500, WeberValue: 'Right' },
            { StimulusFrequency: 'not-a-frequency', WeberValue: 'Left' },
            'skip-me',
          ],
        },
      }),
      'left',
      onUnrecognized,
    )
    expect(projected?.ears).toEqual([])
    expect(projected?.weber).toEqual({
      earSide: 'binaural',
      transducer: 'bone',
      points: [{ frequencyHz: 500, lateralization: 'right' }],
    })
    expect(onUnrecognized).not.toHaveBeenCalled()
    expect(deriveMeasureEarSideFromAudg(projected!)).toBe('unknown')
  })

  it('maps Acoustic and a token that merely contains left to unknown', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        Weber: {
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
          WeberPoint: [
            { StimulusFrequency: 250, WeberValue: 'Acoustic' },
            { StimulusFrequency: 500, WeberValue: '', WeberLocation: 'Left' },
            { StimulusFrequency: 750, Lateralization: 'left ear' },
            { StimulusFrequency: 1500, WeberLocation: 'Center' },
            { StimulusFrequency: 3000, WeberValue: '  MiDdLe  ' },
            { StimulusFrequency: 4000, WeberValue: 'Binaural' },
            { StimulusFrequency: 6000, WeberValue: 1 },
            { StimulusFrequency: 8000 },
          ],
        },
      },
      onUnrecognized,
    )
    expect(mapped.weber?.earSide).toBe('binaural')
    expect(mapped.weber?.transducer).toBe('headphone')
    expect(mapped.weber?.points.map((point) => point.lateralization)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'midline',
      'midline',
      'unknown',
      'unknown',
      'unknown',
    ])
    expect(onUnrecognized).not.toHaveBeenCalled()
  })

  it('zips parallel Weber lists and drops an unequal pair', () => {
    const zipped = mapWeberAndAdditionalMasking({
      weber: {
        StimulusFrequency: [500, 1000],
        WeberValue: ['Left', 'Midline'],
      },
    })
    expect(zipped.weber).toEqual({
      earSide: 'binaural',
      points: [
        { frequencyHz: 500, lateralization: 'left' },
        { frequencyHz: 1000, lateralization: 'midline' },
      ],
    })

    const unequal = mapWeberAndAdditionalMasking({
      Weber: { StimulusFrequency: [500, 1000], WeberValue: ['Left'] },
    })
    expect(unequal.weber).toBeUndefined()

    const skippedFrequency = mapWeberAndAdditionalMasking({
      Weber: {
        StimulusFrequency: [500, 'nope'],
        Lateralization: ['Right', 'Middle'],
      },
    })
    expect(skippedFrequency.weber?.points).toEqual([{ frequencyHz: 500, lateralization: 'right' }])

    const weberPoints = mapWeberAndAdditionalMasking({
      Weber: {
        WeberPoints: { StimulusFrequency: 250, WeberValue: 'Left' },
      },
    })
    expect(weberPoints.weber?.points).toEqual([{ frequencyHz: 250, lateralization: 'left' }])
  })

  it('omits weber when a section has no usable points', () => {
    expect(
      mapWeberAndAdditionalMasking({
        Weber: [{ AudMeasurementConditions: { StimulusSignalOutput: 'FreeFieldLeft' } }, 'nope'],
      }).weber,
    ).toBeUndefined()
    expect(mapWeberAndAdditionalMasking({}).weber).toBeUndefined()
    expect(mapWeberAndAdditionalMasking({ Weber: null }).weber).toBeUndefined()
  })

  it('takes the transducer from the first Weber section that has one', () => {
    const mapped = mapWeberAndAdditionalMasking({
      Weber: [
        {
          AudMeasurementConditions: { StimulusSignalOutput: '   ' },
          TonePoints: [{ StimulusFrequency: 500, WeberValue: 'Left' }],
        },
        {
          AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorRight' },
          TonePoints: [{ StimulusFrequency: 1000, Lateralization: 'Right' }],
        },
        {
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneLeft' },
          TonePoints: [{ StimulusFrequency: 2000, WeberValue: 'Left' }],
        },
      ],
    })
    expect(mapped.weber?.transducer).toBe('bone')
    expect(mapped.weber?.points).toHaveLength(3)
    expect(mapped.weber?.earSide).toBe('binaural')
  })

  it('reads AdditionalMasking aliases and drops a point that has only StimulusLevel', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        additionalMasking: [
          {
            AudMeasurementConditions: { stimulusSignalOutput: 'BC' },
            TonePoint: { MaskingFrequency: 750, MaskingDBLevel: 35, StimulusLevel: 90 },
          },
          {
            AudMeasurementConditions: { StimulusSignalOutput: 'Acoustic\n' },
            StimulusFrequency: 2000,
            StimulusLevel: 15,
          },
          'skip-me',
        ],
      },
      onUnrecognized,
    )
    expect(mapped.additionalMasking).toEqual([
      { frequencyHz: 750, maskingLevelDb: 35, stimulusOutput: 'BC' },
    ])
    expect(onUnrecognized).toHaveBeenCalledTimes(1)
    const event = onUnrecognized.mock.calls[0]?.[0]
    expect(event).toEqual({ field: 'StimulusSignalOutput', token: 'Acoustic' })
    expect(event?.token).not.toContain('\n')
  })

  it('omits additionalMasking when no point has a frequency and a masking level', () => {
    expect(
      mapWeberAndAdditionalMasking({
        AdditionalMasking: { StimulusFrequency: 1000, StimulusLevel: 40 },
      }).additionalMasking,
    ).toBeUndefined()
    expect(
      mapWeberAndAdditionalMasking({ additionalMasking: null }).additionalMasking,
    ).toBeUndefined()
  })

  it('leaves Bullseye, ASI, and the measure ear unchanged by the new keys', () => {
    const plain = projectAudgFromHimsa(
      himsa({ ToneThresholdAudiogram: toneEar('AirConductorLeft') }),
      'unknown',
    )!
    const enriched = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: toneEar('AirConductorLeft'),
        Weber: {
          AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorLeft' },
          TonePoints: [{ StimulusFrequency: 500, WeberValue: 'Left' }],
        },
        AdditionalMasking: {
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneLeft' },
          MaskingFrequency: 1000,
          MaskingLevel: 45,
        },
      }),
      'unknown',
    )!
    expect(extractBullseyeMeasurements(plain, [MINIMAL_REMS])).toEqual(
      extractBullseyeMeasurements(enriched, [MINIMAL_REMS]),
    )
    expect(extractAsiMeasurements(plain, [])).toEqual(extractAsiMeasurements(enriched, []))
    expect(deriveMeasureEarSideFromAudg(plain)).toBe('left')
    expect(deriveMeasureEarSideFromAudg(enriched)).toBe('left')
    expect(scoreAudgProjection(plain)).toBe(scoreAudgProjection(enriched))
  })

  it('omits both keys when the record has neither element', () => {
    const projected = projectAudgFromHimsa(
      himsa({ ToneThresholdAudiogram: toneEar('AirConductorRight') }),
      'unknown',
    )
    expect(projected).not.toHaveProperty('weber')
    expect(projected).not.toHaveProperty('additionalMasking')
    expect(
      projectAudgFromHimsa(himsa({ SupplementaryData: 'SYNTHETIC-SUPPLEMENTARY' }), 'unknown'),
    ).toBeNull()
  })

  it('keeps SupplementaryData text off the parsed object', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: toneEar('AirConductorLeft'),
        SupplementaryData: 'SYNTHETIC-SUPPLEMENTARY',
      }),
      'unknown',
    )
    expect(JSON.stringify(projected)).not.toContain('SYNTHETIC-SUPPLEMENTARY')
    expect(projected).not.toHaveProperty('supplementaryData')
  })

  it('parses one WeberPoint and many AdditionalMasking sections as arrays', () => {
    const xml = `<?xml version="1.0"?>
<HIMSAAudiometricStandard Version="500">
  <ToneThresholdAudiogram>
    <AudMeasurementConditions>
      <StimulusSignalOutput>AirConductorLeft</StimulusSignalOutput>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>1000</StimulusFrequency>
      <StimulusLevel>40</StimulusLevel>
      <TonePointStatus>Normal</TonePointStatus>
      <Masked>false</Masked>
    </TonePoints>
  </ToneThresholdAudiogram>
  <Weber>
    <AudMeasurementConditions>
      <StimulusSignalOutput>BoneConductorLeft</StimulusSignalOutput>
    </AudMeasurementConditions>
    <WeberPoint>
      <StimulusFrequency>500</StimulusFrequency>
      <WeberValue>Left</WeberValue>
    </WeberPoint>
  </Weber>
  <AdditionalMasking>
    <AudMeasurementConditions>
      <StimulusSignalOutput>InsertPhoneRight</StimulusSignalOutput>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>1000</StimulusFrequency>
      <MaskingLevel>55</MaskingLevel>
    </TonePoints>
  </AdditionalMasking>
  <AdditionalMasking>
    <StimulusFrequency>2000</StimulusFrequency>
    <MaskingDBLevel>60</MaskingDBLevel>
  </AdditionalMasking>
  <SupplementaryData>SYNTHETIC-SUPPLEMENTARY</SupplementaryData>
</HIMSAAudiometricStandard>`
    const parsed = parseNoahXmlToJson(xml)
    expect(isParsedNoahXml(parsed)).toBe(true)
    if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
    const standard = parsed.document.HIMSAAudiometricStandard as Record<string, unknown>
    const weber = standard.Weber as Record<string, unknown>
    expect(standard.AdditionalMasking).toEqual([
      {
        AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
        TonePoints: [{ StimulusFrequency: 1000, MaskingLevel: 55 }],
      },
      { StimulusFrequency: 2000, MaskingDBLevel: 60 },
    ])
    expect(weber.WeberPoint).toEqual([{ StimulusFrequency: 500, WeberValue: 'Left' }])
    const projected = projectAudgFromHimsa(parsed.document, 'unknown')
    expect(projected?.weber?.earSide).toBe('binaural')
    expect(projected?.weber?.points).toEqual([{ frequencyHz: 500, lateralization: 'left' }])
    expect(projected?.additionalMasking).toEqual([
      {
        frequencyHz: 1000,
        maskingLevelDb: 55,
        stimulusOutput: 'AC',
        earSide: 'right',
        transducer: 'insert',
      },
      { frequencyHz: 2000, maskingLevelDb: 60 },
    ])
    expect(JSON.stringify(projected)).not.toContain('SYNTHETIC-SUPPLEMENTARY')
  })

  it('parses one WeberPoints element as an array of points and projects it', () => {
    const xml = `<?xml version="1.0"?>
<HIMSAAudiometricStandard Version="500">
  <Weber>
    <WeberPoints>
      <StimulusFrequency>250</StimulusFrequency>
      <WeberValue>Right</WeberValue>
    </WeberPoints>
  </Weber>
</HIMSAAudiometricStandard>`
    const parsed = parseNoahXmlToJson(xml)
    expect(isParsedNoahXml(parsed)).toBe(true)
    if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
    const standard = parsed.document.HIMSAAudiometricStandard as Record<string, unknown>
    const weber = standard.Weber as Record<string, unknown>
    expect(weber.WeberPoints).toEqual([{ StimulusFrequency: 250, WeberValue: 'Right' }])
    expect(weber).not.toHaveProperty('WeberPoint')
    const projected = projectAudgFromHimsa(parsed.document, 'unknown')
    expect(projected?.ears).toEqual([])
    expect(projected?.weber).toEqual({
      earSide: 'binaural',
      points: [{ frequencyHz: 250, lateralization: 'right' }],
    })
    expect(projected?.additionalMasking).toBeUndefined()
  })

  it('keeps HIMSA weber and additionalMasking when the private projection wins', () => {
    const himsaAudg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
      weber: {
        earSide: 'binaural',
        points: [{ frequencyHz: 500, lateralization: 'left' }],
      },
      additionalMasking: [{ frequencyHz: 1000, maskingLevelDb: 40 }],
    }
    const fromPrivate: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'BC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
      speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 80 }] }],
    }
    expect(scoreAudgProjection(fromPrivate)).toBeGreaterThan(scoreAudgProjection(himsaAudg))
    const won = pickBetterAudg(himsaAudg, fromPrivate)
    expect(won.usedPrivate).toBe(true)
    expect(won.audg?.weber).toEqual(himsaAudg.weber)
    expect(won.audg?.additionalMasking).toEqual(himsaAudg.additionalMasking)
    expect(won.audg?.projectionSource).toBeUndefined()

    const privateWeber: AudgDataV1 = {
      ...fromPrivate,
      weber: {
        earSide: 'binaural',
        points: [{ frequencyHz: 250, lateralization: 'midline' }],
      },
    }
    expect(pickBetterAudg(himsaAudg, privateWeber).audg?.weber).toEqual(privateWeber.weber)
    expect(pickBetterAudg(himsaAudg, privateWeber).audg?.additionalMasking).toEqual(
      himsaAudg.additionalMasking,
    )

    const merged = pickBetterAudg(himsaAudg, {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'unknown',
          tonePoints: [],
        },
      ],
    })
    expect(merged.audg?.weber).toEqual(himsaAudg.weber)
    expect(merged.audg?.additionalMasking).toEqual(himsaAudg.additionalMasking)
  })

  it('does not open the private blob because Weber is missing', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'BC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: true, maskingLevelDb: 30 },
          ],
        },
      ],
      speechDiscrimination: [{ earSide: 'left', points: [{ scorePercent: 80 }] }],
    }
    const action = { privateBlob: 'synthetic-blob' }
    expect(shouldEnrichFromPrivateBlob(audg, action)).toBe(false)
    expect(
      shouldEnrichFromPrivateBlob(
        {
          ...audg,
          weber: {
            earSide: 'binaural',
            points: [{ frequencyHz: 500, lateralization: 'unknown' }],
          },
          additionalMasking: [{ frequencyHz: 1000, maskingLevelDb: 30 }],
        },
        action,
      ),
    ).toBe(false)
    expect(retainHimsaWeberAndMasking(audg, null)).toBe(audg)
    expect(retainHimsaWeberAndMasking(audg, { ...audg })).toBe(audg)
    expect(
      retainHimsaWeberAndMasking(audg, {
        ...audg,
        additionalMasking: [{ frequencyHz: 1000, maskingLevelDb: 30 }],
      }).weber,
    ).toBeUndefined()
    expect(
      retainHimsaWeberAndMasking(
        { ...audg, additionalMasking: [{ frequencyHz: 750, maskingLevelDb: 15 }] },
        {
          ...audg,
          weber: {
            earSide: 'binaural',
            points: [{ frequencyHz: 500, lateralization: 'left' }],
          },
        },
      ).additionalMasking?.[0]?.frequencyHz,
    ).toBe(750)
    expect(
      mapWeberAndAdditionalMasking({
        Weber: { StimulusFrequency: null, WeberValue: null },
      }).weber,
    ).toBeUndefined()
    expect(
      mapWeberAndAdditionalMasking({
        Weber: {
          TonePoints: [{ StimulusFrequency: Number.POSITIVE_INFINITY, WeberValue: 'Left' }],
        },
      }).weber,
    ).toBeUndefined()
    expect(
      mapWeberAndAdditionalMasking({
        AdditionalMasking: { TonePoints: [] },
      }).additionalMasking,
    ).toBeUndefined()
    expect(
      mapWeberAndAdditionalMasking({
        AdditionalMasking: { StimulusFrequency: '   ', MaskingLevel: 'nope' },
      }).additionalMasking,
    ).toBeUndefined()
  })

  it('maps format 502 PointStatus without a wrapping Weber or WeberValue', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        WeberPoints: {
          WeberPoint: [
            { StimulusFrequency: 250, PointStatus: 'Left', StimulusLevel: 10 },
            { StimulusFrequency: 500, PointStatus: 'Right' },
            { StimulusFrequency: 1000, PointStatus: 'Center' },
            { StimulusFrequency: 2000, PointStatus: 'AudibleButCantTellWhichSide' },
            { StimulusFrequency: 3000, PointStatus: 'NoResponse' },
            { StimulusFrequency: 4000, PointStatus: 'middle' },
            { StimulusFrequency: 6000, PointStatus: 'midline' },
            { StimulusFrequency: 8000, PointStatus: 'SomethingElse' },
            { StimulusFrequency: 'nope', PointStatus: 'Left' },
          ],
        },
      },
      onUnrecognized,
    )
    expect(mapped.weber).toEqual({
      earSide: 'binaural',
      points: [
        { frequencyHz: 250, lateralization: 'left' },
        { frequencyHz: 500, lateralization: 'right' },
        { frequencyHz: 1000, lateralization: 'midline' },
        { frequencyHz: 2000, lateralization: 'unknown' },
        { frequencyHz: 3000, lateralization: 'unknown' },
        { frequencyHz: 4000, lateralization: 'unknown' },
        { frequencyHz: 6000, lateralization: 'unknown' },
        { frequencyHz: 8000, lateralization: 'unknown' },
      ],
    })
    expect(mapped.weber?.points[0]).not.toHaveProperty('levelDb')
    expect(onUnrecognized).not.toHaveBeenCalled()
  })

  it('keeps a format 502 Weber transducer classified from Signal Output', () => {
    const mapped = mapWeberAndAdditionalMasking({
      WeberPoints: {
        AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorLeft' },
        WeberPoint: { StimulusFrequency: 500, PointStatus: 'Left', StimulusLevel: 40 },
      },
    })
    expect(mapped.weber).toEqual({
      earSide: 'binaural',
      transducer: 'bone',
      points: [{ frequencyHz: 500, lateralization: 'left' }],
    })
  })

  it('does not read PointStatus or AdditionalMaskingLevel on a format 500 tree', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        Weber: { TonePoints: [{ StimulusFrequency: 500, PointStatus: 'Left' }] },
        AdditionalMasking: { StimulusFrequency: 2000, AdditionalMaskingLevel: 55 },
      },
      onUnrecognized,
    )
    expect(mapped.weber?.points).toEqual([{ frequencyHz: 500, lateralization: 'unknown' }])
    expect(mapped.additionalMasking).toBeUndefined()
    expect(onUnrecognized).not.toHaveBeenCalled()
  })

  it('omits both keys when a format 502 record has neither tree', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        '@Version': '502',
        ToneThresholdAudiogram: toneEar('AirConductorLeft'),
      },
      onUnrecognized,
    )
    expect(mapped.weber).toBeUndefined()
    expect(mapped.additionalMasking).toBeUndefined()
    expect(onUnrecognized).not.toHaveBeenCalled()
  })

  it('lists nested additional masking without changing tone or speech maskingLevelDb', () => {
    const onUnrecognized = vi.fn()
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: {
          EarSide: 'Left',
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
          TonePoints: [
            {
              ...TONE_POINT,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 70,
                AdditionalMaskingPointStatus: 'Normal',
              },
            },
          ],
        },
        SpeechDiscriminationAudiogram: {
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
          SpeechDiscriminationPoints: [
            {
              StimulusFrequency: 2000,
              StimulusLevel: 50,
              ScorePercent: 80,
              MaskingLevel: 12,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 35,
                AdditionalMaskingPointStatus: ' normal ',
              },
            },
          ],
        },
      }),
      'unknown',
      onUnrecognized,
    )
    expect(projected?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(30)
    expect(projected?.speechDiscrimination?.[0]?.points[0]?.maskingLevelDb).toBe(12)
    expect(projected?.additionalMasking).toEqual([
      {
        frequencyHz: 1000,
        maskingLevelDb: 70,
        stimulusOutput: 'AC',
        earSide: 'left',
        transducer: 'headphone',
      },
      {
        frequencyHz: 2000,
        maskingLevelDb: 35,
        stimulusOutput: 'AC',
        earSide: 'right',
        transducer: 'insert',
      },
    ])
    expect(onUnrecognized).not.toHaveBeenCalled()
    expect(JSON.stringify(projected)).not.toContain('SupplementaryData')
  })

  it('omits a non-Normal nested point and records the count', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      {
        ToneThresholdAudiogram: {
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
          TonePoints: [
            {
              StimulusFrequency: 750,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 20,
                AdditionalMaskingPointStatus: 'Normal',
              },
            },
            {
              StimulusFrequency: 1000,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 30,
                AdditionalMaskingPointStatus: 'NoResponse',
              },
            },
            {
              StimulusFrequency: 1500,
              AdditionalMaskingPoint: { AdditionalMaskingLevel: 40 },
            },
            {
              StimulusFrequency: 2000,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 50,
                AdditionalMaskingPointStatus: '   ',
              },
            },
          ],
        },
      },
      onUnrecognized,
    )
    expect(mapped.additionalMasking).toEqual([
      {
        frequencyHz: 750,
        maskingLevelDb: 20,
        stimulusOutput: 'AC',
        earSide: 'left',
        transducer: 'headphone',
      },
    ])
    expect(onUnrecognized).toHaveBeenCalledTimes(1)
    expect(onUnrecognized.mock.calls[0]?.[0]).toEqual({
      field: 'AdditionalMasking',
      shape: 'non-normal-status',
      omittedCount: 3,
    })
  })

  it('omits additionalMasking when a nested point also sits under an unwalked parent', () => {
    const onUnrecognized = vi.fn()
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: {
          EarSide: 'Left',
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorLeft' },
          TonePoints: [
            {
              ...TONE_POINT,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 70,
                AdditionalMaskingPointStatus: 'Normal',
              },
            },
          ],
        },
        SpeechReceptionThresholdAudiogram: {
          AudMeasurementConditions: { StimulusSignalOutput: 'AirConductorRight' },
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
      }),
      'unknown',
      onUnrecognized,
    )
    expect(projected?.additionalMasking).toBeUndefined()
    expect(projected?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(30)
    expect(onUnrecognized).toHaveBeenCalledTimes(1)
    expect(onUnrecognized.mock.calls[0]?.[0]).toEqual({
      field: 'AdditionalMasking',
      shape: 'unrecognized',
    })
  })

  it('omits weber and additionalMasking when format 500 and format 502 trees are both present', () => {
    const onUnrecognized = vi.fn()
    const projected = projectAudgFromHimsa(
      himsa({
        ToneThresholdAudiogram: {
          ...toneEar('AirConductorLeft'),
          TonePoints: [
            {
              ...TONE_POINT,
              AdditionalMaskingPoint: {
                AdditionalMaskingLevel: 55,
                AdditionalMaskingPointStatus: 'Normal',
              },
            },
          ],
        },
        Weber: { TonePoints: [{ StimulusFrequency: 500, WeberValue: 'Left' }] },
        WeberPoints: { WeberPoint: [{ StimulusFrequency: 1000, PointStatus: 'Right' }] },
        AdditionalMasking: { StimulusFrequency: 1000, MaskingLevel: 40 },
      }),
      'unknown',
      onUnrecognized,
    )
    expect(projected?.weber).toBeUndefined()
    expect(projected?.additionalMasking).toBeUndefined()
    expect(projected?.ears[0]?.tonePoints[0]?.maskingLevelDb).toBe(30)
    expect(onUnrecognized.mock.calls.map((call) => call[0])).toEqual([
      { field: 'Weber', shape: 'unrecognized' },
      { field: 'AdditionalMasking', shape: 'unrecognized' },
    ])
  })

  it('omits weber when top-level WeberPoints is not a WeberPoint tree', () => {
    const onUnrecognized = vi.fn()
    const mapped = mapWeberAndAdditionalMasking(
      { WeberPoints: [{ StimulusFrequency: 500, PointStatus: 'Left' }] },
      onUnrecognized,
    )
    expect(mapped.weber).toBeUndefined()
    expect(onUnrecognized.mock.calls[0]?.[0]).toEqual({ field: 'Weber', shape: 'unrecognized' })
    onUnrecognized.mockClear()
    expect(
      mapWeberAndAdditionalMasking({ WeberPoints: [{ WeberPoint: [] }] }, onUnrecognized).weber,
    ).toBeUndefined()
    expect(onUnrecognized).not.toHaveBeenCalled()
  })

  it('projects Format 502 tone and speech AdditionalMaskingPoint entries and skips empty ones', () => {
    const projected = projectAudgFromHimsa(
      himsa({
        '@Version': '502',
        ToneThresholdAudiogram: {
          EarSide: 'Right',
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
          TonePoints: [
            {
              StimulusFrequency: 500,
              StimulusLevel: 10,
              TonePointStatus: 'Normal',
              AdditionalMaskingPoint: [
                { AdditionalMaskingPointStatus: 'Normal' },
                {
                  AdditionalStimulusLevel: 30,
                  AdditionalMaskingLevel: 40,
                  AdditionalMaskingPointStatus: 'Normal',
                },
              ],
            },
            {
              StimulusFrequency: 1500,
              StimulusLevel: 10,
              TonePointStatus: 'Normal',
              AdditionalMaskingPoint: {
                AdditionalMaskingPointStatus: 'NotMeasurable',
              },
            },
            {
              StimulusFrequency: 2000,
              StimulusLevel: 10,
              TonePointStatus: 'Normal',
              AdditionalMaskingPoint: {
                AdditionalMaskingPointStatus: 'VendorUnknown',
              },
            },
          ],
        },
        SpeechDiscriminationAudiogram: {
          AudMeasurementConditions: { StimulusSignalOutput: 'InsertPhoneRight' },
          SpeechDiscriminationPoints: [
            {
              StimulusLevel: 50,
              ScorePercent: 100,
              MaskingLevel: 60,
              AdditionalMaskingPoint: [
                { AdditionalMaskingLevel: 80 },
                {
                  AdditionalStimulusLevel: 60,
                  AdditionalMaskingLevel: 80,
                  AdditionalMaskingPointStatus: 'Normal',
                },
              ],
            },
            {
              StimulusLevel: 55,
              ScorePercent: 90,
              AdditionalMaskingPoint: {
                AdditionalStimulusLevel: 65,
                AdditionalMaskingPointStatus: '   ',
              },
            },
          ],
        },
      }),
      'unknown',
    )

    expect(projected?.ears[0]?.tonePoints[0]?.additionalMaskingPoint).toEqual({
      levelDb: 30,
      maskingLevelDb: 40,
      status: 'Normal',
    })
    expect(projected?.ears[0]?.tonePoints[1]?.additionalMaskingPoint).toEqual({
      status: 'NotMeasurable',
    })
    expect(projected?.ears[0]?.tonePoints[2]?.additionalMaskingPoint).toBeUndefined()
    expect(projected?.speechDiscrimination?.[0]?.points[0]?.additionalMaskingPoint).toEqual({
      stimulusLevelDb: 60,
      maskingLevelDb: 80,
      status: 'Normal',
    })
    expect(projected?.speechDiscrimination?.[0]?.points[1]?.additionalMaskingPoint).toEqual({
      stimulusLevelDb: 65,
    })
  })
})
