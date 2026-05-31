import Bzip2 from 'compressjs/lib/Bzip2'
import { describe, expect, it } from 'vitest'
import { projectFitgFromNormalized } from '../sunoNoahFittingProjections'
import { decodeSunoNoahAction } from '../sunoNoahXmlDecode'

describe('projectFitgFromNormalized', () => {
  it('returns full fitting subtree', () => {
    const payload = {
      '@Version': '500',
      ProductName: 'Test HA',
      Target: [{ TargetFrequency: '1000', TargetGain: '10' }],
    }
    const data = projectFitgFromNormalized(
      { HearingInstrumentFitting: payload },
      131,
      'Follow-up fitting (Left)',
    )
    expect(data?.rootKey).toBe('HearingInstrumentFitting')
    expect(data?.payload.ProductName).toBe('Test HA')
    expect(data?.earSide).toBe('left')
  })
})

describe('decodeSunoNoahAction fitting', () => {
  it('decodes compressed fitting privateBlob for FITG projection', () => {
    const innerXml =
      '<?xml version="1.0"?><HearingInstrumentSelection><InstrumentTypeName>Demo</InstrumentTypeName><SerialNumber>SN-1</SerialNumber></HearingInstrumentSelection>'
    const compressed = Bzip2.compressFile(Array.from(Buffer.from(innerXml, 'utf8')))
    const header = Buffer.from(
      "<compression compression_version='300' compression_software='XCEED'/>",
      'utf8',
    )
    const wrapped = Buffer.concat([header, Buffer.from(compressed)])
    const result = decodeSunoNoahAction({
      id: 9001,
      data_type: 129,
      detail_data: { privateBlob: wrapped.toString('base64') },
    })
    const fitg = projectFitgFromNormalized(result.normalized, 129, 'Selection')
    expect(fitg?.rootKey).toBe('HearingInstrumentSelection')
    expect(fitg?.payload.SerialNumber).toBe('SN-1')
  })
})
