import { describe, expect, it } from 'vitest'
import {
  inferNoahProductTypeCode,
  mergeNoahEnrichmentIntoDevice,
} from '../sunoNoahDeviceEnrichment'

describe('inferNoahProductTypeCode', () => {
  it('defaults hearing instrument routes to HAID', () => {
    expect(inferNoahProductTypeCode(129)).toBe('HAID')
    expect(inferNoahProductTypeCode(132)).toBe('HAID')
  })

  it('defaults accessory route to ACC', () => {
    expect(inferNoahProductTypeCode(133)).toBe('ACC')
  })

  it('returns null for non-device routes', () => {
    expect(inferNoahProductTypeCode(1)).toBeNull()
  })
})

describe('mergeNoahEnrichmentIntoDevice', () => {
  it('preserves existing type and subtype codes', () => {
    const merged = mergeNoahEnrichmentIntoDevice(
      { typeCode: 'HAID', subtypeCode: 'RCVR', model: 'Old' },
      { serialNumber: '123', model: 'New', ear: 1, observedAt: null, syntheticEhrId: null },
    )
    expect(merged.typeCode).toBe('HAID')
    expect(merged.subtypeCode).toBe('RCVR')
    expect(merged.serialNumber).toBe('123')
  })

  it('applies default type code when creating a new device', () => {
    const merged = mergeNoahEnrichmentIntoDevice(
      { ehrId: 'noah:left:123' },
      { serialNumber: '123', model: 'Demo', ear: 1, observedAt: null, syntheticEhrId: null },
      { defaultTypeCode: 'HAID' },
    )
    expect(merged.typeCode).toBe('HAID')
  })

  it('does not overwrite existing type with default', () => {
    const merged = mergeNoahEnrichmentIntoDevice(
      { typeCode: 'ACC' },
      { serialNumber: null, model: null, ear: null, observedAt: null, syntheticEhrId: null },
      { defaultTypeCode: 'HAID' },
    )
    expect(merged.typeCode).toBe('ACC')
  })
})
