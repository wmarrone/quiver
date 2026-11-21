import { describe, expect, it } from 'vitest'
import {
  NOAH_ES_BASE64_CAP_CHARS,
  NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
  NOAH_ES_PARSE_CAP_BYTES,
} from '../noahEsLimits'
import { buildNoahEsActionDisplay } from '../noahEsActionDisplay'
import { adaptNoahKbExportAction, adaptSunoNoahAction } from '../../suno/noahClinicalAction'
import { extractQuickSinFromOtherMeasurementData } from '../../suno/sunoQuickSinExam'
import { decodeSunoNoahAction } from '../../suno/sunoNoahXmlDecode'
import type { LoggedNoahParseRejection } from '../noahParseRejection'

const ACTION_ID = '11111111-1111-1111-1111-111111111111'

describe('rejection surfacing outside the NOAH ES write', () => {
  it('records a decode timeout instead of dropping the unread payload', () => {
    const marker = 'TIMEOUT_BLOB_MARKER'
    const timed = decodeSunoNoahAction(
      {
        decoded_detail_data: { HIMSAAudiometricStandard: { '@Version': '500' } },
        privateBlob: Buffer.from(`<blob>${marker}</blob>`, 'utf8').toString('base64'),
      },
      { timeoutMs: -1 },
    )
    expect(timed.normalized).toBeNull()
    expect(timed.rejections.map((row) => row.reason)).toContain('decode_timeout')
    expect(JSON.stringify(timed.normalized)).not.toContain(marker)
    expect(JSON.stringify(timed.rejections)).not.toContain(marker)
  })

  it('keeps a private-blob rejection on the Suno clinical action', () => {
    const clinical = adaptSunoNoahAction(
      {
        id: 4,
        action_id: ACTION_ID,
        action_date: '2024-01-02T00:00:00Z',
        data_type: 1,
        privateBlob: 'A'.repeat(NOAH_ES_BASE64_CAP_CHARS + 1),
      },
      { patient_id: '1' },
      '1',
    )
    expect(clinical?.rejections?.some((row) => row.reason === 'base64_over_cap')).toBe(true)
  })

  it('keeps a Knowledge Base public-XML rejection on the clinical action', () => {
    const xml = `<HIMSAAudiometricStandard>${'x'.repeat(NOAH_ES_PARSE_CAP_BYTES)}</HIMSAAudiometricStandard>`
    const clinical = adaptNoahKbExportAction(
      {
        typeOfData: 'Audiogram',
        description: 'Test',
        actionDate: '2024-06-01T10:30:00',
        lastModifiedDate: null,
        publicDataXml: xml,
        publicDataParsed: null,
      },
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    )
    expect(clinical?.rejections?.some((row) => row.reason === 'over_parse_cap')).toBe(true)
    expect(clinical?.normalized).toBeNull()
  })

  it('records a QuickSIN exam that is over the base64 cap', () => {
    const rejections: LoggedNoahParseRejection[] = []
    const exam = extractQuickSinFromOtherMeasurementData(
      { Exam: 'A'.repeat(NOAH_ES_BASE64_CAP_CHARS + 1), TestType: 'QuickSIN' },
      rejections,
    )
    expect(exam).toBeNull()
    expect(rejections.map((row) => row.reason)).toEqual(['base64_over_cap'])
  })

  it('stubs a public document over the display cap and stops at the request budget', () => {
    const xml = `<r>${'x'.repeat(NOAH_ES_DISPLAY_PARSE_CAP_BYTES)}</r>`
    const over = buildNoahEsActionDisplay({
      captureSlug: 'capslug0123456789abcd',
      rawPayload: {
        data: { legacyData: { base64EncodedData: Buffer.from(xml, 'utf8').toString('base64') } },
      },
      sessionId: null,
      dataType: 1,
      omittedField: false,
    })
    expect(over.presentation).toBe('stub')
    expect(over.parseRejections?.some((row) => row.reason === 'over_display_cap')).toBe(true)

    const small = '<r>ok</r>'
    const encoded = Buffer.from(small, 'utf8').toString('base64')
    const payload = { data: { legacyData: { base64EncodedData: encoded } } }
    const budget = { remainingBytes: Buffer.byteLength(small, 'utf8') }
    const first = buildNoahEsActionDisplay({
      captureSlug: 'capslug0123456789abcd',
      rawPayload: payload,
      sessionId: null,
      dataType: 1,
      omittedField: false,
      reviewBudget: budget,
    })
    const second = buildNoahEsActionDisplay({
      captureSlug: 'capslug0123456789abce',
      rawPayload: payload,
      sessionId: null,
      dataType: 1,
      omittedField: false,
      reviewBudget: budget,
    })
    expect(first.presentation).toBe('public')
    expect(second.presentation).toBe('stub')
    expect(second.parseRejections?.some((row) => row.reason === 'over_review_budget')).toBe(true)
  })
})
