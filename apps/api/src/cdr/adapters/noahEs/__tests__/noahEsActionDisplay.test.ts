import { describe, expect, it, vi } from 'vitest'
import type * as XmlDecode from '../../suno/sunoNoahXmlDecode'
import { NOAH_ES_DISPLAY_PARSE_CAP_BYTES } from '../noahEsLimits'

const { decodeBase64Utf8 } = vi.hoisted(() => ({ decodeBase64Utf8: vi.fn() }))

vi.mock('../../suno/sunoNoahXmlDecode', async (importOriginal) => {
  const actual = await importOriginal<typeof XmlDecode>()
  decodeBase64Utf8.mockImplementation(actual.decodeBase64Utf8)
  return { ...actual, decodeBase64Utf8 }
})

import { buildNoahEsActionDisplay } from '../noahEsActionDisplay'

const AUDIOGRAM_XML = Buffer.from(
  `<?xml version="1.0" encoding="utf-8"?><HIMSAAudiometricStandard xmlns="http://www.himsa.com/Measurement/Audiogram" Version="500"><ToneThresholdAudiogram><EarSide>Right</EarSide><TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram><Ssnumber>000-00-0000</Ssnumber></HIMSAAudiometricStandard>`,
  'utf8',
).toString('base64')

function display(
  rawPayload: unknown,
  extras?: { omittedField?: boolean; dataType?: number | null },
) {
  return buildNoahEsActionDisplay({
    captureSlug: 'capslug',
    rawPayload,
    sessionId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    dataType: extras?.dataType ?? null,
    omittedField: extras?.omittedField ?? false,
  })
}

describe('buildNoahEsActionDisplay', () => {
  it('returns readable public fields and drops SSN, private blobs, and the base64 wrapper', () => {
    const secret = 'PRIVATE-SECRET-VALUE'
    const result = display({
      actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      dataTypeCode: 1,
      actionDate: '2024-01-02T15:04:05',
      description: 'Audiogram',
      privateBlob: secret,
      data: { legacyData: { base64EncodedData: AUDIOGRAM_XML } },
    })
    const json = JSON.stringify(result)
    expect(result.presentation).toBe('public')
    expect(result.label).toBe('Audiogram')
    expect(result.actionDate).toBe('2024-01-02T15:04:05.000Z')
    expect(json).toContain('Right')
    expect(json).toContain('1000')
    expect(json).not.toContain(AUDIOGRAM_XML)
    expect(json).not.toContain('privateBlob')
    expect(json).not.toContain('PrivateFittingData')
    expect(json).not.toContain('000-00-0000')
    expect(json).not.toContain(secret)
  })

  it('stubs a private-only document and does not return the payload bytes', () => {
    const secret = 'AAAA'.repeat(20)
    const xml = Buffer.from(
      `<HearingInstrumentFitting><PrivateFittingData>${secret}</PrivateFittingData></HearingInstrumentFitting>`,
      'utf8',
    ).toString('base64')
    const result = display({
      dataTypeCode: 131,
      data: { legacyData: { base64EncodedData: xml } },
    })
    const json = JSON.stringify(result)
    expect(result.presentation).toBe('stub')
    expect(result.stubReason).toBe('private')
    expect(result.publicDocument).toBeUndefined()
    expect(json).not.toContain(secret)
    expect(json).not.toContain('PrivateFittingData')
    expect(json).not.toContain(xml)
  })

  it('stubs an action with no public XML', () => {
    const result = display({ actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', dataTypeCode: 99 })
    expect(result).toMatchObject({
      presentation: 'stub',
      stubReason: 'unparsed',
      label: 'Data type 99',
    })
    expect(JSON.stringify(result)).not.toContain('base64')
  })

  it('shows a journal that has no patient id on the body', () => {
    const xml = Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64')
    const result = display({
      actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      dataTypeCode: 256,
      description: 'Journal',
      data: { legacyData: { base64EncodedData: xml } },
    })
    expect(result.presentation).toBe('public')
    expect(result.label).toBe('Journal')
    expect(JSON.stringify(result.publicDocument)).toContain('note')
    expect(result).not.toHaveProperty('patientId')
  })

  it('keeps a shortened public tree marked public', () => {
    const leaves = Array.from(
      { length: 600 },
      (_, index) => `<N${index}>${index}</N${index}>`,
    ).join('')
    const xml = Buffer.from(`<Root>${leaves}</Root>`, 'utf8').toString('base64')
    const result = display({
      dataTypeCode: 4,
      data: { legacyData: { base64EncodedData: xml } },
    })
    expect(result.presentation).toBe('public')
    expect(result.shortened).toBe(true)
    expect(result.stubReason).toBeUndefined()
  })

  it('records that a field was too large to keep without including the value', () => {
    const xml = Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64')
    const result = display(
      {
        dataTypeCode: 256,
        description: 'Journal',
        data: { legacyData: { base64EncodedData: xml } },
      },
      { omittedField: true },
    )
    expect(result.omittedField).toBe(true)
    expect(JSON.stringify(result)).not.toContain('photo')
  })

  it('stubs an action over the display cap from its encoded length without decoding it', () => {
    decodeBase64Utf8.mockClear()
    const encoded = 'A'.repeat(Math.ceil(((NOAH_ES_DISPLAY_PARSE_CAP_BYTES + 16) * 4) / 3))
    const result = display({
      dataTypeCode: 4,
      data: { legacyData: { base64EncodedData: encoded } },
    })
    expect(decodeBase64Utf8).not.toHaveBeenCalled()
    expect(result.presentation).toBe('stub')
    expect(result.parseRejections?.[0]?.reason).toBe('over_display_cap')
    expect(JSON.stringify(result)).not.toContain(encoded)
  })

  it('stubs an action over the remaining request budget without decoding it or spending the budget', () => {
    decodeBase64Utf8.mockClear()
    const encoded = Buffer.from('<Note>' + 'a '.repeat(2000) + '</Note>', 'utf8').toString('base64')
    const reviewBudget = { remainingBytes: 1000 }
    const result = buildNoahEsActionDisplay({
      captureSlug: 'capslug',
      rawPayload: { dataTypeCode: 4, data: { legacyData: { base64EncodedData: encoded } } },
      sessionId: null,
      dataType: null,
      omittedField: false,
      reviewBudget,
    })
    expect(decodeBase64Utf8).not.toHaveBeenCalled()
    expect(result.parseRejections?.[0]?.reason).toBe('over_review_budget')
    expect(reviewBudget.remainingBytes).toBe(1000)
  })

  it('builds the stub of an unloaded action from the database summary alone', () => {
    decodeBase64Utf8.mockClear()
    const result = buildNoahEsActionDisplay({
      captureSlug: 'capslug',
      rawPayload: null,
      sessionId: null,
      dataType: 256,
      omittedField: false,
      reviewBudget: { remainingBytes: 10 },
      unloaded: {
        encodedChars: 4000,
        description: 'Journal',
        actionDate: '2024-01-02T15:04:05',
      },
    })
    expect(decodeBase64Utf8).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      label: 'Journal',
      actionDate: '2024-01-02T15:04:05.000Z',
      presentation: 'stub',
      parseRejections: [{ reason: 'over_review_budget' }],
    })
  })
})
