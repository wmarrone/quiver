import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  hearingLevelDb,
  HIMSA_13_RECORD_IDS,
  type AudgDataV1,
  type AudgEarV1,
  type AudgTonePointStatus,
  type Himsa13RecordId,
} from '@quiver/types'
import { extractAsiMeasurements } from '../../../../../services/arrowSpeechIndex/asiMeasureExtract'
import {
  BULLSEYE_FREQUENCIES,
  type BullseyeFrequency,
} from '../../../../../services/bullseye/bullseyeConfig'
import { extractBullseyeMeasurements } from '../../../../../services/bullseye/bullseyeMeasureExtract'
import { NOAH_ES_PARSE_CAP_BYTES } from '../../../noahEs/noahEsLimits'
import { projectAudgFromHimsa } from '../../sunoNoahHimsaProjections'
import { isParsedNoahXml, parseNoahXmlToJson } from '../../sunoNoahXmlDecode'
import {
  HIMSA_13_LICENSED_SHA256,
  HIMSA_13_LICENSED_VALUE_CHECKS,
  HIMSA_13_PACK_LEVEL_FILES,
  HIMSA_13_RECORDS,
  type Himsa13ManifestRecord,
} from './manifest'

/** Official pack stems for the QVR-72 Weber and AdditionalMasking guard. */
const QVR72_RECORD_NAMES = ['Format502AudSample', 'GSI Suite 2.11', 'OtoAccess2.2'] as const

const recordsDir = path.join(__dirname, 'records')
const licensedDir = path.join(__dirname, 'licensed')

