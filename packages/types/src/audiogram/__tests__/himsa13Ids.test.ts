import { describe, expect, it } from 'vitest'
import { HIMSA_13_RECORD_IDS } from '../himsa13Ids.js'

const OFFICIAL_MODULE_NAMES = new Set<string>([
  'Measure6.4.0',
  'OtometricsMeasure6.4.0',
  'Unity6.4.0',
  'INNOFORCE ENTstatistics 6.0',
  'ACAM5_5.22.23_01',
  'Affinity Suite 2.21.0',
  'AudiologyEdge1.0.0',
  'AudioscanNoahModule26.1.1_01',
  'Avant Audiometer 3.2',
  'Baha Fitting Software 6.0.6 AUD',
  'Callisto Suite 1.20.0',
  'Expressfit 6.4',
  'Format 100 Test Audiogram',
  'Format500CNTDNT',
  'Format502AudSample',
  'GSI Suite 2.11',
  'Jabra Enhance v1.0.0',
  'KUDUwave 1.2.0.0',
  'Maestro 1.26.1',
  'MedRx Studio 1.3',
  'Noah4AudiogramModule1.5',
  'Oscilla AudioConsole 4.5.0',
  'OtoAccess2.2',
  'OtoKiosk',
  'OtoPad',
  'Otosuite 4.92.3.386',
  'Primus 4.0.0.0',
  'SHOEBOX5.2AUD',
  'SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113',
  'Symphony 3.0 IP',
  'Synergy 4.0.8',
])

describe('HIMSA_13_RECORD_IDS', () => {
  it('lists HIMSA01 through HIMSA58 with ids and names only and no paths (QVR-88-AC9)', () => {
    expect(HIMSA_13_RECORD_IDS).toHaveLength(58)
    const ids = HIMSA_13_RECORD_IDS.map((row) => row.id)
    expect(ids).toEqual(
      Array.from({ length: 58 }, (_, index) => `HIMSA${String(index + 1).padStart(2, '0')}`),
    )
    expect(ids.slice(0, 31)).toEqual(
      Array.from({ length: 31 }, (_, index) => `HIMSA${String(index + 1).padStart(2, '0')}`),
    )

    for (const row of HIMSA_13_RECORD_IDS) {
      expect(Object.keys(row).sort()).toEqual(['id', 'name'])
      expect(row.id).toMatch(/^HIMSA\d\d$/)
      expect(row.name.includes('/')).toBe(false)
      expect(row.name.includes('\\')).toBe(false)
      expect(row.name.includes('<')).toBe(false)
      expect(/\.(xml|bin|nhax|nha|docx|doc|txt)$/i.test(row.name)).toBe(false)
      const isSynthetic = /^synthetic-\d\d$/.test(row.name)
      const isOfficial = OFFICIAL_MODULE_NAMES.has(row.name)
      expect(isSynthetic || isOfficial, `unexpected name shape: ${row.name}`).toBe(true)
    }

    expect(HIMSA_13_RECORD_IDS[0]).toEqual({ id: 'HIMSA01', name: 'Measure6.4.0' })
    expect(HIMSA_13_RECORD_IDS[1]).toEqual({ id: 'HIMSA02', name: 'OtometricsMeasure6.4.0' })
    expect(HIMSA_13_RECORD_IDS[2]).toEqual({ id: 'HIMSA03', name: 'Unity6.4.0' })
    expect(HIMSA_13_RECORD_IDS[3]).toEqual({
      id: 'HIMSA04',
      name: 'INNOFORCE ENTstatistics 6.0',
    })
    for (let index = 4; index <= 30; index += 1) {
      const num = String(index + 1).padStart(2, '0')
      expect(HIMSA_13_RECORD_IDS[index]).toEqual({
        id: `HIMSA${num}`,
        name: `synthetic-${num}`,
      })
    }
    expect(HIMSA_13_RECORD_IDS[31]).toEqual({ id: 'HIMSA32', name: 'ACAM5_5.22.23_01' })
    expect(HIMSA_13_RECORD_IDS[57]).toEqual({ id: 'HIMSA58', name: 'Synergy 4.0.8' })
  })
})
