import { describe, expect, it, vi } from 'vitest'
import * as xmlDecode from '../../suno/sunoNoahXmlDecode'
import type * as XmlDecode from '../../suno/sunoNoahXmlDecode'
import { readNoahActionForest } from '../noahReadableView'

vi.mock('../../suno/sunoNoahXmlDecode', async (importOriginal) => {
  const actual = await importOriginal<typeof XmlDecode>()
  return {
    ...actual,
    decodeBase64Utf8: vi.fn(actual.decodeBase64Utf8),
    parseNoahXmlToJson: vi.fn(actual.parseNoahXmlToJson),
  }
})

describe('readable view decode cost', () => {
  it('decodes and parses the public body once per read', () => {
    const xml = '<HIMSAAudiometricStandard><EarSide>Left</EarSide></HIMSAAudiometricStandard>'
    const read = readNoahActionForest({
      captureSlug: 'capslug',
      rawPayload: {
        dataTypeCode: 16,
        data: { legacyData: { base64EncodedData: Buffer.from(xml).toString('base64') } },
      },
      sessionId: null,
      dataType: 16,
      omittedField: false,
    })
    expect(read.kind).toBe('forest')
    expect(xmlDecode.decodeBase64Utf8).toHaveBeenCalledTimes(1)
    expect(xmlDecode.parseNoahXmlToJson).toHaveBeenCalledTimes(1)
  })
})
