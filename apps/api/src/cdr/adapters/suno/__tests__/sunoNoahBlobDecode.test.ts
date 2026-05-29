import Bzip2 from 'compressjs/lib/bzip2'
import { describe, expect, it } from 'vitest'
import {
  decompressXceedWrappedBlob,
  mergeNoahNormalized,
  mergeNoahRecord,
} from '../sunoNoahBlobDecode'

describe('mergeNoahRecord', () => {
  it('backfills missing top-level keys from second record', () => {
    const a = { HIMSAAudiometricStandard: { ToneThresholdAudiogram: [] } }
    const b = {
      HIMSAAudiometricStandard: {
        SpeechDiscriminationAudiogram: [{ ScorePercent: '100' }],
      },
    }
    const merged = mergeNoahRecord(a, b)
    const std = merged.HIMSAAudiometricStandard as Record<string, unknown>
    expect(std.ToneThresholdAudiogram).toEqual([])
    expect(std.SpeechDiscriminationAudiogram).toBeDefined()
  })
})

describe('mergeNoahNormalized', () => {
  it('merges multiple parts in order', () => {
    const merged = mergeNoahNormalized([{ data: { A: 1 } }, { data: { B: 2 } }])
    expect(merged).toEqual({ A: 1, B: 2 })
  })
})

describe('decompressXceedWrappedBlob', () => {
  it('decompresses XCEED BZh payload after compression XML header', () => {
    const innerXml =
      '<?xml version="1.0"?><HearingInstrumentFitting><ProductName>Test HA</ProductName></HearingInstrumentFitting>'
    const compressed = Bzip2.compressFile(Array.from(Buffer.from(innerXml, 'utf8')))
    const header = Buffer.from(
      "<compression compression_version='300' compression_software='XCEED'/>",
      'utf8',
    )
    const wrapped = Buffer.concat([header, Buffer.from(compressed)])
    const base64 = wrapped.toString('base64')

    const out = decompressXceedWrappedBlob(base64)
    expect(out).toContain('HearingInstrumentFitting')
    expect(out).toContain('Test HA')
  })
})
