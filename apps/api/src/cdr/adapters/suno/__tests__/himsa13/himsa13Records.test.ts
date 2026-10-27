import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hearingLevelDb, HIMSA_13_RECORD_IDS } from '@quiver/types'
import { extractAsiMeasurements } from '../../../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../../../services/bullseye/bullseyeMeasureExtract'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../../noahEs/noahEsLimits'
import { projectAudgFromHimsa } from '../../sunoNoahHimsaProjections'
import { parseNoahXmlToJson } from '../../sunoNoahXmlDecode'
import { HIMSA_13_PUBLISHED_FORMAT_TALLY, HIMSA_13_RECORDS } from './manifest'

/** Vendor names from the QVR-72 plan. The checked-in stand-ins do not use them. */
const QVR72_RECORD_NAMES = ['Format502AudSample', 'GSI 2.11', 'OtoAccess 2.2'] as const

/**
 * Synthetic stand-ins, not the licensed HIMSA pack. Each record is still
 * projected. None of these files contain a binaural point; that case stays on
 * the inline characterization test.
 */

const recordsDir = path.join(__dirname, 'records')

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

function readRecord(fileName: string): string {
  return readFileSync(path.join(recordsDir, fileName), 'utf8')
}

function stimulusToken(xml: string): string {
  const match = xml.match(/<StimulusSignalOutput>([^<]*)<\/StimulusSignalOutput>/)
  expect(match, xml.slice(0, 80)).not.toBeNull()
  return match![1]!
}