const MINIMAL_REMS_LEFT = {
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

const MINIMAL_REMS_RIGHT = {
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

const MINIMAL_REMS_BOTH = [MINIMAL_REMS_LEFT, MINIMAL_REMS_RIGHT]

const CORRECTED: Record<
  string,
  {
    stimulusOutput: 'AC' | 'BC' | 'SF'
    earSide: 'left' | 'right'
    transducer: 'headphone' | 'insert' | 'bone' | 'sound_field'
    scores: boolean
    unfixed: Array<'D1' | 'D2' | 'D3'>
  }
> = {
  AirConductorLeft: {
    stimulusOutput: 'AC',
    earSide: 'left',
    transducer: 'headphone',
    scores: true,
    unfixed: ['D1'],
  },
  BoneConductorRight: {
    stimulusOutput: 'BC',
    earSide: 'right',
    transducer: 'bone',
    scores: false,
    unfixed: [],
  },
  InsertPhoneRight: {
    stimulusOutput: 'AC',
    earSide: 'right',
    transducer: 'insert',
    scores: true,
    unfixed: [],
  },
  FreeFieldLeft: {
    stimulusOutput: 'SF',
    earSide: 'left',
    transducer: 'sound_field',
    scores: false,
    unfixed: ['D2'],
  },
}

const EXPECTED_OUTSIDE_FORMATS: Record<string, 100 | 200 | 500 | 502> = {
  HIMSA30: 500,
  HIMSA31: 500,
  HIMSA32: 200,
  HIMSA33: 502,
  HIMSA34: 500,
  HIMSA35: 502,
  HIMSA36: 200,
  HIMSA37: 200,
  HIMSA38: 502,
  HIMSA39: 200,
  HIMSA40: 100,
  HIMSA41: 500,
  HIMSA42: 502,
  HIMSA43: 502,
  HIMSA44: 500,
  HIMSA45: 502,
  HIMSA46: 502,
  HIMSA47: 502,
  HIMSA48: 500,
  HIMSA49: 200,
  HIMSA50: 502,
  HIMSA51: 500,
  HIMSA52: 500,
  HIMSA53: 200,
  HIMSA54: 500,
  HIMSA55: 500,
  HIMSA56: 502,
  HIMSA57: 200,
  HIMSA58: 500,
}

function resolveRecordPath(row: Himsa13ManifestRecord, relPath: string): string {
  const baseDir = row.source === 'licensed' ? licensedDir : recordsDir
  return path.join(baseDir, ...relPath.split('/'))
}

function readRecordFile(row: Himsa13ManifestRecord, relPath: string): string {
  return readFileSync(resolveRecordPath(row, relPath), 'utf8').replace(/^\uFEFF/, '')
}

function stimulusToken(xml: string): string {
  const match = xml.match(/<StimulusSignalOutput>([^<]*)<\/StimulusSignalOutput>/)
  expect(match, xml.slice(0, 80)).not.toBeNull()
  return match![1]!
}

function extractHimsaAudiometricXmlBlocks(xml: string): string[] {
  return [
    ...xml.matchAll(
      /<([a-zA-Z0-9_]+:)?HIMSAAudiometricStandard[\s\S]*?<\/\1?HIMSAAudiometricStandard>/g,
    ),
  ].map((match) => match[0])
}

function manifestRow(id: Himsa13RecordId): Himsa13ManifestRecord {
  const row = HIMSA_13_RECORDS.find((candidate) => candidate.id === id)
  expect(row, `missing manifest row for ${id}`).toBeDefined()
  return row!
}

/**
 * Projects all HIMSAAudiometricStandard blocks on a licensed record through
 * `parseNoahXmlToJson` -> `projectAudgFromHimsa` (the real parser path).
 */
function projectLicensedAudiograms(id: Himsa13RecordId): AudgDataV1[] {
  const row = manifestRow(id)
  expect(row.source).toBe('licensed')
  const rawSource = row.audiogramFromBin
    ? readRecordFile(row, row.binFile!)
    : readRecordFile(row, row.xmlFile)
  const blocks = row.audiogramFromBin ? [rawSource] : extractHimsaAudiometricXmlBlocks(rawSource)
  expect(blocks.length, `${id} HIMSAAudiometricStandard blocks`).toBeGreaterThan(0)
  const projected: AudgDataV1[] = []
  for (const block of blocks) {
    const parsed = parseNoahXmlToJson(block)
    expect(isParsedNoahXml(parsed), `${id} parseNoahXmlToJson rejected the block`).toBe(true)
    if (!isParsedNoahXml(parsed)) throw new Error(id)
    const audg = projectAudgFromHimsa(parsed.document, 'unknown')
    if (audg != null) {
      expect(JSON.stringify(audg)).not.toContain('SupplementaryData')
      projected.push(audg)
    }
  }
  expect(projected.length, `${id} projectAudgFromHimsa returned empty`).toBeGreaterThan(0)
  return projected
}

function projectSingleLicensedAudiogram(id: Himsa13RecordId): AudgDataV1 {
  const all = projectLicensedAudiograms(id)
  const withEars = all.filter((audg) => audg.ears.length > 0)
  expect(withEars, `${id} expected one tone-threshold audiogram`).toHaveLength(1)
  return withEars[0]!
}

function findEar(
  audg: AudgDataV1,
  earSide: AudgEarV1['earSide'],
  stimulusOutput: NonNullable<AudgEarV1['stimulusOutput']>,
  options?: {
    transducer?: AudgEarV1['transducer']
    aided?: boolean
    levelUnit?: 'hl' | 'spl'
  },
): AudgEarV1 {
  const matches = audg.ears.filter((ear) => {
    if (ear.earSide !== earSide || ear.stimulusOutput !== stimulusOutput) return false
    if (options?.transducer != null && ear.transducer !== options.transducer) return false
    if (options?.aided != null) {
      const condition = (ear.hearingInstrumentCondition ?? '').toLowerCase()
      const isAided = condition.includes('aided') && !condition.includes('unaided')
      if (isAided !== options.aided) return false
    }
    if (options?.levelUnit != null) {
      if (!ear.tonePoints.every((point) => point.levelUnit === options.levelUnit)) return false
    }
    return true
  })
  expect(
    matches.length,
    `expected ear ${earSide}/${stimulusOutput} (${JSON.stringify(options ?? {})}), found ${matches.length}`,
  ).toBeGreaterThan(0)
  return matches[0]!
}

function pointAt(ear: AudgEarV1, frequencyHz: number) {
  const point = ear.tonePoints.find((candidate) => candidate.frequencyHz === frequencyHz)
  expect(point, `missing ${frequencyHz} Hz on ${ear.earSide}/${ear.stimulusOutput}`).toBeDefined()
  return point!
}

function isBullseyeFrequency(freq: number): freq is BullseyeFrequency {
  return (BULLSEYE_FREQUENCIES as readonly number[]).includes(freq)
}

function assertNonThresholdExcludedFromMaps(
  audg: AudgDataV1,
  side: 'left' | 'right',
  nonThresholdFrequenciesHz: readonly number[],
  expectedStatus: AudgTonePointStatus,
  scoredFrequencyHz: BullseyeFrequency,
  scoredLevelDb: number,
): void {
  const acEar = findEar(audg, side, 'AC', { aided: false })
  for (const freq of nonThresholdFrequenciesHz) {
    expect(pointAt(acEar, freq).status).toBe(expectedStatus)
  }
  expect(pointAt(acEar, scoredFrequencyHz)).toMatchObject({
    levelDb: scoredLevelDb,
    levelUnit: 'hl',
  })

  // Compare against a control copy with those non-threshold points stripped:
  // keeping non-threshold points on AudgDataV1 must contribute zero change to
  // both Bullseye and Arrow Speech Index maps (identical to d4TonePointStatusCharacterization).
  const strippedControl: AudgDataV1 = {
    ...audg,
    ears: audg.ears.map((ear) =>
      ear === acEar
        ? {
            ...ear,
            tonePoints: ear.tonePoints.filter(
              (point) => !nonThresholdFrequenciesHz.includes(point.frequencyHz),
            ),
          }
        : ear,
    ),
  }
  const bullseye = extractBullseyeMeasurements(audg, MINIMAL_REMS_BOTH)
  const strippedBullseye = extractBullseyeMeasurements(strippedControl, MINIMAL_REMS_BOTH)
  const asi = extractAsiMeasurements(audg, [])
  const strippedAsi = extractAsiMeasurements(strippedControl, [])
  expect(bullseye?.audiogram[side]).toEqual(strippedBullseye?.audiogram[side])
  expect(asi.audiogramPrimary[side]).toEqual(strippedAsi.audiogramPrimary[side])
  expect(asi.audiogramStrict[side]).toEqual(strippedAsi.audiogramStrict[side])
  for (const freq of nonThresholdFrequenciesHz) {
    expect(asi.audiogramPrimary[side][freq]?.source).not.toBe('measured')
    expect(asi.audiogramStrict[side][freq]?.source).not.toBe('measured')
  }
  expect(bullseye?.audiogram[side][scoredFrequencyHz]).toBe(scoredLevelDb)
  expect(asi.audiogramPrimary[side][scoredFrequencyHz]).toEqual({
    valueDb: scoredLevelDb,
    source: 'measured',
  })

  // And when only the non-threshold points are present on that ear, every
  // non-threshold frequency is absent from both Bullseye and ASI maps.
  const nonThresholdOnly: AudgDataV1 = {
    ...audg,
    ears: [
      {
        ...acEar,
        tonePoints: acEar.tonePoints.filter((point) =>
          nonThresholdFrequenciesHz.includes(point.frequencyHz),
        ),
      },
    ],
  }
  const isolatedBullseye = extractBullseyeMeasurements(nonThresholdOnly, MINIMAL_REMS_BOTH)
  const isolatedAsi = extractAsiMeasurements(nonThresholdOnly, [])
  for (const freq of nonThresholdFrequenciesHz) {
    const bullseyeLevel = isBullseyeFrequency(freq)
      ? isolatedBullseye?.audiogram[side][freq]
      : undefined
    expect(bullseyeLevel).toBeUndefined()
    expect(isolatedAsi.audiogramPrimary[side][freq]).toBeUndefined()
    expect(isolatedAsi.audiogramStrict[side][freq]).toBeUndefined()
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asPlainRecords(value: unknown): Record<string, unknown>[] {
  if (value == null) return []
  const list = Array.isArray(value) ? value : [value]
  return list.filter(isPlainRecord)
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function isNormalStatus(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'normal'
}

const WALKED_MASKING_PARENTS = [
  { section: 'ToneThresholdAudiogram', pointKeys: ['TonePoints', 'TonePoint'] },
  { section: 'SpeechDiscriminationAudiogram', pointKeys: ['SpeechDiscriminationPoints'] },
] as const

const UNWALKED_MASKING_PARENTS = [
  { section: 'SpeechReceptionThresholdAudiogram', pointKeys: ['SpeechReceptionPoints'] },
  { section: 'UncomfortableLevel', pointKeys: ['TonePoints', 'TonePoint'] },
  { section: 'MostComfortableLevel', pointKeys: ['TonePoints', 'TonePoint'] },
  {
    section: 'SpeechMostComfortableLevel',
    pointKeys: ['SpeechMostComfortablePoints', 'SpeechMostComfortablePoint'],
  },
  {
    section: 'SpeechUncomfortableLevel',
    pointKeys: ['SpeechUncomfortablePoints', 'SpeechUncomfortablePoint'],
  },
] as const

function firstChildren(
  section: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown>[] {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(section, key) && section[key] != null) {
      return asPlainRecords(section[key])
    }
  }
  return []
}

function collectNestedMasking(
  std: Record<string, unknown>,
  groups: readonly { section: string; pointKeys: readonly string[] }[],
): {
  points: { parent: Record<string, unknown>; masking: Record<string, unknown> }[]
  loose: boolean
} {
  const points: { parent: Record<string, unknown>; masking: Record<string, unknown> }[] = []
  let loose = false
  for (const group of groups) {
    for (const section of asPlainRecords(std[group.section])) {
      if (section.AdditionalMaskingPoint != null) loose = true
      for (const parent of firstChildren(section, group.pointKeys)) {
        for (const masking of asPlainRecords(parent.AdditionalMaskingPoint)) {
          points.push({ parent, masking })
        }
      }
    }
  }
  return { points, loose }
}

function licensedAudiogramPairs(
  id: Himsa13RecordId,
): { std: Record<string, unknown>; audg: AudgDataV1 | null }[] {
  const row = manifestRow(id)
  expect(row.source).toBe('licensed')
  const rawSource = row.audiogramFromBin
    ? readRecordFile(row, row.binFile!)
    : readRecordFile(row, row.xmlFile)
  const blocks = row.audiogramFromBin ? [rawSource] : extractHimsaAudiometricXmlBlocks(rawSource)
  const pairs: { std: Record<string, unknown>; audg: AudgDataV1 | null }[] = []
  for (const block of blocks) {
    const parsed = parseNoahXmlToJson(block)
    expect(isParsedNoahXml(parsed), `${id} parse`).toBe(true)
    if (!isParsedNoahXml(parsed)) continue
    const std = parsed.document.HIMSAAudiometricStandard
    if (!isPlainRecord(std)) continue
    const audg = projectAudgFromHimsa(parsed.document, 'unknown')
    if (audg != null) expect(JSON.stringify(audg)).not.toContain('SupplementaryData')
    pairs.push({ std, audg })
  }
  return pairs
}

/** Spec literals already in this file, from the three licensed vendor reports. */
const expectedQvr72Spec = {
  HIMSA42: {
    weber: {
      earSide: 'binaural' as const,
      points: [
        { frequencyHz: 250, lateralization: 'left' as const },
        { frequencyHz: 500, lateralization: 'midline' as const },
        { frequencyHz: 1000, lateralization: 'unknown' as const },
      ],
    },
    additionalMaskingSample: {
      earSide: 'right' as const,
      frequencyHz: 125,
      maskingLevelDb: 40,
    },
  },
  HIMSA43: {
    weber: {
      earSide: 'binaural' as const,
      points: [
        { frequencyHz: 500, lateralization: 'right' as const },
        { frequencyHz: 1000, lateralization: 'midline' as const },
        { frequencyHz: 2000, lateralization: 'unknown' as const },
        { frequencyHz: 4000, lateralization: 'left' as const },
      ],
    },
  },
  HIMSA50: {
    weber: {
      earSide: 'binaural' as const,
      points: [{ frequencyHz: 1000, lateralization: 'midline' as const }],
    },
  },
} as const

function assertQvr72Projection(id: 'HIMSA42' | 'HIMSA43' | 'HIMSA50', audg: AudgDataV1): void {
  if (id === 'HIMSA42') {
    expect(audg.weber).toEqual(expectedQvr72Spec.HIMSA42.weber)
    expect(audg.additionalMasking).toContainEqual(
      expect.objectContaining(expectedQvr72Spec.HIMSA42.additionalMaskingSample),
    )
    const sample = expectedQvr72Spec.HIMSA42.additionalMaskingSample
    const statuses: unknown[] = []
    for (const { std } of licensedAudiogramPairs(id)) {
      for (const { parent, masking } of collectNestedMasking(std, WALKED_MASKING_PARENTS).points) {
        if (
          finiteNumber(parent.StimulusFrequency) === sample.frequencyHz &&
          finiteNumber(masking.AdditionalMaskingLevel) === sample.maskingLevelDb
        ) {
          statuses.push(masking.AdditionalMaskingPointStatus)
        }
      }
    }
    expect(statuses.length).toBeGreaterThan(0)
    for (const status of statuses) {
      expect(typeof status === 'string' && status.trim().toLowerCase() === 'normal').toBe(true)
    }
    return
  }
  expect(audg.weber).toEqual(expectedQvr72Spec[id].weber)
  expect(audg.additionalMasking).toBeUndefined()
}

/**
 * Active value-check registry keyed by licensed record id.
 * Every expected literal below is copied from the HIMSA 1.3 per-record `.docx`
 * report named in `HIMSA_13_LICENSED_VALUE_CHECKS[i].source`.
 */
const ACTIVE_LICENSED_VALUE_RUNNERS: Partial<Record<Himsa13RecordId, () => AudgDataV1[]>> = {
  // QVR-70 D4 #1: Measure6.4.0.docx — AC Right & Left 125Hz–16kHz @ 10 dB; 4k Masked 50 dB, 6k Masked Unmeasurable 50 dB, 8k Masked No Response 50 dB; BC 125 NR, 250 Unmeasurable @ 50 dB.
  HIMSA01: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA01')
    assertNonThresholdExcludedFromMaps(audg, 'right', [6000], 'NotMeasurable', 1000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [6000], 'NotMeasurable', 1000, 10)
    expect(pointAt(findEar(audg, 'right', 'AC'), 4000).maskingLevelDb).toBe(50)
    expect(pointAt(findEar(audg, 'right', 'AC'), 8000).status).toBe('NoResponse')
    expect(pointAt(findEar(audg, 'right', 'BC'), 250).status).toBe('NotMeasurable')
    return [audg]
  },

  // QVR-70 D4 #2: OtometricsMeasure6.4.0.docx — AC Right & Left @ 10 dB; 6k Masked Unmeasurable 50 dB, 8k Masked No Response 50 dB; BC @ 50 dB (125 NR, 250 Unmeasurable).
  HIMSA02: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA02')
    assertNonThresholdExcludedFromMaps(audg, 'right', [6000], 'NotMeasurable', 500, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [6000], 'NotMeasurable', 500, 10)
    expect(pointAt(findEar(audg, 'left', 'AC'), 8000).status).toBe('NoResponse')
    expect(pointAt(findEar(audg, 'left', 'BC'), 250).status).toBe('NotMeasurable')
    return [audg]
  },

  // QVR-70 D4 #3: Unity6.4.0.docx — AC Right & Left @ 10 dB; 6k Masked Unmeasurable 50 dB, 8k Masked No Response 50 dB; Binaural AC @ 120 dB (4k NR, 6k Unmeasurable).
  HIMSA03: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA03')
    assertNonThresholdExcludedFromMaps(audg, 'right', [6000], 'NotMeasurable', 2000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [6000], 'NotMeasurable', 2000, 10)
    const binauralAc = findEar(audg, 'binaural', 'AC')
    expect(pointAt(binauralAc, 4000)).toMatchObject({ levelDb: 120, status: 'NoResponse' })
    expect(pointAt(binauralAc, 6000)).toMatchObject({ levelDb: 120, status: 'NotMeasurable' })
    return [audg]
  },

  // INNOFORCEENTstatistics6.0.1934.docx — AC Right 20 dB (125 Hz masked 5 dB), AC Left 10 dB (250/500/750/4000 Hz masked 5 dB), BC Right 40 dB, BC Left 50 dB, SF Binaural 60 dB; Speech Disc BC Right 80%, BC Left 20%.
  HIMSA04: () => {
    const projected = projectLicensedAudiograms('HIMSA04')
    expect(projected).toHaveLength(2)
    const speechAudg = projected[0]!
    const toneAudg = projected[1]!
    const rightAc = findEar(toneAudg, 'right', 'AC')
    const leftAc = findEar(toneAudg, 'left', 'AC')
    expect(pointAt(rightAc, 125)).toMatchObject({
      levelDb: 20,
      status: 'Normal',
      maskingLevelDb: 5,
    })
    expect(pointAt(leftAc, 500)).toMatchObject({
      levelDb: 10,
      status: 'Normal',
      maskingLevelDb: 5,
    })
    expect(pointAt(findEar(toneAudg, 'right', 'BC'), 1000).levelDb).toBe(40)
    expect(pointAt(findEar(toneAudg, 'left', 'BC'), 1000).levelDb).toBe(50)
    expect(pointAt(findEar(toneAudg, 'binaural', 'SF'), 1000).levelDb).toBe(60)
    expect(speechAudg.speechDiscrimination?.[0]?.points[0]).toMatchObject({
      stimulusLevelDb: 10,
      scorePercent: 80,
    })
    return projected
  },

  // ACAM5_5_5.22.23.docx — AC Right & Left 10 dB (500 & 750 Hz NoResponse), BC Right & Left 30 dB (250 & 500 Hz NoResponse), Aided SF Right 65 dB & Left 70 dB (3k NoResponse).
  HIMSA32: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA32')
    const rightAc = findEar(audg, 'right', 'AC')
    const leftBc = findEar(audg, 'left', 'BC')
    expect(pointAt(rightAc, 250)).toMatchObject({ levelDb: 10, status: 'Normal', masked: false })
    expect(pointAt(rightAc, 500)).toMatchObject({ levelDb: 10, status: 'NoResponse' })
    expect(pointAt(rightAc, 750)).toMatchObject({ levelDb: 10, status: 'NoResponse' })
    expect(pointAt(rightAc, 3000)).toMatchObject({
      levelDb: 10,
      status: 'Normal',
      masked: true,
      maskingLevelDb: 0,
    })
    expect(pointAt(leftBc, 250)).toMatchObject({
      levelDb: 30,
      status: 'NoResponse',
      masked: false,
    })
    expect(pointAt(leftBc, 1500)).toMatchObject({
      levelDb: 30,
      status: 'Normal',
      masked: true,
      maskingLevelDb: 0,
    })
    expect(pointAt(findEar(audg, 'right', 'SF', { aided: false }), 4000)).toMatchObject({
      masked: true,
      maskingLevelDb: 20,
    })
    expect(pointAt(findEar(audg, 'right', 'SF', { aided: true }), 1000).levelDb).toBe(65)
    expect(pointAt(findEar(audg, 'left', 'SF', { aided: true }), 1000).levelDb).toBe(70)
    return [audg]
  },

  // Affinity Suite 2.21 TestRecord.docx — AC Right 20 dB (4k masked 40, 6k NR, 8k masked 40 NR), AC Left 5 dB (8k masked 30 NR), BC Right 10 dB, BC Left 30 dB, Insert Right & Left 25 dB (4k masked 35).
  HIMSA33: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA33')
    expect(audg.noahStandardVersion).toBe('502')
    const rightHp = findEar(audg, 'right', 'AC', { transducer: 'headphone' })
    const leftHp = findEar(audg, 'left', 'AC', { transducer: 'headphone' })
    const rightInsert = findEar(audg, 'right', 'AC', { transducer: 'insert' })
    expect(pointAt(rightHp, 4000)).toMatchObject({
      levelDb: 20,
      status: 'Normal',
      maskingLevelDb: 40,
    })
    expect(pointAt(rightHp, 6000)).toMatchObject({ levelDb: 20, status: 'NoResponse' })
    expect(pointAt(leftHp, 8000)).toMatchObject({
      levelDb: 5,
      status: 'NoResponse',
      maskingLevelDb: 30,
    })
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(30)
    expect(pointAt(rightInsert, 4000)).toMatchObject({ levelDb: 25, maskingLevelDb: 35 })
    return [audg]
  },

  // AudiologyEdge1.0.0.docx — AC Right & Left: 250Hz=20dB, 500Hz=30dB NR, 750Hz=30dB Masked 30, 1kHz=30dB NR Masked 30, 1.5k–10k=20dB; BC Right & Left: 250Hz=10dB, 500Hz=20dB NR, 750Hz=20dB Masked 20, 1kHz=10dB NR Masked 10.
  HIMSA34: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA34')
    const rightAc = findEar(audg, 'right', 'AC')
    expect(pointAt(rightAc, 250)).toMatchObject({ levelDb: 20, status: 'Normal' })
    expect(pointAt(rightAc, 500)).toMatchObject({ levelDb: 30, status: 'NoResponse' })
    expect(pointAt(rightAc, 750)).toMatchObject({
      levelDb: 30,
      status: 'Normal',
      maskingLevelDb: 30,
    })
    expect(pointAt(rightAc, 1000)).toMatchObject({
      levelDb: 30,
      status: 'NoResponse',
      maskingLevelDb: 30,
    })
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000)).toMatchObject({
      levelDb: 10,
      status: 'NoResponse',
      maskingLevelDb: 10,
    })
    return [audg]
  },

  // AudioscanNoahModule26.1.1.docx — Format 502: AC Left 25 dB, AC Right 40 dB, BC Left 55 dB, BC Right 60 dB, UCL Left 90 dB, UCL Right 120 dB (250 Hz–12.5 kHz).
  HIMSA35: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA35')
    expect(audg.noahStandardVersion).toBe('502')
    expect(pointAt(findEar(audg, 'left', 'AC'), 1000).levelDb).toBe(25)
    expect(pointAt(findEar(audg, 'right', 'AC'), 1000).levelDb).toBe(40)
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(55)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1000).levelDb).toBe(60)
    expect(audg.uncomfortableLevel).toHaveLength(2)
    return [audg]
  },

  // QVR-70 D4 #4: Avant Audiometer 3.2.docx — AC Left @ 30 dB, AC Right @ 0 dB; 750 & 4000 NR, 1000 & 6000 NotMeasurable, 1500 & 8000 DidNotTest.
  HIMSA36: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA36')
    assertNonThresholdExcludedFromMaps(audg, 'left', [1000, 6000], 'NotMeasurable', 500, 30)
    assertNonThresholdExcludedFromMaps(audg, 'left', [1500, 8000], 'DidNotTest', 2000, 30)
    assertNonThresholdExcludedFromMaps(audg, 'right', [1000, 6000], 'NotMeasurable', 500, 0)
    assertNonThresholdExcludedFromMaps(audg, 'right', [1500, 8000], 'DidNotTest', 2000, 0)
    return [audg]
  },

  // Baha Fitting Software 6.0.6.docx — AC Right 20 dB (250 NR), AC Left 30 dB (250 NR), BC Right 50 dB (250 NR), BC Left 60 dB (250 NR).
  HIMSA37: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA37')
    expect(pointAt(findEar(audg, 'right', 'AC'), 250)).toMatchObject({
      levelDb: 20,
      status: 'NoResponse',
    })
    expect(pointAt(findEar(audg, 'right', 'AC'), 1000)).toMatchObject({
      levelDb: 20,
      status: 'Normal',
    })
    expect(pointAt(findEar(audg, 'left', 'AC'), 1000).levelDb).toBe(30)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1000).levelDb).toBe(50)
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(60)
    return [audg]
  },

  // Callisto Suite 1.20 TestRecord.docx — Format 502: AC Right 20 dB, AC Left 5 dB, BC Right 10 dB, BC Left 30 dB, Insert Right & Left 25 dB (4k masked 35 dB, 6k NR).
  HIMSA38: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA38')
    expect(audg.noahStandardVersion).toBe('502')
    expect(pointAt(findEar(audg, 'right', 'AC', { transducer: 'headphone' }), 1000).levelDb).toBe(
      20,
    )
    expect(pointAt(findEar(audg, 'left', 'AC', { transducer: 'headphone' }), 1000).levelDb).toBe(5)
    expect(pointAt(findEar(audg, 'left', 'AC', { transducer: 'insert' }), 4000)).toMatchObject({
      levelDb: 25,
      maskingLevelDb: 35,
    })
    return [audg]
  },

  // EXPRESSfit 6.4.docx — AC Right 30 dB, AC Left 35 dB (250Hz–8kHz); BC Right 40 dB, BC Left 45 dB (500Hz–4kHz); UCL Right 50 dB, UCL Left 55 dB.
  HIMSA39: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA39')
    expect(pointAt(findEar(audg, 'right', 'AC'), 1000).levelDb).toBe(30)
    expect(pointAt(findEar(audg, 'left', 'AC'), 1000).levelDb).toBe(35)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1000).levelDb).toBe(40)
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(45)
    expect(audg.uncomfortableLevel).toHaveLength(2)
    return [audg]
  },

  // QVR-71 & QVR-75: Format 100 Test Audiogram.docx — AC Right SPL=30 dB, AC Left SPL=25 dB, AC Right HL=20 dB, AC Left HL=15 dB, BC Right=10 dB (masked 20), BC Left=5 dB (masked 10).
  HIMSA40: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA40')
    const rightSpl = findEar(audg, 'right', 'AC', { levelUnit: 'spl' })
    const leftSpl = findEar(audg, 'left', 'AC', { levelUnit: 'spl' })
    const rightHl = findEar(audg, 'right', 'AC', { levelUnit: 'hl' })
    const leftHl = findEar(audg, 'left', 'AC', { levelUnit: 'hl' })

    expect(pointAt(rightSpl, 1000)).toMatchObject({
      levelDb: 30,
      levelUnit: 'spl',
      status: 'Normal',
    })
    expect(pointAt(leftSpl, 1000)).toMatchObject({
      levelDb: 25,
      levelUnit: 'spl',
      status: 'Normal',
    })
    expect(hearingLevelDb(pointAt(rightSpl, 1000))).toBeNull()
    expect(hearingLevelDb(pointAt(leftSpl, 1000))).toBeNull()

    // Verify an SPL-only audiogram stays completely out of Bullseye and ASI maps (QVR-71 / QVR-75)
    const splOnly: AudgDataV1 = { ...audg, ears: [rightSpl, leftSpl] }
    const splBullseye = extractBullseyeMeasurements(splOnly, MINIMAL_REMS_BOTH)
    const splAsi = extractAsiMeasurements(splOnly, [])
    expect(splBullseye?.audiogram.right[1000]).toBeUndefined()
    expect(splBullseye?.audiogram.left[1000]).toBeUndefined()
    expect(splAsi.audiogramPrimary.right[1000]).toBeUndefined()
    expect(splAsi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(splAsi.audiogramStrict.right[1000]).toBeUndefined()
    expect(splAsi.audiogramStrict.left[1000]).toBeUndefined()

    // While the HL curves in the same record have levelUnit 'hl' (20 dB right, 15 dB left)
    expect(pointAt(rightHl, 1000)).toMatchObject({ levelDb: 20, levelUnit: 'hl' })
    expect(pointAt(leftHl, 1000)).toMatchObject({ levelDb: 15, levelUnit: 'hl' })
    return [audg]
  },

  // QVR-70 D4 #5: Format500CouldNotTestDidNotTestInsertPhones.docx — Insert Right @ 40 dB, Insert Left @ 30 dB, BC Right @ 20 dB; 250 Hz = CouldNotTest, 6000 Hz = DidNotTest.
  HIMSA41: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA41')
    assertNonThresholdExcludedFromMaps(audg, 'right', [250], 'CouldNotTest', 1000, 40)
    assertNonThresholdExcludedFromMaps(audg, 'right', [6000], 'DidNotTest', 2000, 40)
    assertNonThresholdExcludedFromMaps(audg, 'left', [250], 'CouldNotTest', 1000, 30)
    assertNonThresholdExcludedFromMaps(audg, 'left', [6000], 'DidNotTest', 2000, 30)
    expect(pointAt(findEar(audg, 'right', 'BC'), 250).status).toBe('CouldNotTest')
    expect(pointAt(findEar(audg, 'right', 'BC'), 6000).status).toBe('DidNotTest')
    return [audg]
  },

  // Jabra Enhance v1.0.0.docx — AC Right & Left: 500, 1000, 2000, 4000 Hz all @ 20 dB.
  HIMSA44: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA44')
    for (const side of ['right', 'left'] as const) {
      const ear = findEar(audg, side, 'AC', { transducer: 'insert' })
      expect(ear.tonePoints.map((point) => point.frequencyHz)).toEqual([500, 1000, 2000, 4000])
      for (const freq of [500, 1000, 2000, 4000]) {
        expect(pointAt(ear, freq)).toMatchObject({ levelDb: 20, status: 'Normal', levelUnit: 'hl' })
      }
    }
    return [audg]
  },

  // QVR-70 D4 #6: KUDUwaveNoahModule1.2.0.0.docx — AC Left @ 50 dB, AC Right @ 60 dB; 500 & 2000 Hz = NotMeasurable, 750 & 3000 Hz = NoResponse; BC Left @ 10 dB, BC Right @ 20 dB (1500 & 3000 NotMeasurable).
  HIMSA45: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA45')
    assertNonThresholdExcludedFromMaps(audg, 'left', [500, 2000], 'NotMeasurable', 1000, 50)
    assertNonThresholdExcludedFromMaps(audg, 'right', [500, 2000], 'NotMeasurable', 1000, 60)
    expect(pointAt(findEar(audg, 'left', 'BC'), 1500).status).toBe('NotMeasurable')
    expect(pointAt(findEar(audg, 'right', 'BC'), 3000)).toMatchObject({
      levelDb: 20,
      status: 'NotMeasurable',
      maskingLevelDb: 20,
    })
    return [audg]
  },

  // Maestro 1.26.1.docx — Format 502: AC Right 0 dB, AC Left 10 dB, AC Binaural 15 dB (750 & 1k masked 0 dB); BC Right 30 dB, BC Left 35 dB (1.5k & 2k masked 10 dB); Aided SF Right 70, Left 75, Binaural 80.
  HIMSA46: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA46')
    expect(audg.noahStandardVersion).toBe('502')
    expect(pointAt(findEar(audg, 'right', 'AC'), 500)).toMatchObject({
      levelDb: 0,
      masked: false,
    })
    expect(pointAt(findEar(audg, 'right', 'AC'), 1000)).toMatchObject({
      levelDb: 0,
      masked: true,
      maskingLevelDb: 0,
    })
    expect(pointAt(findEar(audg, 'left', 'AC'), 500)).toMatchObject({
      levelDb: 10,
      masked: false,
    })
    expect(pointAt(findEar(audg, 'left', 'AC'), 1000)).toMatchObject({
      levelDb: 10,
      masked: true,
      maskingLevelDb: 0,
    })
    expect(pointAt(findEar(audg, 'binaural', 'AC'), 1000).levelDb).toBe(15)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1500)).toMatchObject({
      levelDb: 30,
      maskingLevelDb: 10,
    })
    expect(pointAt(findEar(audg, 'binaural', 'SF', { aided: true }), 500)).toMatchObject({
      levelDb: 80,
      maskingLevelDb: 25,
    })
    return [audg]
  },

  // QVR-70 D4 #7: MedRx Studio 1.3.docx — AC Left & Right @ 10 dB (125–1500 Hz) and 5 dB (2000–8000 Hz unmasked); 500 NR, 750 DidNotTest, 1000 masked 20 dB, 1500 masked 20 dB NR.
  HIMSA47: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA47')
    assertNonThresholdExcludedFromMaps(audg, 'right', [750], 'DidNotTest', 1000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [750], 'DidNotTest', 1000, 10)
    expect(pointAt(findEar(audg, 'right', 'AC'), 2000).levelDb).toBe(5)
    expect(pointAt(findEar(audg, 'right', 'BC'), 750).status).toBe('DidNotTest')
    return [audg]
  },

  // QVR-70 D4 #8: Noah4AudiogramModule1.5.docx — AC Right & Left @ 10 dB; 3k & 6k NoResponse, 4k & 8k NotMeasurable; BC Right & Left @ 20 dB (6k & 8k NoResponse).
  HIMSA48: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA48')
    assertNonThresholdExcludedFromMaps(audg, 'right', [4000, 8000], 'NotMeasurable', 1000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [4000, 8000], 'NotMeasurable', 1000, 10)
    expect(pointAt(findEar(audg, 'right', 'AC'), 3000).status).toBe('NoResponse')
    expect(pointAt(findEar(audg, 'left', 'BC'), 6000).status).toBe('NoResponse')
    return [audg]
  },

  // OscillaAudioConsole 4.5.0.docx — Unaided AC Right & Left 0 dB (4k masked 40, 6k & 8k NR masked 40), BC Right & Left -10 dB (8k NR masked 30), Aided AC Right & Left 35 dB (4k masked 55, 8k NR masked 55).
  HIMSA49: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA49')
    const leftUnaided = findEar(audg, 'left', 'AC', { aided: false })
    const leftAided = findEar(audg, 'left', 'AC', { aided: true })
    expect(pointAt(leftUnaided, 1000)).toMatchObject({
      levelDb: 0,
      status: 'Normal',
      masked: false,
    })
    expect(pointAt(leftUnaided, 4000)).toMatchObject({
      levelDb: 0,
      status: 'Normal',
      masked: true,
      maskingLevelDb: 40,
    })
    expect(pointAt(leftUnaided, 6000)).toMatchObject({
      levelDb: 0,
      status: 'NoResponse',
      maskingLevelDb: 40,
    })
    expect(pointAt(findEar(audg, 'right', 'BC'), 4000)).toMatchObject({
      levelDb: -10,
      maskingLevelDb: 30,
    })
    expect(pointAt(leftAided, 4000)).toMatchObject({
      levelDb: 35,
      status: 'Normal',
      maskingLevelDb: 55,
    })
    return [audg]
  },

  // OtoKiosk 1.0.docx — AC Right: 250=25, 500=20, 1000=20, 2000=65, 4000=70, 6000=60 dB HL; AC Left: 250=30, 500=20, 1000=20, 2000=40, 4000=60, 6000=70 dB HL.
  HIMSA51: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA51')
    const rightAc = findEar(audg, 'right', 'AC')
    const leftAc = findEar(audg, 'left', 'AC')
    expect(rightAc.tonePoints.map((p) => [p.frequencyHz, p.levelDb])).toEqual([
      [250, 25],
      [500, 20],
      [1000, 20],
      [2000, 65],
      [4000, 70],
      [6000, 60],
    ])
    expect(leftAc.tonePoints.map((p) => [p.frequencyHz, p.levelDb])).toEqual([
      [250, 30],
      [500, 20],
      [1000, 20],
      [2000, 40],
      [4000, 60],
      [6000, 70],
    ])
    return [audg]
  },

  // OtoPad 1.0.docx — AC Left 10 dB, AC Right 20 dB (125Hz–8kHz), BC Left 30 dB, BC Right 40 dB (250Hz–4kHz), Sound Field Binaural 60 dB (125Hz–6kHz), Speech Disc Left 30dB/75%, Right 50dB/65%.
  HIMSA52: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA52')
    expect(pointAt(findEar(audg, 'left', 'AC'), 1000).levelDb).toBe(10)
    expect(pointAt(findEar(audg, 'right', 'AC'), 1000).levelDb).toBe(20)
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(30)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1000).levelDb).toBe(40)
    expect(pointAt(findEar(audg, 'binaural', 'SF'), 1000).levelDb).toBe(60)
    expect(audg.speechDiscrimination).toHaveLength(2)
    return [audg]
  },

  // Otosuite 4.92.3.386.docx — the HIMSAAudiometricStandard block is over the old 256 KiB cap.
  // The licensed block must parse (no parse_rejected) under the 4 MiB parse cap and project
  // to a tone-threshold audiogram with both ears.
  HIMSA53: () => {
    const row = manifestRow('HIMSA53')
    const block = extractHimsaAudiometricXmlBlocks(readRecordFile(row, row.xmlFile))[0]!
    const blockBytes = Buffer.byteLength(block, 'utf8')
    expect(blockBytes).toBeGreaterThan(256 * 1024)
    expect(blockBytes).toBeLessThanOrEqual(NOAH_ES_PARSE_CAP_BYTES)
    expect(parseNoahXmlToJson(block).status).toBe('parsed')

    const audg = projectSingleLicensedAudiogram('HIMSA53')
    expect(audg.ears.some((ear) => ear.earSide === 'left')).toBe(true)
    expect(audg.ears.some((ear) => ear.earSide === 'right')).toBe(true)
    return [audg]
  },

  // QVR-70 D4 #9: Primus_4.0.0.0.docx — AC Right & Left @ 10 dB; 6k Masked NotMeasurable 50 dB, 8k Masked NoResponse 50 dB; BC Right & Left @ 50 dB (125 NR, 250 NotMeasurable).
  HIMSA54: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA54')
    assertNonThresholdExcludedFromMaps(audg, 'right', [6000], 'NotMeasurable', 1000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [6000], 'NotMeasurable', 1000, 10)
    expect(pointAt(findEar(audg, 'right', 'BC'), 250).status).toBe('NotMeasurable')
    expect(pointAt(findEar(audg, 'binaural', 'SF', { aided: true }), 250).status).toBe(
      'NotMeasurable',
    )
    return [audg]
  },

  // QVR-70 D4 #10: SHOEBOXPro5.2.docx — AC Right & Left 250Hz–8kHz @ 10 dB; 2k Masked 10 dB, 3k Masked 10 dB NR, 4k Masked 10 dB NotMeasurable, 6k NR, 8k NotMeasurable.
  HIMSA55: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA55')
    assertNonThresholdExcludedFromMaps(audg, 'right', [4000, 8000], 'NotMeasurable', 1000, 10)
    assertNonThresholdExcludedFromMaps(audg, 'left', [4000, 8000], 'NotMeasurable', 1000, 10)
    expect(pointAt(findEar(audg, 'left', 'AC'), 4000).maskingLevelDb).toBe(10)
    expect(pointAt(findEar(audg, 'left', 'BC'), 4000)).toMatchObject({
      levelDb: 30,
      status: 'NotMeasurable',
      maskingLevelDb: 20,
    })
    return [audg]
  },

  // SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.docx — Format 502: AC Left 30 dB (500/750 NR, 1k/1.5k masked 10, 2k/3k NR masked 0), AC Right 15 dB (1k/1.5k masked 5, 2k/3k NR masked 10), BC Right -5 dB, BC Left 5 dB.
  HIMSA56: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA56')
    expect(audg.noahStandardVersion).toBe('502')
    const leftAc = findEar(audg, 'left', 'AC')
    const rightAc = findEar(audg, 'right', 'AC')
    expect(pointAt(leftAc, 1000)).toMatchObject({
      levelDb: 30,
      status: 'Normal',
      maskingLevelDb: 10,
    })
    expect(pointAt(leftAc, 2000)).toMatchObject({
      levelDb: 30,
      status: 'NoResponse',
      maskingLevelDb: 0,
    })
    expect(pointAt(rightAc, 1000)).toMatchObject({
      levelDb: 15,
      status: 'Normal',
      maskingLevelDb: 5,
    })
    expect(pointAt(findEar(audg, 'right', 'BC'), 500).levelDb).toBe(-5)
    expect(pointAt(findEar(audg, 'left', 'BC'), 3000)).toMatchObject({
      levelDb: 5,
      status: 'NoResponse',
      maskingLevelDb: -5,
    })
    return [audg]
  },

  // Symphony 3.0 IP.docx — Insert Right 10 dB (125 & 500 NR), Insert Left 5 dB (125 & 500 NR), BC Right 20 dB (250 & 750 NR), BC Left 15 dB (250 & 750 NR), SF Binaural Unaided 30 dB & Aided 40 dB.
  HIMSA57: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA57')
    const rightInsert = findEar(audg, 'right', 'AC', { transducer: 'insert' })
    const leftInsert = findEar(audg, 'left', 'AC', { transducer: 'insert' })
    expect(pointAt(rightInsert, 125)).toMatchObject({ levelDb: 10, status: 'NoResponse' })
    expect(pointAt(rightInsert, 1000)).toMatchObject({ levelDb: 10, status: 'Normal' })
    expect(pointAt(leftInsert, 500)).toMatchObject({ levelDb: 5, status: 'NoResponse' })
    expect(pointAt(leftInsert, 1000)).toMatchObject({ levelDb: 5, status: 'Normal' })
    expect(pointAt(findEar(audg, 'binaural', 'SF', { aided: false }), 1000).levelDb).toBe(30)
    expect(pointAt(findEar(audg, 'binaural', 'SF', { aided: true }), 1000).levelDb).toBe(40)
    return [audg]
  },

  // Synergy 4.0.8.docx — AC Left 10 dB, AC Right 0 dB (masking at 1.5k & 2k = 0 dB), BC Left 30 dB, BC Right 20 dB, Unaided SF Left 90 & Right 80, Aided SF Left 110 & Right 100.
  HIMSA58: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA58')
    const leftAc = findEar(audg, 'left', 'AC')
    expect(pointAt(leftAc, 500)).toMatchObject({
      levelDb: 10,
      masked: false,
    })
    expect(pointAt(leftAc, 1500)).toMatchObject({
      levelDb: 10,
      masked: true,
      maskingLevelDb: 0,
    })
    expect(pointAt(findEar(audg, 'right', 'AC'), 1500)).toMatchObject({
      levelDb: 0,
      maskingLevelDb: 0,
    })
    expect(pointAt(findEar(audg, 'left', 'BC'), 1000).levelDb).toBe(30)
    expect(pointAt(findEar(audg, 'right', 'BC'), 1000).levelDb).toBe(20)
    expect(pointAt(findEar(audg, 'left', 'SF', { aided: false }), 1000).levelDb).toBe(90)
    expect(pointAt(findEar(audg, 'left', 'SF', { aided: true }), 1000).levelDb).toBe(110)
    return [audg]
  },

  HIMSA42: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA42')
    assertQvr72Projection('HIMSA42', audg)
    return [audg]
  },
  HIMSA43: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA43')
    assertQvr72Projection('HIMSA43', audg)
    return [audg]
  },
  HIMSA50: () => {
    const audg = projectSingleLicensedAudiogram('HIMSA50')
    assertQvr72Projection('HIMSA50', audg)
    return [audg]
  },
}

