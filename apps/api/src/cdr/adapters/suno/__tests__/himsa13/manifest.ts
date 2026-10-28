import { HIMSA_13_RECORD_IDS, type Himsa13RecordId } from '@quiver/types'

/**
 * Synthetic stand-ins under stable ids. These files are not the licensed HIMSA
 * 1.3 pack. Official module names are only Measure6.4.0, OtometricsMeasure6.4.0,
 * Unity6.4.0, and INNOFORCE ENTstatistics 6.0. HIMSA05–HIMSA31 use placeholder
 * names. The 2026-10-14 format tally is 1×100, 7×200, 11×500, and 10×502, which
 * sums to 29. HIMSA30 and HIMSA31 sit outside that tally.
 *
 * None of these stand-ins is Format500CNTDNT, and none stores CouldNotTest,
 * DidNotTest, or NotMeasurable. The licensed pack is not in this repo, so the
 * other D4 record ids are not invented here. Format500CNTDNT is the inline test
 * of that name.
 */
export type Himsa13UnfixedDefect = 'D1' | 'D2' | 'D3'

export type Himsa13ManifestRecord = {
  id: Himsa13RecordId
  name: string
  format: 100 | 200 | 500 | 502
  /** True for ids past the 29-record tally published on 2026-10-14. */
  outsidePublishedTally: boolean
  xmlFile: string
  binFile: string | null
  /** Otometrics LocalSession: the audiogram is the HIMSA 500 XML inside the .bin. */
  audiogramFromBin: boolean
  /** No stand-in carries a private blob. A later pack record would name the file. */
  privateBlobFile: null
  /** Defects this record's audiogram token showed on the unfixed classifier. */
  unfixedDefects: Himsa13UnfixedDefect[]
}

const LOCAL_SESSION_IDS = new Set<Himsa13RecordId>(['HIMSA01', 'HIMSA02', 'HIMSA03'])
const SHARED_BIN = '1_500_OtometricsMeasure6.4.0.bin'

function formatForNumber(n: number): 100 | 200 | 500 | 502 {
  if (n <= 11) return 500
  if (n === 12) return 100
  if (n <= 19) return 200
  if (n <= 29) return 502
  return 500
}

function unfixedDefectsFor(id: Himsa13RecordId): Himsa13UnfixedDefect[] {
  if (id === 'HIMSA03') return ['D2']
  if (id === 'HIMSA04') return []
  const n = Number(id.slice('HIMSA'.length))
  if (n <= 2 || n % 2 === 1) return ['D1']
  return []
}

export const HIMSA_13_RECORDS: Himsa13ManifestRecord[] = HIMSA_13_RECORD_IDS.map((row) => {
  const n = Number(row.id.slice('HIMSA'.length))
  let binFile: string | null
  if (row.id === 'HIMSA01' || row.id === 'HIMSA02') binFile = SHARED_BIN
  else if (row.id === 'HIMSA04') binFile = null
  else binFile = `${row.id}.bin`
  return {
    id: row.id,
    name: row.name,
    format: formatForNumber(n),
    outsidePublishedTally: n > 29,
    xmlFile: `${row.id}.xml`,
    binFile,
    audiogramFromBin: LOCAL_SESSION_IDS.has(row.id),
    privateBlobFile: null,
    unfixedDefects: unfixedDefectsFor(row.id),
  }
})

export const HIMSA_13_PUBLISHED_FORMAT_TALLY = { 100: 1, 200: 7, 500: 11, 502: 10 } as const