describe('HIMSA 1.3 stand-in records', () => {
  it('keeps the published format tally at 29 and projects all 31 ids', () => {
    expect(HIMSA_13_RECORDS).toHaveLength(31)
    const published = HIMSA_13_RECORDS.filter((row) => !row.outsidePublishedTally)
    expect(published).toHaveLength(29)
    const tally = { 100: 0, 200: 0, 500: 0, 502: 0 }
    for (const row of published) tally[row.format] += 1
    expect(tally).toEqual(HIMSA_13_PUBLISHED_FORMAT_TALLY)
    expect(
      HIMSA_13_RECORDS.filter((row) => row.outsidePublishedTally).map((row) => row.id),
    ).toEqual(['HIMSA30', 'HIMSA31'])
    for (const row of HIMSA_13_RECORDS.filter((row) => row.outsidePublishedTally)) {
      expect(row.format).toBe(500)
    }

    const binFiles = new Set(
      HIMSA_13_RECORDS.map((row) => row.binFile).filter((file): file is string => file != null),
    )
    expect(binFiles.size).toBe(29)
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA04')?.binFile).toBeNull()
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA01')?.binFile).toBe(
      '1_500_OtometricsMeasure6.4.0.bin',
    )
    expect(HIMSA_13_RECORDS.find((row) => row.id === 'HIMSA02')?.binFile).toBe(
      '1_500_OtometricsMeasure6.4.0.bin',
    )
    expect(HIMSA_13_RECORDS.every((row) => row.privateBlobFile == null)).toBe(true)
    expect(HIMSA_13_RECORDS.some((row) => row.unfixedDefects.includes('D3'))).toBe(false)
  })

  it('projects every record from the HIMSA body, using the LocalSession bin when that is the audiogram', () => {
    for (const row of HIMSA_13_RECORDS) {
      const xml = readRecord(row.xmlFile)
      const audiogramXml = row.audiogramFromBin ? readRecord(row.binFile!) : xml
      expect(
        audiogramXml.includes('HIMSAAudiometricStandard'),
        `${row.id} audiogram input is HIMSA XML; this slice does not add a binary parser`,
      ).toBe(true)
      const token = stimulusToken(audiogramXml)
      const expected = CORRECTED[token]
      expect(expected, `${row.id} token ${token}`).toBeDefined()
      expect(row.unfixedDefects).toEqual(expected!.unfixed)

      if (row.id === 'HIMSA03') {
        expect(stimulusToken(xml)).toBe('AirConductorLeft')
        expect(token).toBe('FreeFieldLeft')
      }

      const parsed = parseNoahXmlToJson(audiogramXml)
      expect(parsed, row.id).not.toBeNull()
      const projected = projectAudgFromHimsa(parsed!, 'unknown')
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

      const bullseye = extractBullseyeMeasurements(projected, [MINIMAL_REMS])
      const asi = extractAsiMeasurements(projected, [])
      const withWeber = {
        ...projected,
        weber: {
          earSide: 'binaural' as const,
          points: [{ frequencyHz: 250, lateralization: 'midline' as const }],
        },
        additionalMasking: [{ frequencyHz: 250, maskingLevelDb: 15 }],
      }
      expect(extractBullseyeMeasurements(withWeber, [MINIMAL_REMS])).toEqual(bullseye)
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

  it('HIMSA12 format 100 stores hl, has no SPL point, and stays out of both audiogram maps', () => {
    const rows = HIMSA_13_RECORDS.filter((row) => row.format === 100)
    expect(rows.map((row) => row.id)).toEqual(['HIMSA12'])
    const row = rows[0]!
    const xml = readRecord(row.xmlFile)
    expect(xml.includes('StimulusdBWeighting')).toBe(false)
    const projected = projectAudgFromHimsa(parseNoahXmlToJson(xml)!, 'unknown')
    expect(projected).not.toBeNull()
    const points = projected!.ears.flatMap((ear) => ear.tonePoints)
    expect(points.length).toBeGreaterThan(0)
    expect(points.every((point) => point.levelUnit === 'hl')).toBe(true)
    expect(points.filter((point) => point.levelUnit === 'spl')).toEqual([])
    expect(points.every((point) => hearingLevelDb(point) === point.levelDb)).toBe(true)

    const bullseye = extractBullseyeMeasurements(projected, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(projected, [])
    expect(bullseye?.audiogram.left[1000]).toBeUndefined()
    expect(bullseye?.audiogram.right[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.right[1000]).toBeUndefined()
    expect(asi.audiogramStrict.left[1000]).toBeUndefined()
    expect(asi.audiogramStrict.right[1000]).toBeUndefined()
  })

  it('retains parsed Weber and AdditionalMasking for the three named HIMSA records', () => {
    const names: readonly string[] = HIMSA_13_RECORD_IDS.map((row) => row.name)
    const wanted: readonly string[] = QVR72_RECORD_NAMES
    const present = wanted.flatMap((name) => {
      if (!names.includes(name)) return []
      const manifest = HIMSA_13_RECORDS.find((row) => row.name === name)
      return manifest == null ? [] : [{ name, manifest }]
    })
    // Format502AudSample, GSI 2.11, and OtoAccess 2.2 are not on the id list
    // QVR-69 checked in. Do not invent a point for a stand-in. When a name
    // lands on that list, this assertion fails until the value loop below runs.
    // Exact-name matching may miss a spelling variant (QVR-88). The parsed-value
    // assertion stays open until the licensed names are on HIMSA_13_RECORD_IDS.
    expect(present.map((row) => row.name)).toEqual([])
    for (const row of present) {
      const xml = readRecord(row.manifest.xmlFile)
      const audiogramXml = row.manifest.audiogramFromBin ? readRecord(row.manifest.binFile!) : xml
      const parsed = parseNoahXmlToJson(audiogramXml)
      const projected = projectAudgFromHimsa(parsed!, 'unknown')
      const retained =
        (projected?.weber?.points.length ?? 0) + (projected?.additionalMasking?.length ?? 0)
      expect(retained, row.name).toBeGreaterThan(0)
      if (projected?.weber != null) expect(projected.weber.earSide).toBe('binaural')
      expect(JSON.stringify(projected)).not.toContain('SupplementaryData')
    }
  })

  it('every HIMSA 1.3 record fits the XML byte cap', () => {
    const payloads = HIMSA_13_RECORDS.map((row) => readRecord(row.xmlFile))
    for (const row of HIMSA_13_RECORDS) {
      if (!row.audiogramFromBin || row.binFile == null) continue
      payloads.push(readRecord(row.binFile))
    }
    expect(payloads.length).toBe(31 + 3)
    for (const xml of payloads) {
      expect(Buffer.byteLength(xml, 'utf8')).toBeLessThanOrEqual(NOAH_ES_CAPTURE_STRING_CAP_BYTES)
      expect(parseNoahXmlToJson(xml)).not.toBeNull()
    }
    const oversized = `<HIMSAAudiometricStandard>${'a'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES)}</HIMSAAudiometricStandard>`
    expect(parseNoahXmlToJson(oversized)).toBeNull()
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
      const xml = readRecord(manifest!.audiogramFromBin ? manifest!.binFile! : manifest!.xmlFile)
      const projected = projectAudgFromHimsa(parseNoahXmlToJson(xml)!, 'unknown')
      const kept =
        (projected?.mostComfortableLevel?.length ?? 0) +
        (projected?.speechMostComfortableLevel?.length ?? 0) +
        (projected?.speechUncomfortableLevel?.length ?? 0)
      expect(kept, name).toBeGreaterThan(0)
    }
  })

  it('QVR-67-AC9: comfort fields do not change Bullseye or ASI maps', () => {
    const row =
      HIMSA_13_RECORDS.find((candidate) => candidate.id === 'HIMSA04') ?? HIMSA_13_RECORDS[0]!
    const xml = readRecord(row.audiogramFromBin && row.binFile != null ? row.binFile : row.xmlFile)
    const projected = projectAudgFromHimsa(parseNoahXmlToJson(xml)!, 'unknown')
    expect(projected).not.toBeNull()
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
    expect(extractBullseyeMeasurements(withComfort, [MINIMAL_REMS])).toEqual(
      extractBullseyeMeasurements(projected, [MINIMAL_REMS]),
    )
    expect(extractAsiMeasurements(withComfort, [])).toEqual(extractAsiMeasurements(projected!, []))
  })
})