describe('HIMSA 1.3 manifest, synthetic stand-ins, and licensed pack records', () => {
  it('keeps the published format tally at 29, lists all 58 ids, and pins outside formats and distinct bins', () => {
    expect(HIMSA_13_RECORDS).toHaveLength(58)
    expect(HIMSA_13_RECORDS.map((row) => ({ id: row.id, name: row.name }))).toEqual(
      HIMSA_13_RECORD_IDS,
    )

    const published = HIMSA_13_RECORDS.filter((row) => !row.outsidePublishedTally)
    expect(published).toHaveLength(29)
    const tally = { 100: 0, 200: 0, 500: 0, 502: 0 }
    for (const row of published) tally[row.format] += 1
    expect(tally).toEqual({ 100: 1, 200: 7, 500: 11, 502: 10 })

    const outside = HIMSA_13_RECORDS.filter((row) => row.outsidePublishedTally)
    expect(outside.map((row) => row.id)).toEqual(
      Array.from({ length: 29 }, (_, index) => `HIMSA${String(index + 30).padStart(2, '0')}`),
    )
    const actualOutsideFormats = Object.fromEntries(outside.map((row) => [row.id, row.format]))
    expect(actualOutsideFormats).toEqual(EXPECTED_OUTSIDE_FORMATS)

    const binFiles = new Set(
      HIMSA_13_RECORDS.map((row) => row.binFile).filter((file): file is string => file != null),
    )
    expect(binFiles.size).toBe(56)
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA04')?.binFile).toBeNull()
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA01')?.binFile).toBe(
      'Binary actions/1_500_OtometricsMeasure6.4.0.bin',
    )
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA02')?.binFile).toBe(
      'Binary actions/1_500_OtometricsMeasure6.4.0.bin',
    )
    expect(HIMSA_13_RECORDS.every((row) => row.privateBlobFile == null)).toBe(true)
    expect(HIMSA_13_RECORDS.some((row) => row.unfixedDefects.includes('D3'))).toBe(false)
  })

  it('separates synthetic records/ files from licensed/ files and documents synthetic stand-ins (QVR-88-AC3)', () => {
    const recordsReadme = readFileSync(path.join(recordsDir, 'README.md'), 'utf8')
    expect(recordsReadme).toContain('made-up test records')
    expect(recordsReadme).toContain('HIMSA01')
    expect(recordsReadme).toContain('HIMSA04')

    const syntheticRows = HIMSA_13_RECORDS.filter((row) => row.source === 'synthetic')
    const licensedRows = HIMSA_13_RECORDS.filter((row) => row.source === 'licensed')
    expect(syntheticRows).toHaveLength(27)
    expect(licensedRows).toHaveLength(31)

    for (const row of syntheticRows) {
      expect(row.id).toMatch(/^HIMSA(0[5-9]|[12]\d|3[01])$/)
      expect(row.carriedFiles).toEqual([])
      expect(existsSync(path.join(recordsDir, row.xmlFile)), `${row.id} xml in records/`).toBe(true)
      expect(existsSync(path.join(licensedDir, row.xmlFile))).toBe(false)
      if (row.binFile != null) {
        expect(existsSync(path.join(recordsDir, row.binFile)), `${row.id} bin in records/`).toBe(
          true,
        )
        expect(existsSync(path.join(licensedDir, row.binFile))).toBe(false)
      }
    }

    for (const row of licensedRows) {
      expect(
        existsSync(path.join(licensedDir, ...row.xmlFile.split('/'))),
        `${row.id} xml in licensed/`,
      ).toBe(true)
      expect(existsSync(path.join(recordsDir, ...row.xmlFile.split('/')))).toBe(false)
      if (row.binFile != null) {
        expect(
          existsSync(path.join(licensedDir, ...row.binFile.split('/'))),
          `${row.id} bin in licensed/`,
        ).toBe(true)
        expect(existsSync(path.join(recordsDir, ...row.binFile.split('/')))).toBe(false)
      }
    }
  })

  it('claims every HIMSA_13_LICENSED_SHA256 path once, with only the shared Otometrics bin claimed twice', () => {
    const claims = new Map<string, string[]>()
    const recordClaim = (relPath: string, owner: string) => {
      const existing = claims.get(relPath) ?? []
      existing.push(owner)
      claims.set(relPath, existing)
    }

    for (const row of HIMSA_13_RECORDS.filter((candidate) => candidate.source === 'licensed')) {
      recordClaim(row.xmlFile, row.id)
      if (row.binFile != null) recordClaim(row.binFile, row.id)
      for (const companion of row.carriedFiles) {
        recordClaim(companion, row.id)
      }
    }
    for (const packLevel of HIMSA_13_PACK_LEVEL_FILES) {
      recordClaim(packLevel, 'pack-level')
    }

    const shaPaths = HIMSA_13_LICENSED_SHA256.map((row) => row.path).sort()
    expect([...claims.keys()].sort()).toEqual(shaPaths)

    for (const [relPath, owners] of claims.entries()) {
      if (relPath === 'Binary actions/1_500_OtometricsMeasure6.4.0.bin') {
        expect(owners).toEqual(['HIMSA01', 'HIMSA02'])
      } else {
        expect(owners, `unexpected claim count for ${relPath}`).toHaveLength(1)
      }
    }
  })

  it('projects every synthetic stand-in record from the HIMSA body', () => {
    for (const row of HIMSA_13_RECORDS.filter((candidate) => candidate.source === 'synthetic')) {
      const xml = readRecordFile(row, row.xmlFile)
      const audiogramXml = row.audiogramFromBin ? readRecordFile(row, row.binFile!) : xml
      expect(
        audiogramXml.includes('HIMSAAudiometricStandard'),
        `${row.id} audiogram input is HIMSA XML`,
      ).toBe(true)
      const token = stimulusToken(audiogramXml)
      const expected = CORRECTED[token]
      expect(expected, `${row.id} token ${token}`).toBeDefined()
      expect(row.unfixedDefects).toEqual(expected!.unfixed)

      const parsed = parseNoahXmlToJson(audiogramXml)
      expect(isParsedNoahXml(parsed), row.id).toBe(true)
      if (!isParsedNoahXml(parsed)) throw new Error(row.id)
      const projected = projectAudgFromHimsa(parsed.document, 'unknown')
      expect(projected, row.id).not.toBeNull()
      const ear = projected!.ears[0]!
      expect(ear.stimulusOutput).toBe(expected!.stimulusOutput)
      expect(ear.earSide).toBe(expected!.earSide)
      expect(ear.transducer).toBe(expected!.transducer)
      expect(ear.tonePoints[0]).toMatchObject({
        frequencyHz: 1000,
        levelDb: 40,
        levelUnit: 'hl',
        status: 'Normal',
      })

      expect(projected).not.toHaveProperty('weber')
      expect(projected).not.toHaveProperty('additionalMasking')
      expect(JSON.stringify(projected)).not.toContain('SupplementaryData')

      const bullseye = extractBullseyeMeasurements(projected, [MINIMAL_REMS_LEFT])
      const asi = extractAsiMeasurements(projected, [])
      const withWeber = {
        ...projected,
        weber: {
          earSide: 'binaural' as const,
          points: [{ frequencyHz: 250, lateralization: 'midline' as const }],
        },
        additionalMasking: [{ frequencyHz: 250, maskingLevelDb: 15 }],
      }
      expect(extractBullseyeMeasurements(withWeber, [MINIMAL_REMS_LEFT])).toEqual(bullseye)
      expect(extractAsiMeasurements(withWeber, [])).toEqual(asi)
      const side = expected!.earSide
      if (expected!.scores) {
        expect(bullseye?.audiogram[side][1000]).toBe(40)
        expect(asi.audiogramPrimary[side][1000]?.valueDb).toBe(40)
      } else {
        expect(bullseye?.audiogram.left[1000]).toBeUndefined()
        expect(bullseye?.audiogram.right[1000]).toBeUndefined()
        expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
        expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
      }
    }
  })

  it('keeps HIMSA12 as the only in-tally format 100 record while HIMSA40 is outside the tally', () => {
    const inTallyFormat100 = HIMSA_13_RECORDS.filter(
      (row) => row.format === 100 && !row.outsidePublishedTally,
    )
    expect(inTallyFormat100.map((row) => row.id)).toEqual(['HIMSA12'])
    expect(HIMSA_13_RECORDS.filter((row) => row.format === 100).map((row) => row.id)).toEqual([
      'HIMSA12',
      'HIMSA40',
    ])

    const row = inTallyFormat100[0]!
    const xml = readRecordFile(row, row.xmlFile)
    expect(xml.includes('StimulusdBWeighting')).toBe(false)
    const parsed = parseNoahXmlToJson(xml)
    if (!isParsedNoahXml(parsed)) throw new Error('expected parsed XML')
    const projected = projectAudgFromHimsa(parsed.document, 'unknown')
    expect(projected).not.toBeNull()
    const points = projected!.ears.flatMap((ear) => ear.tonePoints)
    expect(points.length).toBeGreaterThan(0)
    expect(points.every((point) => point.levelUnit === 'hl')).toBe(true)
    expect(points.filter((point) => point.levelUnit === 'spl')).toEqual([])
    expect(points.every((point) => hearingLevelDb(point) === point.levelDb)).toBe(true)

    const bullseye = extractBullseyeMeasurements(projected, [MINIMAL_REMS_LEFT])
    const asi = extractAsiMeasurements(projected, [])
    expect(bullseye?.audiogram.left[1000]).toBeUndefined()
    expect(bullseye?.audiogram.right[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
    expect(asi.audiogramStrict.left[1000]).toBeUndefined()
    expect(asi.audiogramStrict.right[1000]).toBeUndefined()
  })

  it('lists every licensed id in HIMSA_13_LICENSED_VALUE_CHECKS and runs every active check through projectAudgFromHimsa (QVR-88-AC1, AC2)', () => {
    const licensedIds = HIMSA_13_RECORDS.filter((row) => row.source === 'licensed').map(
      (row) => row.id,
    )
    expect(HIMSA_13_LICENSED_VALUE_CHECKS.map((row) => row.id)).toEqual(licensedIds)

    for (const checkRow of HIMSA_13_LICENSED_VALUE_CHECKS) {
      expect(checkRow.check.length).toBeGreaterThan(0)
      expect(checkRow.source.endsWith('.docx') || checkRow.source.startsWith('HIMSA 1.3')).toBe(
        true,
      )
      if (checkRow.source.endsWith('.docx')) {
        expect(
          existsSync(path.join(licensedDir, checkRow.source)),
          `missing .docx source for ${checkRow.id}: ${checkRow.source}`,
        ).toBe(true)
      }

      if (checkRow.status === 'active') {
        const runner = ACTIVE_LICENSED_VALUE_RUNNERS[checkRow.id]
        expect(runner, `active row ${checkRow.id} has no value-check runner`).toBeDefined()
        const projected = runner!()
        expect(projected.length, `${checkRow.id} produced no projected AudgDataV1`).toBeGreaterThan(
          0,
        )
        for (const audg of projected) {
          expect(audg.projectionSource).toBe('himsa')
        }
      } else {
        expect(checkRow.status).toBe('parked')
        expect(checkRow.defect, `parked row ${checkRow.id} must name its defect`).toBeTruthy()
      }
    }

    // Verify all 10 QVR-70 D4 records and HIMSA40 (QVR-71 / QVR-75) are active and not parked
    const requiredActiveIds: readonly Himsa13RecordId[] = [
      'HIMSA01',
      'HIMSA02',
      'HIMSA03',
      'HIMSA36',
      'HIMSA40',
      'HIMSA41',
      'HIMSA45',
      'HIMSA47',
      'HIMSA48',
      'HIMSA54',
      'HIMSA55',
    ]
    for (const id of requiredActiveIds) {
      expect(
        HIMSA_13_LICENSED_VALUE_CHECKS.find((row) => row.id === id)?.status,
        `${id} expected active`,
      ).toBe('active')
    }

    // Parking any id fails this pin. The format 502 Weber checks are active.
    expect(
      HIMSA_13_LICENSED_VALUE_CHECKS.filter((row) => row.status === 'parked').map((row) => row.id),
    ).toEqual([])
  })

  it('projects the three QVR-72 format 502 Weber records against the spec literals', () => {
    const names: readonly string[] = HIMSA_13_RECORD_IDS.map((row) => row.name)
    const present = QVR72_RECORD_NAMES.flatMap((name) => {
      if (!names.includes(name)) return []
      const manifest = HIMSA_13_RECORDS.find((row) => row.name === name)
      return manifest == null ? [] : [{ name, manifest }]
    })
    expect(present.map((row) => row.manifest.id)).toEqual(['HIMSA42', 'HIMSA43', 'HIMSA50'])

    for (const { manifest } of present) {
      const checkRow = HIMSA_13_LICENSED_VALUE_CHECKS.find((row) => row.id === manifest.id)
      expect(checkRow?.status).toBe('active')
      const audg = projectSingleLicensedAudiogram(manifest.id)
      expect(JSON.stringify(audg)).not.toContain('SupplementaryData')
      if (manifest.id === 'HIMSA42' || manifest.id === 'HIMSA43' || manifest.id === 'HIMSA50') {
        assertQvr72Projection(manifest.id, audg)
      }
    }
  })

  it('omits weber and additionalMasking on format 502 records that do not carry those trees', () => {
    const format502 = HIMSA_13_RECORDS.filter(
      (row) => row.source === 'licensed' && row.format === 502,
    )
    expect(format502.map((row) => row.id)).toEqual(
      expect.arrayContaining(['HIMSA42', 'HIMSA45', 'HIMSA47', 'HIMSA50']),
    )
    for (const row of format502) {
      for (const { std, audg } of licensedAudiogramPairs(row.id)) {
        if (audg == null) continue
        if (std.WeberPoints == null) expect(audg.weber).toBeUndefined()
        const topLevel = std.AdditionalMasking != null || std.additionalMasking != null
        const stray = std.AdditionalMaskingPoint != null
        const walked = collectNestedMasking(std, WALKED_MASKING_PARENTS)
        const unwalked = collectNestedMasking(std, UNWALKED_MASKING_PARENTS)
        const unrecognized =
          stray ||
          walked.loose ||
          unwalked.loose ||
          unwalked.points.length > 0 ||
          (topLevel && walked.points.length > 0)
        if (unrecognized || (!topLevel && walked.points.length === 0)) {
          expect(audg.additionalMasking).toBeUndefined()
          continue
        }
        if (topLevel) continue
        const listable = walked.points.filter(
          ({ parent, masking }) =>
            isNormalStatus(masking.AdditionalMaskingPointStatus) &&
            finiteNumber(parent.StimulusFrequency) != null &&
            finiteNumber(masking.AdditionalMaskingLevel) != null,
        )
        if (listable.length === 0) expect(audg.additionalMasking).toBeUndefined()
        else expect(audg.additionalMasking).toHaveLength(listable.length)
      }
    }
  })

  it('checks all 58 + 3 record payloads and parses HIMSA53 under the 4 MiB parse cap', () => {
    const payloads: Array<{ id: Himsa13RecordId; kind: 'xml' | 'bin'; payload: string }> = []
    for (const row of HIMSA_13_RECORDS) {
      payloads.push({ id: row.id, kind: 'xml', payload: readRecordFile(row, row.xmlFile) })
      if (row.audiogramFromBin && row.binFile != null) {
        payloads.push({ id: row.id, kind: 'bin', payload: readRecordFile(row, row.binFile) })
      }
    }
    expect(payloads.length).toBe(58 + 3)

    for (const entry of payloads) {
      const row = manifestRow(entry.id)
      if (row.audiogramFromBin && entry.kind === 'xml') {
        // Otometrics LocalSession .xml containers carry the full session export (>3.8 MB);
        // their HIMSA 500 audiogram lives in the paired .bin entry below.
        expect(entry.payload.includes('LocalSession')).toBe(true)
        continue
      }

      const blocks =
        row.source === 'licensed' && !row.audiogramFromBin
          ? extractHimsaAudiometricXmlBlocks(entry.payload)
          : [entry.payload]
      expect(blocks.length, `${entry.id} audiogram blocks`).toBeGreaterThan(0)

      for (const xml of blocks) {
        expect(Buffer.byteLength(xml, 'utf8'), entry.id).toBeLessThanOrEqual(
          NOAH_ES_PARSE_CAP_BYTES,
        )
        expect(isParsedNoahXml(parseNoahXmlToJson(xml)), entry.id).toBe(true)
      }
    }

    // HIMSA53 carries a 352,015-byte HIMSAAudiometricStandard. It was rejected under the old
    // 256 KB cap and must now parse, with no parse_rejected.
    const himsa53 = manifestRow('HIMSA53')
    const himsa53Block = extractHimsaAudiometricXmlBlocks(
      readRecordFile(himsa53, himsa53.xmlFile),
    )[0]!
    expect(Buffer.byteLength(himsa53Block, 'utf8')).toBeGreaterThan(262_144)
    expect(parseNoahXmlToJson(himsa53Block).status).toBe('parsed')

    const oversized = `<HIMSAAudiometricStandard>${'a'.repeat(NOAH_ES_PARSE_CAP_BYTES)}</HIMSAAudiometricStandard>`
    const rejected = parseNoahXmlToJson(oversized)
    expect(rejected.status).toBe('parse_rejected')
    if (rejected.status === 'parse_rejected') expect(rejected.reason).toBe('over_parse_cap')
  })

  it('QVR-67-AC4: licensed comfort names are absent until QVR-88', () => {
    const names: readonly string[] = HIMSA_13_RECORD_IDS.map((row) => row.name)
    const wanted = [
      'ACAM5',
      'Affinity',
      'Avant',
      'Callisto',
      'Format 100',
      'GSI',
      'Maestro',
      'MedRx',
      'Noah4',
      'Oscilla',
      'OtoAccess',
      'Otosuite',
      'Primus',
      'Symphony',
      'Synergy',
      'Unity/Measure',
    ]
    const present = wanted.flatMap((name) => (names.includes(name) ? [name] : []))
    // Exact-name matching can miss a spelling variant (QVR-88). Do not invent
    // a comfort level for a stand-in. When a name lands on the id list, this
    // assertion fails until the loop below reads that record.
    expect(present).toEqual([])
    for (const name of present) {
      const manifest = HIMSA_13_RECORDS.find((row) => row.name === name)
      expect(manifest, name).toBeDefined()
      const xml = readRecordFile(
        manifest!,
        manifest!.audiogramFromBin ? manifest!.binFile! : manifest!.xmlFile,
      )
      const parsed = parseNoahXmlToJson(xml)
      if (!isParsedNoahXml(parsed)) throw new Error(name)
      const projected = projectAudgFromHimsa(parsed.document, 'unknown')
      const kept =
        (projected?.mostComfortableLevel?.length ?? 0) +
        (projected?.speechMostComfortableLevel?.length ?? 0) +
        (projected?.speechUncomfortableLevel?.length ?? 0)
      expect(kept, name).toBeGreaterThan(0)
    }
  })

  it('QVR-67-AC9: comfort fields do not change Bullseye or ASI maps', () => {
    const projected = projectSingleLicensedAudiogram('HIMSA04')
    const withComfort = {
      ...projected!,
      mostComfortableLevel: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false },
          ],
        },
      ],
      speechMostComfortableLevel: [{ earSide: 'left' as const, points: [{ stimulusLevelDb: 80 }] }],
      speechUncomfortableLevel: [{ earSide: 'left' as const, points: [{ stimulusLevelDb: 90 }] }],
    }
    expect(extractBullseyeMeasurements(withComfort, [MINIMAL_REMS_LEFT])).toEqual(
      extractBullseyeMeasurements(projected, [MINIMAL_REMS_LEFT]),
    )
    expect(extractAsiMeasurements(withComfort, [])).toEqual(extractAsiMeasurements(projected!, []))
  })
})
