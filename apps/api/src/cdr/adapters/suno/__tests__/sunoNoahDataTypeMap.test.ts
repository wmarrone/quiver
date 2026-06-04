import { describe, expect, it } from 'vitest'
import { routeSunoNoahDataType } from '../sunoNoahDataTypeMap'

describe('routeSunoNoahDataType', () => {
  it('routes clinical measure types', () => {
    expect(routeSunoNoahDataType(1).target).toBe('measure')
    expect(routeSunoNoahDataType(125).typeCode).toBe('SPCH')
    expect(routeSunoNoahDataType(137).typeCode).toBe('USLG')
  })

  it('routes device enrichment types', () => {
    expect(routeSunoNoahDataType(129).target).toBe('device')
    expect(routeSunoNoahDataType(132).target).toBe('device')
  })

  it('skips journal and personal profile actions', () => {
    expect(routeSunoNoahDataType(256).target).toBe('skip')
    expect(routeSunoNoahDataType(126, 'Personal profile data').target).toBe('skip')
  })
})
