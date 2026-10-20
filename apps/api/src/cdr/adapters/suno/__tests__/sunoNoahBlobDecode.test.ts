import Bzip2 from 'compressjs/lib/Bzip2'
import { describe, expect, it } from 'vitest'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../noahEs/noahEsLimits'
import {
  decompressXceedWrappedBlob,
  mergeNoahNormalized,
  mergeNoahRecord,
} from '../sunoNoahBlobDecode'

function wrapCompressed(compressed: number[]): string {
  const header = Buffer.from(
    "<compression compression_version='300' compression_software='XCEED'/>",
    'utf8',
  )
  return Buffer.concat([header, Buffer.from(compressed)]).toString('base64')
}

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

  it('returns null when the compressed input or the inflated output exceeds the capture cap', () => {
    const oversized = Buffer.concat([
      Buffer.from("<compression compression_version='300' compression_software='XCEED'/>", 'utf8'),
      Buffer.alloc(NOAH_ES_CAPTURE_STRING_CAP_BYTES + 1, 1),
    ])
    expect(decompressXceedWrappedBlob(oversized.toString('base64'))).toBeNull()

    const huge = 'a'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES + 1)
    const compressed = Bzip2.compressFile(Array.from(Buffer.from(huge, 'utf8')))
    expect(compressed.length).toBeLessThan(NOAH_ES_CAPTURE_STRING_CAP_BYTES)
    expect(decompressXceedWrappedBlob(wrapCompressed(compressed))).toBeNull()
  })
})
