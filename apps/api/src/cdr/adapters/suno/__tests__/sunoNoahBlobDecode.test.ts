import Bzip2 from 'compressjs/lib/Bzip2'
import { describe, expect, it, vi } from 'vitest'
import {
  NOAH_ES_BASE64_CAP_CHARS,
  NOAH_ES_INFLATE_OUTPUT_CAP_BYTES,
  NOAH_ES_INFLATE_RATIO_CAP,
  NOAH_ES_PARSE_CAP_BYTES,
} from '../../noahEs/noahEsLimits'
import { buildNoahEsActionDisplay } from '../../noahEs/noahEsActionDisplay'
import { projectNoahEsStoredAction } from '../../noahEs/noahEsActionProject'
import { parseQuickSinExamField } from '../sunoQuickSinExam'
import { decodeBase64Utf8 } from '../sunoNoahXmlDecode'
import {
  decompressXceedWrappedBlob,
  decodePrivateBlobBase64,
  mergeNoahNormalized,
  mergeNoahRecord,
  type Bzip2Inflate,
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
    expect(out.status).toBe('decoded')
    if (out.status !== 'decoded') return
    expect(out.xml).toContain('HearingInstrumentFitting')
    expect(out.xml).toContain('Test HA')
  })

  it('rejects an inflated output over the output cap', () => {
    const header = Buffer.from(
      "<compression compression_version='300' compression_software='XCEED'/>",
      'utf8',
    )
    const compressedLength = 30_000
    expect(NOAH_ES_INFLATE_RATIO_CAP * compressedLength).toBeGreaterThan(
      NOAH_ES_INFLATE_OUTPUT_CAP_BYTES,
    )
    const wrapped = Buffer.concat([header, Buffer.alloc(compressedLength, 1)]).toString('base64')
    const inflatePastOutputCap: Bzip2Inflate = (_compressed, writeByte) => {
      for (let i = 0; i < NOAH_ES_INFLATE_OUTPUT_CAP_BYTES + 1; i += 1) writeByte(97)
    }
    const result = decompressXceedWrappedBlob(wrapped, inflatePastOutputCap)
    expect(result).toMatchObject({
      status: 'parse_rejected',
      reason: 'inflate_output_cap',
    })
  })

  it('decodes base64 at the character cap and rejects one more character before decoding', () => {
    const body = Buffer.alloc(NOAH_ES_PARSE_CAP_BYTES, 0x61)
    body.write('<a/>')
    const atCap = body.toString('base64')
    expect(atCap.length).toBe(NOAH_ES_BASE64_CAP_CHARS)
    const over = `${atCap}A`
    const paths = [
      (value: string) => decompressXceedWrappedBlob(value),
      (value: string) => decodePrivateBlobBase64(value),
      (value: string) => decodeBase64Utf8(value),
      (value: string) =>
        projectNoahEsStoredAction({
          actionId: 'action-1',
          dataTypeCode: 1,
          data: { legacyData: { base64EncodedData: value } },
        }),
      (value: string) => parseQuickSinExamField(value),
    ]
    const spy = vi.spyOn(Buffer, 'from')
    try {
      for (const call of paths) {
        spy.mockClear()
        call(atCap)
        const decoded = (spy.mock.calls as unknown[][]).filter((args) => args[1] === 'base64')
        expect(decoded.length).toBeGreaterThan(0)
      }
      for (const call of paths) {
        spy.mockClear()
        call(over)
        const decoded = (spy.mock.calls as unknown[][]).filter((args) => args[1] === 'base64')
        expect(decoded).toEqual([])
      }
    } finally {
      spy.mockRestore()
    }
    // The review display holds a 1 MiB budget, so it refuses both from the
    // encoded length and decodes neither.
    const displaySpy = vi.spyOn(Buffer, 'from')
    try {
      for (const value of [atCap, over]) {
        displaySpy.mockClear()
        const shown = buildNoahEsActionDisplay({
          captureSlug: 'cap',
          rawPayload: { data: { legacyData: { base64EncodedData: value } } },
          sessionId: null,
          dataType: 1,
          omittedField: false,
        })
        const decoded = (displaySpy.mock.calls as unknown[][]).filter(
          (args) => args[1] === 'base64',
        )
        expect(decoded).toEqual([])
        expect(shown.presentation).toBe('stub')
      }
    } finally {
      displaySpy.mockRestore()
    }
    expect(decodeBase64Utf8(over)).toMatchObject({
      status: 'parse_rejected',
      reason: 'base64_over_cap',
      byteSize: NOAH_ES_BASE64_CAP_CHARS + 1,
    })
    expect(decodePrivateBlobBase64(over)).toMatchObject({ reason: 'base64_over_cap' })
  })

  it('passes an inflate at ratio 200 and at 4 MiB, and aborts one byte past each', () => {
    const header = Buffer.from(
      "<compression compression_version='300' compression_software='XCEED'/>",
      'utf8',
    )
    const wrap = (compressedLength: number) =>
      Buffer.concat([header, Buffer.alloc(compressedLength, 1)]).toString('base64')
    const inflateCount =
      (count: number): Bzip2Inflate =>
      (_compressed, writeByte) => {
        for (let i = 0; i < count; i += 1) writeByte(97)
      }
    const ratioLength = 10
    const ratioLimit = NOAH_ES_INFLATE_RATIO_CAP * ratioLength
    const atRatio = decompressXceedWrappedBlob(wrap(ratioLength), inflateCount(ratioLimit))
    expect(atRatio.status).toBe('decoded')
    const overRatio = decompressXceedWrappedBlob(wrap(ratioLength), inflateCount(ratioLimit + 1))
    expect(overRatio).toMatchObject({ status: 'parse_rejected', reason: 'inflate_ratio' })
    const outputLength = 30_000
    expect(NOAH_ES_INFLATE_RATIO_CAP * outputLength).toBeGreaterThan(
      NOAH_ES_INFLATE_OUTPUT_CAP_BYTES,
    )
    const atOutput = decompressXceedWrappedBlob(
      wrap(outputLength),
      inflateCount(NOAH_ES_INFLATE_OUTPUT_CAP_BYTES),
    )
    expect(atOutput.status).toBe('decoded')
    const overOutput = decompressXceedWrappedBlob(
      wrap(outputLength),
      inflateCount(NOAH_ES_INFLATE_OUTPUT_CAP_BYTES + 1),
    )
    expect(overOutput).toMatchObject({ status: 'parse_rejected', reason: 'inflate_output_cap' })
  })

  it('aborts a small bzip2 bomb on the ratio guard before the output cap', () => {
    const payload = 'a'.repeat(50_000)
    const compressed = Bzip2.compressFile(Array.from(Buffer.from(payload, 'utf8')))
    expect(payload.length / compressed.length).toBeGreaterThan(NOAH_ES_INFLATE_RATIO_CAP)
    const result = decompressXceedWrappedBlob(wrapCompressed(compressed))
    expect(result).toMatchObject({ status: 'parse_rejected', reason: 'inflate_ratio' })
    if (result.status === 'parse_rejected') {
      expect(result.byteSize).toBeLessThan(NOAH_ES_INFLATE_OUTPUT_CAP_BYTES)
    }
  })
})
